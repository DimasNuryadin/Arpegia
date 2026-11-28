import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CANONICAL_TUNING_PRESETS,
  calculateCentsDeviation,
  detectPitchAutocorrelation,
  evaluatePitch,
  frequencyToNoteName,
  getTuningStatus,
} from "../tuner-dsp";
import {
  DEFAULT_HIGH_SR_FFT_SIZE,
  DEFAULT_LOW_SR_FFT_SIZE,
  LiveMicManager,
  getAdaptiveFftSize,
} from "../live-mic";
import {
  calculateRms,
  extractChromaFromFft,
  matchChromaToChord,
} from "../chord-dsp";

// ============================================================================
// Deterministic Signal Synthesis Helpers
// ============================================================================

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function centsBetween(detectedHz: number, expectedHz: number): number {
  if (detectedHz <= 0 || expectedHz <= 0) return Infinity;
  return 1200 * Math.log2(detectedHz / expectedHz);
}

interface GuitarSignalOptions {
  f0: number;
  sampleRate: number;
  length: number;
  amplitudes?: number[];
  phases?: number[];
  inharmonicityB?: number;
  hum50Amp?: number;
  hum60Amp?: number;
  dcOffset?: number;
  noiseAmp?: number;
  scale?: number;
  seed?: number;
}

function synthesizeGuitarSignal(opts: GuitarSignalOptions): Float32Array {
  const {
    f0,
    sampleRate,
    length,
    amplitudes = [1.0],
    phases = [0.3, 1.7, 2.9, 0.8, 4.1, 2.2],
    inharmonicityB = 0,
    hum50Amp = 0,
    hum60Amp = 0,
    dcOffset = 0,
    noiseAmp = 0,
    scale = 0.25,
    seed = 12345,
  } = opts;

  const buffer = new Float32Array(length);
  const rng = mulberry32(seed);
  const twoPi = 2 * Math.PI;

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    let v = 0;
    for (let h = 0; h < amplitudes.length; h++) {
      const amp = amplitudes[h];
      if (amp === 0) continue;
      const n = h + 1;
      const fn = n * f0 * Math.sqrt(1 + inharmonicityB * n * n);
      const phi = phases[h % phases.length];
      v += amp * Math.sin(twoPi * fn * t + phi);
    }
    v *= scale;
    if (hum50Amp > 0) v += hum50Amp * Math.sin(twoPi * 50 * t + 0.6);
    if (hum60Amp > 0) v += hum60Amp * Math.sin(twoPi * 60 * t + 1.1);
    if (dcOffset !== 0) v += dcOffset;
    if (noiseAmp > 0) v += noiseAmp * (rng() * 2 - 1);
    buffer[i] = v;
  }

  return buffer;
}

function synthesizeChordFftDb(
  noteFreqs: number[],
  sampleRate: number,
  fftSize: number
): Float32Array {
  const binCount = fftSize / 2;
  const binStep = sampleRate / fftSize;
  const freqDb = new Float32Array(binCount).fill(-100);

  for (const baseFreq of noteFreqs) {
    // Fundamental + 2nd & 3rd harmonics
    const partials: Array<[number, number]> = [
      [baseFreq, -6],
      [baseFreq * 2, -12],
      [baseFreq * 3, -18],
    ];
    for (const [f, peakDb] of partials) {
      const centerBin = Math.round(f / binStep);
      for (let d = -1; d <= 1; d++) {
        const b = centerBin + d;
        if (b >= 1 && b < binCount) {
          const val = d === 0 ? peakDb : peakDb - 9;
          if (val > freqDb[b]) freqDb[b] = val;
        }
      }
    }
  }
  return freqDb;
}

const SAMPLE_RATES = [44100, 48000, 96000] as const;
const DETUNINGS = [-45, -10, 0, 10, 45] as const;
const WEAK_FUND_HARMONICS = [0.15, 1.0, 0.7, 0.5];
const SIX_PARTIAL_WOUND = [0.15, 1.0, 0.7, 0.5, 0.3, 0.2];

