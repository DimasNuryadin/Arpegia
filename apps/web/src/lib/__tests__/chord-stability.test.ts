import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { consolidateChordsByStability } from "../chord-stability";
import type { ChordData } from "../../types";

function makeChord(
  chord: string,
  start_time: number,
  end_time: number,
  confidence = 0.8
): ChordData {
  return { chord, start_time, end_time, confidence };
}

describe("consolidateChordsByStability", () => {
  const flickeryTrack: ChordData[] = [
    makeChord("G", 0.0, 1.8, 0.82),
    makeChord("Gsus4", 1.8, 2.3, 0.52),
    makeChord("G", 2.3, 4.0, 0.85),
    makeChord("C", 4.0, 4.5, 0.45),
    makeChord("Em", 4.5, 7.9, 0.8),
    makeChord("D", 7.9, 10.0, 0.88),
  ];

  it("detail mode preserves every segment unchanged", () => {
    const out = consolidateChordsByStability(flickeryTrack, "detail", {
      bpm: 120,
      totalDuration: 10,
    });
    assert.equal(out.length, flickeryTrack.length);
    assert.deepEqual(
      out.map((c) => c.chord),
      ["G", "Gsus4", "G", "C", "Em", "D"]
    );
  });

  it("balanced mode absorbs short same-root sus flickers and brief passing glitches", () => {
    const out = consolidateChordsByStability(flickeryTrack, "balanced", {
      bpm: 120,
      totalDuration: 10,
    });
    assert.deepEqual(
      out.map((c) => c.chord),
      ["G", "Em", "D"]
    );
    assert.equal(out[0].start_time, 0);
    // C (4.0..4.5) is absorbed into the longer neighbor G (4.0s vs Em 3.4s)
    assert.equal(out[0].end_time, 4.5);
    assert.equal(out[out.length - 1].end_time, 10.0);
  });

  it("balanced mode does NOT merge major and minor chords with the same root", () => {
    const majorMinor: ChordData[] = [
      makeChord("A", 0.0, 2.0),
      makeChord("Am", 2.0, 3.0),
      makeChord("E", 3.0, 5.0),
    ];
    const out = consolidateChordsByStability(majorMinor, "balanced", {
      bpm: 120,
      totalDuration: 5,
    });
    assert.deepEqual(
      out.map((c) => c.chord),
      ["A", "Am", "E"]
    );
  });

  it("bar mode selects dominant chord per bar and merges consecutive identical bars", () => {
    const barTrack: ChordData[] = [
      makeChord("G", 0.0, 1.5, 0.85),
      makeChord("C", 1.5, 2.0, 0.5), // brief flicker inside bar 1
      makeChord("G", 2.0, 3.8, 0.82),
      makeChord("D", 3.8, 4.0, 0.4), // brief flicker inside bar 2
      makeChord("C", 4.0, 6.0, 0.9),
      makeChord("N", 6.0, 8.0, 0.95), // genuine silent bar 4
    ];
    const out = consolidateChordsByStability(barTrack, "bar", {
      downbeats: [0.0, 2.0, 4.0, 6.0],
      totalDuration: 8.0,
    });
    assert.deepEqual(
      out.map((c) => c.chord),
      ["G", "C", "N"]
    );
    assert.equal(out[0].start_time, 0);
    assert.equal(out[0].end_time, 4);
    assert.equal(out[1].start_time, 4);
    assert.equal(out[1].end_time, 6);
    assert.equal(out[2].start_time, 6);
    assert.equal(out[2].end_time, 8);
  });

  it("bar mode falls back to bpm/timeSignature when downbeats are missing", () => {
    const track: ChordData[] = [
      makeChord("A", 0.0, 1.7),
      makeChord("E", 1.7, 2.0),
      makeChord("D", 2.0, 4.0),
    ];
    const out = consolidateChordsByStability(track, "bar", {
      bpm: 120,
      timeSignature: "4/4",
      totalDuration: 4.0,
    });
    assert.deepEqual(
      out.map((c) => c.chord),
      ["A", "D"]
    );
  });
});
