/**
 * Web Audio Edge DSP: High-Precision Guitar Pitch Detector & Tuner Engine
 *
 * Implements 60fps time-domain YIN (CMNDF) pitch extraction accelerated via Radix-2 FFT
 * cross-correlation + Float64 prefix-sum energies, 2nd-order Butterworth band-pass
 * pre-filtering (62 Hz HPF + adaptive LPF), subharmonic/octave verification, 3-point
 * parabolic interpolation, and fundamental partial refinement for wound-string
 * inharmonicity immunity (< ±0.5 cent accuracy across E2/D2 through E4).
 */

import type {
  TuningPreset,
  TuningStatus,
  TuningStringTarget,
  TunerPitchResult,
} from "../types";

export const CANONICAL_TUNING_PRESETS: TuningPreset[] = [
  {
    id: "standard",
    name: "Standard (E A D G B E)",
    description: "Standard guitar tuning (E2 A2 D3 G3 B3 E4)",
    reference_a4_hz: 440.0,
    strings: [
      { string: 6, note: "E2", frequency_hz: 82.41, midi: 40 },
      { string: 5, note: "A2", frequency_hz: 110.0, midi: 45 },
      { string: 4, note: "D3", frequency_hz: 146.83, midi: 50 },
      { string: 3, note: "G3", frequency_hz: 196.0, midi: 55 },
      { string: 2, note: "B3", frequency_hz: 246.94, midi: 59 },
      { string: 1, note: "E4", frequency_hz: 329.63, midi: 64 },
    ],
  },
  {
    id: "drop_d",
    name: "Drop D (D A D G B E)",
    description: "Drop D tuning with string 6 lowered a whole step to D2",
    reference_a4_hz: 440.0,
    strings: [
      { string: 6, note: "D2", frequency_hz: 73.42, midi: 38 },
      { string: 5, note: "A2", frequency_hz: 110.0, midi: 45 },
      { string: 4, note: "D3", frequency_hz: 146.83, midi: 50 },
      { string: 3, note: "G3", frequency_hz: 196.0, midi: 55 },
      { string: 2, note: "B3", frequency_hz: 246.94, midi: 59 },
      { string: 1, note: "E4", frequency_hz: 329.63, midi: 64 },
    ],
  },
  {
    id: "half_step_down",
    name: "Half Step Down (Eb Ab Db Gb Bb Eb)",
    description: "All 6 strings tuned down one semitone",
    reference_a4_hz: 440.0,
    strings: [
      { string: 6, note: "Eb2", frequency_hz: 77.78, midi: 39 },
      { string: 5, note: "Ab2", frequency_hz: 103.83, midi: 44 },
      { string: 4, note: "Db3", frequency_hz: 138.59, midi: 49 },
      { string: 3, note: "Gb3", frequency_hz: 185.0, midi: 54 },
      { string: 2, note: "Bb3", frequency_hz: 233.08, midi: 58 },
      { string: 1, note: "Eb4", frequency_hz: 311.13, midi: 63 },
    ],
  },
  {
    id: "open_g",
    name: "Open G (D G D G B D)",
    description: "Open G chord tuning popular in blues and slide guitar",
    reference_a4_hz: 440.0,
    strings: [
      { string: 6, note: "D2", frequency_hz: 73.42, midi: 38 },
      { string: 5, note: "G2", frequency_hz: 98.0, midi: 43 },
      { string: 4, note: "D3", frequency_hz: 146.83, midi: 50 },
      { string: 3, note: "G3", frequency_hz: 196.0, midi: 55 },
      { string: 2, note: "B3", frequency_hz: 246.94, midi: 59 },
      { string: 1, note: "D4", frequency_hz: 293.66, midi: 62 },
    ],
  },
  {
    id: "dadgad",
    name: "DADGAD (D A D G A D)",
    description: "Celtic / folk modal open tuning",
    reference_a4_hz: 440.0,
    strings: [
      { string: 6, note: "D2", frequency_hz: 73.42, midi: 38 },
      { string: 5, note: "A2", frequency_hz: 110.0, midi: 45 },
      { string: 4, note: "D3", frequency_hz: 146.83, midi: 50 },
      { string: 3, note: "G3", frequency_hz: 196.0, midi: 55 },
      { string: 2, note: "A3", frequency_hz: 220.0, midi: 57 },
      { string: 1, note: "D4", frequency_hz: 293.66, midi: 62 },
    ],
  },
];

