/**
 * Music Theory Phase 3 Engine — Ear Training Questions, CAGED System Shapes,
 * and Comprehensive Bilingual Guitar Theory Cheat Sheet.
 */

import { CHROMATIC_SHARP } from "./music-theory";

// ============================================================================
// Ear Training — Intervals & Chord Qualities
// ============================================================================

export interface IntervalItem {
  id: string;
  semitones: number;
  shortLabel: string;
  nameEn: string;
  nameId: string;
  songHint: string;
  beginner: boolean;
}

export const INTERVAL_ITEMS: IntervalItem[] = [
  { id: "m2", semitones: 1, shortLabel: "m2", nameEn: "Minor 2nd", nameId: "Sekon Kecil (½)", songHint: "Jaws Theme", beginner: false },
  { id: "M2", semitones: 2, shortLabel: "M2", nameEn: "Major 2nd", nameId: "Sekon Besar (1)", songHint: "Happy Birthday", beginner: true },
  { id: "m3", semitones: 3, shortLabel: "m3", nameEn: "Minor 3rd", nameId: "Terts Kecil (1½)", songHint: "Smoke on the Water", beginner: true },
  { id: "M3", semitones: 4, shortLabel: "M3", nameEn: "Major 3rd", nameId: "Terts Besar (2)", songHint: "When the Saints", beginner: true },
  { id: "P4", semitones: 5, shortLabel: "P4", nameEn: "Perfect 4th", nameId: "Kuart Murni (2½)", songHint: "Here Comes the Bride", beginner: true },
  { id: "TT", semitones: 6, shortLabel: "TT", nameEn: "Tritone (b5)", nameId: "Triton (3)", songHint: "The Simpsons", beginner: false },
  { id: "P5", semitones: 7, shortLabel: "P5", nameEn: "Perfect 5th", nameId: "Kuint Murni (3½)", songHint: "Star Wars / Twinkle", beginner: true },
  { id: "m6", semitones: 8, shortLabel: "m6", nameEn: "Minor 6th", nameId: "Sekst Kecil (4)", songHint: "The Entertainer", beginner: false },
  { id: "M6", semitones: 9, shortLabel: "M6", nameEn: "Major 6th", nameId: "Sekst Besar (4½)", songHint: "My Bonnie", beginner: false },
  { id: "m7", semitones: 10, shortLabel: "m7", nameEn: "Minor 7th", nameId: "Septim Kecil (5)", songHint: "Somewhere (West Side Story)", beginner: false },
  { id: "M7", semitones: 11, shortLabel: "M7", nameEn: "Major 7th", nameId: "Septim Besar (5½)", songHint: "Take On Me (chorus)", beginner: false },
  { id: "P8", semitones: 12, shortLabel: "P8", nameEn: "Octave", nameId: "Oktaf (6)", songHint: "Somewhere Over the Rainbow", beginner: true },
];

export interface ChordQuizQuality {
  id: string;
  suffix: string;
  nameEn: string;
  nameId: string;
  hintEn: string;
  hintId: string;
  beginner: boolean;
}

export const CHORD_QUIZ_QUALITIES: ChordQuizQuality[] = [
  { id: "maj", suffix: "", nameEn: "Major", nameId: "Mayor", hintEn: "Bright & happy", hintId: "Ceria & terang", beginner: true },
  { id: "min", suffix: "m", nameEn: "Minor", nameId: "Minor", hintEn: "Sad & warm", hintId: "Sedih & hangat", beginner: true },
  { id: "dim", suffix: "dim", nameEn: "Diminished", nameId: "Diminished", hintEn: "Tense & eerie", hintId: "Tegang & gantung", beginner: true },
  { id: "sus4", suffix: "sus4", nameEn: "Sus4", nameId: "Sus4", hintEn: "Floating, wants to resolve", hintId: "Mengambang menunggu resolusi", beginner: true },
  { id: "7", suffix: "7", nameEn: "Dominant 7", nameId: "Dominan 7", hintEn: "Bluesy pull", hintId: "Bluesy & menarik", beginner: false },
  { id: "maj7", suffix: "maj7", nameEn: "Major 7", nameId: "Mayor 7", hintEn: "Lush & nostalgic", hintId: "Lembut & romantis", beginner: false },
  { id: "m7", suffix: "m7", nameEn: "Minor 7", nameId: "Minor 7", hintEn: "Smooth & jazzy", hintId: "Santai & jazzy", beginner: false },
];

