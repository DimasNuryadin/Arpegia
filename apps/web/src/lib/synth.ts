// High-Fidelity Web Audio API Guitar Engine: Real Sampled Soundfont + Karplus-Strong Physical Modeling String Synth
// Supports: Acoustic Steel String, Nylon Classical, Clean Electric, Jazz Hollowbody, Overdriven Guitar

import { DEFAULT_GUITAR_TUNING } from "../types";
import type {
  ChordDiagram,
  TabMeasure,
  TabNote,
  TabTechnique,
  VoiceFilterMode,
  VoiceRole,
} from "../types";
import {
  computeMidiAndNoteName,
  midiToFrequency,
  midiToNoteName,
  parseNoteNameToMidi,
  resolveNoteVoice,
} from "./tab-utils";
import {
  buildChordMidiNotes,
  chordDiagramToMidiNotes,
  parseChordSymbol,
  resolveDynamicChordDiagram,
} from "./chord-transposer";

export type GuitarInstrumentType =
  | "acoustic_guitar_steel"
  | "acoustic_guitar_nylon"
  | "electric_guitar_clean"
  | "electric_guitar_jazz"
  | "overdriven_guitar";

export interface GuitarInstrumentMeta {
  id: GuitarInstrumentType;
  name: string;
  tag: string;
  icon: string;
  description: string;
}

export const DEFAULT_GUITAR_VOLUME = 0.8;
export const MAX_GUITAR_VOLUME = 1.0;
export const MASTER_GAIN_LEVEL = 0.88;
export const MAX_ACTIVE_POLYPHONY = 16;
export const CHORD_SOFT_RELEASE_SEC = 0.035;

export const SAFETY_LIMITER_CONFIG = {
  threshold: -3,
  knee: 6,
  ratio: 16,
  attack: 0.005,
  release: 0.18,
} as const;

export const SMPLR_SOUNDFONT_CONFIG = {
  kit: "MusyngKite",
  extraGain: 1.2,
  volume: 95,
} as const;

export const REVERB_BUS_CONFIG = {
  hpfHz: 150,
  lpfHz: 3000,
  wetGain: 0.18,
  impulseDurationSec: 1.2,
  decayTimeSec: 0.28,
} as const;

export const PHYSICAL_SYNTH_CONFIG = {
  dampingQ: 0.75,
  woodResonanceFreqHz: 215,
  woodResonanceQ: 1.2,
  woodResonanceGainDb: 1.5,
  harmonicGain: 0.18,
  pluckFadeInSec: 0.002,
  baseVelocityScale: 0.42,
} as const;

/**
 * Clamp guitar channel volume to safe unity headroom [0.0, 1.0].
 */
export function clampGuitarVolume(volume: number): number {
  if (!Number.isFinite(volume)) return DEFAULT_GUITAR_VOLUME;
  return Math.max(0, Math.min(MAX_GUITAR_VOLUME, volume));
}

/**
 * Polyphonic gain scaling so multi-string chords do not sum destructively into clipping.
 */
export function computePolyphonicGainScale(
  baseGain: number,
  numNotes: number
): number {
  const safeBase = Number.isFinite(baseGain) ? Math.max(0, baseGain) : 0;
  const safeCount = Number.isFinite(numNotes)
    ? Math.max(1, Math.floor(numNotes))
    : 1;
  return safeBase / Math.sqrt(safeCount);
}

/**
 * Natural MIDI velocity range [1, 127] without artificial overdrive multipliers.
 */
export function clampMidiVelocity(velocity: number): number {
  if (!Number.isFinite(velocity)) return 92;
  return Math.max(1, Math.min(127, Math.round(velocity)));
}

export const GUITAR_INSTRUMENTS: GuitarInstrumentMeta[] = [
  {
    id: "acoustic_guitar_steel",
    name: "Steel-String Acoustic",
    tag: "Studio",
    icon: "🎸",
    description: "Bright, rich Martin dreadnought tone with full wooden acoustic body resonance",
  },
  {
    id: "acoustic_guitar_nylon",
    name: "Nylon Classical",
    tag: "Warm",
    icon: "🪕",
    description: "Warm, intimate Spanish guitar with rounded fingerstyle transients",
  },
  {
    id: "electric_guitar_clean",
    name: "Clean Electric",
    tag: "Strat",
    icon: "⚡",
    description: "Crisp single-coil electric tone with bell-like high-end chime",
  },
  {
    id: "electric_guitar_jazz",
    name: "Jazz Hollowbody",
    tag: "Archtop",
    icon: "🎷",
    description: "Deep, mellow jazz archtop with warm midrange and smooth sustain",
  },
  {
    id: "overdriven_guitar",
    name: "Overdrive Blues/Rock",
    tag: "Crunch",
    icon: "🔥",
    description: "Dynamic edge-of-breakup tube amp saturation for expressive solos and chords",
  },
];

