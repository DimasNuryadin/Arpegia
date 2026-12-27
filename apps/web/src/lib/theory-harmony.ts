/**
 * Music Harmony Engine (Phase 2) — Circle of Fifths, Chord Construction Formulas,
 * and Popular Chord Progression Generator.
 */

import { CHROMATIC_FLAT, CHROMATIC_SHARP } from "./music-theory";

export interface CircleKeyEntry {
  index: number; // 0..11 clockwise starting at C (12 o'clock)
  majorLabel: string;
  majorPc: number;
  minorLabel: string;
  minorPc: number;
  accidentalsCount: number; // positive = sharps, negative = flats
  signatureText: string; // e.g. "0", "1♯ (F♯)", "2♭ (B♭, E♭)"
  useSharps: boolean;
}

export const CIRCLE_OF_FIFTHS: CircleKeyEntry[] = [
  { index: 0, majorLabel: "C", majorPc: 0, minorLabel: "Am", minorPc: 9, accidentalsCount: 0, signatureText: "0", useSharps: true },
  { index: 1, majorLabel: "G", majorPc: 7, minorLabel: "Em", minorPc: 4, accidentalsCount: 1, signatureText: "1♯ (F♯)", useSharps: true },
  { index: 2, majorLabel: "D", majorPc: 2, minorLabel: "Bm", minorPc: 11, accidentalsCount: 2, signatureText: "2♯ (F♯, C♯)", useSharps: true },
  { index: 3, majorLabel: "A", majorPc: 9, minorLabel: "F#m", minorPc: 6, accidentalsCount: 3, signatureText: "3♯ (F♯, C♯, G♯)", useSharps: true },
  { index: 4, majorLabel: "E", majorPc: 4, minorLabel: "C#m", minorPc: 1, accidentalsCount: 4, signatureText: "4♯ (F♯, C♯, G♯, D♯)", useSharps: true },
  { index: 5, majorLabel: "B", majorPc: 11, minorLabel: "G#m", minorPc: 8, accidentalsCount: 5, signatureText: "5♯ (F♯, C♯, G♯, D♯, A♯)", useSharps: true },
  { index: 6, majorLabel: "F#", majorPc: 6, minorLabel: "Ebm", minorPc: 3, accidentalsCount: 6, signatureText: "6♯ / 6♭", useSharps: true },
  { index: 7, majorLabel: "Db", majorPc: 1, minorLabel: "Bbm", minorPc: 10, accidentalsCount: -5, signatureText: "5♭ (B♭, E♭, A♭, D♭, G♭)", useSharps: false },
  { index: 8, majorLabel: "Ab", majorPc: 8, minorLabel: "Fm", minorPc: 5, accidentalsCount: -4, signatureText: "4♭ (B♭, E♭, A♭, D♭)", useSharps: false },
  { index: 9, majorLabel: "Eb", majorPc: 3, minorLabel: "Cm", minorPc: 0, accidentalsCount: -3, signatureText: "3♭ (B♭, E♭, A♭)", useSharps: false },
  { index: 10, majorLabel: "Bb", majorPc: 10, minorLabel: "Gm", minorPc: 7, accidentalsCount: -2, signatureText: "2♭ (B♭, E♭)", useSharps: false },
  { index: 11, majorLabel: "F", majorPc: 5, minorLabel: "Dm", minorPc: 2, accidentalsCount: -1, signatureText: "1♭ (B♭)", useSharps: false },
];

export interface DiatonicSeventhChord {
  degree: string;
  triad: string;
  seventh: string;
  roleEn: string;
  roleId: string;
  functionGroup: "tonic" | "subdominant" | "dominant";
}

function pcName(pc: number, useSharps: boolean): string {
  const arr = useSharps ? CHROMATIC_SHARP : CHROMATIC_FLAT;
  return arr[((pc % 12) + 12) % 12];
}