// ============================================================================
// 1. Contract & Adaptive Buffer Compliance
// ============================================================================

describe("Contract & LiveMicManager adaptive buffer compliance", () => {
  it("exposes all 5 canonical presets matching FastAPI /api/v1/tuner/presets schema", () => {
    const ids = CANONICAL_TUNING_PRESETS.map((p) => p.id);
    assert.deepEqual(ids, [
      "standard",
      "drop_d",
      "half_step_down",
      "open_g",
      "dadgad",
    ]);

    for (const preset of CANONICAL_TUNING_PRESETS) {
      assert.equal(preset.reference_a4_hz, 440.0);
      assert.equal(preset.strings.length, 6);
      assert.deepEqual(
        preset.strings.map((s) => s.string),
        [6, 5, 4, 3, 2, 1]
      );
      for (const s of preset.strings) {
        const exact = Math.round(440 * Math.pow(2, (s.midi - 69) / 12) * 100) / 100;
        assert.equal(
          s.frequency_hz,
          exact,
          `Preset ${preset.id} string ${s.string} (${s.note}) frequency mismatch`
        );
      }
    }
  });

  it("selects adaptive FFT size 8192 for <=48kHz and 16384 for >48kHz", () => {
    assert.equal(DEFAULT_LOW_SR_FFT_SIZE, 8192);
    assert.equal(DEFAULT_HIGH_SR_FFT_SIZE, 16384);
    assert.equal(getAdaptiveFftSize(22050), 8192);
    assert.equal(getAdaptiveFftSize(44100), 8192);
    assert.equal(getAdaptiveFftSize(47999), 8192);
    assert.equal(getAdaptiveFftSize(48000), 8192);
    assert.equal(getAdaptiveFftSize(88200), 16384);
    assert.equal(getAdaptiveFftSize(96000), 16384);
    assert.equal(getAdaptiveFftSize(192000), 16384);

    const mgrDefault = new LiveMicManager();
    assert.equal(mgrDefault.getFftSize(), 8192);
    const mgrExplicit = new LiveMicManager(16384);
    assert.equal(mgrExplicit.getFftSize(), 16384);
    const mgrInvalid = new LiveMicManager(12345);
    assert.equal(mgrInvalid.getFftSize(), 8192);
  });

  it("enforces ±3.5c in_tune deadband and [-50, +50] cents clamping", () => {
    assert.equal(getTuningStatus(-3.6), "flat");
    assert.equal(getTuningStatus(-3.5), "in_tune");
    assert.equal(getTuningStatus(0), "in_tune");
    assert.equal(getTuningStatus(3.5), "in_tune");
    assert.equal(getTuningStatus(3.6), "sharp");
    assert.equal(calculateCentsDeviation(82.41 * 2, 82.41), 50);
    assert.equal(calculateCentsDeviation(82.41 * 0.5, 82.41), -50);
    assert.equal(frequencyToNoteName(440), "A4");
    assert.equal(frequencyToNoteName(82.41), "E2");
    assert.equal(frequencyToNoteName(0), "--");
  });
});

// ============================================================================
// 2. Multi-SampleRate Precision Matrix (44.1 kHz, 48 kHz, 96 kHz)
// ============================================================================