// Note to frequency map
const NOTE_FREQS: Record<string, number> = {
  C2: 65.41,
  D2: 73.42,
  E2: 82.41,
  F2: 87.31,
  "F#2": 92.5,
  G2: 98.0,
  "G#2": 103.83,
  A2: 110.0,
  "A#2": 116.54,
  B2: 123.47,
  C3: 130.81,
  "C#3": 138.59,
  D3: 146.83,
  "D#3": 155.56,
  E3: 164.81,
  F3: 174.61,
  "F#3": 185.0,
  G3: 196.0,
  "G#3": 207.65,
  A3: 220.0,
  "A#3": 233.08,
  B3: 246.94,
  C4: 261.63,
  "C#4": 277.18,
  D4: 293.66,
  "D#4": 311.13,
  E4: 329.63,
  F4: 349.23,
  "F#4": 369.99,
  G4: 392.0,
  "G#4": 415.3,
  A4: 440.0,
  "A#4": 466.16,
  B4: 493.88,
  C5: 523.25,
  "C#5": 554.37,
  D5: 587.33,
  "D#5": 622.25,
  E5: 659.25,
  F5: 698.46,
  "F#5": 739.99,
  G5: 783.99,
  "G#5": 830.61,
  A5: 880.0,
  B5: 987.77,
};

/**
 * Dynamically resolve any chord symbol (all 12 roots × qualities & slash chords)
 * to scientific guitar note names using resolveDynamicChordDiagram + music-theory interval fallback.
 * Returns an empty array for "N" (no-chord / silence) or unparseable symbols.
 */
export function resolveChordPlayNotes(chordName: string): string[] {
  const parsed = parseChordSymbol(chordName);
  if (!parsed) return [];

  const diagram = resolveDynamicChordDiagram(chordName);
  let midis = chordDiagramToMidiNotes(diagram);

  // If the chord specifies a slash bass note that the guitar diagram couldn't place on the lowest string,
  // fall back to the exact music-theory interval voicing with accurate bass pitch class.
  if (parsed.bassIndex !== null && midis.length > 0) {
    const lowestPc = midis[0] % 12;
    if (lowestPc !== parsed.bassIndex) {
      midis = buildChordMidiNotes(chordName);
    }
  }

  if (midis.length === 0) {
    midis = buildChordMidiNotes(chordName);
  }

  return midis.map((m) => midiToNoteName(m));
}

export interface TabPlaybackOptions {
  speed?: number; // 0.5, 0.75, 1.0, 1.25
  startTime?: number;
  tuning?: string[];
  capo?: number;
  voiceFilter?: VoiceFilterMode;
  onTimeUpdate?: (currentTime: number) => void;
  onNoteTrigger?: (note: TabNote) => void;
  onComplete?: () => void;
}

// Forward declaration for smplr instance
interface SmplrInstance {
  start: (params: {
    note: string | number;
    time?: number;
    duration?: number;
    velocity?: number;
    ampRelease?: number;
    stopId?: string | number;
  }) => (time?: number) => void;
  stop: () => void;
  ready: Promise<void>;
  output?: {
    addEffect?: (name: string, effect: unknown, mix: number) => void;
  };
}

interface ActiveVoiceHandle {
  id: number;
  group: "chord" | "single";
  startedAt: number;
  endsAt: number;
  release: (fadeSeconds: number, now: number) => void;
}

export interface TriggerNoteOptions {
  polyphonyCount?: number;
  voiceGroup?: "chord" | "single";
}

export interface GuitarAudioEngineTestHooks {
  createAudioContext?: () => AudioContext;
  loadSmplrModule?: () => Promise<{
    Soundfont: (
      ctx: AudioContext,
      options: Record<string, unknown>
    ) => unknown;
  }>;
}

export class GuitarAudioEngine {
  private ctx: AudioContext | null = null;
  private tabPlaybackRaf: number | null = null;
  private tabIsPlaying = false;
  private tabSpeed = 1.0;
  private voiceFilter: VoiceFilterMode = "all";

  // Instrument soundfont state
  private activeInstrument: GuitarInstrumentType = "acoustic_guitar_steel";
  private smplrInstances: Map<GuitarInstrumentType, SmplrInstance> = new Map();
  private loadedInstruments: Set<GuitarInstrumentType> = new Set();
  private pendingSoundfontLoads: Map<
    GuitarInstrumentType,
    Promise<SmplrInstance | null>
  > = new Map();
  private instrumentListeners: Set<
    (instrument: GuitarInstrumentType, isReady: boolean) => void
  > = new Set();

  // Master Bus: [Voices / smplr] -> guitarGain -> (Dry + Shared Reverb Bus) -> Safety Limiter -> masterGain (<= 0.90) -> ctx.destination
  private masterGain: GainNode | null = null;
  private guitarGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbHpf: BiquadFilterNode | null = null;
  private reverbLpf: BiquadFilterNode | null = null;
  private reverbGain: GainNode | null = null;
  private guitarVolume = DEFAULT_GUITAR_VOLUME;