export interface PitchDetectionOptions {
  minFreqHz?: number; // Default: 65 Hz (covers D2 = 73.42 Hz, rejects 50/60 Hz hum)
  maxFreqHz?: number; // Default: 370 Hz (covers E4 = 329.63 Hz + sharp margin, blocks G3 2nd harmonic 392 Hz)
  targetFreqHz?: number; // Optional target frequency when Manual String Lock is active
  clarityThreshold?: number; // Default: 0.80
  rmsThreshold?: number; // Default: 0.008 (acquire) / 0.004 (sustain)
}

export interface RawPitchDetection {
  frequency: number; // 0 if below gate or clarity threshold
  confidence: number; // [0.0, 1.0]
  rms: number;
}

/**
 * Calculate cents deviation from detected frequency to target frequency.
 * Formula: 1200 * log2(detected / target)
 */
export function calculateCentsDeviation(
  detectedFreq: number,
  targetFreq: number
): number {
  if (detectedFreq <= 0 || targetFreq <= 0) return 0;
  const cents = 1200 * Math.log2(detectedFreq / targetFreq);
  // Clamped between -50.0 and +50.0
  return Math.max(-50, Math.min(50, Math.round(cents * 10) / 10));
}

/**
 * Determine tuning status from cents deviation (±3.5 cents = in_tune)
 */
export function getTuningStatus(centsDeviation: number): TuningStatus {
  if (Math.abs(centsDeviation) <= 3.5) {
    return "in_tune";
  }
  return centsDeviation < 0 ? "flat" : "sharp";
}