export function getKeyDiatonicTable(
  entry: CircleKeyEntry,
  mode: "major" | "minor"
): DiatonicSeventhChord[] {
  const r = mode === "major" ? entry.majorPc : entry.minorPc;
  const s = entry.useSharps;
  const n = (off: number) => pcName(r + off, s);

  if (mode === "major") {
    return [
      { degree: "I", triad: n(0), seventh: `${n(0)}maj7`, roleEn: "Tonic (Home)", roleId: "Tonika (Rumah)", functionGroup: "tonic" },
      { degree: "ii", triad: `${n(2)}m`, seventh: `${n(2)}m7`, roleEn: "Subdominant", roleId: "Subdominan", functionGroup: "subdominant" },
      { degree: "iii", triad: `${n(4)}m`, seventh: `${n(4)}m7`, roleEn: "Tonic Ext.", roleId: "Tonika Sekunder", functionGroup: "tonic" },
      { degree: "IV", triad: n(5), seventh: `${n(5)}maj7`, roleEn: "Subdominant", roleId: "Subdominan", functionGroup: "subdominant" },
      { degree: "V", triad: n(7), seventh: `${n(7)}7`, roleEn: "Dominant", roleId: "Dominan (Tarik)", functionGroup: "dominant" },
      { degree: "vi", triad: `${n(9)}m`, seventh: `${n(9)}m7`, roleEn: "Rel. Minor", roleId: "Minor Relatif", functionGroup: "tonic" },
      { degree: "vii°", triad: `${n(11)}dim`, seventh: `${n(11)}m7b5`, roleEn: "Leading", roleId: "Leading Tone", functionGroup: "dominant" },
    ];
  }

  return [
    { degree: "i", triad: `${n(0)}m`, seventh: `${n(0)}m7`, roleEn: "Tonic (Home)", roleId: "Tonika (Rumah)", functionGroup: "tonic" },
    { degree: "ii°", triad: `${n(2)}dim`, seventh: `${n(2)}m7b5`, roleEn: "Subdominant", roleId: "Subdominan", functionGroup: "subdominant" },
    { degree: "III", triad: n(3), seventh: `${n(3)}maj7`, roleEn: "Rel. Major", roleId: "Mayor Relatif", functionGroup: "tonic" },
    { degree: "iv", triad: `${n(5)}m`, seventh: `${n(5)}m7`, roleEn: "Subdominant", roleId: "Subdominan", functionGroup: "subdominant" },
    { degree: "v", triad: `${n(7)}m`, seventh: `${n(7)}m7`, roleEn: "Minor Dom.", roleId: "Dominan Minor", functionGroup: "dominant" },
    { degree: "VI", triad: n(8), seventh: `${n(8)}maj7`, roleEn: "Submediant", roleId: "Submedian", functionGroup: "subdominant" },
    { degree: "VII", triad: n(10), seventh: `${n(10)}7`, roleEn: "Subtonic", roleId: "Subtonika", functionGroup: "dominant" },
  ];
}

/**
 * Returns the Circle of Fifths neighbor indices for a selected key index
 * (IV sits counter-clockwise -1, V sits clockwise +1).
 */
export function getCircleNeighbors(index: number): {
  subdominantIdx: number;
  dominantIdx: number;
} {
  return {
    subdominantIdx: (index + 11) % 12,
    dominantIdx: (index + 1) % 12,
  };
}

// ============================================================================
// Chord Formula Builder
// ============================================================================

export interface ChordFormula {
  id: string;
  symbol: string; // appended to root, e.g. "maj7", "m7", "dim"
  nameEn: string;
  nameId: string;
  intervals: number[]; // semitones from root (can exceed 11 for extensions like 9)
  intervalNames: string[];
  moodEn: string;
  moodId: string;
}