  // Voice management & polyphony cap (<= 16 active voices)
  private activeVoices: ActiveVoiceHandle[] = [];
  private nextVoiceId = 1;

  constructor(private readonly hooks?: GuitarAudioEngineTestHooks) {}

  public initCtx(): AudioContext | null {
    if (!this.hooks?.createAudioContext && typeof window === "undefined") {
      return null;
    }
    if (!this.ctx) {
      if (this.hooks?.createAudioContext) {
        this.ctx = this.hooks.createAudioContext();
      } else {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        this.ctx = new AudioCtx();
      }

      // 1. Dedicated Guitar Channel Gain Node (clean unity range 0.0 – 1.0, default 0.80)
      this.guitarGain = this.ctx.createGain();
      this.guitarGain.gain.setValueAtTime(
        this.guitarVolume,
        this.ctx.currentTime
      );

      // 2. Safety Limiter (DynamicsCompressorNode) placed at end of bus before masterGain
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(
        SAFETY_LIMITER_CONFIG.threshold,
        this.ctx.currentTime
      );
      compressor.knee.setValueAtTime(
        SAFETY_LIMITER_CONFIG.knee,
        this.ctx.currentTime
      );
      compressor.ratio.setValueAtTime(
        SAFETY_LIMITER_CONFIG.ratio,
        this.ctx.currentTime
      );
      compressor.attack.setValueAtTime(
        SAFETY_LIMITER_CONFIG.attack,
        this.ctx.currentTime
      );
      compressor.release.setValueAtTime(
        SAFETY_LIMITER_CONFIG.release,
        this.ctx.currentTime
      );
      this.compressor = compressor;

      // 3. Safe Master Output Stage (<= 0.90, NEVER > 1.0)
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(
        MASTER_GAIN_LEVEL,
        this.ctx.currentTime
      );

      // Master Bus Routing: guitarGain -> Safety Limiter -> masterGain -> ctx.destination
      this.guitarGain.connect(compressor);
      compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Shared post-guitarGain, pre-limiter band-limited studio reverb bus
      this.initAcousticReverb(this.ctx);

      // Asynchronously trigger soundfont pre-load for active instrument
      this.loadSoundfontInstrument(this.activeInstrument).catch(() => {
        // Fallback to physical modeling continues smoothly
      });
    }

    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Generates a warm, band-limited (HPF 150 Hz + LPF 3000 Hz) acoustic studio reverb bus
   * routed strictly AFTER guitarGain and BEFORE the Safety Limiter (pre-limiter).
   * Ensures zero reverb leak when muted (guitarGain = 0) and zero limiter bypass.
   */
  private initAcousticReverb(ctx: AudioContext) {
    try {
      if (!this.guitarGain || !this.compressor) return;

      const sampleRate = ctx.sampleRate;
      const length = Math.floor(
        sampleRate * REVERB_BUS_CONFIG.impulseDurationSec
      );
      const impulse = ctx.createBuffer(2, length, sampleRate);
      const left = impulse.getChannelData(0);
      const right = impulse.getChannelData(1);

      // Exponential decay with controlled amplitude to prevent convolution gain surge
      for (let i = 0; i < length; i++) {
        const decay = Math.exp(-i / (sampleRate * REVERB_BUS_CONFIG.decayTimeSec));
        left[i] = (Math.random() * 2 - 1) * decay * 0.5;
        right[i] = (Math.random() * 2 - 1) * decay * 0.5;
      }

      const convolver = ctx.createConvolver();
      convolver.buffer = impulse;

      // Filter impulse return with HPF 150 Hz + LPF 3000 Hz to eliminate mud & harsh sizzle
      const hpf = ctx.createBiquadFilter();
      hpf.type = "highpass";
      hpf.frequency.setValueAtTime(REVERB_BUS_CONFIG.hpfHz, ctx.currentTime);
      hpf.Q.setValueAtTime(0.707, ctx.currentTime);

      const lpf = ctx.createBiquadFilter();
      lpf.type = "lowpass";
      lpf.frequency.setValueAtTime(REVERB_BUS_CONFIG.lpfHz, ctx.currentTime);
      lpf.Q.setValueAtTime(0.707, ctx.currentTime);

      const reverbGain = ctx.createGain();
      reverbGain.gain.setValueAtTime(
        REVERB_BUS_CONFIG.wetGain,
        ctx.currentTime
      );

      // Shared pre-limiter reverb send: guitarGain -> convolver -> HPF(150Hz) -> LPF(3000Hz) -> reverbGain -> Safety Limiter
      this.guitarGain.connect(convolver);
      convolver.connect(hpf);
      hpf.connect(lpf);
      lpf.connect(reverbGain);
      reverbGain.connect(this.compressor);

      this.reverbNode = convolver;
      this.reverbHpf = hpf;
      this.reverbLpf = lpf;
      this.reverbGain = reverbGain;
    } catch {
      // Audio buffer creation fallback
    }
  }

  /**
   * Dynamically loads a real sampled guitar soundfont from smplr.
   * Routed into guitarGain so it shares the post-guitarGain pre-limiter reverb bus
   * and Safety Limiter without ever bypassing to ctx.destination.
   */
  public async loadSoundfontInstrument(
    instrument: GuitarInstrumentType
  ): Promise<SmplrInstance | null> {
    const ctx = this.initCtx();
    if (!ctx) return null;

    if (this.smplrInstances.has(instrument)) {
      return this.smplrInstances.get(instrument) || null;
    }

    const inFlight = this.pendingSoundfontLoads.get(instrument);
    if (inFlight) {
      return inFlight;
    }

    const loadPromise = (async (): Promise<SmplrInstance | null> => {
      try {
        const smplrMod = this.hooks?.loadSmplrModule
          ? await this.hooks.loadSmplrModule()
          : await import("smplr");
        const { Soundfont } = smplrMod;
        const instance = Soundfont(ctx, {
          instrument,
          kit: SMPLR_SOUNDFONT_CONFIG.kit,
          destination:
            this.guitarGain ||
            this.compressor ||
            this.masterGain ||
            ctx.destination,
          extraGain: SMPLR_SOUNDFONT_CONFIG.extraGain,
          volume: SMPLR_SOUNDFONT_CONFIG.volume,
        }) as unknown as SmplrInstance;

        this.smplrInstances.set(instrument, instance);

        // Wait for soundfont samples to finish decoding in the background
        await instance.ready;
        this.loadedInstruments.add(instrument);
        this.notifyListeners(instrument, true);
        return instance;
      } catch {
        // If offline or network error, fallback to physical modeling
        this.notifyListeners(instrument, false);
        return null;
      } finally {
        this.pendingSoundfontLoads.delete(instrument);
      }
    })();

    this.pendingSoundfontLoads.set(instrument, loadPromise);
    return loadPromise;
  }

  /**
   * Listeners for UI indicators (e.g., sample loaded badge)
   */
  public onInstrumentStateChange(
    callback: (instrument: GuitarInstrumentType, isReady: boolean) => void
  ) {
    this.instrumentListeners.add(callback);
    callback(this.activeInstrument, this.isSampleLoaded(this.activeInstrument));
    return () => {
      this.instrumentListeners.delete(callback);
    };
  }

  private notifyListeners(instrument: GuitarInstrumentType, isReady: boolean) {
    this.instrumentListeners.forEach((fn) => fn(instrument, isReady));
  }

  public isSampleLoaded(
    instrument: GuitarInstrumentType = this.activeInstrument
  ): boolean {
    return this.loadedInstruments.has(instrument);
  }

  public getInstrument(): GuitarInstrumentType {
    return this.activeInstrument;
  }

  public setInstrument(instrument: GuitarInstrumentType) {
    this.activeInstrument = instrument;
    this.notifyListeners(instrument, this.isSampleLoaded(instrument));
    this.loadSoundfontInstrument(instrument).catch(() => {});
  }

  public getAvailableInstruments = (): GuitarInstrumentMeta[] => {
    return GUITAR_INSTRUMENTS;
  };

  public setGuitarVolume = (volume: number) => {
    this.guitarVolume = clampGuitarVolume(volume);
    if (this.guitarGain && this.ctx) {
      try {
        this.guitarGain.gain.setTargetAtTime(
          this.guitarVolume,
          this.ctx.currentTime,
          0.015
        );
      } catch {
        try {
          this.guitarGain.gain.setValueAtTime(
            this.guitarVolume,
            this.ctx.currentTime
          );
        } catch {
          // ignore
        }
      }
    }
  };

  public getGuitarVolume = (): number => {
    return this.guitarVolume ?? DEFAULT_GUITAR_VOLUME;
  };

  /**
   * Prune voices whose scheduled duration has already elapsed.
   */
  private pruneExpiredVoices(now: number) {
    this.activeVoices = this.activeVoices.filter((v) => v.endsAt > now);
  }

  /**
   * Register a newly triggered voice and enforce active polyphony cap (<= 16 voices).
   * Oldest voices are softly released to avoid voice buildup and clicks.
   */
  private registerActiveVoice(voice: ActiveVoiceHandle, now: number) {
    this.pruneExpiredVoices(now);
    while (this.activeVoices.length >= MAX_ACTIVE_POLYPHONY) {
      const oldest = this.activeVoices.shift();
      if (oldest) {
        oldest.release(0.02, now);
      }
    }
    this.activeVoices.push(voice);
  }

  /**
   * Soft-release any currently ringing chord voices (~35 ms fade-out) before strumming a new chord.
   */
  public fadeOutActiveChord(fadeSeconds = CHORD_SOFT_RELEASE_SEC) {
    const now = this.ctx?.currentTime ?? 0;
    this.pruneExpiredVoices(now);

    const remaining: ActiveVoiceHandle[] = [];
    for (const voice of this.activeVoices) {
      if (voice.group === "chord") {
        voice.release(fadeSeconds, now);
      } else {
        remaining.push(voice);
      }
    }
    this.activeVoices = remaining;
  }

  /**
   * Soft-release all active voices (used when stopping tab playback).
   */
  public fadeOutAllVoices(fadeSeconds = CHORD_SOFT_RELEASE_SEC) {
    const now = this.ctx?.currentTime ?? 0;
    for (const voice of this.activeVoices) {
      voice.release(fadeSeconds, now);
    }
    this.activeVoices = [];
  }

  /**
   * Current count of active managed voices (always <= MAX_ACTIVE_POLYPHONY).
   */
  public getActiveVoiceCount(): number {
    if (this.ctx) {
      this.pruneExpiredVoices(this.ctx.currentTime);
    }
    return this.activeVoices.length;
  }

  /**
   * Calibrated Physical Modeling Plucked String Voice (Instant & Zero-Lag Offline Fallback)
   * Clean headroom, controlled wooden body resonance (+1.5 dB, Q=1.2), smooth damping (Q=0.75),
   * 2ms pluck transient fade-in, no duplicate subOsc, and soft-release voice management.
   */
  private triggerPhysicalPluckedVoice(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    duration: number,
    technique: TabTechnique = "normal",
    gainScale = 0.3,
    voiceGroup: "chord" | "single" = "single"
  ) {
    const safeDuration = Math.max(0.18, Math.min(3.8, duration));
    const safeStartTime = Math.max(ctx.currentTime, startTime);

    // 1. Transient Pluck Noise Burst with 2 ms micro fade-in (eliminates step-start click)
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * 0.008)); // 8ms transient burst
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const noiseData = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      noiseData[i] =
        (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }
    const pluckNode = ctx.createBufferSource();
    pluckNode.buffer = noiseBuffer;