describe("Multi-SampleRate precision matrix across all presets & detunings", () => {
  it("detects all 6 Standard strings with weak fundamental + dominant harmonics within <1.0 cent and 0 octave/subharmonic errors", () => {
    const standard = CANONICAL_TUNING_PRESETS[0];
    let octaveUpErrors = 0;
    let subharmonicErrors = 0;

    for (const sr of SAMPLE_RATES) {
      const len = getAdaptiveFftSize(sr);
      for (const str of standard.strings) {
        for (const det of DETUNINGS) {
          const expectedHz = str.frequency_hz * Math.pow(2, det / 1200);
          const buf = synthesizeGuitarSignal({
            f0: expectedHz,
            sampleRate: sr,
            length: len,
            amplitudes: WEAK_FUND_HARMONICS,
          });
          const raw = detectPitchAutocorrelation(buf, sr);
          assert.ok(
            raw.frequency > 0,
            `Missed ${str.note} (${det}c) @ ${sr}Hz (conf=${raw.confidence})`
          );

          const errCents = centsBetween(raw.frequency, expectedHz);
          if (errCents > 600) octaveUpErrors++;
          if (errCents < -600) subharmonicErrors++;

          assert.ok(
            Math.abs(errCents) < 1.0,
            `${str.note} (${det}c) @ ${sr}Hz error ${errCents.toFixed(2)}c exceeded ±1.0c`
          );

          const evaluated = evaluatePitch(raw.frequency, standard);
          assert.equal(evaluated.closest_string, str.string);
          const expectedStatus =
            Math.abs(det) <= 3.5 ? "in_tune" : det < 0 ? "flat" : "sharp";
          assert.equal(evaluated.tuning_status, expectedStatus);
        }
      }
    }

    assert.equal(octaveUpErrors, 0);
    assert.equal(subharmonicErrors, 0);
  });

  it("detects low tuning presets (Drop D, DADGAD, Half-Step Down, Open G) within <1.0 cent", () => {
    const lowPresets = CANONICAL_TUNING_PRESETS.filter((p) => p.id !== "standard");

    for (const preset of lowPresets) {
      for (const sr of SAMPLE_RATES) {
        const len = getAdaptiveFftSize(sr);
        for (const str of preset.strings) {
          for (const det of DETUNINGS) {
            const expectedHz = str.frequency_hz * Math.pow(2, det / 1200);
            const buf = synthesizeGuitarSignal({
              f0: expectedHz,
              sampleRate: sr,
              length: len,
              amplitudes: WEAK_FUND_HARMONICS,
            });
            const raw = detectPitchAutocorrelation(buf, sr);
            assert.ok(
              raw.frequency > 0,
              `Missed ${preset.id} S${str.string}(${str.note}) ${det}c @ ${sr}Hz`
            );
            const errCents = centsBetween(raw.frequency, expectedHz);
            assert.ok(
              Math.abs(errCents) < 1.0,
              `${preset.id} S${str.string}(${str.note}) ${det}c @ ${sr}Hz err=${errCents.toFixed(2)}c`
            );
            const evaluated = evaluatePitch(raw.frequency, preset);
            const expectedStatus =
              Math.abs(det) <= 3.5 ? "in_tune" : det < 0 ? "flat" : "sharp";
            assert.equal(evaluated.tuning_status, expectedStatus);
          }
        }
      }
    }
  });
});

// ============================================================================
// 3. Wound-String Stiffness Inharmonicity (B = 0.0004 .. 0.0006)
// ============================================================================

describe("Wound-string stiffness inharmonicity immunity", () => {
  it("maintains <1.0 cent error and in_tune lock across B ∈ {0.0004, 0.0005, 0.0006} on low/mid strings", () => {
    const targets: Array<{ label: string; f0: number; presetId: string }> = [
      { label: "D2 (Drop D)", f0: 73.42, presetId: "drop_d" },
      { label: "Eb2 (Half-Step)", f0: 77.78, presetId: "half_step_down" },
      { label: "E2 (S6)", f0: 82.41, presetId: "standard" },
      { label: "A2 (S5)", f0: 110.0, presetId: "standard" },
      { label: "D3 (S4)", f0: 146.83, presetId: "standard" },
      { label: "G3 (S3)", f0: 196.0, presetId: "standard" },
    ];

    for (const sr of SAMPLE_RATES) {
      const len = getAdaptiveFftSize(sr);
      for (const B of [0.0004, 0.0005, 0.0006]) {
        for (const t of targets) {
          const buf = synthesizeGuitarSignal({
            f0: t.f0,
            sampleRate: sr,
            length: len,
            amplitudes: SIX_PARTIAL_WOUND,
            inharmonicityB: B,
          });
          const raw = detectPitchAutocorrelation(buf, sr);
          assert.ok(raw.frequency > 0, `Missed ${t.label} B=${B} @ ${sr}Hz`);
          const errCents = centsBetween(raw.frequency, t.f0);
          assert.ok(
            Math.abs(errCents) < 1.0,
            `${t.label} B=${B} @ ${sr}Hz err=${errCents.toFixed(2)}c`
          );

          const preset = CANONICAL_TUNING_PRESETS.find((p) => p.id === t.presetId)!;
          const evaluated = evaluatePitch(raw.frequency, preset);
          assert.equal(evaluated.tuning_status, "in_tune");
        }
      }
    }
  });
});

