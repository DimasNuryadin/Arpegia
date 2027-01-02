import type { ChordData } from "../types";

export type ChordStabilityMode = "detail" | "balanced" | "bar";

export interface ChordStabilityOptions {
  downbeats?: number[];
  bpm?: number;
  timeSignature?: string;
  totalDuration?: number;
}

function isNoChord(chord: string): boolean {
  const cleaned = chord.trim().toUpperCase();
  return !cleaned || cleaned === "N" || cleaned === "—";
}

function extractRoot(chord: string): string | null {
  const m = chord.trim().match(/^([A-G][#b]?)/);
  return m ? m[1] : null;
}

function getFamily(chord: string): "maj" | "min" | "sus" | "other" | null {
  const cleaned = chord.trim();
  if (isNoChord(cleaned)) return null;
  const base = cleaned.split("/")[0];
  const rest = base.replace(/^[A-G][#b]?/, "");
  if (/sus/i.test(rest)) return "sus";
  if (/^m(?!aj)/i.test(rest)) return "min";
  if (/^(?:dim|aug)/i.test(rest)) return "other";
  return "maj";
}

function isSameRootCompatible(a: string, b: string): boolean {
  const ra = extractRoot(a);
  const rb = extractRoot(b);
  if (!ra || !rb || ra !== rb) return false;
  const fa = getFamily(a);
  const fb = getFamily(b);
  if (!fa || !fb) return false;
  if (fa === "sus" || fb === "sus") return true;
  return fa === fb;
}

function mergeAdjacentIdentical(chords: ChordData[]): ChordData[] {
  const merged: ChordData[] = [];
  for (const item of chords) {
    if (item.end_time <= item.start_time) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.chord === item.chord) {
      const prevDur = Math.max(0.01, prev.end_time - prev.start_time);
      const curDur = Math.max(0.01, item.end_time - item.start_time);
      prev.end_time = Math.max(prev.end_time, item.end_time);
      prev.confidence =
        Math.round(
          ((prev.confidence * prevDur + item.confidence * curDur) /
            (prevDur + curDur)) *
            100
        ) / 100;
    } else {
      merged.push({ ...item });
    }
  }
  return merged;
}

function buildBarBoundaries(
  chords: ChordData[],
  options: ChordStabilityOptions
): number[] {
  const totalDuration =
    options.totalDuration && options.totalDuration > 0
      ? options.totalDuration
      : chords[chords.length - 1]?.end_time ?? 0;

  if (totalDuration <= 0) return [];

  if (options.downbeats && options.downbeats.length >= 2) {
    const clean = [...options.downbeats]
      .filter((t) => Number.isFinite(t) && t > 0.05 && t < totalDuration - 0.05)
      .sort((a, b) => a - b);
    const bounds: number[] = [0];
    for (const t of clean) {
      if (t - bounds[bounds.length - 1] >= 0.4) {
        bounds.push(t);
      }
    }
    bounds.push(totalDuration);
    return bounds;
  }

  const bpm = options.bpm && options.bpm > 0 ? options.bpm : 120;
  const beatsPerBar = options.timeSignature?.startsWith("3/") ? 3 : 4;
  const barDur = Math.max(0.8, (60 / bpm) * beatsPerBar);

  const bounds: number[] = [0];
  let curr = barDur;
  while (curr < totalDuration - 0.25) {
    bounds.push(Math.round(curr * 100) / 100);
    curr += barDur;
  }
  bounds.push(totalDuration);
  return bounds;
}

function consolidateBalanced(
  chords: ChordData[],
  options: ChordStabilityOptions
): ChordData[] {
  const bpm = options.bpm && options.bpm > 0 ? options.bpm : 120;
  // ~2 beats at song tempo, clamped to [0.85s, 1.4s] so pop flickers are absorbed
  const beatDur = 60 / bpm;
  const minDur = Math.min(1.4, Math.max(0.85, beatDur * 2));

  let runs = mergeAdjacentIdentical(chords);
  if (runs.length <= 1) return runs;

  // Pass 1: absorb short same-root sus/extension flickers into longer adjacent sibling
  const folded: ChordData[] = [];
  for (let i = 0; i < runs.length; i++) {
    const cur = { ...runs[i] };
    const dur = cur.end_time - cur.start_time;
    if (dur < Math.max(minDur * 1.25, 1.25) && !isNoChord(cur.chord)) {
      const prev = folded[folded.length - 1];
      const next = runs[i + 1];
      const prevDur = prev ? prev.end_time - prev.start_time : 0;
      const nextDur = next ? next.end_time - next.start_time : 0;
      const prevOk = Boolean(
        prev && isSameRootCompatible(cur.chord, prev.chord) && prevDur > dur
      );
      const nextOk = Boolean(
        next && isSameRootCompatible(cur.chord, next.chord) && nextDur > dur
      );
      if (prevOk && (!nextOk || prevDur >= nextDur)) {
        prev.end_time = cur.end_time;
        continue;
      }
      if (nextOk && next) {
        runs[i + 1] = { ...next, start_time: cur.start_time };
        continue;
      }
    }
    folded.push(cur);
  }
  runs = mergeAdjacentIdentical(folded);

  // Pass 2: absorb remaining very short non-N flickers sandwiched between longer chords
  const cleaned: ChordData[] = [];
  for (let i = 0; i < runs.length; i++) {
    const cur = { ...runs[i] };
    const dur = cur.end_time - cur.start_time;
    if (
      dur < minDur &&
      cleaned.length > 0 &&
      i < runs.length - 1 &&
      !isNoChord(cur.chord)
    ) {
      const prev = cleaned[cleaned.length - 1];
      const next = runs[i + 1];
      const prevDur = prev.end_time - prev.start_time;
      const nextDur = next.end_time - next.start_time;
      if (prevDur >= nextDur && !isNoChord(prev.chord)) {
        prev.end_time = cur.end_time;
        continue;
      }
      if (!isNoChord(next.chord)) {
        runs[i + 1] = { ...next, start_time: cur.start_time };
        continue;
      }
    }
    cleaned.push(cur);
  }

  return mergeAdjacentIdentical(cleaned);
}

function consolidateByBar(
  chords: ChordData[],
  options: ChordStabilityOptions
): ChordData[] {
  const bounds = buildBarBoundaries(chords, options);
  if (bounds.length < 2) return mergeAdjacentIdentical(chords);

  const barChords: ChordData[] = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const bStart = bounds[i];
    const bEnd = bounds[i + 1];
    const barDur = bEnd - bStart;
    if (barDur <= 0) continue;

    const weights = new Map<
      string,
      { dur: number; weightedConf: number; sample: ChordData }
    >();
    let nDur = 0;

    for (const c of chords) {
      if (c.end_time <= bStart) continue;
      if (c.start_time >= bEnd) break;
      const overlap = Math.min(c.end_time, bEnd) - Math.max(c.start_time, bStart);
      if (overlap <= 0) continue;
      if (isNoChord(c.chord)) {
        nDur += overlap;
        continue;
      }
      const existing = weights.get(c.chord);
      if (existing) {
        existing.dur += overlap;
        existing.weightedConf += c.confidence * overlap;
      } else {
        weights.set(c.chord, {
          dur: overlap,
          weightedConf: c.confidence * overlap,
          sample: c,
        });
      }
    }

    const totalNonN = Array.from(weights.values()).reduce(
      (acc, v) => acc + v.dur,
      0
    );

    if (weights.size === 0 || (nDur > totalNonN && totalNonN / barDur < 0.35)) {
      const sampleN =
        chords.find((c) => isNoChord(c.chord)) ?? {
          chord: "N",
          start_time: bStart,
          end_time: bEnd,
          confidence: 0.9,
          root: null,
          quality: "N",
          bass: null,
        };
      barChords.push({
        ...sampleN,
        chord: "N",
        start_time: Math.round(bStart * 100) / 100,
        end_time: Math.round(bEnd * 100) / 100,
        bar_number: i + 1,
      });
      continue;
    }

    let winner: { dur: number; weightedConf: number; sample: ChordData } | null =
      null;
    for (const entry of weights.values()) {
      if (!winner || entry.dur > winner.dur) {
        winner = entry;
      }
    }

    if (winner) {
      barChords.push({
        ...winner.sample,
        start_time: Math.round(bStart * 100) / 100,
        end_time: Math.round(bEnd * 100) / 100,
        confidence:
          Math.round((winner.weightedConf / Math.max(winner.dur, 0.01)) * 100) /
          100,
        bar_number: i + 1,
      });
    }
  }

  return mergeAdjacentIdentical(barChords);
}

/**
 * Consolidate raw chord timeline segments according to the chosen stability mode.
 * - "detail": exact detected segments without extra client-side smoothing
 * - "balanced": folds short flickers and same-root sus/color blips (~2-beat threshold)
 * - "bar": weighted majority vote per musical bar, merging consecutive identical bars
 */
export function consolidateChordsByStability(
  chords: ChordData[],
  mode: ChordStabilityMode,
  options: ChordStabilityOptions = {}
): ChordData[] {
  if (!chords || chords.length === 0) return [];
  if (mode === "detail") return chords;
  if (mode === "balanced") return consolidateBalanced(chords, options);
  return consolidateByBar(chords, options);
}