    const pluckFilter = ctx.createBiquadFilter();
    pluckFilter.type = "bandpass";
    pluckFilter.frequency.setValueAtTime(
      Math.min(3600, freq * 3.5),
      safeStartTime
    );
    pluckFilter.Q.setValueAtTime(1.5, safeStartTime);

    const pluckGain = ctx.createGain();
    const pluckPeak = Math.max(0.0002, gainScale * 0.5);
    pluckGain.gain.setValueAtTime(0.0001, safeStartTime);
    pluckGain.gain.linearRampToValueAtTime(
      pluckPeak,
      safeStartTime + PHYSICAL_SYNTH_CONFIG.pluckFadeInSec
    );
    pluckGain.gain.exponentialRampToValueAtTime(0.0001, safeStartTime + 0.022);

    pluckNode.connect(pluckFilter);
    pluckFilter.connect(pluckGain);

    // 2. Dual Oscillators for String Body (Body Triangle + Controlled Overtone Sawtooth; no duplicate subOsc)
    const bodyOsc = ctx.createOscillator();
    const harmonicOsc = ctx.createOscillator();
    bodyOsc.type = "triangle";
    harmonicOsc.type = "sawtooth";

    // Articulation Pitch Shifts
    [bodyOsc, harmonicOsc].forEach((osc) => {
      if (technique === "slide") {
        const startFreq = freq * Math.pow(2, -2 / 12);
        osc.frequency.setValueAtTime(startFreq, safeStartTime);
        osc.frequency.exponentialRampToValueAtTime(
          freq,
          safeStartTime + Math.min(0.12, safeDuration * 0.4)
        );
      } else if (technique === "bend") {
        const bendTarget = freq * Math.pow(2, 2 / 12);
        osc.frequency.setValueAtTime(freq, safeStartTime);
        osc.frequency.exponentialRampToValueAtTime(
          bendTarget,
          safeStartTime + Math.min(0.24, safeDuration * 0.6)
        );
      } else if (technique === "hammer-on" || technique === "pull-off") {
        const offset = technique === "hammer-on" ? -2 : 2;
        const prevFreq = freq * Math.pow(2, offset / 12);
        osc.frequency.setValueAtTime(prevFreq, safeStartTime);
        osc.frequency.setValueAtTime(freq, safeStartTime + 0.04);
      } else {
        osc.frequency.setValueAtTime(freq, safeStartTime);
      }
    });