// ============================================================================
// 4. Mains Hum (50 Hz / 60 Hz) + DC Offset Superimposed on Guitar Signal
// ============================================================================

describe("Mains hum (50 Hz & 60 Hz) + DC offset immunity", () => {
  it("tracks low/mid strings (D2, Eb2, E2, A2, D3, G3) under 50/60 Hz hum + DC offset within <1.0 cent", () => {
    const lowTargets = [
      { note: "D2", f0: 73.42 },
      { note: "Eb2", f0: 77.78 },
      { note: "E2", f0: 82.41 },
      { note: "A2", f0: 110.0 },
      { note: "D3", f0: 146.83 },
      { note: "G3", f0: 196.0 },
    ];

    for (const sr of SAMPLE_RATES) {
      const len = getAdaptiveFftSize(sr);
      for (const t of lowTargets) {
        for (const hum of [
          { label: "50Hz+DC", hum50Amp: 0.08, hum60Amp: 0 },
          { label: "60Hz+DC", hum50Amp: 0, hum60Amp: 0.08 },
        ]) {
          const buf = synthesizeGuitarSignal({
            f0: t.f0,
            sampleRate: sr,
            length: len,
            amplitudes: WEAK_FUND_HARMONICS,
            hum50Amp: hum.hum50Amp,
            hum60Amp: hum.hum60Amp,
            dcOffset: 0.12,
          });
          const raw = detectPitchAutocorrelation(buf, sr);
          assert.ok(raw.frequency > 0, `Missed ${t.note} with ${hum.label} @ ${sr}Hz`);
          const errCents = centsBetween(raw.frequency, t.f0);
          assert.ok(
            Math.abs(errCents) < 1.0,
            `${t.note} with ${hum.label} @ ${sr}Hz err=${errCents.toFixed(2)}c`
          );
        }
      }
    }
  });

  it("DEFECT REPRO (#3): high string E4 with weak fundamental + 60 Hz hum must not collapse to ~65.9 Hz subharmonic", () => {
    for (const sr of SAMPLE_RATES) {
      const len = getAdaptiveFftSize(sr);
      const buf = synthesizeGuitarSignal({
        f0: 329.63,
        sampleRate: sr,
        length: len,
        amplitudes: WEAK_FUND_HARMONICS,
        hum60Amp: 0.08,
        dcOffset: 0.12,
      });
      const raw = detectPitchAutocorrelation(buf, sr);
      const errCents = centsBetween(raw.frequency, 329.63);
      assert.ok(
        raw.frequency > 0 && Math.abs(errCents) < 1.0,
        `E4 under 60Hz hum @ ${sr}Hz collapsed to ${raw.frequency.toFixed(2)}Hz (${errCents.toFixed(2)}c, conf=${raw.confidence.toFixed(3)})`
      );
    }
  });
});

// ============================================================================
// 5. Negative, Noise, Silence, Pure Hum & Malformed Inputs
// ============================================================================

