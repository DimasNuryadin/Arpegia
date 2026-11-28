/**
 * Web Audio Microphone Capture & DSP Manager
 *
 * Configures raw mono audio stream with zero browser pre-processing:
 * channelCount: 1, echoCancellation: false, autoGainControl: false, noiseSuppression: false.
 * Adapts AnalyserNode FFT window to AudioContext sampleRate (8192 @ <=48kHz, 16384 @ >48kHz)
 * and reuses pre-allocated Float32Array buffers to avoid per-frame GC allocations at 60fps.
 */

export interface LiveMicState {
  isActive: boolean;
  isPermissionDenied: boolean;
  permissionError: string | null;
  sampleRate: number;
}

export const DEFAULT_LOW_SR_FFT_SIZE = 8192;
export const DEFAULT_HIGH_SR_FFT_SIZE = 16384;

/**
 * Computes the adaptive AnalyserNode fftSize for a given AudioContext sampleRate.
 * - <= 48 kHz (44.1 / 48 kHz): 8192 (~170.7 ms @ 48 kHz, >11 full cycles of E2 & >10 of D2)
 * - > 48 kHz (88.2 / 96 kHz): 16384 (~170.7 ms @ 96 kHz)
 */
export function getAdaptiveFftSize(sampleRate: number): number {
  return sampleRate > 48000 ? DEFAULT_HIGH_SR_FFT_SIZE : DEFAULT_LOW_SR_FFT_SIZE;
}

export class LiveMicManager {
  private audioCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private timeDomainBuffer: Float32Array<ArrayBuffer> | null = null;
  private freqDbBuffer: Float32Array<ArrayBuffer> | null = null;
  private explicitFftSize: number | null;
  private fftSize: number;

  constructor(fftSize?: number) {
    if (typeof fftSize === "number" && fftSize >= 32 && (fftSize & (fftSize - 1)) === 0) {
      this.explicitFftSize = fftSize;
      this.fftSize = fftSize;
    } else {
      this.explicitFftSize = null;
      this.fftSize = DEFAULT_LOW_SR_FFT_SIZE;
    }
  }

  private ensurePreallocatedBuffers(fftSize: number, frequencyBinCount: number): void {
    if (!this.timeDomainBuffer || this.timeDomainBuffer.length !== fftSize) {
      this.timeDomainBuffer = new Float32Array(new ArrayBuffer(fftSize * Float32Array.BYTES_PER_ELEMENT));
    }
    if (!this.freqDbBuffer || this.freqDbBuffer.length !== frequencyBinCount) {
      this.freqDbBuffer = new Float32Array(
        new ArrayBuffer(frequencyBinCount * Float32Array.BYTES_PER_ELEMENT)
      );
    }
  }

  isSupported(): boolean {
    return (
      typeof window !== "undefined" &&
      !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) &&
      !!(
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      )
    );
  }

  async start(): Promise<{ success: boolean; error?: string }> {
    if (!this.isSupported()) {
      return {
        success: false,
        error: "Web Audio / Microphone API is not supported in this browser.",
      };
    }

    // Ensure any previous microphone stream or AudioContext is torn down cleanly first
    if (this.mediaStream || this.audioCtx || this.sourceNode || this.analyserNode) {
      this.stop();
    }

    let acquiredStream: MediaStream | null = null;

    try {
      // 1. Request raw, mono, unadulterated microphone stream for precise guitar pitch detection
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: false,
          autoGainControl: false,
          noiseSuppression: false,
        },
      });

      acquiredStream = stream;
      this.mediaStream = stream;

      // 2. Initialize AudioContext
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === "suspended") {
        await this.audioCtx.resume();
      }

      // 3. Configure AnalyserNode with sample-rate-adaptive FFT window
      const targetFftSize =
        this.explicitFftSize ?? getAdaptiveFftSize(this.audioCtx.sampleRate);
      this.fftSize = targetFftSize;

      this.sourceNode = this.audioCtx.createMediaStreamSource(stream);
      this.analyserNode = this.audioCtx.createAnalyser();
      this.analyserNode.fftSize = targetFftSize;
      this.analyserNode.smoothingTimeConstant = 0.15; // fast response for instant pitch tracking

      this.sourceNode.connect(this.analyserNode);

      // 4. Pre-allocate reusable DSP buffers (reallocated only if fftSize changes)
      this.ensurePreallocatedBuffers(
        this.analyserNode.fftSize,
        this.analyserNode.frequencyBinCount
      );

      return { success: true };
    } catch (err: unknown) {
      // Release any already-opened microphone tracks and partial Web Audio state on failure
      if (acquiredStream) {
        acquiredStream.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // ignore
          }
        });
      }
      this.stop();

      const errorMsg =
        err instanceof Error ? err.message : "Microphone access denied or failed.";
      return { success: false, error: errorMsg };
    }
  }

  stop(): void {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      this.mediaStream = null;
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }

    if (this.audioCtx && this.audioCtx.state !== "closed") {
      try {
        this.audioCtx.close();
      } catch {
        // ignore
      }
      this.audioCtx = null;
    }

    this.analyserNode = null;
  }

  getTimeDomainData(): Float32Array | null {
    if (!this.analyserNode) return null;
    this.ensurePreallocatedBuffers(
      this.analyserNode.fftSize,
      this.analyserNode.frequencyBinCount
    );
    if (!this.timeDomainBuffer) return null;
    this.analyserNode.getFloatTimeDomainData(this.timeDomainBuffer);
    return this.timeDomainBuffer;
  }

  getFrequencyDbData(): Float32Array | null {
    if (!this.analyserNode) return null;
    this.ensurePreallocatedBuffers(
      this.analyserNode.fftSize,
      this.analyserNode.frequencyBinCount
    );
    if (!this.freqDbBuffer) return null;
    this.analyserNode.getFloatFrequencyData(this.freqDbBuffer);
    return this.freqDbBuffer;
  }

  getSampleRate(): number {
    return this.audioCtx?.sampleRate || 44100;
  }

  getFftSize(): number {
    return this.analyserNode?.fftSize || this.fftSize;
  }

  isActive(): boolean {
    return (
      !!this.mediaStream &&
      this.mediaStream.active &&
      !!this.audioCtx &&
      this.audioCtx.state === "running"
    );
  }
}