    // 3. Guitar Body Resonance Filter (Controlled Wooden Top-plate: +1.5 dB, Q = 1.2)
    const woodResonance = ctx.createBiquadFilter();
    woodResonance.type = "peaking";
    woodResonance.frequency.setValueAtTime(
      PHYSICAL_SYNTH_CONFIG.woodResonanceFreqHz,
      safeStartTime
    );
    woodResonance.Q.setValueAtTime(
      PHYSICAL_SYNTH_CONFIG.woodResonanceQ,
      safeStartTime
    );
    woodResonance.gain.setValueAtTime(
      PHYSICAL_SYNTH_CONFIG.woodResonanceGainDb,
      safeStartTime
    );

    // 4. Lowpass String Damping Filter (Smooth Q = 0.75, eliminates resonant ringing)
    const dampingFilter = ctx.createBiquadFilter();
    dampingFilter.type = "lowpass";
    dampingFilter.Q.setValueAtTime(
      PHYSICAL_SYNTH_CONFIG.dampingQ,
      safeStartTime
    );
    const initialCutoff = Math.min(5200, freq * 7.5);
    const sustainCutoff = Math.max(360, freq * 1.5);
    dampingFilter.frequency.setValueAtTime(initialCutoff, safeStartTime);
    dampingFilter.frequency.exponentialRampToValueAtTime(
      sustainCutoff,
      safeStartTime + safeDuration
    );