describe("Negative / resilience / malformed input rejection", () => {
  it("rejects pure silence, sub-gate micro-signals, and seeded white noise", () => {
    for (const sr of SAMPLE_RATES) {
      const len = getAdaptiveFftSize(sr);

      const silence = new Float32Array(len);
      assert.equal(detectPitchAutocorrelation(silence, sr).frequency, 0);

      const micro = synthesizeGuitarSignal({
        f0: 82.41,
        sampleRate: sr,
        length: len,
        scale: 0.0014,
      });
      const microRes = detectPitchAutocorrelation(micro, sr);
      assert.ok(microRes.rms < 0.004);
      assert.equal(microRes.frequency, 0);

      for (const amp of [0.05, 0.25, 0.8]) {
        const rng = mulberry32(4200 + sr + Math.round(amp * 100));
        const noise = new Float32Array(len);
        for (let i = 0; i < len; i++) noise[i] = (rng() * 2 - 1) * amp;
        const noiseRes = detectPitchAutocorrelation(noise, sr);
        assert.equal(
          noiseRes.frequency,
          0,
          `White noise amp=${amp} @ ${sr}Hz falsely locked at ${noiseRes.frequency}Hz`
        );
      }
    }
  });

  it("rejects pure 50 Hz hum and combined 50+60 Hz+DC hum", () => {
    for (const sr of SAMPLE_RATES) {
      const len = getAdaptiveFftSize(sr);
      const hum50 = synthesizeGuitarSignal({
        f0: 50,
        sampleRate: sr,
        length: len,
        amplitudes: [0],
        hum50Amp: 0.25,
      });
      assert.equal(detectPitchAutocorrelation(hum50, sr).frequency, 0);

      const humBothDc = synthesizeGuitarSignal({
        f0: 50,
        sampleRate: sr,
        length: len,
        amplitudes: [0],
        hum50Amp: 0.2,
        hum60Amp: 0.2,
        dcOffset: 0.15,
      });
      assert.equal(detectPitchAutocorrelation(humBothDc, sr).frequency, 0);
    }
  });

  it("DEFECT REPRO (#1): rejects pure 60 Hz mains hum alone without false lock at maxLag boundary (~65 Hz)", () => {
    for (const sr of SAMPLE_RATES) {
      const len = getAdaptiveFftSize(sr);
      const hum60 = synthesizeGuitarSignal({
        f0: 60,
        sampleRate: sr,
        length: len,
        amplitudes: [0],
        hum60Amp: 0.2,
      });
      const res = detectPitchAutocorrelation(hum60, sr);
      assert.equal(
        res.frequency,
        0,
        `Pure 60Hz hum @ ${sr}Hz falsely locked at ${res.frequency.toFixed(2)}Hz (conf=${res.confidence.toFixed(3)})`
      );
    }
  });

  it("handles empty, short, constant-DC, and non-standard sampleRate inputs without crashing", () => {
    for (const len of [0, 1, 16, 32, 128, 512]) {
      const buf = new Float32Array(len).fill(0.25);
      const res = detectPitchAutocorrelation(buf, 48000);
      assert.equal(res.frequency, 0);
      assert.ok(Number.isFinite(res.confidence));
      assert.ok(Number.isFinite(res.rms));
    }

    assert.equal(
      detectPitchAutocorrelation(new Float32Array(8192).fill(0.5), 48000).frequency,
      0
    );

    for (const badSr of [0, -48000, NaN, Infinity]) {
      const res = detectPitchAutocorrelation(new Float32Array(8192).fill(0.5), badSr);
      assert.equal(res.frequency, 0);
      assert.ok(Number.isFinite(res.confidence));
    }

    for (const [sr, len] of [
      [8000, 2048],
      [22050, 4096],
      [47999, 8192],
      [88200, 16384],
      [192000, 16384],
    ] as const) {
      const buf = synthesizeGuitarSignal({ f0: 82.41, sampleRate: sr, length: len });
      const res = detectPitchAutocorrelation(buf, sr);
      assert.ok(res.frequency > 80 && res.frequency < 85, `Odd SR ${sr} failed: ${res.frequency}`);
    }
  });

  it("DEFECT REPRO (#4): sanitizes NaN / Infinity samples without propagating NaN/Infinity in rms or bogus frequency", () => {
    const withNaN = synthesizeGuitarSignal({ f0: 82.41, sampleRate: 48000, length: 8192 });
    withNaN[100] = Number.NaN;
    const resNaN = detectPitchAutocorrelation(withNaN, 48000);
    assert.equal(resNaN.frequency, 0);
    assert.ok(Number.isFinite(resNaN.rms), `Expected finite rms on NaN buffer, got ${resNaN.rms}`);

    const withInf = synthesizeGuitarSignal({ f0: 82.41, sampleRate: 48000, length: 8192 });
    withInf[100] = Number.POSITIVE_INFINITY;
    const resInf = detectPitchAutocorrelation(withInf, 48000);
    assert.equal(resInf.frequency, 0);
    assert.ok(Number.isFinite(resInf.rms), `Expected finite rms on Infinity buffer, got ${resInf.rms}`);
  });
});

