import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildScaleFretboard,
  buildScalePlaybackSequence,
  computeScaleBoxes,
  findScale,
  getDiatonicChords,
  getScaleNotes,
  parseSongKeyToScale,
} from "../music-theory";

const STANDARD_MIDIS = [40, 45, 50, 55, 59, 64]; // E2 A2 D3 G3 B3 E4

describe("Music Theory Engine — Scale Notes & Formulas", () => {
  it("computes exact notes for core guitar scales", () => {
    const aMinPent = getScaleNotes(9, findScale("minor_pentatonic"));
    assert.deepEqual(
      aMinPent.map((n) => n.noteName),
      ["A", "C", "D", "E", "G"]
    );

    const gMajPent = getScaleNotes(7, findScale("major_pentatonic"));
    assert.deepEqual(
      gMajPent.map((n) => n.noteName),
      ["G", "A", "B", "D", "E"]
    );

    const aBlues = getScaleNotes(9, findScale("blues_minor"));
    assert.deepEqual(
      aBlues.map((n) => n.noteName),
      ["A", "C", "D", "D#", "E", "G"]
    );
    assert.equal(aBlues[3].isBlueNote, true);

    const dDorian = getScaleNotes(2, findScale("dorian"));
    assert.deepEqual(
      dDorian.map((n) => n.noteName),
      ["D", "E", "F", "G", "A", "B", "C"]
    );

    const aHarmMin = getScaleNotes(9, findScale("harmonic_minor"));
    assert.deepEqual(
      aHarmMin.map((n) => n.noteName),
      ["A", "B", "C", "D", "E", "F", "G#"]
    );
  });

  it("aligns A Minor Pentatonic Box 1 to classic frets 5-8 on standard tuning", () => {
    const boxes = computeScaleBoxes(9, findScale("minor_pentatonic"), 40, 17);
    assert.equal(boxes.length, 5);
    assert.equal(boxes[0].startFret, 5);
    assert.equal(boxes[0].endFret, 8);
  });

  it("maps fretboard cells accurately with active box boundaries", () => {
    const scale = findScale("minor_pentatonic");
    const boxes = computeScaleBoxes(9, scale, 40, 17);
    const rows = buildScaleFretboard({
      rootPc: 9,
      scale,
      tuningMidis: STANDARD_MIDIS,
      maxFret: 15,
      activeBox: boxes[0],
    });
    assert.equal(rows.length, 6);
    // Low E string (row index 5), fret 5 is A2 (Root, in Box 1)
    const lowEFret5 = rows[5][5];
    assert.equal(lowEFret5.string, 6);
    assert.equal(lowEFret5.noteName, "A");
    assert.equal(lowEFret5.isRoot, true);
    assert.equal(lowEFret5.inActiveBox, true);
    // Low E string, fret 8 is C3 (b3, in Box 1)
    const lowEFret8 = rows[5][8];
    assert.equal(lowEFret8.noteName, "C");
    assert.equal(lowEFret8.interval, "b3");
    assert.equal(lowEFret8.inActiveBox, true);
  });

  it("builds accurate diatonic chords and ascending/descending sequences", () => {
    const cMajChords = getDiatonicChords(0, findScale("major"));
    assert.deepEqual(
      cMajChords.map((c) => c.chord),
      ["C", "Dm", "Em", "F", "G", "Am", "Bdim"]
    );

    const aMinChords = getDiatonicChords(9, findScale("natural_minor"));
    assert.deepEqual(
      aMinChords.map((c) => c.chord),
      ["Am", "Bdim", "C", "Dm", "Em", "F", "G"]
    );

    const scale = findScale("minor_pentatonic");
    const rows = buildScaleFretboard({
      rootPc: 9,
      scale,
      tuningMidis: STANDARD_MIDIS,
      maxFret: 15,
      activeBox: null,
    });
    const up = buildScalePlaybackSequence({
      fretboardRows: rows,
      activeBox: null,
      direction: "up",
    });
    assert.equal(up.length, 6); // A, C, D, E, G, A (1 full octave)
    assert.equal(up[0].noteName, "A");
    assert.equal(up[up.length - 1].noteName, "A");
    for (let i = 1; i < up.length; i++) {
      assert.ok(up[i].midi > up[i - 1].midi);
    }

    const upDown = buildScalePlaybackSequence({
      fretboardRows: rows,
      activeBox: null,
      direction: "up_down",
    });
    assert.equal(upDown.length, 11);
  });

  it("parses analyzed song keys cleanly and rejects unknown keys", () => {
    assert.deepEqual(parseSongKeyToScale("A Major"), {
      rootPc: 9,
      scaleId: "major_pentatonic",
    });
    assert.deepEqual(parseSongKeyToScale("F# Minor"), {
      rootPc: 6,
      scaleId: "minor_pentatonic",
    });
    assert.deepEqual(parseSongKeyToScale("Eb Major"), {
      rootPc: 3,
      scaleId: "major_pentatonic",
    });
    assert.equal(parseSongKeyToScale("Unknown"), null);
    assert.equal(parseSongKeyToScale(""), null);
  });
});