export const CHORD_FORMULAS: ChordFormula[] = [
  { id: "maj", symbol: "", nameEn: "Major Triad", nameId: "Mayor Triad", intervals: [0, 4, 7], intervalNames: ["R", "M3", "P5"], moodEn: "Happy, bright, resolved", moodId: "Ceria, terang, stabil" },
  { id: "min", symbol: "m", nameEn: "Minor Triad", nameId: "Minor Triad", intervals: [0, 3, 7], intervalNames: ["R", "m3", "P5"], moodEn: "Sad, moody, introspective", moodId: "Sedih, hangat, reflektif" },
  { id: "dim", symbol: "dim", nameEn: "Diminished", nameId: "Diminished", intervals: [0, 3, 6], intervalNames: ["R", "m3", "b5"], moodEn: "Tense, unstable, dramatic", moodId: "Tegang, dramatis, gantung" },
  { id: "aug", symbol: "aug", nameEn: "Augmented", nameId: "Augmented", intervals: [0, 4, 8], intervalNames: ["R", "M3", "#5"], moodEn: "Dreamy, unresolved lift", moodId: "Mengambang, misterius" },
  { id: "sus2", symbol: "sus2", nameEn: "Suspended 2", nameId: "Sus2", intervals: [0, 2, 7], intervalNames: ["R", "M2", "P5"], moodEn: "Open, airy, modern pop", moodId: "Lega, modern, atmosferik" },
  { id: "sus4", symbol: "sus4", nameEn: "Suspended 4", nameId: "Sus4", intervals: [0, 5, 7], intervalNames: ["R", "P4", "P5"], moodEn: "Expectant, wanting to resolve", moodId: "Menggantung, ingin kembali ke 3" },
  { id: "7", symbol: "7", nameEn: "Dominant 7th", nameId: "Dominan 7", intervals: [0, 4, 7, 10], intervalNames: ["R", "M3", "P5", "b7"], moodEn: "Bluesy tension, pulls to I", moodId: "Bluesy, kuat menarik ke chord I" },
  { id: "maj7", symbol: "maj7", nameEn: "Major 7th", nameId: "Mayor 7", intervals: [0, 4, 7, 11], intervalNames: ["R", "M3", "P5", "M7"], moodEn: "Lush, nostalgic, neo-soul", moodId: "Lembut, romantis, neo-soul" },
  { id: "m7", symbol: "m7", nameEn: "Minor 7th", nameId: "Minor 7", intervals: [0, 3, 7, 10], intervalNames: ["R", "m3", "P5", "b7"], moodEn: "Mellow, smooth, jazzy", moodId: "Santai, halus, nuansa jazz" },
  { id: "m7b5", symbol: "m7b5", nameEn: "Half-Diminished", nameId: "Half-Diminished", intervals: [0, 3, 6, 10], intervalNames: ["R", "m3", "b5", "b7"], moodEn: "Dark jazz ii°7 pull", moodId: "Jazz gelap untuk ii°7–V7–i" },
  { id: "add9", symbol: "add9", nameEn: "Add 9", nameId: "Add 9", intervals: [0, 4, 7, 14], intervalNames: ["R", "M3", "P5", "M9"], moodEn: "Sparkling acoustic shimmer", moodId: "Berbinar, manis untuk akustik" },
  { id: "9", symbol: "9", nameEn: "Dominant 9th", nameId: "Dominan 9", intervals: [0, 4, 7, 10, 14], intervalNames: ["R", "M3", "P5", "b7", "M9"], moodEn: "Funky, rich, expressive", moodId: "Funky, kaya, ekspresif" },
];

export interface BuiltChordNote {
  noteName: string;
  intervalName: string;
  midi: number;
  isRoot: boolean;
}

export function buildChordNotes(
  rootPc: number,
  formula: ChordFormula,
  useSharps = true
): { symbol: string; notes: BuiltChordNote[] } {
  const rootMidi = 48 + (((rootPc % 12) + 12) % 12); // C3..B3 comfortable guitar register
  const rootName = pcName(rootPc, useSharps);

  return {
    symbol: `${rootName}${formula.symbol}`,
    notes: formula.intervals.map((semitones, i) => ({
      noteName: pcName(rootPc + semitones, useSharps),
      intervalName: formula.intervalNames[i],
      midi: rootMidi + semitones,
      isRoot: semitones === 0,
    })),
  };
}

// ============================================================================
// Popular Chord Progressions Library
// ============================================================================

export interface ProgressionStepTemplate {
  roman: string;
  offset: number; // semitones from key root
  suffix: string; // "", "m", "7", "maj7", "m7", "dim"
}

export interface ProgressionTemplate {
  id: string;
  name: string;
  mode: "major" | "minor";
  genres: string;
  descEn: string;
  descId: string;
  recommendedScaleId: string;
  steps: ProgressionStepTemplate[];
}