// ============================================================================
// 6. Auto vs Manual String Lock Verification
// ============================================================================

describe("Manual String Lock vs Auto Mode behavior", () => {
  const standard = CANONICAL_TUNING_PRESETS[0];

  it("tracks locked strings 6..3 accurately across [-45c, +45c] with dominant harmonics + inharmonicity", () => {
    for (const str of standard.strings.slice(0, 4)) {
      for (const det of [-45, 0, 45]) {
        const expectedHz = str.frequency_hz * Math.pow(2, det / 1200);
        const buf = synthesizeGuitarSignal({
          f0: expectedHz,
          sampleRate: 48000,
          length: 8192,
          amplitudes: SIX_PARTIAL_WOUND,
          inharmonicityB: 0.0005,
        });
        const raw = detectPitchAutocorrelation(buf, 48000, {
          targetFreqHz: str.frequency_hz,
        });
        assert.ok(raw.frequency > 0);
        const err = centsBetween(raw.frequency, expectedHz);
        assert.ok(
          Math.abs(err) < 1.0,
          `Manual lock S${str.string}(${str.note}) ${det}c err=${err.toFixed(2)}c`
        );
      }
    }
  });

  it("DEFECT REPRO (#2a): Manual String Lock must reject pure 2*f0 harmonic instead of false in-tune lock", () => {
    for (const str of standard.strings.slice(0, 4)) {
      const pure2f0 = synthesizeGuitarSignal({
        f0: str.frequency_hz * 2,
        sampleRate: 48000,
        length: 8192,
        amplitudes: [1.0],
      });
      const raw = detectPitchAutocorrelation(pure2f0, 48000, {
        targetFreqHz: str.frequency_hz,
      });
      assert.equal(
        raw.frequency,
        0,
        `Locked on ${str.note} (${str.frequency_hz}Hz): pure 2*f0 falsely locked at ${raw.frequency.toFixed(2)}Hz (conf=${raw.confidence.toFixed(3)})`
      );
    }
  });

  it("DEFECT REPRO (#2b): Manual String Lock must reject neighboring strings (E2 vs A2/D3/B3, A2 vs E2/D3)", () => {
    const e2 = standard.strings[0];
    const a2 = standard.strings[1];
    const d3 = standard.strings[2];
    const b3 = standard.strings[4];

    const pairs = [
      { locked: e2, played: a2 },
      { locked: e2, played: d3 },
      { locked: e2, played: b3 },
      { locked: a2, played: e2 },
      { locked: a2, played: d3 },
    ];

    for (const { locked, played } of pairs) {
      const buf = synthesizeGuitarSignal({
        f0: played.frequency_hz,
        sampleRate: 48000,
        length: 8192,
        amplitudes: WEAK_FUND_HARMONICS,
      });
      const raw = detectPitchAutocorrelation(buf, 48000, {
        targetFreqHz: locked.frequency_hz,
      });
      assert.equal(
        raw.frequency,
        0,
        `Locked on ${locked.note} (${locked.frequency_hz}Hz): playing ${played.note} (${played.frequency_hz}Hz) falsely detected ${raw.frequency.toFixed(2)}Hz (conf=${raw.confidence.toFixed(3)})`
      );
    }
  });

  it("DEFECT REPRO (#2c): Manual String Lock on E2/D2 must still reject 50/60 Hz mains hum", () => {
    const d2 = CANONICAL_TUNING_PRESETS[1].strings[0];
    const e2 = standard.strings[0];

    for (const [target, humHz] of [
      [e2, 60],
      [d2, 50],
      [d2, 60],
    ] as const) {
      const buf = synthesizeGuitarSignal({
        f0: humHz,
        sampleRate: 48000,
        length: 8192,
        amplitudes: [1.0],
      });
      const raw = detectPitchAutocorrelation(buf, 48000, {
        targetFreqHz: target.frequency_hz,
      });
      assert.equal(
        raw.frequency,
        0,
        `Locked on ${target.note}: pure ${humHz}Hz hum falsely locked at ${raw.frequency.toFixed(2)}Hz (conf=${raw.confidence.toFixed(3)})`
      );
    }
  });
});

