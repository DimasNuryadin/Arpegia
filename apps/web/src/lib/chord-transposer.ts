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
  /^([A-G][#b]?)(?:(?:maj|min|dim|aug|sus|add|m|M)?(?:13|11|9|7|6\/9|6|5|4|2|°7|°|ø|\+|-)?(?:\((?:b5|#5|b9|#9|#11|b13|add9|sus2|sus4|maj7|no3|no5)\)|(?:b5|#5|b9|#9|#11|b13|sus2|sus4|add9|add11|add13|maj7|maj9|maj11|maj13|dim7|aug7|no3|no5))*)(?:\/([A-G][#b]?))?$/;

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
  const parsed = parseChordSymbol(chord);
  if (!parsed) return chord;

  const newRoot = transposeNoteName(parsed.root, semitones, preferFlat);
  const newBass = parsed.bass
    ? `/${transposeNoteName(parsed.bass, semitones, preferFlat)}`
    : "";
  return `${newRoot}${parsed.quality}${newBass}`;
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
  "C/G": { frets: [3, 3, 2, 0, 1, 0], fingers: [3, 4, 2, 0, 1, 0], base_fret: 1 },
  "C/E": { frets: [0, 3, 2, 0, 1, 0], fingers: [0, 3, 2, 0, 1, 0], base_fret: 1 },
  D: { frets: [-1, -1, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2], base_fret: 1 },
  Dm: { frets: [-1, -1, 0, 2, 3, 1], fingers: [0, 0, 0, 2, 3, 1], base_fret: 1 },
  D7: { frets: [-1, -1, 0, 2, 1, 2], fingers: [0, 0, 0, 2, 1, 3], base_fret: 1 },
  Dm7: { frets: [-1, -1, 0, 2, 1, 1], fingers: [0, 0, 0, 2, 1, 1], base_fret: 1 },
  Dmaj7: { frets: [-1, -1, 0, 2, 2, 2], fingers: [0, 0, 0, 1, 1, 1], base_fret: 1 },
  Dsus4: { frets: [-1, -1, 0, 2, 3, 3], fingers: [0, 0, 0, 1, 3, 4], base_fret: 1 },
  Dsus2: { frets: [-1, -1, 0, 2, 3, 0], fingers: [0, 0, 0, 1, 3, 0], base_fret: 1 },
  D7sus4: { frets: [-1, -1, 0, 2, 1, 3], fingers: [0, 0, 0, 2, 1, 3], base_fret: 1 },
  "D/F#": { frets: [2, -1, 0, 2, 3, 2], fingers: [1, 0, 0, 2, 4, 3], base_fret: 1 },
  "D/A": { frets: [-1, 0, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2], base_fret: 1 },
  E: { frets: [0, 2, 2, 1, 0, 0], fingers: [0, 2, 3, 1, 0, 0], base_fret: 1 },
  Em: { frets: [0, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0], base_fret: 1 },
  E7: { frets: [0, 2, 0, 1, 0, 0], fingers: [0, 2, 0, 1, 0, 0], base_fret: 1 },
  Em7: { frets: [0, 2, 2, 0, 3, 0], fingers: [0, 1, 2, 0, 3, 0], base_fret: 1 },
  Em9: { frets: [0, 2, 0, 0, 0, 2], fingers: [0, 1, 0, 0, 0, 2], base_fret: 1 },
  "Em/B": { frets: [-1, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0], base_fret: 1 },
  F: { frets: [1, 3, 3, 2, 1, 1], fingers: [1, 3, 4, 2, 1, 1], base_fret: 1 },
  Fmaj7: { frets: [-1, -1, 3, 2, 1, 0], fingers: [0, 0, 3, 2, 1, 0], base_fret: 1 },
  Fadd9: { frets: [1, 3, 3, 2, 1, 3], fingers: [1, 3, 4, 2, 1, 4], base_fret: 1 },
  "F/C": { frets: [-1, 3, 3, 2, 1, 1], fingers: [0, 3, 4, 2, 1, 1], base_fret: 1 },
  G: { frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, 0, 0, 0, 3], base_fret: 1 },
  G7: { frets: [3, 2, 0, 0, 0, 1], fingers: [3, 2, 0, 0, 0, 1], base_fret: 1 },
  Gmaj7: { frets: [3, 2, 0, 0, 0, 2], fingers: [3, 2, 0, 0, 0, 1], base_fret: 1 },
  Gsus4: { frets: [3, 3, 0, 0, 1, 3], fingers: [2, 3, 0, 0, 1, 4], base_fret: 1 },
  G7sus4: { frets: [3, 3, 0, 0, 1, 1], fingers: [2, 3, 0, 0, 1, 1], base_fret: 1 },
  "G/B": { frets: [-1, 2, 0, 0, 3, 3], fingers: [0, 1, 0, 0, 3, 4], base_fret: 1 },
  A: { frets: [-1, 0, 2, 2, 2, 0], fingers: [0, 0, 1, 2, 3, 0], base_fret: 1 },
  Am: { frets: [-1, 0, 2, 2, 1, 0], fingers: [0, 0, 2, 3, 1, 0], base_fret: 1 },
  A7: { frets: [-1, 0, 2, 0, 2, 0], fingers: [0, 0, 2, 0, 3, 0], base_fret: 1 },
  Am7: { frets: [-1, 0, 2, 0, 1, 0], fingers: [0, 0, 2, 0, 1, 0], base_fret: 1 },
  Am9: { frets: [-1, 0, 2, 4, 1, 3], fingers: [0, 0, 2, 4, 1, 3], base_fret: 1 },
  Amaj7: { frets: [-1, 0, 2, 1, 2, 0], fingers: [0, 0, 2, 1, 3, 0], base_fret: 1 },
  Asus4: { frets: [-1, 0, 2, 2, 3, 0], fingers: [0, 0, 1, 2, 4, 0], base_fret: 1 },
  Asus2: { frets: [-1, 0, 2, 2, 0, 0], fingers: [0, 0, 1, 2, 0, 0], base_fret: 1 },
  "Am/G": { frets: [3, 0, 2, 2, 1, 0], fingers: [4, 0, 2, 3, 1, 0], base_fret: 1 },
  B7: { frets: [-1, 2, 1, 2, 0, 2], fingers: [0, 2, 1, 3, 0, 4], base_fret: 1 },
  Bdim: { frets: [-1, 2, 3, 4, 3, -1], fingers: [0, 1, 2, 4, 3, 0], base_fret: 1 },
  Bdim7: { frets: [-1, 2, 3, 1, 3, -1], fingers: [0, 2, 3, 1, 4, 0], base_fret: 1 },
  Bm7b5: { frets: [-1, 2, 3, 2, 3, -1], fingers: [0, 1, 3, 2, 4, 0], base_fret: 1 },
};