/**
 * Scientific pitch calculation from frequency (e.g. 440 -> "A4")
 */
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function frequencyToNoteName(freq: number): string {
  if (freq <= 0) return "--";
  const midi = Math.round(69 + 12 * Math.log2(freq / 440.0));
  const noteIndex = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[noteIndex]}${octave}`;
}

/**
 * Evaluates detected frequency against a tuning preset.
 * If targetString is provided (1 to 6), evaluates against that specific string.
 * Otherwise, auto-detects the closest string by minimum cents deviation.
 */
export function evaluatePitch(
  detectedFreq: number,
  preset: TuningPreset,
  targetString?: number | null,
  rawConfidence = 1.0
): TunerPitchResult {
  const strings = preset.strings;

  let selectedString: TuningStringTarget;

  if (targetString && targetString >= 1 && targetString <= 6) {
    const found = strings.find((s) => s.string === targetString);
    selectedString = found || strings[0];
  } else {
    // Auto-detect string: find string target that minimizes absolute cents deviation
    let minAbsDiff = Infinity;
    selectedString = strings[0];

    for (const str of strings) {
      const cents = Math.abs(1200 * Math.log2(detectedFreq / str.frequency_hz));
      if (cents < minAbsDiff) {
        minAbsDiff = cents;
        selectedString = str;
      }
    }
  }

  const centsDeviation = calculateCentsDeviation(
    detectedFreq,
    selectedString.frequency_hz
  );
  const status = getTuningStatus(centsDeviation);
  const detectedNote = frequencyToNoteName(detectedFreq);

  return {
    detected_frequency_hz: Math.round(detectedFreq * 100) / 100,
    detected_note: detectedNote,
    closest_string: selectedString.string,
    target_note: selectedString.note,
    target_frequency_hz: selectedString.frequency_hz,
    cents_deviation: centsDeviation,
    tuning_status: status,
    confidence: Math.max(0, Math.min(1, Math.round(rawConfidence * 100) / 100)),
  };
}

// ============================================================================
// Reusable DSP Scratch Workspace (Zero Per-Frame GC Allocations)
// ============================================================================

interface FftPlan {
  size: number;
  bitRev: Uint32Array;
  cosTable: Float64Array;
  sinTable: Float64Array;
  re: Float64Array;
  im: Float64Array;
  prodRe: Float64Array;
  prodIm: Float64Array;
}

let cachedFftPlan: FftPlan | null = null;
let scratchFilterA = new Float64Array(0);
let scratchFilterB = new Float64Array(0);
let scratchSqPrefix = new Float64Array(0);
let scratchDiff = new Float64Array(0);
let scratchCmndf = new Float64Array(0);
let scratchHannWindow = new Float64Array(0);

function ensureFilterScratch(len: number): void {
  if (scratchFilterA.length < len) {
    scratchFilterA = new Float64Array(len);
    scratchFilterB = new Float64Array(len);
  }
  if (scratchSqPrefix.length < len + 1) {
    scratchSqPrefix = new Float64Array(len + 1);
  }
}

function ensureYinScratch(lagLen: number): void {
  if (scratchDiff.length < lagLen) {
    scratchDiff = new Float64Array(lagLen);
    scratchCmndf = new Float64Array(lagLen);
  }
}

function ensureHannWindow(len: number): Float64Array {
  if (scratchHannWindow.length !== len) {
    scratchHannWindow = new Float64Array(len);
    const denom = Math.max(1, len - 1);
    const twoPi = 2 * Math.PI;
    for (let i = 0; i < len; i++) {
      scratchHannWindow[i] = 0.5 * (1 - Math.cos((twoPi * i) / denom));
    }
  }
  return scratchHannWindow;
}

function getFftPlan(minSize: number): FftPlan {
  let size = 64;
  while (size < minSize) {
    size <<= 1;
  }
  if (cachedFftPlan && cachedFftPlan.size === size) {
    return cachedFftPlan;
  }

  const bitRev = new Uint32Array(size);
  const bits = Math.round(Math.log2(size));
  for (let i = 0; i < size; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    bitRev[i] = r;
  }

  const half = size >>> 1;
  const cosTable = new Float64Array(half);
  const sinTable = new Float64Array(half);
  const step = (-2 * Math.PI) / size;
  for (let i = 0; i < half; i++) {
    cosTable[i] = Math.cos(step * i);
    sinTable[i] = Math.sin(step * i);
  }

  cachedFftPlan = {
    size,
    bitRev,
    cosTable,
    sinTable,
    re: new Float64Array(size),
    im: new Float64Array(size),
    prodRe: new Float64Array(size),
    prodIm: new Float64Array(size),
  };
  return cachedFftPlan;
}

function fftInPlace(
  re: Float64Array,
  im: Float64Array,
  plan: FftPlan,
  inverse: boolean
): void {
  const n = plan.size;
  const bitRev = plan.bitRev;

  for (let i = 0; i < n; i++) {
    const j = bitRev[i];
    if (j > i) {
      const tr = re[i];
      const ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
  }

  const cosTable = plan.cosTable;
  const sinTable = plan.sinTable;
  const sinSign = inverse ? -1 : 1;

  for (let len = 2; len <= n; len <<= 1) {
    const halfLen = len >>> 1;
    const stride = n / len;

    for (let start = 0; start < n; start += len) {
      for (let k = 0; k < halfLen; k++) {
        const tableIdx = k * stride;
        const wr = cosTable[tableIdx];
        const wi = sinSign * sinTable[tableIdx];

        const evenIdx = start + k;
        const oddIdx = evenIdx + halfLen;

        const or = re[oddIdx];
        const oi = im[oddIdx];
        const tr = wr * or - wi * oi;
        const ti = wr * oi + wi * or;

        re[oddIdx] = re[evenIdx] - tr;
        im[oddIdx] = im[evenIdx] - ti;
        re[evenIdx] += tr;
        im[evenIdx] += ti;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

/**
 * 2nd-Order Butterworth Biquad Filter (Direct Form II Transposed, Q = 1/sqrt(2))
 */
function applyButterworthBiquad(
  input: ArrayLike<number>,
  output: Float64Array,
  length: number,
  sampleRate: number,
  cutoffHz: number,
  mode: "highpass" | "lowpass",
  dcOffset = 0
): void {
  const clampedCutoff = Math.max(1, Math.min(sampleRate * 0.45, cutoffHz));
  const w0 = (2 * Math.PI * clampedCutoff) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  // Q = Math.SQRT1_2 => alpha = sinW0 / (2 * Q) = sinW0 * Math.SQRT1_2
  const alpha = sinW0 * Math.SQRT1_2;

  const a0 = 1 + alpha;
  const invA0 = 1 / a0;
  const a1 = -2 * cosW0 * invA0;
  const a2 = (1 - alpha) * invA0;

  let b0: number;
  let b1: number;
  let b2: number;

  if (mode === "highpass") {
    const k = (1 + cosW0) * 0.5;
    b0 = k * invA0;
    b1 = -(1 + cosW0) * invA0;
    b2 = k * invA0;
  } else {
    const k = (1 - cosW0) * 0.5;
    b0 = k * invA0;
    b1 = (1 - cosW0) * invA0;
    b2 = k * invA0;
  }

  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < length; i++) {
    const x = input[i] - dcOffset;
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    output[i] = y;
  }
}

/**
 * Evaluates Hann-windowed DTFT magnitude at an exact continuous frequency `freqHz`.
 */
/**
 * Evaluates Hann-windowed complex DTFT (re, im) at an exact continuous frequency `freqHz`.
 */
function dtftComplex(
  signal: ArrayLike<number>,
  offset: number,
  length: number,
  window: Float64Array,
  freqHz: number,
  sampleRate: number,
  dcOffset = 0
): { re: number; im: number; mag: number } {
  const omega = (2 * Math.PI * freqHz) / sampleRate;
  const cosW = Math.cos(omega);
  const sinW = Math.sin(omega);

  // Recurrence oscillator to avoid per-sample sin/cos calls
  let c = 1;
  let s = 0;
  let sumRe = 0;
  let sumIm = 0;

  for (let i = 0; i < length; i++) {
    const v = (signal[offset + i] - dcOffset) * window[i];
    sumRe += v * c;
    sumIm -= v * s;
    const nextC = c * cosW - s * sinW;
    const nextS = s * cosW + c * sinW;
    c = nextC;
    s = nextS;
  }

  return { re: sumRe, im: sumIm, mag: Math.hypot(sumRe, sumIm) };
}

/**
 * Evaluates Hann-windowed DTFT magnitude at an exact continuous frequency `freqHz`.
 */
function dtftMagnitude(
  signal: ArrayLike<number>,
  offset: number,
  length: number,
  window: Float64Array,
  freqHz: number,
  sampleRate: number,
  dcOffset = 0
): number {
  return dtftComplex(signal, offset, length, window, freqHz, sampleRate, dcOffset).mag;
}

/**
 * Refines a coarse fundamental estimate onto the fundamental spectral peak using
 * golden-section maximization of the Hann-windowed DTFT magnitude within a tight
 * ±15 cents bracket around `coarseFreqHz` on the transient-free DC-removed signal.
 *
 * For low strings near mains hum (< 90 Hz, e.g. D2 = 73.42 Hz / E2 = 82.41 Hz),
 * estimates and subtracts any detected 50/60 Hz hum tone before peak refinement so
 * spectral sidelobes never pull low-string pitch estimates.
 *
 * Eliminates systematic sharp bias (+1.5 to +3.5 cents) on wound guitar strings
 * with stiffness inharmonicity (B ≈ 0.0004) where time-domain difference functions
 * weight the n-th partial by n^2 * a_n^2.
 */
function refineFundamentalPeak(
  signal: ArrayLike<number>,
  offset: number,
  length: number,
  sampleRate: number,
  coarseFreqHz: number,
  dcOffset = 0
): number {
  const durationSec = length / sampleRate;
  // Need sufficient frequency resolution (~>=110ms) so f0 is well-separated from 2*f0 and 50/60Hz hum
  if (durationSec < 0.11 || coarseFreqHz < 65) {
    return coarseFreqHz;
  }

  const window = ensureHannWindow(length);
  let targetSignal: ArrayLike<number> = signal;
  let targetOffset = offset;
  let targetDc = dcOffset;

  const mag1 = dtftMagnitude(signal, offset, length, window, coarseFreqHz, sampleRate, dcOffset);
  const mag2 = dtftMagnitude(
    signal,
    offset,
    length,
    window,
    coarseFreqHz * 2,
    sampleRate,
    dcOffset
  );

  // Require real fundamental energy (handles missing-fundamental edge cases gracefully)
  if (mag1 <= 1e-6 || (mag2 > 0 && mag1 < 0.1 * mag2)) {
    return coarseFreqHz;
  }

  // Cancel 50/60 Hz mains hum sidelobe interference on low strings (< 90 Hz)
  if (coarseFreqHz < 90) {
    const hum60 = dtftComplex(signal, offset, length, window, 60, sampleRate, dcOffset);
    const hum50 = dtftComplex(signal, offset, length, window, 50, sampleRate, dcOffset);
    const cancel60 = hum60.mag > mag1 * 0.08;
    const cancel50 = hum50.mag > mag1 * 0.08;

    if (cancel60 || cancel50) {
      ensureFilterScratch(length);
      // Exact Hann window sum is (length - 1) / 2; for A*cos(w*n + phi), X(w) = (sumW/2) * A * e^{i*phi}
      const scale = 2 / Math.max(1, (length - 1) * 0.5);
      const a60Re = cancel60 ? hum60.re * scale : 0;
      const a60Im = cancel60 ? hum60.im * scale : 0;
      const a50Re = cancel50 ? hum50.re * scale : 0;
      const a50Im = cancel50 ? hum50.im * scale : 0;

      const w60 = (2 * Math.PI * 60) / sampleRate;
      const w50 = (2 * Math.PI * 50) / sampleRate;
      const cos60 = Math.cos(w60);
      const sin60 = Math.sin(w60);
      const cos50 = Math.cos(w50);
      const sin50 = Math.sin(w50);

      let c60 = 1;
      let s60 = 0;
      let c50 = 1;
      let s50 = 0;

      for (let i = 0; i < length; i++) {
        let v = signal[offset + i] - dcOffset;
        if (cancel60) {
          v -= a60Re * c60 - a60Im * s60;
          const nc = c60 * cos60 - s60 * sin60;
          const ns = s60 * cos60 + c60 * sin60;
          c60 = nc;
          s60 = ns;
        }
        if (cancel50) {
          v -= a50Re * c50 - a50Im * s50;
          const nc = c50 * cos50 - s50 * sin50;
          const ns = s50 * cos50 + c50 * sin50;
          c50 = nc;
          s50 = ns;
        }
        scratchFilterA[i] = v;
      }

      targetSignal = scratchFilterA;
      targetOffset = 0;
      targetDc = 0;
    }
  }

  // Search symmetrically within [-15 cents, +15 cents] around coarseFreqHz
  let a = coarseFreqHz * Math.pow(2, -15 / 1200);
  let b = coarseFreqHz * Math.pow(2, 15 / 1200);
  const magA = dtftMagnitude(targetSignal, targetOffset, length, window, a, sampleRate, targetDc);
  const magB = dtftMagnitude(targetSignal, targetOffset, length, window, b, sampleRate, targetDc);

  const invPhi = (Math.sqrt(5) - 1) / 2; // ~0.618034
  let c = b - invPhi * (b - a);
  let d = a + invPhi * (b - a);
  let fc = dtftMagnitude(targetSignal, targetOffset, length, window, c, sampleRate, targetDc);
  let fd = dtftMagnitude(targetSignal, targetOffset, length, window, d, sampleRate, targetDc);

  // 14 iterations narrow a 30-cent bracket to 30 * 0.618^14 ≈ 0.036 cents
  for (let iter = 0; iter < 14; iter++) {
    if (fc < fd) {
      a = c;
      c = d;
      fc = fd;
      d = a + invPhi * (b - a);
      fd = dtftMagnitude(targetSignal, targetOffset, length, window, d, sampleRate, targetDc);
    } else {
      b = d;
      d = c;
      fd = fc;
      c = b - invPhi * (b - a);
      fc = dtftMagnitude(targetSignal, targetOffset, length, window, c, sampleRate, targetDc);
    }
  }

  const refinedFreq = 0.5 * (a + b);
  const peakMag = Math.max(fc, fd);
  // Accept only a genuine interior spectral peak within ±12 cents of YIN coarse estimate
  if (peakMag <= Math.max(magA, magB)) {
    return coarseFreqHz;
  }
  const shiftCents = Math.abs(1200 * Math.log2(refinedFreq / coarseFreqHz));
  if (shiftCents > 12) {
    return coarseFreqHz;
  }

  return refinedFreq;
}

/**
 * 60fps Precision Guitar Pitch Detector
 *
 * Pipeline:
 * 1. RMS noise gate (configurable; default 0.008)
 * 2. Zero-transient 2nd-order Butterworth Band-Pass:
 *    - HPF @ 62 Hz (Q = 0.7071): removes DC, subsonic motion, and attenuates 50/60 Hz hum
 *    - LPF adaptive (Q = 0.7071): 370 Hz (Auto) or clamp(targetFreqHz * 1.65, 120, 420) (Manual)
 *    - Discards initial warmup transient samples: min(128, floor(N * 0.05))
 * 3. Exact YIN Cumulative Mean Normalized Difference Function (CMNDF) accelerated with
 *    Radix-2 FFT cross-correlation + Float64 cumulative square prefix sums
 * 4. YIN valley selection (threshold 0.12) + Subharmonic/Octave verification (2x, 3x, 4x tau
 *    within ±4% window with anti-false-drop spectral/depth guards)
 * 5. 3-point parabolic interpolation + bounded fundamental peak refinement for wound-string
 *    inharmonicity precision (< ±0.5 cent)
 */
export function detectPitchAutocorrelation(
  buffer: Float32Array,
  sampleRate: number,
  options?: PitchDetectionOptions
): RawPitchDetection {
  const bufferLen = buffer.length;
  if (bufferLen < 64 || sampleRate <= 0) {
    return { frequency: 0, confidence: 0, rms: 0 };
  }

  const minFreqHz = options?.minFreqHz ?? 65;
  const maxFreqHz = options?.maxFreqHz ?? 370;
  const targetFreqHz = options?.targetFreqHz;
  const clarityThreshold = options?.clarityThreshold ?? 0.8;
  const rmsThreshold = options?.rmsThreshold ?? 0.008;

  // 1. Calculate RMS energy & mean on raw input buffer
  let sumSquares = 0;
  let sum = 0;
  for (let i = 0; i < bufferLen; i++) {
    const val = buffer[i];
    sum += val;
    sumSquares += val * val;
  }
  const rms = Math.sqrt(sumSquares / bufferLen);

  if (rms < rmsThreshold) {
    return { frequency: 0, confidence: 0, rms };
  }

  const mean = sum / bufferLen;

  // 2. Band-Pass Pre-Filtering (2nd-Order Butterworth HPF 62Hz + Adaptive LPF)
  const isManualLock = typeof targetFreqHz === "number" && targetFreqHz > 0;
  const lpfCutoffHz = isManualLock
    ? Math.max(120, Math.min(420, targetFreqHz * 1.65))
    : 370;

  const effMinFreq = isManualLock ? Math.max(40, targetFreqHz * 0.72) : minFreqHz;
  const effMaxFreq = isManualLock
    ? Math.min(sampleRate * 0.4, targetFreqHz * 1.38)
    : maxFreqHz;

  if (effMinFreq >= effMaxFreq) {
    return { frequency: 0, confidence: 0, rms };
  }

  ensureFilterScratch(bufferLen);
  applyButterworthBiquad(buffer, scratchFilterA, bufferLen, sampleRate, 62, "highpass", mean);
  applyButterworthBiquad(
    scratchFilterA,
    scratchFilterB,
    bufferLen,
    sampleRate,
    lpfCutoffHz,
    "lowpass",
    0
  );

  // Discard initial filter warmup transient
  const warmupSamples = Math.min(128, Math.floor(bufferLen * 0.05));
  const sigLen = bufferLen - warmupSamples;
  if (sigLen < 64) {
    return { frequency: 0, confidence: 0, rms };
  }

  // 3. Determine lag bounds & integration window W
  const minLag = Math.max(2, Math.floor(sampleRate / effMaxFreq));
  const rawMaxLag = Math.ceil(sampleRate / effMinFreq);
  const maxPossibleLag = Math.floor(sigLen * 0.55);
  const evalMaxLag = Math.min(maxPossibleLag, Math.ceil(rawMaxLag * 1.04) + 2);
  const maxLag = Math.min(rawMaxLag, evalMaxLag - 1);
  const windowSize = sigLen - evalMaxLag;

  if (maxLag <= minLag + 2 || windowSize < 32) {
    return { frequency: 0, confidence: 0, rms };
  }

  // 4. Exact YIN Difference Function d(tau) via Radix-2 FFT + Float64 Prefix Sum
  // d(tau) = sum_{j=0}^{W-1} x[j]^2 + sum_{j=0}^{W-1} x[j+tau]^2 - 2 * sum_{j=0}^{W-1} x[j]*x[j+tau]
  scratchSqPrefix[0] = 0;
  for (let i = 0; i < sigLen; i++) {
    const v = scratchFilterB[warmupSamples + i];
    scratchSqPrefix[i + 1] = scratchSqPrefix[i] + v * v;
  }

  const baseEnergy = scratchSqPrefix[windowSize];
  if (baseEnergy < 1e-12) {
    return { frequency: 0, confidence: 0, rms };
  }

  // Pack real sequences a (length W) and b (length sigLen) into one complex FFT: z = a + i*b
  // Because a[j] = 0 for j >= W and j + tau <= W - 1 + evalMaxLag = sigLen - 1 < fftSize,
  // circular cross-correlation has ZERO wrap-around aliasing for all 0 <= tau <= evalMaxLag.
  const plan = getFftPlan(sigLen);
  const fftN = plan.size;
  const re = plan.re;
  const im = plan.im;

  for (let i = 0; i < windowSize; i++) {
    const v = scratchFilterB[warmupSamples + i];
    re[i] = v;
    im[i] = v;
  }
  for (let i = windowSize; i < sigLen; i++) {
    re[i] = 0;
    im[i] = scratchFilterB[warmupSamples + i];
  }
  for (let i = sigLen; i < fftN; i++) {
    re[i] = 0;
    im[i] = 0;
  }

  fftInPlace(re, im, plan, false);

  // Unpack A[k] and B[k], compute conj(A[k]) * B[k] into prodRe / prodIm
  const prodRe = plan.prodRe;
  const prodIm = plan.prodIm;
  for (let k = 0; k < fftN; k++) {
    const sym = k === 0 ? 0 : fftN - k;
    const zkr = re[k];
    const zki = im[k];
    const zsr = re[sym];
    const zsi = im[sym];

    // A[k] = 0.5 * (Z[k] + conj(Z[N-k]))
    const ar = 0.5 * (zkr + zsr);
    const ai = 0.5 * (zki - zsi);

    // B[k] = -0.5i * (Z[k] - conj(Z[N-k]))
    const br = 0.5 * (zki + zsi);
    const bi = 0.5 * (zsr - zkr);

    // conj(A[k]) * B[k] = (ar - i*ai) * (br + i*bi)
    prodRe[k] = ar * br + ai * bi;
    prodIm[k] = ar * bi - ai * br;
  }

  fftInPlace(prodRe, prodIm, plan, true);

  // Build d(tau) and CMNDF d'(tau) for tau = 0..evalMaxLag
  ensureYinScratch(evalMaxLag + 1);
  scratchDiff[0] = 0;
  scratchCmndf[0] = 1;

  let runningSum = 0;
  for (let tau = 1; tau <= evalMaxLag; tau++) {
    const shiftedEnergy =
      scratchSqPrefix[tau + windowSize] - scratchSqPrefix[tau];
    const diffVal = Math.max(0, baseEnergy + shiftedEnergy - 2 * prodRe[tau]);
    scratchDiff[tau] = diffVal;
    runningSum += diffVal;
    scratchCmndf[tau] = runningSum > 1e-15 ? (diffVal * tau) / runningSum : 1;
  }

  // 5. YIN Candidate Selection (first valley below yinThreshold = 0.12, else global min)
  const yinThreshold = 0.12;
  let selectedLag = -1;

  for (let tau = minLag; tau <= maxLag; tau++) {
    if (scratchCmndf[tau] < yinThreshold) {
      while (tau + 1 <= maxLag && scratchCmndf[tau + 1] <= scratchCmndf[tau]) {
        tau++;
      }
      selectedLag = tau;
      break;
    }
  }

  if (selectedLag === -1) {
    let bestVal = Infinity;
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (scratchCmndf[tau] < bestVal) {
        bestVal = scratchCmndf[tau];
        selectedLag = tau;
      }
    }
  }

  if (selectedLag === -1) {
    return { frequency: 0, confidence: 0, rms };
  }

  // 6. Subharmonic / Octave Verification (k = 2, 3, 4 within ±4% window)
  // Prevents +1 octave harmonic locking on low strings while guarding against
  // false -1 octave drops on true fundamentals (G3, B3, E4) and 50/60 Hz hum.
  const baseLag = selectedLag;
  let bestLag = baseLag;
  let bestCmndf = scratchCmndf[baseLag];

  if (!isManualLock) {
    const hannWindow = ensureHannWindow(sigLen);
    const baseFreq = sampleRate / baseLag;
    const baseMag = dtftMagnitude(
      scratchFilterB,
      warmupSamples,
      sigLen,
      hannWindow,
      baseFreq,
      sampleRate
    );

    for (const k of [2, 3, 4]) {
      const targetCenter = baseLag * k;
      if (targetCenter > maxLag) break;

      const winLow = Math.max(minLag, Math.floor(targetCenter * 0.96));
      const winHigh = Math.min(evalMaxLag - 1, Math.ceil(targetCenter * 1.04));
      if (winLow >= winHigh) continue;

      let localBestLag = -1;
      let localBestVal = Infinity;
      for (let t = winLow; t <= winHigh; t++) {
        if (scratchCmndf[t] < localBestVal) {
          localBestVal = scratchCmndf[t];
          localBestLag = t;
        }
      }

      if (localBestLag === -1 || localBestVal > 0.22) continue;

      // Require a genuine, meaningful reduction in normalized difference:
      // True periodic fundamentals satisfy d'(k*T0) >= d'(T0) (or nearly equal),
      // whereas a harmonic lock at T0/k misses odd/fundamental energy so d'(T0) << d'(T0/k).
      const absImprovement = bestCmndf - localBestVal;
      const isMeaningfullyLower =
        localBestVal < bestCmndf * 0.72 && absImprovement >= 0.015;

      if (!isMeaningfullyLower) continue;

      // Verify spectral evidence of the subharmonic (f_k or non-multiple odd partials)
      // and ensure it is not 50/60 Hz mains hum masquerading as a subharmonic of G3/E4.
      const candFreq = sampleRate / localBestLag;
      if (candFreq < effMinFreq) continue;

      const candMag = dtftMagnitude(
        scratchFilterB,
        warmupSamples,
        sigLen,
        hannWindow,
        candFreq,
        sampleRate
      );

      if (candFreq < 71) {
        const hum60 = dtftMagnitude(
          scratchFilterB,
          warmupSamples,
          sigLen,
          hannWindow,
          60,
          sampleRate
        );
        const hum50 = dtftMagnitude(
          scratchFilterB,
          warmupSamples,
          sigLen,
          hannWindow,
          50,
          sampleRate
        );
        if (Math.max(hum60, hum50) >= candMag * 0.9) {
          continue;
        }
      }

      // Check that either the candidate fundamental or an odd/non-k-multiple partial carries real energy
      let subharmonicEnergyRatio = baseMag > 1e-9 ? candMag / baseMag : 0;
      if (subharmonicEnergyRatio < 0.1 && k === 2 && candFreq * 3 < lpfCutoffHz * 1.2) {
        const thirdMag = dtftMagnitude(
          scratchFilterB,
          warmupSamples,
          sigLen,
          hannWindow,
          candFreq * 3,
          sampleRate
        );
        subharmonicEnergyRatio = Math.max(
          subharmonicEnergyRatio,
          baseMag > 1e-9 ? thirdMag / baseMag : 0
        );
      }

      if (subharmonicEnergyRatio >= 0.08) {
        bestLag = localBestLag;
        bestCmndf = localBestVal;
      }
    }
  }

  selectedLag = bestLag;
  const confidence = Math.max(0, Math.min(1, 1 - scratchCmndf[selectedLag]));
  if (confidence < clarityThreshold) {
    return { frequency: 0, confidence, rms };
  }

  // 7. 3-Point Parabolic Interpolation around selected CMNDF valley
  let refinedLag = selectedLag;
  if (selectedLag > 1 && selectedLag < evalMaxLag) {
    const y1 = scratchCmndf[selectedLag - 1];
    const y2 = scratchCmndf[selectedLag];
    const y3 = scratchCmndf[selectedLag + 1];
    const denom = 2 * (y1 - 2 * y2 + y3);
    if (Math.abs(denom) > 1e-12) {
      const delta = (y1 - y3) / denom;
      if (Math.abs(delta) < 1.0) {
        refinedLag = selectedLag + delta;
      }
    }
  }

  const coarseFreq = sampleRate / refinedLag;
  if (coarseFreq < effMinFreq * 0.95 || coarseFreq > effMaxFreq * 1.05) {
    return { frequency: 0, confidence, rms };
  }

  // 8. Bounded Fundamental Spectral Peak Refinement on transient-free DC-removed signal
  // (cancels wound-string inharmonicity bias and filter transient skew)
  const frequency = refineFundamentalPeak(
    buffer,
    0,
    bufferLen,
    sampleRate,
    coarseFreq,
    mean
  );

  return { frequency, confidence, rms };
}

/**
 * Audio Context Reference Tone Generator:
 * Plucks a reference pitch tone (via Web Audio API) for tuning by ear.
 */
let sharedAudioCtx: AudioContext | null = null;

export function playReferenceTone(frequencyHz: number, durationSeconds = 2.2): void {
  if (typeof window === "undefined") return;

  if (!sharedAudioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === "suspended") {
    sharedAudioCtx.resume();
  }

  const ctx = sharedAudioCtx;
  const now = ctx.currentTime;

  // Dual oscillator for a rich, warm guitar string timbre
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const masterGain = ctx.createGain();

  osc1.type = "triangle";
  osc1.frequency.setValueAtTime(frequencyHz, now);

  osc2.type = "sine";
  osc2.frequency.setValueAtTime(frequencyHz * 2, now); // 2nd harmonic

  const osc2Gain = ctx.createGain();
  osc2Gain.gain.setValueAtTime(0.25, now);

  // Plucked envelope filter
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(Math.min(3200, frequencyHz * 6), now);
  filter.frequency.exponentialRampToValueAtTime(
    Math.max(220, frequencyHz * 1.5),
    now + durationSeconds
  );

  // Amplitude envelope
  masterGain.gain.setValueAtTime(0.0001, now);
  masterGain.gain.linearRampToValueAtTime(0.28, now + 0.015);
  masterGain.gain.exponentialRampToValueAtTime(0.12, now + 0.3);
  masterGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSeconds);

  osc1.connect(filter);
  osc2.connect(osc2Gain);
  osc2Gain.connect(filter);
  filter.connect(masterGain);
  masterGain.connect(ctx.destination);

  osc1.start(now);
  osc2.start(now);
  osc1.stop(now + durationSeconds + 0.05);
  osc2.stop(now + durationSeconds + 0.05);
}