export interface EarQuizQuestion {
  mode: "interval" | "chord";
  correctId: string;
  rootMidi: number; // e.g. 48..58 (C3..A#3)
  secondMidi?: number; // for interval mode
  chordSymbol?: string; // for chord mode
  optionIds: string[];
}

export function generateEarQuestion(
  mode: "interval" | "chord",
  difficulty: "beginner" | "pro",
  rng: () => number = Math.random
): EarQuizQuestion {
  const rootOffset = Math.floor(rng() * 12);
  const rootMidi = 48 + rootOffset; // C3..B3 comfortable guitar range

  if (mode === "interval") {
    const pool = INTERVAL_ITEMS.filter((i) => (difficulty === "beginner" ? i.beginner : true));
    const chosen = pool[Math.floor(rng() * pool.length)];
    return {
      mode: "interval",
      correctId: chosen.id,
      rootMidi,
      secondMidi: rootMidi + chosen.semitones,
      optionIds: pool.map((i) => i.id),
    };
  }

  const pool = CHORD_QUIZ_QUALITIES.filter((q) => (difficulty === "beginner" ? q.beginner : true));
  const chosen = pool[Math.floor(rng() * pool.length)];
  const rootName = CHROMATIC_SHARP[rootOffset];
  return {
    mode: "chord",
    correctId: chosen.id,
    rootMidi,
    chordSymbol: `${rootName}${chosen.suffix}`,
    optionIds: pool.map((q) => q.id),
  };
}

// ============================================================================
// CAGED System — 5 Movable Major Chord Shapes
// ============================================================================

export type CagedLetter = "C" | "A" | "G" | "E" | "D";

export interface CagedShape {
  letter: CagedLetter;
  openRootPc: number; // C=0, A=9, G=7, E=4, D=2
  /** Base relative fret offsets ordered string 6 -> 1 (-1 = muted, 0 = open/barre line) */
  baseFrets: [number, number, number, number, number, number];
  /** Which strings (1..6) hold the root note */
  rootStrings: number[];
  anchorString: number; // lowest root string (e.g. 5 for C/A, 6 for G/E, 4 for D)
  tipEn: string;
  tipId: string;
}

export const CAGED_SHAPES: CagedShape[] = [
  {
    letter: "C",
    openRootPc: 0,
    baseFrets: [-1, 3, 2, 0, 1, 0],
    rootStrings: [5, 2],
    anchorString: 5,
    tipEn: "Root sits on strings 5 & 2. Slide up with an index barre on the open frets.",
    tipId: "Root berada di senar 5 & 2. Geser ke atas sambil menahan fret dasar pakai telunjuk (barre).",
  },
  {
    letter: "A",
    openRootPc: 9,
    baseFrets: [-1, 0, 2, 2, 2, 0],
    rootStrings: [5, 3],
    anchorString: 5,
    tipEn: "The classic 5th-string barre chord! Move up 2 frets for B, 3 for C, 5 for D.",
    tipId: "Bentuk barre chord senar 5 paling populer! Geser ke fret 2 = B, fret 3 = C, fret 5 = D.",
  },
  {
    letter: "G",
    openRootPc: 7,
    baseFrets: [3, 2, 0, 0, 0, 3],
    rootStrings: [6, 3, 1],
    anchorString: 6,
    tipEn: "Connects A-shape and E-shape. Great for partial 3- or 4-string acoustic voicings.",
    tipId: "Menghubungkan bentuk A dan E. Sering dipakai sebagian (3–4 senar) untuk chord manis.",
  },
  {
    letter: "E",
    openRootPc: 4,
    baseFrets: [0, 2, 2, 1, 0, 0],
    rootStrings: [6, 4, 1],
    anchorString: 6,
    tipEn: "The #1 6th-string barre chord (e.g. fret 1 = F, fret 3 = G, fret 5 = A).",
    tipId: "Bentuk barre chord senar 6 paling wajib (fret 1 = F, fret 3 = G, fret 5 = A).",
  },
  {
    letter: "D",
    openRootPc: 2,
    baseFrets: [-1, -1, 0, 2, 3, 2],
    rootStrings: [4, 2],
    anchorString: 4,
    tipEn: "Bright high-register triad shape centered on strings 4–1.",
    tipId: "Triad register tinggi yang terang di senar 4–1, cocok untuk strumming akustik & fill.",
  },
];

