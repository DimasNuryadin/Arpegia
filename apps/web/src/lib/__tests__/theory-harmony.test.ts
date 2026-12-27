import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CHORD_FORMULAS,
  CIRCLE_OF_FIFTHS,
  PROGRESSION_TEMPLATES,
  buildChordNotes,
  getCircleNeighbors,
  getKeyDiatonicTable,
  resolveProgressionChords,
} from "../theory-harmony";

describe("Theory Harmony Engine — Circle of Fifths", () => {
  it("contains 12 balanced keys with accurate neighbors and diatonic 7ths", () => {
    assert.equal(CIRCLE_OF_FIFTHS.length, 12);

    const gKey = CIRCLE_OF_FIFTHS[1];
    assert.equal(gKey.majorLabel, "G");
    assert.equal(gKey.minorLabel, "Em");

    const neighbors = getCircleNeighbors(1); // around G
    assert.equal(CIRCLE_OF_FIFTHS[neighbors.subdominantIdx].majorLabel, "C");
    assert.equal(CIRCLE_OF_FIFTHS[neighbors.dominantIdx].majorLabel, "D");

    const gTable = getKeyDiatonicTable(gKey, "major");
    assert.deepEqual(
      gTable.map((d) => d.triad),
      ["G", "Am", "Bm", "C", "D", "Em", "F#dim"]
    );
    assert.deepEqual(
      gTable.map((d) => d.seventh),
      ["Gmaj7", "Am7", "Bm7", "Cmaj7", "D7", "Em7", "F#m7b5"]
    );
  });
});

describe("Theory Harmony Engine — Chord Formulas & Progressions", () => {
  it("builds accurate chord note stacks for maj7, m7b5, and add9", () => {
    const maj7 = CHORD_FORMULAS.find((f) => f.id === "maj7")!;
    const cMaj7 = buildChordNotes(0, maj7, true);
    assert.equal(cMaj7.symbol, "Cmaj7");
    assert.deepEqual(
      cMaj7.notes.map((n) => n.noteName),
      ["C", "E", "G", "B"]
    );

    const m7b5 = CHORD_FORMULAS.find((f) => f.id === "m7b5")!;
    const bHalfDim = buildChordNotes(11, m7b5, true);
    assert.deepEqual(
      bHalfDim.notes.map((n) => n.noteName),
      ["B", "D", "F", "A"]
    );

    const add9 = CHORD_FORMULAS.find((f) => f.id === "add9")!;
    const gAdd9 = buildChordNotes(7, add9, true);
    assert.deepEqual(
      gAdd9.notes.map((n) => n.noteName),
      ["G", "B", "D", "A"]
    );
  });

  it("resolves progressions accurately in major and minor keys", () => {
    const popAxis = PROGRESSION_TEMPLATES.find((p) => p.id === "pop_axis")!;
    assert.deepEqual(
      resolveProgressionChords(popAxis, 0).map((s) => s.chord),
      ["C", "G", "Am", "F"]
    );

    const jazz = PROGRESSION_TEMPLATES.find((p) => p.id === "jazz_251")!;
    assert.deepEqual(
      resolveProgressionChords(jazz, 5, false).map((s) => s.chord),
      ["Gm7", "C7", "Fmaj7", "Fmaj7"]
    );

    const andalusian = PROGRESSION_TEMPLATES.find((p) => p.id === "minor_andalusian")!;
    assert.deepEqual(
      resolveProgressionChords(andalusian, 9).map((s) => s.chord),
      ["Am", "G", "F", "E7"]
    );
  });
});