const OPEN_STRING_PITCH_CLASSES = [4, 9, 2, 7, 11, 4]; // E, A, D, G, B, E
const OPEN_STRING_MIDIS = [40, 45, 50, 55, 59, 64]; // E2, A2, D3, G3, B3, E4

export interface ParsedChordComponents {
  raw: string;
  root: string;
  rootIndex: number;
  quality: string;
  bass: string | null;
  bassIndex: number | null;
}

/**
 * Parse any guitar chord symbol (including extended, altered, parenthesized, and slash chords)
 * into root, quality suffix, and optional bass note. Returns null for "N" or non-chords.
 */
export function parseChordSymbol(chordName: string): ParsedChordComponents | null {
  const trimmed = chordName.trim().split(/\s+/)[0] || "";
  if (!trimmed || trimmed.toUpperCase() === "N" || trimmed === "—" || trimmed === "-") {
    return null;
  }

  const slashIdx = trimmed.indexOf("/");
  const mainPart = slashIdx >= 0 ? trimmed.slice(0, slashIdx) : trimmed;
  const bassCandidate = slashIdx >= 0 ? trimmed.slice(slashIdx + 1) : "";

  const rootMatch = mainPart.match(/^([A-G][#b]?)(.*)$/);
  if (!rootMatch) return null;

  const root = rootMatch[1];
  const rootIndex = NOTE_TO_INDEX[root];
  if (rootIndex === undefined) return null;

  // Distinguish slash bass note (e.g. "D/F#") from polychord/6-9 extension (e.g. "G6/9")
  const bassMatch = bassCandidate.match(/^([A-G][#b]?)$/);
  const bass = bassMatch ? bassMatch[1] : null;
  const bassIndex = bass ? (NOTE_TO_INDEX[bass] ?? null) : null;
  const quality = bass ? rootMatch[2] : slashIdx >= 0 ? `${rootMatch[2]}/${bassCandidate}` : rootMatch[2];

  return {
    raw: trimmed,
    root,
    rootIndex,
    quality,
    bass,
    bassIndex,
  };
}

/**
 * Simplify a chord symbol to its core triad (removing 7ths, 9ths, extensions, and slash bass).
 * Examples: "D/F#" -> "D", "Em7" -> "Em", "Cmaj7" -> "C", "Am9" -> "Am", "D7sus4" -> "D", "Am7(b5)" -> "Adim".
 */
export function simplifyChordToTriad(chordName: string): string {
  const parsed = parseChordSymbol(chordName);
  if (!parsed) return chordName;

  const q = parsed.quality.toLowerCase();
  if (
    q.includes("dim") ||
    q.includes("°") ||
    q.includes("m7b5") ||
    q.includes("m7(b5)") ||
    q.includes("ø")
  ) {
    return `${parsed.root}dim`;
  }
  if (q.includes("aug") || q.includes("+")) {
    return `${parsed.root}aug`;
  }
  if ((q.startsWith("m") && !q.startsWith("maj")) || q.startsWith("min")) {
    return `${parsed.root}m`;
  }
  return parsed.root;
}

/**
 * Build music-theory MIDI notes in natural guitar register for any chord symbol
 * (all 12 roots × major/minor/dim/aug/sus2/sus4/6/7/maj7/m7/m7b5/dim7/9/add9/5 + slash bass).
 */
export function buildChordMidiNotes(chordName: string): number[] {
  const parsed = parseChordSymbol(chordName);
  if (!parsed) return [];

  const q = parsed.quality.toLowerCase().replace(/[()]/g, "");
  let intervals: number[];

  if (q.includes("dim7") || q.includes("°7")) {
    intervals = [0, 3, 6, 9];
  } else if (q.includes("m7b5") || q.includes("min7b5") || q.includes("ø")) {
    intervals = [0, 3, 6, 10];
  } else if (q.includes("dim") || q.includes("°")) {
    intervals = [0, 3, 6];
  } else if (q.includes("aug") || q.includes("+")) {
    intervals = [0, 4, 8];
  } else if (q.includes("7sus4")) {
    intervals = [0, 5, 7, 10];
  } else if (q.includes("sus4")) {
    intervals = [0, 5, 7];
  } else if (q.includes("sus2")) {
    intervals = [0, 2, 7];
  } else if (q === "5") {
    intervals = [0, 7, 12];
  } else if (q.startsWith("maj9") || q.includes("maj9")) {
    intervals = [0, 4, 7, 11, 14];
  } else if (q.startsWith("maj7") || q.includes("maj7")) {
    intervals = [0, 4, 7, 11];
  } else if ((q.startsWith("m") && !q.startsWith("maj")) || q.startsWith("min")) {
    if (q.includes("11")) {
      intervals = [0, 3, 7, 10, 14, 17];
    } else if (q.includes("9")) {
      intervals = [0, 3, 7, 10, 14];
    } else if (q.includes("7")) {
      intervals = [0, 3, 7, 10];
    } else if (q.includes("6")) {
      intervals = [0, 3, 7, 9];
    } else {
      intervals = [0, 3, 7];
    }
  } else if (q.includes("add9")) {
    intervals = [0, 4, 7, 14];
  } else if (q.includes("6/9")) {
    intervals = [0, 4, 7, 9, 14];
  } else if (q.includes("7b9")) {
    intervals = [0, 4, 7, 10, 13];
  } else if (q.includes("9")) {
    intervals = [0, 4, 7, 10, 14];
  } else if (q.includes("7")) {
    intervals = [0, 4, 7, 10];
  } else if (q.includes("6")) {
    intervals = [0, 4, 7, 9];
  } else {
    intervals = [0, 4, 7];
  }

  // Place root in comfortable guitar bass/low-mid range (E2=40 .. Eb3=51)
  const rootOffsetFromE = (((parsed.rootIndex - 4) % 12) + 12) % 12;
  const rootMidi = 40 + rootOffsetFromE;

  const notes: number[] = [];
  if (parsed.bassIndex !== null && parsed.bassIndex !== parsed.rootIndex) {
    const bassOffsetFromE = (((parsed.bassIndex - 4) % 12) + 12) % 12;
    const bassMidi = 40 + bassOffsetFromE;
    notes.push(bassMidi);
    // Upper triad above bass
    const upperRoot = rootMidi <= bassMidi ? rootMidi + 12 : rootMidi;
    for (const iv of intervals) {
      notes.push(upperRoot + iv);
    }
  } else {
    notes.push(rootMidi);
    for (let i = 1; i < intervals.length; i++) {
      let pitch = rootMidi + intervals[i];
      if (pitch < 52) pitch += 12; // keep inner chord tones clear above low mud
      notes.push(pitch);
    }
    // Add octave root on top for rich 4-note guitar triad resonance
    if (notes.length === 3) {
      notes.push(rootMidi + 12);
    }
  }

  return Array.from(new Set(notes)).sort((a, b) => a - b);
}

/**
 * Apply slash bass override to a resolved ChordDiagram when playable on strings 6 or 5.
 */
function applySlashBassToDiagram(
  diagram: ChordDiagram,
  bassIndex: number
): ChordDiagram {
  const frets = [...diagram.frets];
  const fingers = [...(diagram.fingers || [0, 0, 0, 0, 0, 0])];

  // Check if lowest currently sounded string already matches bassIndex
  const firstSoundedIdx = frets.findIndex((f) => f >= 0);
  if (firstSoundedIdx >= 0) {
    const currentBassPc =
      (OPEN_STRING_PITCH_CLASSES[firstSoundedIdx] + frets[firstSoundedIdx]) % 12;
    if (currentBassPc === bassIndex) {
      return diagram;
    }
  }

  const positiveFrets = frets.filter((f) => f > 0);
  const anchorFret = positiveFrets.length > 0 ? Math.min(...positiveFrets) : 1;

  // Try string 6 (Low E) then string 5 (A)
  for (const strIdx of [0, 1]) {
    const openPc = OPEN_STRING_PITCH_CLASSES[strIdx];
    const fretMod = (((bassIndex - openPc) % 12) + 12) % 12;
    const candidates = [fretMod, fretMod + 12].filter((f) => f >= 0 && f <= 14);
    const reachable = candidates.find(
      (f) => f === 0 || Math.abs(f - anchorFret) <= 3
    );
    if (reachable !== undefined) {
      if (strIdx === 1) {
        frets[0] = -1;
        fingers[0] = 0;
      }
      frets[strIdx] = reachable;
      fingers[strIdx] = reachable === 0 ? 0 : 1;
      const newPos = frets.filter((f) => f > 0);
      const minFret = newPos.length > 0 ? Math.min(...newPos) : 1;
      const maxFret = newPos.length > 0 ? Math.max(...newPos) : 1;
      return {
        ...diagram,
        frets,
        fingers,
        base_fret: maxFret <= 5 ? 1 : minFret,
      };
    }
  }

  return diagram;
}

/**
 * Resolve any guitar chord (open, barre, dim/aug/sus/ext, slash, or transposed) to a playable ChordDiagram.
 */
export function resolveDynamicChordDiagram(chordName: string): ChordDiagram {
  const clean = chordName.trim().split(/\s+/)[0] || "";
  if (OPEN_CHORD_VOICINGS[clean]) {
    return { chord: chordName, ...OPEN_CHORD_VOICINGS[clean] };
  }

  const parsed = parseChordSymbol(chordName);
  if (!parsed) {
    return { chord: chordName, ...OPEN_CHORD_VOICINGS.C };
  }

  const baseKey = `${parsed.root}${parsed.quality}`;
  if (OPEN_CHORD_VOICINGS[baseKey]) {
    const baseDiagram: ChordDiagram = {
      chord: chordName,
      ...OPEN_CHORD_VOICINGS[baseKey],
    };
    return parsed.bassIndex !== null
      ? applySlashBassToDiagram(baseDiagram, parsed.bassIndex)
      : baseDiagram;
  }

  const rootIdx = parsed.rootIndex;
  const quality = parsed.quality.toLowerCase().replace(/[()]/g, "");

  // Choose E-shape (root on string 6, E=4) or A-shape (root on string 5, A=9) for lowest comfortable fret
  const eFret = (((rootIdx - 4) % 12) + 12) % 12 || 12;
  const aFret = (((rootIdx - 9) % 12) + 12) % 12 || 12;

  const isDim7 = quality.includes("dim7") || quality.includes("°7");
  const isHalfDim = quality.includes("m7b5") || quality.includes("min7b5") || quality.includes("ø");
  const isDim = !isDim7 && !isHalfDim && (quality.includes("dim") || quality.includes("°"));
  const isAug = quality.includes("aug") || quality.includes("+");
  const isMinor =
    !isDim &&
    !isDim7 &&
    !isHalfDim &&
    ((quality.startsWith("m") && !quality.startsWith("maj")) ||
      quality.startsWith("min"));
  const isMaj7 = quality.includes("maj7") || quality.includes("maj9");
  const isAdd9 = quality.includes("add9");
  const isSixth =
    /(?:^|[^0-9])6(?:\/9)?(?:$|[^0-9])/.test(quality) &&
    !quality.includes("7") &&
    !quality.includes("9") &&
    !quality.includes("11") &&
    !quality.includes("13");
  const isDom7 =
    !isMaj7 &&
    !isAdd9 &&
    (quality.includes("7") ||
      quality.includes("9") ||
      quality.includes("11") ||
      quality.includes("13"));
  const isSus4 = quality.includes("sus4");
  const isSus2 = quality.includes("sus2");
  const isPower5 = quality === "5";

  let diagram: ChordDiagram;

  // Prefer A-shape for sus2 when E-shape would be used, keeping the voicing free of major 3rd
  const useAShape = (aFret <= 8 && aFret < eFret) || (isSus2 && !(aFret <= 8 && aFret < eFret));

  if (useAShape) {
    // A-shape movable form on string 5 at fret f
    const f = aFret;
    if (isDim7) {
      diagram = { chord: chordName, frets: [-1, f, f + 1, f - 1, f + 1, -1], fingers: [0, 2, 3, 1, 4, 0], base_fret: Math.max(1, f - 1) };
    } else if (isHalfDim) {
      diagram = { chord: chordName, frets: [-1, f, f + 1, f, f + 1, -1], fingers: [0, 1, 3, 2, 4, 0], base_fret: f };
    } else if (isDim) {
      diagram = { chord: chordName, frets: [-1, f, f + 1, f + 2, f + 1, -1], fingers: [0, 1, 2, 4, 3, 0], base_fret: f };
    } else if (isAug) {
      diagram = { chord: chordName, frets: [-1, f, f + 3, f + 2, f + 2, -1], fingers: [0, 1, 4, 2, 3, 0], base_fret: f };
    } else if (isPower5) {
      diagram = { chord: chordName, frets: [-1, f, f + 2, f + 2, -1, -1], fingers: [0, 1, 3, 4, 0, 0], base_fret: f };
    } else if (isMinor && isSixth) {
      diagram = { chord: chordName, frets: [-1, f, f + 2, f + 2, f + 1, f + 2], fingers: [0, 1, 2, 3, 1, 4], base_fret: f };
    } else if (isSixth) {
      diagram = { chord: chordName, frets: [-1, f, f + 2, f + 2, f + 2, f + 2], fingers: [0, 1, 2, 3, 3, 4], base_fret: f };
    } else if (isAdd9) {
      diagram = { chord: chordName, frets: [-1, f, f + 2, f + 4, f + 2, f], fingers: [0, 1, 2, 4, 3, 1], base_fret: f };
    } else if (isMinor && isDom7) {
      diagram = { chord: chordName, frets: [-1, f, f + 2, f, f + 1, f], fingers: [0, 1, 3, 1, 2, 1], base_fret: f };
    } else if (isMinor) {
      diagram = { chord: chordName, frets: [-1, f, f + 2, f + 2, f + 1, f], fingers: [0, 1, 3, 4, 2, 1], base_fret: f };
    } else if (isMaj7) {
      diagram = { chord: chordName, frets: [-1, f, f + 2, f + 1, f + 2, f], fingers: [0, 1, 3, 2, 4, 1], base_fret: f };
    } else if (isDom7 && isSus4) {
      diagram = { chord: chordName, frets: [-1, f, f + 2, f, f + 3, f], fingers: [0, 1, 2, 1, 4, 1], base_fret: f };
    } else if (isDom7) {
      diagram = { chord: chordName, frets: [-1, f, f + 2, f, f + 2, f], fingers: [0, 1, 3, 1, 4, 1], base_fret: f };
    } else if (isSus4) {
      diagram = { chord: chordName, frets: [-1, f, f + 2, f + 2, f + 3, f], fingers: [0, 1, 2, 3, 4, 1], base_fret: f };
    } else if (isSus2) {
      diagram = { chord: chordName, frets: [-1, f, f + 2, f + 2, f, f], fingers: [0, 1, 3, 4, 1, 1], base_fret: f };
    } else {
      diagram = { chord: chordName, frets: [-1, f, f + 2, f + 2, f + 2, f], fingers: [0, 1, 2, 3, 4, 1], base_fret: f };
    }
  } else {
    // E-shape movable form on string 6 at fret f
    const f = eFret;
    if (isDim7) {
      diagram = { chord: chordName, frets: [f, -1, f - 1, f, f - 1, -1], fingers: [2, 0, 1, 4, 1, 0], base_fret: Math.max(1, f - 1) };
    } else if (isHalfDim) {
      diagram = { chord: chordName, frets: [f, -1, f, f, f - 1, -1], fingers: [2, 0, 3, 4, 1, 0], base_fret: Math.max(1, f - 1) };
      if (f <= 1) {
        diagram = { chord: chordName, frets: [f, f + 1, f, f, -1, -1], fingers: [1, 2, 3, 4, 0, 0], base_fret: f };
      }
    } else if (isDim) {
      diagram = { chord: chordName, frets: [f, f + 1, f + 2, f, -1, -1], fingers: [1, 2, 4, 1, 0, 0], base_fret: f };
    } else if (isAug) {
      diagram = { chord: chordName, frets: [f, f + 3, f + 2, f + 1, f + 1, -1], fingers: [1, 4, 3, 2, 2, 0], base_fret: f };
    } else if (isPower5) {
      diagram = { chord: chordName, frets: [f, f + 2, f + 2, -1, -1, -1], fingers: [1, 3, 4, 0, 0, 0], base_fret: f };
    } else if (isMinor && isSixth) {
      diagram = { chord: chordName, frets: [f, f + 2, f - 1, f, f, f], fingers: [2, 4, 1, 2, 2, 2], base_fret: Math.max(1, f - 1) };
    } else if (isSixth) {
      diagram = { chord: chordName, frets: [f, f + 2, f - 1, f + 1, f, f], fingers: [2, 4, 1, 3, 2, 2], base_fret: Math.max(1, f - 1) };
    } else if (isAdd9) {
      diagram = { chord: chordName, frets: [f, f + 2, f + 4, f + 1, f, f], fingers: [1, 3, 4, 2, 1, 1], base_fret: f };
    } else if (isMinor && isDom7) {
      diagram = { chord: chordName, frets: [f, f + 2, f, f, f, f], fingers: [1, 3, 1, 1, 1, 1], base_fret: f };
    } else if (isMinor) {
      diagram = { chord: chordName, frets: [f, f + 2, f + 2, f, f, f], fingers: [1, 3, 4, 1, 1, 1], base_fret: f };
    } else if (isMaj7) {
      diagram = { chord: chordName, frets: [f, -1, f + 1, f + 1, f, -1], fingers: [1, 0, 3, 4, 2, 0], base_fret: f };
    } else if (isDom7 && isSus4) {
      diagram = { chord: chordName, frets: [f, f + 2, f, f + 2, f, f], fingers: [1, 3, 1, 4, 1, 1], base_fret: f };
    } else if (isDom7) {
      diagram = { chord: chordName, frets: [f, f + 2, f, f + 1, f, f], fingers: [1, 3, 1, 2, 1, 1], base_fret: f };
    } else if (isSus4) {
      diagram = { chord: chordName, frets: [f, f + 2, f + 2, f + 2, f, f], fingers: [1, 2, 3, 4, 1, 1], base_fret: f };
    } else {
      diagram = { chord: chordName, frets: [f, f + 2, f + 2, f + 1, f, f], fingers: [1, 3, 4, 2, 1, 1], base_fret: f };
    }
  }

  if (parsed.bassIndex !== null && parsed.bassIndex !== parsed.rootIndex) {
    return applySlashBassToDiagram(diagram, parsed.bassIndex);
  }
  return diagram;
}

/**
 * Convert a ChordDiagram's sounded strings to sorted MIDI note numbers (standard E tuning, capo 0).
 */
export function chordDiagramToMidiNotes(diagram: ChordDiagram): number[] {
  const midis: number[] = [];
  diagram.frets.forEach((fret, idx) => {
    if (fret >= 0 && idx < OPEN_STRING_MIDIS.length) {
      midis.push(OPEN_STRING_MIDIS[idx] + fret);
    }
  });
  return midis;
}

export interface CapoSuggestion {
  capo: number;
  shapeKey: string;
  label: string;
  openChordRatio: number;
}

const EASY_OPEN_TRIADS = new Set([
  "C",
  "G",
  "D",
  "A",
  "E",
  "Am",
  "Em",
  "Dm",
]);

const SEMI_OPEN_TRIADS = new Set(["F", "B"]);

/**
 * Compute the best guitar Capo position (0..7) for a chord progression & optional key signature
 * to maximize open guitar shapes (C, G, D, A, E, Am, Em, Dm).
 */
export function suggestBestCapo(
  chords: string[],
  keySignature?: string
): CapoSuggestion {
  const validChords = chords.filter((c) => parseChordSymbol(c) !== null);

  // Extract root key (e.g., "Eb Major" -> "Eb", "G# Minor" -> "G#m")
  let keyRoot = "";
  let keyIsMinor = false;
  if (keySignature) {
    const kMatch = keySignature.trim().match(/^([A-G][#b]?)\s*(min|minor|m\b)?/i);
    if (kMatch) {
      keyRoot = kMatch[1];
      keyIsMinor = Boolean(kMatch[2]);
    }
  }
  if (!keyRoot && validChords.length > 0) {
    const first = parseChordSymbol(validChords[0]);
    if (first) {
      keyRoot = first.root;
      keyIsMinor =
        first.quality.toLowerCase().startsWith("m") &&
        !first.quality.toLowerCase().startsWith("maj");
    }
  }
  if (!keyRoot) keyRoot = "G";

  let bestCapo = 0;
  let bestScore = -Infinity;
  let bestOpenRatio = 0;

  for (let capo = 0; capo <= 7; capo++) {
    let easyCount = 0;
    let score = 0;

    if (validChords.length > 0) {
      for (const ch of validChords) {
        const shaped = simplifyChordToTriad(transposeChord(ch, -capo, false));
        if (EASY_OPEN_TRIADS.has(shaped)) {
          easyCount++;
          score += 3;
        } else if (SEMI_OPEN_TRIADS.has(shaped)) {
          score += 1;
        } else {
          score -= 2;
        }
      }
      score /= validChords.length;
    }

    // Bonus if the tonic shape itself is an easy open guitar key
    const tonicShape = `${transposeNoteName(keyRoot, -capo, false)}${keyIsMinor ? "m" : ""}`;
    if (EASY_OPEN_TRIADS.has(tonicShape)) {
      score += 1.25;
    }

    // Slight preference for lower capo frets (and Capo 0 when already open)
    score -= capo * 0.14;

    if (score > bestScore) {
      bestScore = score;
      bestCapo = capo;
      bestOpenRatio = validChords.length > 0 ? easyCount / validChords.length : 1;
    }
  }

  const shapeRoot = transposeNoteName(keyRoot, -bestCapo, false);
  const shapeKey = `${shapeRoot}${keyIsMinor ? "m" : ""}`;
  const label =
    bestCapo > 0
      ? `Capo ${bestCapo} · Mainkan bentuk ${shapeKey}`
      : `Open (Capo 0) · Bentuk ${shapeKey}`;

  return {
    capo: bestCapo,
    shapeKey,
    label,
    openChordRatio: bestOpenRatio,
  };
}