export interface ResolvedCagedShape {
  shape: CagedShape;
  chordSymbol: string;
  shiftFrets: number; // barre position (0 = open position)
  frets: [number, number, number, number, number, number];
}

export function resolveCagedShape(
  letter: CagedLetter,
  targetRootPc: number
): ResolvedCagedShape {
  const shape = CAGED_SHAPES.find((s) => s.letter === letter) || CAGED_SHAPES[0];
  const shiftFrets = (((targetRootPc - shape.openRootPc) % 12) + 12) % 12;
  const frets = shape.baseFrets.map((f) => (f < 0 ? -1 : f + shiftFrets)) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return {
    shape,
    chordSymbol: CHROMATIC_SHARP[((targetRootPc % 12) + 12) % 12],
    shiftFrets,
    frets,
  };
}

// ============================================================================
// Bilingual Guitar Theory Cheat Sheet
// ============================================================================

export interface CheatSheetItem {
  id: string;
  titleEn: string;
  titleId: string;
  tagEn: string;
  tagId: string;
  bodyEn: string;
  bodyId: string;
  formula?: string;
}

export const CHEAT_SHEET_ITEMS: CheatSheetItem[] = [
  {
    id: "steps",
    titleEn: "Half-Step vs Whole-Step",
    titleId: "Jarak ½ Nada vs 1 Nada",
    tagEn: "Basics",
    tagId: "Dasar",
    formula: "1 fret = ½ step (H)  ·  2 frets = 1 step (W)",
    bodyEn:
      "Every adjacent fret on guitar is a half-step (semitone). Two frets make a whole-step. Only E–F and B–C are naturally 1 fret apart without a sharp/flat in between.",
    bodyId:
      "Setiap 1 fret bersebelahan di gitar bernilai ½ nada (semitone). 2 fret = 1 nada penuh. Hanya pasangan E–F dan B–C yang berjarak ½ nada secara alami tanpa #/♭ di antaranya.",
  },
  {
    id: "enharmonic",
    titleEn: "Sharps (#), Flats (♭) & Enharmonics",
    titleId: "Kres (#), Mol (♭) & Enharmonik",
    tagEn: "Basics",
    tagId: "Dasar",
    formula: "C# = Db  ·  D# = Eb  ·  F# = Gb  ·  G# = Ab  ·  A# = Bb",
    bodyEn:
      "Sharp (#) raises a note by 1 fret; Flat (♭) lowers it by 1 fret. Enharmonic notes sound identical on guitar even though they are spelled differently depending on key.",
    bodyId:
      "Tanda # (kres) menaikkan nada 1 fret, tanda ♭ (mol) menurunkan 1 fret. Nada enharmonik memiliki bunyi yang sama persis di gitar, hanya beda penulisan sesuai tanda mula kunci.",
  },
  {
    id: "major_minor",
    titleEn: "Major vs Natural Minor Formula",
    titleId: "Rumus Mayor vs Minor Natural",
    tagEn: "Scales",
    tagId: "Tangga Nada",
    formula: "Major: 1-1-½-1-1-1-½   |   Minor: 1-½-1-1-½-1-1",
    bodyEn:
      "Every Major key shares its notes with its Relative Minor (3 semitones / frets down). For example, C Major and A Minor contain the exact same 7 notes: C D E F G A B.",
    bodyId:
      "Setiap kunci Mayor memiliki Minor Relatif (turun 3 fret / 3 semitone) dengan isi nada yang persis sama. Contoh: C Mayor dan A Minor sama-sama memakai nada C D E F G A B.",
  },
  {
    id: "pentatonic",
    titleEn: "Pentatonic & Blues Formula",
    titleId: "Rumus Pentatonik & Blues",
    tagEn: "Lead Guitar",
    tagId: "Solo Gitar",
    formula: "Min Pent: R b3 4 5 b7  |  Blues: R b3 4 b5 5 b7",
    bodyEn:
      "Pentatonic simply removes the 2 tense half-step notes from Major/Minor so almost every note clashes less. Adding the b5 turns Minor Pentatonic into the Blues scale.",
    bodyId:
      "Pentatonik menghapus 2 nada yang rawan 'fals' dari tangga nada 7 nada sehingga jauh lebih aman untuk improvisasi. Tambahkan nada b5 untuk mendapatkan Blues Scale.",
  },
  {
    id: "modes",
    titleEn: "The 7 Modes at a Glance",
    titleId: "Ringkasan 7 Mode Diatonik",
    tagEn: "Modes",
    tagId: "Mode",
    formula: "I Ionian · ii Dorian · iii Phrygian · IV Lydian · V Mixolydian · vi Aeolian · vii Locrian",
    bodyEn:
      "Ionian = happy major. Dorian = groovy minor (nat 6). Phrygian = dark Spanish (b2). Lydian = dreamy major (#4). Mixolydian = bluesy dominant (b7). Aeolian = sad minor. Locrian = unstable (b2, b5).",
    bodyId:
      "Ionian = mayor ceria. Dorian = minor groovy (nada 6 natural). Phrygian = gelap/Spanyol (b2). Lydian = mengawang/sinematik (#4). Mixolydian = dominan santai (b7). Aeolian = minor sedih. Locrian = tegang (b2, b5).",
  },
  {
    id: "roman",
    titleEn: "Roman Numerals & Harmony Functions",
    titleId: "Angka Romawi & Fungsi Harmoni",
    tagEn: "Harmony",
    tagId: "Harmoni",
    formula: "Tonic: I, iii, vi  ·  Subdom: ii, IV  ·  Dominant: V, vii°",
    bodyEn:
      "Uppercase numerals (I, IV, V) are Major chords; lowercase (ii, iii, vi) are minor. Tonic feels like home, Subdominant builds motion, and Dominant pulls strongly back to Tonic.",
    bodyId:
      "Huruf besar (I, IV, V) = chord Mayor; huruf kecil (ii, iii, vi) = minor. Tonika terasa 'pulang', Subdominan membawa gerakan, dan Dominan menarik kuat kembali ke Tonika.",
  },
  {
    id: "capo",
    titleEn: "Capo & Easy Transposing",
    titleId: "Teori Capo & Transpose Cepat",
    tagEn: "Practical",
    tagId: "Praktis",
    formula: "Sounding Key = Chord Shape + Capo Fret",
    bodyEn:
      "Each fret of a capo raises the sounding pitch by 1 semitone. Playing G-shape chords with Capo 2 sounds like A Major; playing C-shape with Capo 4 sounds like E Major.",
    bodyId:
      "Setiap fret capo menaikkan nada asli sebesar 1 semitone (½ nada). Main bentuk chord G dengan Capo 2 = bunyi asli A Mayor; bentuk C dengan Capo 4 = bunyi asli E Mayor.",
  },
  {
    id: "time_sig",
    titleEn: "Common Time Signatures",
    titleId: "Birama yang Paling Sering Dipakai",
    tagEn: "Rhythm",
    tagId: "Ritme",
    formula: "4/4 (Pop/Rock) · 3/4 (Waltz) · 6/8 (Slow Ballad) · 12/8 (Blues)",
    bodyEn:
      "Top number = beats per bar. Bottom number = which note gets 1 beat. 6/8 and 12/8 group beats in lilting threes (1-2-3, 4-5-6) giving slow acoustic ballads their swing.",
    bodyId:
      "Angka atas = jumlah ketukan per birama. Angka bawah = nilai not 1 ketuk. Birama 6/8 & 12/8 mengelompokkan ketukan bertiga (1-2-3, 4-5-6) khas balada akustik & blues.",
  },
];