    // 5. Amplitude Envelope & Soft-Release Stage
    const voiceGain = ctx.createGain();
    const harmonicGain = ctx.createGain();
    const releaseGain = ctx.createGain();
    const attackTime =
      technique === "hammer-on" || technique === "pull-off" ? 0.015 : 0.006;
    const peakGain = Math.max(0.0002, gainScale);
    const sustainGain = Math.max(0.00015, gainScale * 0.65);

    voiceGain.gain.setValueAtTime(0.0001, safeStartTime);
    voiceGain.gain.linearRampToValueAtTime(peakGain, safeStartTime + attackTime);
    voiceGain.gain.exponentialRampToValueAtTime(
      sustainGain,
      safeStartTime + Math.min(0.25, safeDuration * 0.4)
    );
    voiceGain.gain.exponentialRampToValueAtTime(
      0.0001,
      safeStartTime + safeDuration
    );

    harmonicGain.gain.setValueAtTime(
      PHYSICAL_SYNTH_CONFIG.harmonicGain,
      safeStartTime
    );
    harmonicGain.gain.exponentialRampToValueAtTime(
      0.04,
      safeStartTime + Math.min(0.2, safeDuration * 0.45)
    );

    releaseGain.gain.setValueAtTime(1.0, safeStartTime);

    // Routing: all voices enter guitarGain (reverb bus taps post-guitarGain, pre-limiter)
    bodyOsc.connect(woodResonance);
    harmonicOsc.connect(harmonicGain);
    harmonicGain.connect(woodResonance);

    woodResonance.connect(dampingFilter);
    dampingFilter.connect(voiceGain);

    voiceGain.connect(releaseGain);
    pluckGain.connect(releaseGain);

    const dest =
      this.guitarGain || this.compressor || this.masterGain || ctx.destination;
    releaseGain.connect(dest);

    // Trigger Nodes
    const stopAt = safeStartTime + safeDuration + 0.05;
    pluckNode.start(safeStartTime);
    bodyOsc.start(safeStartTime);
    harmonicOsc.start(safeStartTime);

    bodyOsc.stop(stopAt);
    harmonicOsc.stop(stopAt);
    pluckNode.stop(safeStartTime + 0.03);