// ============================================================================
// 7. Cross-Feature Regression: LiveChordDetector (chord-dsp.ts) & LiveMicSimulator
// ============================================================================

describe("Cross-feature regression: chord-dsp.ts @ fftSize 8192/16384 & LiveMicSimulator", () => {
  it("detects chords accurately with fftSize=8192 (44.1/48 kHz) and fftSize=16384 (96 kHz)", () => {
    const cases: Array<{ name: string; freqs: number[] }> = [
      { name: "G", freqs: [196.0, 246.94, 293.66, 392.0] },
      { name: "Em", freqs: [164.81, 196.0, 246.94, 329.63] },
      { name: "C", freqs: [130.81, 164.81, 196.0, 261.63] },
      { name: "Am", freqs: [110.0, 164.81, 220.0, 261.63] },
      { name: "D", freqs: [146.83, 220.0, 293.66, 369.99] },
      { name: "Cmaj7", freqs: [130.81, 164.81, 196.0, 246.94] },
    ];

    for (const sr of SAMPLE_RATES) {
      const fftSize = getAdaptiveFftSize(sr);
      for (const c of cases) {
        const freqDb = synthesizeChordFftDb(c.freqs, sr, fftSize);
        const chroma = extractChromaFromFft(freqDb, sr, fftSize);
        const matched = matchChromaToChord(chroma, 0.12);
        assert.equal(
          matched.chord,
          c.name,
          `Chord ${c.name} @ ${sr}Hz (fftSize=${fftSize}) misclassified as ${matched.chord} (conf=${matched.confidence})`
        );
        assert.ok(matched.confidence >= 0.7);
        assert.ok(matched.voicing !== null);
      }

      // Silence rejection
      const silentDb = new Float32Array(fftSize / 2).fill(-100);
      const silentChroma = extractChromaFromFft(silentDb, sr, fftSize);
      const silentMatch = matchChromaToChord(silentChroma, 0.001);
      assert.equal(silentMatch.chord, "N");
      assert.equal(calculateRms(new Float32Array(fftSize)), 0);
    }
  });

  it("verifies LiveMicSimulator detuning offsets (-18c, 0c, +22c) match evaluatePitch across presets", () => {
    for (const preset of CANONICAL_TUNING_PRESETS) {
      const lowStr = preset.strings.find((s) => s.string === 6) ?? preset.strings[0];
      const flatHz = Math.round(lowStr.frequency_hz * Math.pow(2, -18 / 1200) * 100) / 100;
      const sharpHz = Math.round(lowStr.frequency_hz * Math.pow(2, 22 / 1200) * 100) / 100;

      const flatEval = evaluatePitch(flatHz, preset);
      const inTuneEval = evaluatePitch(lowStr.frequency_hz, preset);
      const sharpEval = evaluatePitch(sharpHz, preset);

      assert.equal(flatEval.tuning_status, "flat");
      assert.equal(flatEval.closest_string, 6);
      assert.equal(inTuneEval.tuning_status, "in_tune");
      assert.equal(inTuneEval.closest_string, 6);
      assert.equal(sharpEval.tuning_status, "sharp");
      assert.equal(sharpEval.closest_string, 6);
    }
  });
});
