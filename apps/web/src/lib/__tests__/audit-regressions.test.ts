import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isChordToken,
  parseAndTransposeSong,
  resolveDynamicChordDiagram,
} from "../chord-transposer";

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const OPEN_STRINGS = [40, 45, 50, 55, 59, 64]; // E2 A2 D3 G3 B3 E4

const ALLOWED_INTERVALS: Record<string, number[]> = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  "7": [0, 4, 7, 10],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  dim: [0, 3, 6],
  m7b5: [0, 3, 6, 10],
  add9: [0, 4, 7, 2],
  aug: [0, 4, 8],
  dim7: [0, 3, 6, 9],
  "6": [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
};

describe("Audit Finding 4 — Chord voicing interval accuracy", () => {
  it("contains zero out-of-chord tones across all 12 sharp roots x 14 qualities", () => {
    const unexpected: string[] = [];
    const missingSixth: string[] = [];

    for (const [quality, allowed] of Object.entries(ALLOWED_INTERVALS)) {
      for (const [rootIdx, root] of SHARP_NAMES.entries()) {
        const symbol = `${root}${quality}`;
        const { frets } = resolveDynamicChordDiagram(symbol);
        const pitchClasses = frets.flatMap((fret, strIdx) =>
          fret < 0 ? [] : [(OPEN_STRINGS[strIdx] + fret) % 12]
        );
        const extra = pitchClasses.filter(
          (pc) => !allowed.includes((pc - rootIdx + 12) % 12)
        );
        if (extra.length > 0) {
          unexpected.push(`${symbol}: ${extra.map((n) => SHARP_NAMES[n]).join(",")}`);
        }
        if ((quality === "6" || quality === "m6") && !pitchClasses.includes((rootIdx + 9) % 12)) {
          missingSixth.push(symbol);
        }
      }
    }

    assert.deepEqual(unexpected, []);
    assert.deepEqual(missingSixth, []);
  });

  it("handles flat enharmonic spellings identically", () => {
    for (const quality of Object.keys(ALLOWED_INTERVALS)) {
      for (const [rootIdx, root] of FLAT_NAMES.entries()) {
        const symbol = `${root}${quality}`;
        const { frets } = resolveDynamicChordDiagram(symbol);
        const pitchClasses = frets.flatMap((fret, strIdx) =>
          fret < 0 ? [] : [(OPEN_STRINGS[strIdx] + fret) % 12]
        );
        const allowed = ALLOWED_INTERVALS[quality];
        const extra = pitchClasses.filter(
          (pc) => !allowed.includes((pc - rootIdx + 12) % 12)
        );
        assert.deepEqual(extra, [], `Unexpected pitch classes for ${symbol}`);
      }
    }
  });
});

describe("Audit Finding 4 — Strict chord recognition & lyric protection", () => {
  it("preserves plain lyrics during transpose", () => {
    const lyricLines = ["Aku Bisa", "Cinta", "Dia"];
    const parsed = parseAndTransposeSong(lyricLines.join("\n"), 2);
    parsed.forEach((line, idx) => {
      assert.equal(line.type, "plain");
      assert.equal(line.raw, lyricLines[idx]);
    });
  });

  it("still transposes slash chords, half-diminished chords, and ChordPro inline lines", () => {
    assert.equal(isChordToken("G/B"), true);
    assert.equal(isChordToken("Bm7(b5)"), true);
    assert.equal(isChordToken("F#m7b5"), true);
    assert.equal(isChordToken("Aku"), false);
    assert.equal(isChordToken("Bisa"), false);
    assert.equal(isChordToken("Cinta"), false);
    assert.equal(isChordToken("Dia"), false);

    assert.equal(parseAndTransposeSong("G/B", 2)[0].raw, "A/C#");
    assert.equal(parseAndTransposeSong("Bm7(b5) F#m7b5", 2)[0].raw, "C#m7(b5) G#m7b5");

    const chordPro = parseAndTransposeSong("[G]Aku [D]bisa", 2)[0];
    assert.equal(chordPro.type, "inline-chords");
    assert.equal(chordPro.segments?.[0]?.chord, "A");
    assert.equal(chordPro.segments?.[0]?.text, "Aku ");
    assert.equal(chordPro.segments?.[1]?.chord, "E");
    assert.equal(chordPro.segments?.[1]?.text, "bisa");
  });
});