export const PROGRESSION_TEMPLATES: ProgressionTemplate[] = [
  {
    id: "pop_axis",
    name: "I – V – vi – IV",
    mode: "major",
    genres: "Pop, Rock, Worship",
    descEn: "The most famous 4-chord progression in modern pop history.",
    descId: "Progresi 4 chord paling terkenal dalam sejarah musik pop modern.",
    recommendedScaleId: "major_pentatonic",
    steps: [
      { roman: "I", offset: 0, suffix: "" },
      { roman: "V", offset: 7, suffix: "" },
      { roman: "vi", offset: 9, suffix: "m" },
      { roman: "IV", offset: 5, suffix: "" },
    ],
  },
  {
    id: "ballad_6415",
    name: "vi – IV – I – V",
    mode: "major",
    genres: "Pop Ballad, Indie, Acoustic",
    descEn: "Starts on the relative minor for an emotional, cinematic opening.",
    descId: "Dimulai dari chord minor relatif agar terasa emosional & syahdu.",
    recommendedScaleId: "major_pentatonic",
    steps: [
      { roman: "vi", offset: 9, suffix: "m" },
      { roman: "IV", offset: 5, suffix: "" },
      { roman: "I", offset: 0, suffix: "" },
      { roman: "V", offset: 7, suffix: "" },
    ],
  },
  {
    id: "jazz_251",
    name: "ii7 – V7 – Imaj7",
    mode: "major",
    genres: "Jazz, Neo-Soul, Lo-Fi, Bossa",
    descEn: "The core harmonic turnaround of jazz and sophisticated pop.",
    descId: "Fondasi harmoni utama jazz, neo-soul, dan lo-fi yang terdengar mahal.",
    recommendedScaleId: "major",
    steps: [
      { roman: "ii7", offset: 2, suffix: "m7" },
      { roman: "V7", offset: 7, suffix: "7" },
      { roman: "Imaj7", offset: 0, suffix: "maj7" },
      { roman: "Imaj7", offset: 0, suffix: "maj7" },
    ],
  },
  {
    id: "blues_145",
    name: "I7 – IV7 – V7 – I7",
    mode: "major",
    genres: "Blues, Classic Rock, Funk",
    descEn: "Raw dominant-7th backbone for blues jamming and pentatonic soloing.",
    descId: "Tulang punggung blues klasik — paling seru untuk solo Blues Scale.",
    recommendedScaleId: "blues_minor",
    steps: [
      { roman: "I7", offset: 0, suffix: "7" },
      { roman: "IV7", offset: 5, suffix: "7" },
      { roman: "V7", offset: 7, suffix: "7" },
      { roman: "I7", offset: 0, suffix: "7" },
    ],
  },
  {
    id: "royal_road",
    name: "IVmaj7 – V7 – iii7 – vi7",
    mode: "major",
    genres: "J-Pop, City Pop, Anime",
    descEn: "The iconic 'Royal Road' (Ōdō) progression with bittersweet lift.",
    descId: "Progresi 'Royal Road' khas J-Pop & City Pop yang manis dan nostaljik.",
    recommendedScaleId: "major",
    steps: [
      { roman: "IVmaj7", offset: 5, suffix: "maj7" },
      { roman: "V7", offset: 7, suffix: "7" },
      { roman: "iii7", offset: 4, suffix: "m7" },
      { roman: "vi7", offset: 9, suffix: "m7" },
    ],
  },
  {
    id: "doowop_1645",
    name: "I – vi – IV – V",
    mode: "major",
    genres: "50s Pop, Soul, Acoustic",
    descEn: "Timeless warm cycle heard in classic ballads and acoustic covers.",
    descId: "Siklus hangat abadi yang sering dipakai lagu balada klasik & akustik.",
    recommendedScaleId: "major_pentatonic",
    steps: [
      { roman: "I", offset: 0, suffix: "" },
      { roman: "vi", offset: 9, suffix: "m" },
      { roman: "IV", offset: 5, suffix: "" },
      { roman: "V", offset: 7, suffix: "" },
    ],
  },
  {
    id: "minor_epic",
    name: "i – VII – VI – VII",
    mode: "minor",
    genres: "Rock, Metal, Soundtrack",
    descEn: "Heroic descending minor rock loop ideal for Minor Pentatonic solos.",
    descId: "Loop rock minor epik yang paling pas untuk solo Pentatonik Minor.",
    recommendedScaleId: "minor_pentatonic",
    steps: [
      { roman: "i", offset: 0, suffix: "m" },
      { roman: "VII", offset: 10, suffix: "" },
      { roman: "VI", offset: 8, suffix: "" },
      { roman: "VII", offset: 10, suffix: "" },
    ],
  },
  {
    id: "minor_andalusian",
    name: "i – VII – VI – V7",
    mode: "minor",
    genres: "Flamenco, Classic Rock, Pop Minor",
    descEn: "Andalusian cadence descending smoothly to a fiery dominant V7.",
    descId: "Kadensa Andalusia yang turun mulus ke V7 — dramatis ala flamenco.",
    recommendedScaleId: "harmonic_minor",
    steps: [
      { roman: "i", offset: 0, suffix: "m" },
      { roman: "VII", offset: 10, suffix: "" },
      { roman: "VI", offset: 8, suffix: "" },
      { roman: "V7", offset: 7, suffix: "7" },
    ],
  },
];

export interface ResolvedProgressionStep {
  roman: string;
  chord: string;
}

export function resolveProgressionChords(
  template: ProgressionTemplate,
  keyRootPc: number,
  useSharps = true
): ResolvedProgressionStep[] {
  return template.steps.map((step) => ({
    roman: step.roman,
    chord: `${pcName(keyRootPc + step.offset, useSharps)}${step.suffix}`,
  }));
}