    // Register managed voice for soft-release & polyphony cap
    let released = false;
    const voiceId = this.nextVoiceId++;
    this.registerActiveVoice(
      {
        id: voiceId,
        group: voiceGroup,
        startedAt: safeStartTime,
        endsAt: stopAt,
        release: (fadeSeconds: number, now: number) => {
          if (released) return;
          released = true;
          try {
            if (safeStartTime > now) {
              releaseGain.gain.cancelScheduledValues(now);
              releaseGain.gain.setValueAtTime(0.0001, now);
              bodyOsc.stop(safeStartTime + 0.005);
              harmonicOsc.stop(safeStartTime + 0.005);
            } else {
              const releaseEnd = now + Math.max(0.01, fadeSeconds);
              releaseGain.gain.cancelScheduledValues(now);
              releaseGain.gain.setValueAtTime(1.0, now);
              releaseGain.gain.linearRampToValueAtTime(0.0001, releaseEnd);
              bodyOsc.stop(releaseEnd + 0.01);
              harmonicOsc.stop(releaseEnd + 0.01);
            }
          } catch {
            // Oscillator may have already ended
          }
        },
      },
      ctx.currentTime
    );
  }

  /**
   * Plays a single guitar note using real sampled soundfont when ready, or physical modeling fallback
   */
  public triggerNote(
    noteTarget: string | number,
    startTime: number,
    duration = 1.8,
    velocity = 92,
    technique: TabTechnique = "normal",
    options: TriggerNoteOptions = {}
  ) {
    const ctx = this.initCtx();
    if (!ctx) return;

    const polyphonyCount = Math.max(1, options.polyphonyCount ?? 1);
    const voiceGroup = options.voiceGroup ?? "single";
    const naturalVelocity = clampMidiVelocity(velocity);
    const safeStartTime = Math.max(ctx.currentTime, startTime);

    const smplr = this.smplrInstances.get(this.activeInstrument);

    // If Soundfont is loaded and ready, play real studio guitar samples with natural velocity (no 1.3x overdrive)
    if (smplr && this.loadedInstruments.has(this.activeInstrument)) {
      try {
        const voiceId = this.nextVoiceId++;
        const stopId = `arpegia-voice-${voiceId}`;
        const stopFn = smplr.start({
          note: noteTarget,
          time: safeStartTime,
          duration,
          velocity: naturalVelocity,
          ampRelease: voiceGroup === "chord" ? CHORD_SOFT_RELEASE_SEC : 0.06,
          stopId,
        });
        let released = false;
        this.registerActiveVoice(
          {
            id: voiceId,
            group: voiceGroup,
            startedAt: safeStartTime,
            endsAt: safeStartTime + Math.max(0.18, duration) + 0.05,
            release: (_fadeSeconds: number, now: number) => {
              if (released) return;
              released = true;
              try {
                stopFn?.(now);
              } catch {
                // ignore
              }
            },
          },
          ctx.currentTime
        );
        return;
      } catch {
        // Fallback to physical voice
      }
    }

    // Resolve frequency for physical voice
    let freq = 220;
    if (typeof noteTarget === "number") {
      freq = midiToFrequency(noteTarget);
    } else if (NOTE_FREQS[noteTarget]) {
      freq = NOTE_FREQS[noteTarget];
    } else {
      const parsedMidi = parseNoteNameToMidi(noteTarget, -1);
      if (parsedMidi >= 0) {
        freq = midiToFrequency(parsedMidi);
      }
    }

    const baseGain =
      (naturalVelocity / 127) * PHYSICAL_SYNTH_CONFIG.baseVelocityScale;
    const gainScale = computePolyphonicGainScale(baseGain, polyphonyCount);
    this.triggerPhysicalPluckedVoice(
      ctx,
      freq,
      safeStartTime,
      duration,
      technique,
      gainScale,
      voiceGroup
    );
  }

  /**
   * Play a chord by name with natural acoustic downstrum delay (25-35ms between strings),
   * soft-release of any previously ringing chord (~35ms), natural velocities (72-100),
   * and sqrt(N) polyphonic gain scaling.
   */
  public playChord(chordName: string, duration = 2.0) {
    const notes = resolveChordPlayNotes(chordName);
    const ctx = this.initCtx();
    if (!ctx) return;

    this.fadeOutActiveChord(CHORD_SOFT_RELEASE_SEC);

    // Skip cleanly for "N" (no-chord / silence) or unrecognized symbols
    if (notes.length === 0) return;

    const now = ctx.currentTime;
    notes.forEach((noteName, idx) => {
      // Humanized micro-delay for realistic guitar strumming (never scheduled in the past)
      const humanJitter = (Math.random() - 0.5) * 0.003;
      const strumDelay = idx === 0 ? 0 : Math.max(0, idx * 0.032 + humanJitter);

      // Natural strum dynamics (72-100): warm bass root, balanced inner strings, clear treble
      const velocity = idx === 0 ? 96 : idx === notes.length - 1 ? 86 : 78;

      this.triggerNote(noteName, now + strumDelay, duration, velocity, "normal", {
        polyphonyCount: notes.length,
        voiceGroup: "chord",
      });
    });
  }

  /**
   * Play an exact ChordDiagram voicing (frets array from Low E string 6 to High E string 1)
   */
  public playChordDiagram(
    diagram: ChordDiagram,
    tuning: string[] = DEFAULT_GUITAR_TUNING,
    capo = 0,
    duration = 2.2
  ) {
    const ctx = this.initCtx();
    if (!ctx) return;

    this.fadeOutActiveChord(CHORD_SOFT_RELEASE_SEC);

    const soundedStrings = diagram.frets
      .map((fret, arrayIdx) => ({ fret, arrayIdx }))
      .filter(({ fret }) => fret >= 0);

    if (soundedStrings.length === 0) return;

    const now = ctx.currentTime;
    const totalStrings = soundedStrings.length;

    // diagram.frets: [Low E (string 6), A (5), D (4), G (3), B (2), High E (1)]
    soundedStrings.forEach(({ fret, arrayIdx }, strumIdx) => {
      const stringNum = 6 - arrayIdx;
      const { midi, note_name } = computeMidiAndNoteName(
        stringNum,
        fret,
        tuning,
        capo
      );

      const humanJitter = (Math.random() - 0.5) * 0.003;
      const strumDelay =
        strumIdx === 0 ? 0 : Math.max(0, strumIdx * 0.032 + humanJitter);
      // Natural chord strum dynamics within 72-100
      const velocity =
        strumIdx === 0 ? 96 : strumIdx === totalStrings - 1 ? 86 : 78;

      this.triggerNote(
        note_name || midi,
        now + strumDelay,
        duration,
        velocity,
        "normal",
        {
          polyphonyCount: totalStrings,
          voiceGroup: "chord",
        }
      );
    });
  }

  /**
   * Play a single TabNote with string/fret/midi/technique/voice articulation
   */
  public playTabNote(
    note: Pick<TabNote, "string" | "fret"> &
      Partial<Pick<TabNote, "midi" | "duration" | "technique" | "voice">>,
    tuning: string[] = DEFAULT_GUITAR_TUNING,
    capo = 0
  ) {
    const ctx = this.initCtx();
    if (!ctx) return;

    const voice: VoiceRole = resolveNoteVoice(note);
    const { midi, note_name } =
      typeof note.midi === "number" && note.midi > 0
        ? {
            midi: note.midi,
            note_name: "",
          }
        : computeMidiAndNoteName(note.string, note.fret, tuning, capo);

    const baseDur =
      voice === "percussive"
        ? 0.18
        : voice === "bass"
        ? Math.max(0.65, Math.min(2.8, (note.duration ?? 0.85) * 1.25))
        : Math.max(0.4, Math.min(2.4, note.duration ?? 0.7));

    // Natural single-pluck dynamics within 85-110
    const velocity =
      voice === "bass"
        ? 105
        : voice === "melody"
        ? 102
        : voice === "percussive"
        ? 85
        : 92;

    this.triggerNote(
      note_name || midi,
      ctx.currentTime,
      baseDur,
      velocity,
      note.technique ?? "normal",
      {
        polyphonyCount: 1,
        voiceGroup: "single",
      }
    );
  }

  private matchesVoiceFilter(note: TabNote): boolean {
    if (this.voiceFilter === "all") return true;
    const role = resolveNoteVoice(note);
    return role === this.voiceFilter;
  }

  /**
   * Standalone Tablature Synth Sequencer with variable speed & polyphonic voice filtering
   */
  public startTabPlayback(
    measures: TabMeasure[],
    options: TabPlaybackOptions = {}
  ) {
    this.stopTabPlayback();

    const ctx = this.initCtx();
    if (!ctx || !measures || measures.length === 0) {
      options.onComplete?.();
      return;
    }

    const allNotes = measures
      .flatMap((m) => m.notes)
      .sort((a, b) => a.start_time - b.start_time);

    const lastMeasureEnd = Math.max(
      ...measures.map((m) => m.end_time),
      ...allNotes.map((n) => n.start_time + n.duration),
      2.4
    );

    this.tabSpeed = options.speed ?? 1.0;
    this.voiceFilter = options.voiceFilter ?? this.voiceFilter ?? "all";
    this.tabIsPlaying = true;

    let songTime = options.startTime ?? 0;
    let lastFrameTime = performance.now();
    const triggeredNoteIds = new Set<string>();

    for (const n of allNotes) {
      if (n.start_time < songTime - 0.02) {
        triggeredNoteIds.add(n.id);
      }
    }

    const tick = (nowPerf: number) => {
      if (!this.tabIsPlaying) return;

      const deltaSec = (nowPerf - lastFrameTime) / 1000;
      lastFrameTime = nowPerf;
      songTime += deltaSec * this.tabSpeed;

      options.onTimeUpdate?.(songTime);

      for (const note of allNotes) {
        if (!triggeredNoteIds.has(note.id) && songTime >= note.start_time) {
          triggeredNoteIds.add(note.id);
          if (this.matchesVoiceFilter(note)) {
            this.playTabNote(
              {
                ...note,
                duration: Math.max(0.25, note.duration / this.tabSpeed),
              },
              options.tuning ?? DEFAULT_GUITAR_TUNING,
              options.capo ?? 0
            );
            options.onNoteTrigger?.(note);
          }
        }
      }

      if (songTime >= lastMeasureEnd) {
        this.tabIsPlaying = false;
        this.tabPlaybackRaf = null;
        options.onComplete?.();
        return;
      }

      this.tabPlaybackRaf = requestAnimationFrame(tick);
    };

    this.tabPlaybackRaf = requestAnimationFrame(tick);
  }

  public setTabPlaybackSpeed(speed: number) {
    this.tabSpeed = Math.max(0.25, Math.min(2.0, speed));
  }

  public setVoiceFilter(filter: VoiceFilterMode) {
    this.voiceFilter = filter;
  }

  public getVoiceFilter(): VoiceFilterMode {
    return this.voiceFilter;
  }

  public stopTabPlayback() {
    this.tabIsPlaying = false;
    if (this.tabPlaybackRaf !== null) {
      cancelAnimationFrame(this.tabPlaybackRaf);
      this.tabPlaybackRaf = null;
    }
    // Soft-release managed active voices and stop any ringing soundfont voices
    this.fadeOutAllVoices(CHORD_SOFT_RELEASE_SEC);
    const smplr = this.smplrInstances.get(this.activeInstrument);
    smplr?.stop?.();
  }

  public isTabPlaying(): boolean {
    return this.tabIsPlaying;
  }
}

export const guitarSynth = new GuitarAudioEngine();
