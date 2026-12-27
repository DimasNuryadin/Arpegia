import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  TUNING_CATALOG,
  buildTuningPreset,
  evaluateChromaticPitch,
  findCatalogItem,
  formatTuningNotes,
  getPresetFrequencyBounds,
  midiToFrequency,
} from "../tuner-presets";
import {
  detectPitchAutocorrelation,
  evaluatePitch,
} from "../tuner-dsp";

function synthGuitarTone(freqHz: number, sampleRate: number, len: number): Float32Array {
  const buf = new Float32Array(len);
  const w = (2 * Math.PI * freqHz) / sampleRate;
  for (let i = 0; i < len; i++) {
    // Realistic harmonic stack including dominant 2nd/3rd harmonics
    buf[i] =
      0.35 * Math.sin(w * i) +
      0.45 * Math.sin(2 * w * i + 0.3) +
      0.2 * Math.sin(3 * w * i + 0.7);
  }
  return buf;
}

describe("Extended Guitar Tuning Catalog", () => {
  it("contains all user-requested tunings with exact 6->1 string layouts", () => {
    const expected: Record<string, string> = {
      standard: "E - A - D - G - B - E",
      drop_d: "D - A - D - G - B - E",
      half_step_down: "D# - G# - C# - F# - A# - D#",
      dadgad: "D - A - D - G - A - D",
      custom_c: "C - G - D - G - A - D",
      baritone: "B - E - A - D - F# - B",
    };

    for (const [id, layout] of Object.entries(expected)) {
      const item = findCatalogItem(id);
      assert.equal(item.id, id, `Missing tuning id: ${id}`);
      assert.equal(
        formatTuningNotes(item.midis, item.useSharps ?? true, " - "),
        layout,
        `Unexpected layout for ${id}`
      );
    }

    assert.ok(TUNING_CATALOG.length >= 20, "Expected comprehensive tuning catalog");
  });

  it("supports arbitrary down-tuning / transpose and A4 concert pitch scaling", () => {
    const standard = findCatalogItem("standard");

    const minusOneFull = buildTuningPreset(standard, {
      semitoneOffset: -2,
      referenceA4Hz: 440,
    });
    assert.deepEqual(
      minusOneFull.strings.map((s) => s.note),
      ["D2", "G2", "C3", "F3", "A3", "D4"]
    );

    const minusTwoFull = buildTuningPreset(standard, {
      semitoneOffset: -4,
      referenceA4Hz: 440,
      preferSharps: false,
    });
    assert.deepEqual(
      minusTwoFull.strings.map((s) => s.note),
      ["C2", "F2", "Bb2", "Eb3", "G3", "C4"]
    );

    const minusThreeFull = buildTuningPreset(standard, {
      semitoneOffset: -6,
      referenceA4Hz: 440,
      preferSharps: false,
    });
    assert.deepEqual(
      minusThreeFull.strings.map((s) => s.note),
      ["Bb1", "Eb2", "Ab2", "Db3", "F3", "Bb3"]
    );

    const a432 = buildTuningPreset(standard, {
      semitoneOffset: 0,
      referenceA4Hz: 432,
    });
    assert.equal(a432.strings[5].frequency_hz, midiToFrequency(64, 432));
    assert.ok(Math.abs(a432.strings[1].frequency_hz - 108.0) < 0.05);
  });

  it("evaluates chromatic pitches accurately", () => {
    const cSharp = evaluateChromaticPitch(277.18, 440, true);
    assert.equal(cSharp.note, "C#4");
    assert.equal(cSharp.status, "in_tune");

    const flatA = evaluateChromaticPitch(436, 440, true);
    assert.equal(flatA.note, "A4");
    assert.equal(flatA.status, "flat");
    assert.ok(flatA.cents < -3.5);
  });
});

describe("Low-tuning DSP compatibility (Baritone B1 & Drop A1)", () => {
  it("preserves exact 65 Hz hum-rejection floor for standard/drop-D tunings", () => {
    const std = buildTuningPreset(findCatalogItem("standard"));
    const dropD = buildTuningPreset(findCatalogItem("drop_d"));
    assert.equal(getPresetFrequencyBounds(std).minFreqHz, 65);
    assert.equal(getPresetFrequencyBounds(dropD).minFreqHz, 65);
  });

  it("accurately detects Baritone B1 (61.74 Hz) and Drop A1 (55.00 Hz)", () => {
    const sampleRate = 48000;
    const len = 8192;

    const baritone = buildTuningPreset(findCatalogItem("baritone"));
    const baritoneBounds = getPresetFrequencyBounds(baritone);
    assert.ok(baritoneBounds.minFreqHz < 61);

    const b1Buf = synthGuitarTone(61.74, sampleRate, len);
    const b1Raw = detectPitchAutocorrelation(b1Buf, sampleRate, {
      minFreqHz: baritoneBounds.minFreqHz,
      maxFreqHz: baritoneBounds.maxFreqHz,
      clarityThreshold: 0.75,
    });
    assert.ok(b1Raw.frequency > 0, "Expected Baritone B1 to be detected");
    const b1Eval = evaluatePitch(b1Raw.frequency, baritone, null, b1Raw.confidence);
    assert.equal(b1Eval.closest_string, 6);
    assert.equal(b1Eval.tuning_status, "in_tune");

    const dropA = buildTuningPreset(findCatalogItem("drop_a"));
    const dropABounds = getPresetFrequencyBounds(dropA);
    const a1Buf = synthGuitarTone(55.0, sampleRate, len);
    const a1Raw = detectPitchAutocorrelation(a1Buf, sampleRate, {
      minFreqHz: dropABounds.minFreqHz,
      maxFreqHz: dropABounds.maxFreqHz,
      clarityThreshold: 0.75,
    });
    assert.ok(a1Raw.frequency > 0, "Expected Drop A1 to be detected");
    const a1Eval = evaluatePitch(a1Raw.frequency, dropA, null, a1Raw.confidence);
    assert.equal(a1Eval.closest_string, 6);
    assert.equal(a1Eval.tuning_status, "in_tune");
  });
});
