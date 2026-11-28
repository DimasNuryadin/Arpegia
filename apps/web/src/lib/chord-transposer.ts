// Guitar Chord Transposer & ChordPro / Chords-Over-Lyrics Parser
import type { ChordDiagram } from "../types";

const SHARP_SCALE = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

const FLAT_SCALE = [
  "C",
  "Db",
  "D",
  "Eb",
  "E",
  "F",
  "Gb",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
] as const;

const NOTE_TO_INDEX: Record<string, number> = {
  C: 0,
  "B#": 0,
  "C#": 1,
  Db: 1,
  D: 2,
  "D#": 3,
  Eb: 3,
  E: 4,
  Fb: 4,
  F: 5,
  "E#": 5,
  "F#": 6,
  Gb: 6,
  G: 7,
  "G#": 8,
  Ab: 8,
  A: 9,
  "A#": 10,
  Bb: 10,
  B: 11,
  Cb: 11,
};

const CHORD_TOKEN_RE =
  /^([A-G][#b]?)(m(?:aj)?|min|dim|aug|sus|add)?([0-9]*[a-z0-9#b+-]*)(?:\/([A-G][#b]?))?$/;

const SECTION_HEADER_RE =
  /^\s*\[(?:Intro|Verse|Chorus|Pre-Chorus|Bridge|Outro|Solo|Interlude|Refrain|Instrumental|Coda).*?\]\s*$/i;

export function isChordToken(token: string): boolean {
  const cleaned = token.trim();
  if (!cleaned) return false;
  return CHORD_TOKEN_RE.test(cleaned);
}

export function transposeNoteName(
  note: string,
  semitones: number,
  preferFlat = false
): string {
  const idx = NOTE_TO_INDEX[note];
  if (idx === undefined) return note;
  const normalized = (((idx + semitones) % 12) + 12) % 12;
  return preferFlat ? FLAT_SCALE[normalized] : SHARP_SCALE[normalized];
}

export function transposeChord(
  chord: string,
  semitones: number,
  preferFlat = false
): string {
  if (semitones === 0 && !preferFlat) return chord;
  const match = chord.trim().match(CHORD_TOKEN_RE);
  if (!match) return chord;

  const [, root, quality = "", ext = "", bass] = match;
  const newRoot = transposeNoteName(root, semitones, preferFlat);
  const newBass = bass ? `/${transposeNoteName(bass, semitones, preferFlat)}` : "";
  return `${newRoot}${quality}${ext}${newBass}`;
}

export interface ChordSegment {
  chord?: string;
  text: string;
}

export interface ParsedSongLine {
  type: "empty" | "section" | "chord-only" | "inline-chords" | "plain";
  raw: string;
  sectionLabel?: string;
  segments?: ChordSegment[];
  chordsOnly?: string[];
}

export function parseAndTransposeSong(
  content: string,
  semitones: number,
  preferFlat = false
): ParsedSongLine[] {
  const lines = content.split(/\r?\n/);
  const result: ParsedSongLine[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      result.push({ type: "empty", raw: line });
      continue;
    }

    if (SECTION_HEADER_RE.test(trimmed)) {
      result.push({
        type: "section",
        raw: line,
        sectionLabel: trimmed.replace(/^\[|\]$/g, ""),
      });
      continue;
    }

    // Inline [Chord] format: e.g., "[A]Dan bila esok"
    if (/\[([A-G][#b]?[^\]]*)\]/.test(line)) {
      const segments: ChordSegment[] = [];
      const bracketRe = /\[([^\]]+)\]/g;
      let lastIndex = 0;
      let match: RegExpExecArray | null;

      while ((match = bracketRe.exec(line)) !== null) {
        if (match.index > lastIndex) {
          const textBefore = line.slice(lastIndex, match.index);
          if (segments.length > 0 && !segments[segments.length - 1].text) {
            segments[segments.length - 1].text = textBefore;
          } else {
            segments.push({ text: textBefore });
          }
        }
        const token = match[1].trim();
        const transposed = isChordToken(token)
          ? transposeChord(token, semitones, preferFlat)
          : token;
        segments.push({ chord: transposed, text: "" });
        lastIndex = bracketRe.lastIndex;
      }

      if (lastIndex < line.length) {
        const trailing = line.slice(lastIndex);
        if (segments.length > 0 && !segments[segments.length - 1].text) {
          segments[segments.length - 1].text = trailing;
        } else {
          segments.push({ text: trailing });
        }
      }

      result.push({ type: "inline-chords", raw: line, segments });
      continue;
    }

    // Chords-over-lyrics line (all whitespace-separated tokens are chords)
    const tokens = trimmed.split(/\s+/);
    if (tokens.length > 0 && tokens.every((t) => isChordToken(t))) {
      // Preserve spacing while transposing each chord token
      const transposedLine = line.replace(/\S+/g, (tok) =>
        isChordToken(tok) ? transposeChord(tok, semitones, preferFlat) : tok
      );
      result.push({
        type: "chord-only",
        raw: transposedLine,
        chordsOnly: tokens.map((t) => transposeChord(t, semitones, preferFlat)),
      });
      continue;
    }

    result.push({ type: "plain", raw: line });
  }

  return result;
}

export function extractUniqueChords(
  content: string,
  semitones: number,
  preferFlat = false
): string[] {
  const parsed = parseAndTransposeSong(content, semitones, preferFlat);
  const seen = new Set<string>();
  for (const line of parsed) {
    if (line.segments) {
      for (const seg of line.segments) {
        if (seg.chord && isChordToken(seg.chord)) {
          seen.add(seg.chord);
        }
      }
    }
    if (line.chordsOnly) {
      for (const ch of line.chordsOnly) {
        if (isChordToken(ch)) {
          seen.add(ch);
        }
      }
    }
  }
  return Array.from(seen);
}

const OPEN_CHORD_VOICINGS: Record<string, Omit<ChordDiagram, "chord">> = {
  C: { frets: [-1, 3, 2, 0, 1, 0], fingers: [0, 3, 2, 0, 1, 0], base_fret: 1 },
  Cmaj7: { frets: [-1, 3, 2, 0, 0, 0], fingers: [0, 3, 2, 0, 0, 0], base_fret: 1 },
  C7: { frets: [-1, 3, 2, 3, 1, 0], fingers: [0, 3, 2, 4, 1, 0], base_fret: 1 },
  Cadd9: { frets: [-1, 3, 2, 0, 3, 3], fingers: [0, 2, 1, 0, 3, 4], base_fret: 1 },
  D: { frets: [-1, -1, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2], base_fret: 1 },
  Dm: { frets: [-1, -1, 0, 2, 3, 1], fingers: [0, 0, 0, 2, 3, 1], base_fret: 1 },
  D7: { frets: [-1, -1, 0, 2, 1, 2], fingers: [0, 0, 0, 2, 1, 3], base_fret: 1 },
  Dm7: { frets: [-1, -1, 0, 2, 1, 1], fingers: [0, 0, 0, 2, 1, 1], base_fret: 1 },
  Dmaj7: { frets: [-1, -1, 0, 2, 2, 2], fingers: [0, 0, 0, 1, 1, 1], base_fret: 1 },
  Dsus4: { frets: [-1, -1, 0, 2, 3, 3], fingers: [0, 0, 0, 1, 3, 4], base_fret: 1 },
  Dsus2: { frets: [-1, -1, 0, 2, 3, 0], fingers: [0, 0, 0, 1, 3, 0], base_fret: 1 },
  E: { frets: [0, 2, 2, 1, 0, 0], fingers: [0, 2, 3, 1, 0, 0], base_fret: 1 },
  Em: { frets: [0, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0], base_fret: 1 },
  E7: { frets: [0, 2, 0, 1, 0, 0], fingers: [0, 2, 0, 1, 0, 0], base_fret: 1 },
  Em7: { frets: [0, 2, 2, 0, 3, 0], fingers: [0, 1, 2, 0, 3, 0], base_fret: 1 },
  F: { frets: [1, 3, 3, 2, 1, 1], fingers: [1, 3, 4, 2, 1, 1], base_fret: 1 },
  Fmaj7: { frets: [-1, -1, 3, 2, 1, 0], fingers: [0, 0, 3, 2, 1, 0], base_fret: 1 },
  G: { frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, 0, 0, 0, 3], base_fret: 1 },
  G7: { frets: [3, 2, 0, 0, 0, 1], fingers: [3, 2, 0, 0, 0, 1], base_fret: 1 },
  Gsus4: { frets: [3, 2, 0, 0, 1, 3], fingers: [2, 1, 0, 0, 1, 4], base_fret: 1 },
  A: { frets: [-1, 0, 2, 2, 2, 0], fingers: [0, 0, 1, 2, 3, 0], base_fret: 1 },
  Am: { frets: [-1, 0, 2, 2, 1, 0], fingers: [0, 0, 2, 3, 1, 0], base_fret: 1 },
  A7: { frets: [-1, 0, 2, 0, 2, 0], fingers: [0, 0, 2, 0, 3, 0], base_fret: 1 },
  Am7: { frets: [-1, 0, 2, 0, 1, 0], fingers: [0, 0, 2, 0, 1, 0], base_fret: 1 },
  Amaj7: { frets: [-1, 0, 2, 1, 2, 0], fingers: [0, 0, 2, 1, 3, 0], base_fret: 1 },
  Asus4: { frets: [-1, 0, 2, 2, 3, 0], fingers: [0, 0, 1, 2, 4, 0], base_fret: 1 },
  Asus2: { frets: [-1, 0, 2, 2, 0, 0], fingers: [0, 0, 1, 2, 0, 0], base_fret: 1 },
  B7: { frets: [-1, 2, 1, 2, 0, 2], fingers: [0, 2, 1, 3, 0, 4], base_fret: 1 },
};

/**
 * Resolve any guitar chord (open, barre, slash, or transposed) to a playable ChordDiagram.
 */
export function resolveDynamicChordDiagram(chordName: string): ChordDiagram {
  const clean = chordName.trim().split(" ")[0];
  const baseChord = clean.split("/")[0];

  if (OPEN_CHORD_VOICINGS[clean]) {
    return { chord: chordName, ...OPEN_CHORD_VOICINGS[clean] };
  }
  if (OPEN_CHORD_VOICINGS[baseChord]) {
    return { chord: chordName, ...OPEN_CHORD_VOICINGS[baseChord] };
  }

  const match = baseChord.match(CHORD_TOKEN_RE);
  const root = match?.[1] || "C";
  const quality = (match?.[2] || "") + (match?.[3] || "");
  const rootIdx = NOTE_TO_INDEX[root] ?? 0;

  // Choose E-shape (root on string 6, E=4) or A-shape (root on string 5, A=9) for lowest comfortable fret
  const eFret = (((rootIdx - 4) % 12) + 12) % 12 || 12;
  const aFret = (((rootIdx - 9) % 12) + 12) % 12 || 12;

  const isMinor = quality.startsWith("m") && !quality.startsWith("maj");
  const isMaj7 = quality.includes("maj7");
  const isDom7 = !isMaj7 && quality.includes("7");
  const isSus4 = quality.includes("sus4");

  if (aFret <= 7 && aFret < eFret) {
    // A-shape barre at aFret
    const f = aFret;
    if (isMinor && isDom7) {
      return { chord: chordName, frets: [-1, f, f + 2, f, f + 1, f], fingers: [0, 1, 3, 1, 2, 1], base_fret: f };
    }
    if (isMinor) {
      return { chord: chordName, frets: [-1, f, f + 2, f + 2, f + 1, f], fingers: [0, 1, 3, 4, 2, 1], base_fret: f };
    }
    if (isMaj7) {
      return { chord: chordName, frets: [-1, f, f + 2, f + 1, f + 2, f], fingers: [0, 1, 3, 2, 4, 1], base_fret: f };
    }
    if (isDom7) {
      return { chord: chordName, frets: [-1, f, f + 2, f, f + 2, f], fingers: [0, 1, 3, 1, 4, 1], base_fret: f };
    }
    if (isSus4) {
      return { chord: chordName, frets: [-1, f, f + 2, f + 2, f + 3, f], fingers: [0, 1, 2, 3, 4, 1], base_fret: f };
    }
    return { chord: chordName, frets: [-1, f, f + 2, f + 2, f + 2, f], fingers: [0, 1, 2, 3, 4, 1], base_fret: f };
  }

  // E-shape barre at eFret
  const f = eFret;
  if (isMinor && isDom7) {
    return { chord: chordName, frets: [f, f + 2, f, f, f, f], fingers: [1, 3, 1, 1, 1, 1], base_fret: f };
  }
  if (isMinor) {
    return { chord: chordName, frets: [f, f + 2, f + 2, f, f, f], fingers: [1, 3, 4, 1, 1, 1], base_fret: f };
  }
  if (isMaj7) {
    return { chord: chordName, frets: [f, -1, f + 1, f + 1, f, -1], fingers: [1, 0, 3, 4, 2, 0], base_fret: f };
  }
  if (isDom7) {
    return { chord: chordName, frets: [f, f + 2, f, f + 1, f, f], fingers: [1, 3, 1, 2, 1, 1], base_fret: f };
  }
  if (isSus4) {
    return { chord: chordName, frets: [f, f + 2, f + 2, f + 2, f, f], fingers: [1, 2, 3, 4, 1, 1], base_fret: f };
  }
  return { chord: chordName, frets: [f, f + 2, f + 2, f + 1, f, f], fingers: [1, 3, 4, 2, 1, 1], base_fret: f };
}
