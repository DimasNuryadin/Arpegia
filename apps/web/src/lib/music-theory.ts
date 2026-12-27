/**
 * Music Theory Engine for Arpegia (Zero-Dependency, Pure TypeScript)
 *
 * Covers Pentatonic, Blues, Diatonic Modes, Harmonic/Melodic Minor, and Exotic/Jazz
 * scales across any root (C–B) and any guitar tuning. Computes exact fretboard note
 * positions, 5 classic guitar box positions, interval labels, diatonic chords, and
 * playable ascending/descending sequences for Web Audio guitar synthesis.
 */

export const CHROMATIC_SHARP = [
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

export const CHROMATIC_FLAT = [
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

export const INTERVAL_LABELS: Record<number, string> = {
  0: "R",
  1: "b2",
  2: "2",
  3: "b3",
  4: "3",
  5: "4",
  6: "b5",
  7: "5",
  8: "b6",
  9: "6",
  10: "b7",
  11: "7",
};

export type ScaleCategory = "pentatonic" | "modes" | "minor" | "exotic";

export interface ScaleDefinition {
  id: string;
  name: string;
  nameId: string;
  category: ScaleCategory;
  intervals: number[]; // semitones from root (0..11)
  chordTones: number[]; // emphasized chord-tone intervals
  blueNotes?: number[]; // optional blue notes (e.g. b5 in blues)
  moodEn: string;
  moodId: string;
  summaryEn: string;
  summaryId: string;
  genres: string;
  diatonicMode?: "major" | "minor" | "harmonic_minor";
  /** Relative minor offset from root to align standard 5 pentatonic boxes (0 for minor, -3 for major) */
  boxAnchorOffset?: number;
}

export const SCALE_DEFINITIONS: ScaleDefinition[] = [
  // --- Pentatonic & Blues ---
  {
    id: "minor_pentatonic",
    name: "Minor Pentatonic",
    nameId: "Pentatonik Minor",
    category: "pentatonic",
    intervals: [0, 3, 5, 7, 10],
    chordTones: [0, 3, 7, 10],
    moodEn: "Soulful, expressive, rock-solid",
    moodId: "Soulful, ekspresif, paling aman untuk solo",
    summaryEn:
      "The #1 guitar soloing scale. Five notes with zero harsh half-steps, making almost every phrase sound musical over minor or blues progressions.",
    summaryId:
      "Tangga nada paling wajib untuk gitaris. Terdiri dari 5 nada tanpa jarak setengah yang tajam, sehingga hampir semua improvisasi di chord minor atau blues terdengar enak.",
    genres: "Rock, Blues, Pop, Funk, Soul",
    diatonicMode: "minor",
    boxAnchorOffset: 0,
  },
  {
    id: "major_pentatonic",
    name: "Major Pentatonic",
    nameId: "Pentatonik Mayor",
    category: "pentatonic",
    intervals: [0, 2, 4, 7, 9],
    chordTones: [0, 4, 7],
    moodEn: "Bright, uplifting, melodic",
    moodId: "Ceria, hangat, melodis",
    summaryEn:
      "Same finger shapes as the relative Minor Pentatonic, shifted down 3 frets (e.g. G Major Pentatonic uses E Minor Pentatonic boxes with G as root).",
    summaryId:
      "Bentuk box-nya sama persis dengan Pentatonik Minor relatifnya (turun 3 fret). Misalnya G Major Pentatonic memakai pola E Minor Pentatonic dengan nada pusat G.",
    genres: "Pop, Country, Acoustic, Gospel",
    diatonicMode: "major",
    boxAnchorOffset: -3,
  },
  {
    id: "blues_minor",
    name: "Minor Blues Scale",
    nameId: "Blues Minor",
    category: "pentatonic",
    intervals: [0, 3, 5, 6, 7, 10],
    chordTones: [0, 3, 7, 10],
    blueNotes: [6],
    moodEn: "Gritty, bluesy, tense",
    moodId: "Bluesy, menggigit, penuh tension",
    summaryEn:
      "Minor Pentatonic plus the famous 'blue note' (b5). Use b5 as a quick passing tone or bend into the 5th for classic blues grit.",
    summaryId:
      "Pentatonik Minor ditambah satu 'blue note' (b5). Gunakan b5 sebagai nada lewat atau bend menuju nada ke-5 agar terasa karakter blues klasik.",
    genres: "Blues, Classic Rock, Jazz, Funk",
    diatonicMode: "minor",
    boxAnchorOffset: 0,
  },
  {
    id: "blues_major",
    name: "Major Blues Scale",
    nameId: "Blues Mayor",
    category: "pentatonic",
    intervals: [0, 2, 3, 4, 7, 9],
    chordTones: [0, 4, 7],
    blueNotes: [3],
    moodEn: "Playful, vintage, jazzy",
    moodId: "Ceria, retro, manis dengan sentuhan blues",
    summaryEn:
      "Major Pentatonic with an added b3 passing tone. Slipping smoothly from b3 up to the major 3rd creates instant acoustic blues sweetness.",
    summaryId:
      "Pentatonik Mayor ditambah nada lewat b3. Slide cepat dari b3 ke nada 3 mayor langsung menghadirkan nuansa blues akustik yang manis.",
    genres: "Blues, Country, Soul, R&B",
    diatonicMode: "major",
    boxAnchorOffset: -3,
  },

  // --- Diatonic & Modes ---
  {
    id: "major",
    name: "Major (Ionian)",
    nameId: "Mayor (Ionian)",
    category: "modes",
    intervals: [0, 2, 4, 5, 7, 9, 11],
    chordTones: [0, 4, 7, 11],
    moodEn: "Happy, resolved, foundational",
    moodId: "Bahagia, stabil, pondasi teori musik",
    summaryEn:
      "The reference scale for all Western music theory (formula W-W-H-W-W-W-H). Chords and intervals are all measured against this scale.",
    summaryId:
      "Tangga nada acuan seluruh teori musik Barat (pola 1-1-½-1-1-1-½). Semua chord, mode, dan interval dihitung dari sini.",
    genres: "Pop, Classical, Acoustic, Worship",
    diatonicMode: "major",
  },
  {
    id: "natural_minor",
    name: "Natural Minor (Aeolian)",
    nameId: "Minor Natural (Aeolian)",
    category: "modes",
    intervals: [0, 2, 3, 5, 7, 8, 10],
    chordTones: [0, 3, 7, 10],
    moodEn: "Melancholic, emotional, dramatic",
    moodId: "Sedih, emosional, mendalam",
    summaryEn:
      "The 6th mode of the Major scale (W-H-W-W-H-W-W). Adds the 2nd and b6 notes to Minor Pentatonic for richer ballad storytelling.",
    summaryId:
      "Mode ke-6 dari tangga nada Mayor (pola 1-½-1-1-½-1-1). Menambahkan nada 2 dan b6 ke Pentatonik Minor untuk melodi balada yang lebih emosional.",
    genres: "Pop Ballad, Rock, Indie, Film Score",
    diatonicMode: "minor",
  },
  {
    id: "dorian",
    name: "Dorian Mode",
    nameId: "Mode Dorian",
    category: "modes",
    intervals: [0, 2, 3, 5, 7, 9, 10],
    chordTones: [0, 3, 7, 10],
    moodEn: "Cool, jazzy, bittersweet minor",
    moodId: "Groovy, jazzy, minor yang agak terang",
    summaryEn:
      "Minor scale with a raised natural 6th (9 semitones). That bright 6th gives Carlos Santana, funk, and neo-soul grooves their signature lift.",
    summaryId:
      "Tangga nada minor dengan nada ke-6 natural (lebih tinggi ½ dari minor biasa). Cocok untuk groove funk, neo-soul, dan rock latin.",
    genres: "Neo-Soul, Funk, Fusion, Classic Rock",
    diatonicMode: "minor",
  },
  {
    id: "phrygian",
    name: "Phrygian Mode",
    nameId: "Mode Phrygian",
    category: "modes",
    intervals: [0, 1, 3, 5, 7, 8, 10],
    chordTones: [0, 3, 7, 10],
    moodEn: "Dark, Spanish, mysterious",
    moodId: "Gelap, eksotis, bernuansa Spanyol",
    summaryEn:
      "Defined by its menacing flat 2nd (b2) right next to the root. Instant flamenco, dark cinematic, or heavy riff atmosphere.",
    summaryId:
      "Ciri khasnya adalah nada b2 yang berjarak hanya ½ dari root. Memberi nuansa flamenco Spanyol, misterius, atau riff metal gelap.",
    genres: "Flamenco, Metal, Ambient, Film",
    diatonicMode: "minor",
  },
  {
    id: "lydian",
    name: "Lydian Mode",
    nameId: "Mode Lydian",
    category: "modes",
    intervals: [0, 2, 4, 6, 7, 9, 11],
    chordTones: [0, 4, 7, 11],
    moodEn: "Dreamy, floating, cinematic",
    moodId: "Melayang, magis, sinematik",
    summaryEn:
      "Major scale with a sparkling raised #4. Creates a wonder-filled, floating lift loved by film composers and instrumental guitarists.",
    summaryId:
      "Tangga nada Mayor dengan nada #4 yang dinaikkan ½. Menghasilkan suasana mengawang dan megah khas soundtrack film & gitar instrumental.",
    genres: "Film Score, Prog Rock, Neo-Soul, Jazz",
    diatonicMode: "major",
  },
  {
    id: "mixolydian",
    name: "Mixolydian Mode",
    nameId: "Mode Mixolydian",
    category: "modes",
    intervals: [0, 2, 4, 5, 7, 9, 10],
    chordTones: [0, 4, 7, 10],
    moodEn: "Groovy, swaggering, dominant",
    moodId: "Energik, santai, cocok untuk chord 7",
    summaryEn:
      "Major scale with a flat 7th (b7). The natural home of Dominant 7th chords (G7, A7) and jam-band/classic rock solos.",
    summaryId:
      "Tangga nada Mayor dengan nada b7. Sangat cocok dimainkan di atas chord dominan 7 (seperti G7, A7) dan riff rock klasik.",
    genres: "Blues-Rock, Funk, Reggae, Classic Rock",
    diatonicMode: "major",
  },
  {
    id: "locrian",
    name: "Locrian Mode",
    nameId: "Mode Locrian",
    category: "modes",
    intervals: [0, 1, 3, 5, 6, 8, 10],
    chordTones: [0, 3, 6, 10],
    moodEn: "Unstable, eerie, dissonant",
    moodId: "Tegang, tidak stabil, sangat gelap",
    summaryEn:
      "Features both b2 and b5 (diminished 5th), making it ideal over half-diminished (m7b5) jazz chords or tense transitional riffs.",
    summaryId:
      "Memiliki b2 sekaligus b5 (diminished), sehingga cocok dipakai di atas chord half-diminished (m7b5) atau bagian lagu penuh ketegangan.",
    genres: "Jazz, Extreme Metal, Experimental",
  },

  // --- Minor Variants ---
  {
    id: "harmonic_minor",
    name: "Harmonic Minor",
    nameId: "Minor Harmonis",
    category: "minor",
    intervals: [0, 2, 3, 5, 7, 8, 11],
    chordTones: [0, 3, 7, 11],
    moodEn: "Classical, dramatic, neoclassical",
    moodId: "Klasik, dramatis, neoklasikal",
    summaryEn:
      "Natural minor with a raised major 7th leading tone. Creates the powerful V7 → i resolution and the exotic 1½-step leap between b6 and 7.",
    summaryId:
      "Minor natural dengan nada ke-7 dinaikkan ½ (leading tone). Menghasilkan resolusi V7 → i yang kuat serta lompatan 1½ nada yang eksotis antara b6 dan 7.",
    genres: "Classical, Neoclassical, Metal, Gypsy Jazz",
    diatonicMode: "harmonic_minor",
  },
  {
    id: "melodic_minor",
    name: "Melodic Minor (Jazz Minor)",
    nameId: "Minor Melodis (Jazz)",
    category: "minor",
    intervals: [0, 2, 3, 5, 7, 9, 11],
    chordTones: [0, 3, 7, 11],
    moodEn: "Sophisticated, smooth, modern jazz",
    moodId: "Elegan, halus, nuansa jazz modern",
    summaryEn:
      "A Major scale with a flat 3rd (b3). Smoothly connects minor harmony and dominant resolutions across modern jazz and fusion.",
    summaryId:
      "Sederhananya adalah tangga nada Mayor dengan nada 3 diturunkan ½ (b3). Banyak dipakai pada improvisasi jazz modern dan fusion.",
    genres: "Jazz, Fusion, Contemporary R&B",
  },

  // --- Exotic & Jazz ---
  {
    id: "phrygian_dominant",
    name: "Phrygian Dominant",
    nameId: "Phrygian Dominan",
    category: "exotic",
    intervals: [0, 1, 4, 5, 7, 8, 10],
    chordTones: [0, 4, 7, 10],
    moodEn: "Middle Eastern, fiery, regal",
    moodId: "Timur Tengah, berapi-api, eksotis",
    summaryEn:
      "The 5th mode of Harmonic Minor. Combines b2 with a bright major 3rd — iconic in flamenco, Middle Eastern melodies, and Shred guitar.",
    summaryId:
      "Mode ke-5 dari Minor Harmonis. Menggabungkan b2 dengan nada 3 mayor sehingga langsung terasa nuansa Timur Tengah, flamenco, dan solo neoklasikal.",
    genres: "Flamenco, Middle Eastern, Metal, Jazz",
  },
  {
    id: "whole_tone",
    name: "Whole Tone Scale",
    nameId: "Whole Tone",
    category: "exotic",
    intervals: [0, 2, 4, 6, 8, 10],
    chordTones: [0, 4, 8],
    moodEn: "Dreamy, floating, ambiguous",
    moodId: "Mengambang, surealis, tanpa pusat jelas",
    summaryEn:
      "Every step is exactly one whole tone (2 frets). Symmetrical and dreamlike, ideal for transitions over augmented or altered 7th chords.",
    summaryId:
      "Setiap jarak nadanya tepat 1 nada penuh (2 fret). Sangat simetris dan cocok sebagai jembatan di atas chord augmented atau dominan altered.",
    genres: "Jazz, Impressionist, Film Transitions",
  },
  {
    id: "diminished_hw",
    name: "Diminished (Half-Whole)",
    nameId: "Diminished (Half-Whole)",
    category: "exotic",
    intervals: [0, 1, 3, 4, 6, 7, 9, 10],
    chordTones: [0, 3, 6, 10],
    moodEn: "Tense, outside, virtuosic",
    moodId: "Menegangkan, kompleks, 'outside' jazz",
    summaryEn:
      "An 8-note symmetrical scale alternating half and whole steps. Great for adding controlled tension over dominant 7b9/#9 chords.",
    summaryId:
      "Tangga nada simetris 8 nada bergantian jarak ½ dan 1. Ampuh untuk menambah tension terkontrol di atas chord dominan 7b9 / 7#9.",
    genres: "Bebop, Fusion, Prog Metal",
  },
  {
    id: "hirajoshi",
    name: "Hirajoshi (Japanese)",
    nameId: "Hirajoshi (Jepang)",
    category: "exotic",
    intervals: [0, 2, 3, 7, 8],
    chordTones: [0, 3, 7],
    moodEn: "Serene, poetic, haunting",
    moodId: "Tenang, puitis, khas musik Jepang",
    summaryEn:
      "Traditional 5-note Japanese pentatonic scale. Gorgeous for slow acoustic fingerpicking, ambient swells, and haunting lead lines.",
    summaryId:
      "Pentatonik tradisional Jepang berisi 5 nada. Sangat indah untuk petikan akustik lambat, ambient, dan melodi yang syahdu.",
    genres: "Ambient, Acoustic, Metal, Film Score",
  },
  {
    id: "in_sen",
    name: "In Sen (Japanese)",
    nameId: "In Sen (Jepang)",
    category: "exotic",
    intervals: [0, 1, 5, 7, 10],
    chordTones: [0, 7, 10],
    moodEn: "Meditative, sparse, dramatic",
    moodId: "Meditatif, sunyi, atmosferik",
    summaryEn:
      "A koto-inspired 5-note scale using b2, 4, 5, and b7. Spacious intervals leave plenty of breathing room for expressive vibrato.",
    summaryId:
      "Tangga nada 5 nada terinspirasi alat musik koto dengan interval b2, 4, 5, dan b7. Jaraknya lega sehingga cocok untuk vibrato ekspresif.",
    genres: "Ambient, Lo-Fi, Jazz, Soundtrack",
  },
];

export const DEFAULT_SCALE = SCALE_DEFINITIONS[0]; // Minor Pentatonic

export function findScale(id: string): ScaleDefinition {
  return SCALE_DEFINITIONS.find((s) => s.id === id) || DEFAULT_SCALE;
}

export function midiToNoteName(midi: number, useSharps = true): string {
  const arr = useSharps ? CHROMATIC_SHARP : CHROMATIC_FLAT;
  return arr[((midi % 12) + 12) % 12];
}

export function midiToFullNote(midi: number, useSharps = true): string {
  const name = midiToNoteName(midi, useSharps);
  const octave = Math.floor(midi / 12) - 1;
  return `${name}${octave}`;
}

export function getStepFormula(intervals: number[]): string {
  const full = [...intervals, 12];
  const steps: string[] = [];
  for (let i = 0; i < full.length - 1; i++) {
    const diff = full[i + 1] - full[i];
    if (diff === 1) steps.push("½");
    else if (diff === 2) steps.push("1");
    else if (diff === 3) steps.push("1½");
    else if (diff === 4) steps.push("2");
    else steps.push(`${diff / 2}`);
  }
  return steps.join(" – ");
}

export interface ScaleNoteSummary {
  pitchClass: number;
  noteName: string;
  interval: string;
  semitonesFromRoot: number;
  isRoot: boolean;
  isChordTone: boolean;
  isBlueNote: boolean;
}

export function getScaleNotes(
  rootPc: number,
  scale: ScaleDefinition,
  useSharps = true
): ScaleNoteSummary[] {
  const normalizedRoot = ((rootPc % 12) + 12) % 12;
  return scale.intervals.map((semitones) => {
    const pc = (normalizedRoot + semitones) % 12;
    return {
      pitchClass: pc,
      noteName: midiToNoteName(pc, useSharps),
      interval: INTERVAL_LABELS[semitones] || `${semitones}`,
      semitonesFromRoot: semitones,
      isRoot: semitones === 0,
      isChordTone: scale.chordTones.includes(semitones),
      isBlueNote: (scale.blueNotes || []).includes(semitones),
    };
  });
}

export interface FretBoxRange {
  id: number; // 1..5
  label: string;
  startFret: number;
  endFret: number;
}

/**
 * Computes 5 classic guitar box ranges across the neck.
 * For Pentatonic/Blues scales, Box 1 aligns directly with the classic low-string root
 * position (e.g., A Minor Pentatonic Box 1 = frets 5–8; G Major Pentatonic Box 1 = frets 0–3).
 */
export function computeScaleBoxes(
  rootPc: number,
  scale: ScaleDefinition,
  lowestStringMidi = 40,
  maxFret = 17
): FretBoxRange[] {
  const anchorOffset = scale.boxAnchorOffset ?? 0;
  const anchorPc = (((rootPc + anchorOffset) % 12) + 12) % 12;
  const baseLowestPc = ((lowestStringMidi % 12) + 12) % 12;
  const rawAnchorFret = (((anchorPc - baseLowestPc) % 12) + 12) % 12;

  // Classic 5 pentatonic box offsets relative to Box 1 start fret (width ~4 frets)
  const pentatonicOffsets: Array<[number, number]> = [
    [0, 3],
    [2, 5],
    [4, 8],
    [7, 10],
    [9, 13],
  ];

  // For 7+ note diatonic/modal scales, spread 5 comfortable 4-fret hand positions across 12 frets
  const modalOffsets: Array<[number, number]> = [
    [0, 4],
    [2, 6],
    [5, 9],
    [7, 11],
    [9, 13],
  ];

  const offsets =
    scale.boxAnchorOffset !== undefined ? pentatonicOffsets : modalOffsets;

  return offsets.map(([dStart, dEnd], idx) => {
    let start = rawAnchorFret + dStart;
    let end = rawAnchorFret + dEnd;

    // Wrap smoothly back down the neck when a box starts past fret 12
    if (start > 12) {
      start -= 12;
      end -= 12;
    }

    return {
      id: idx + 1,
      label: `Box ${idx + 1}`,
      startFret: Math.max(0, start),
      endFret: Math.min(maxFret, end),
    };
  });
}

export interface FretboardCell {
  string: number; // 6 (lowest) .. 1 (highest)
  fret: number; // 0..maxFret
  midi: number;
  pitchClass: number;
  noteName: string;
  fullNote: string;
  interval: string;
  semitonesFromRoot: number;
  isInScale: boolean;
  isRoot: boolean;
  isChordTone: boolean;
  isBlueNote: boolean;
  inActiveBox: boolean;
}

export function buildScaleFretboard(options: {
  rootPc: number;
  scale: ScaleDefinition;
  tuningMidis: number[]; // ordered string 6 -> string 1
  maxFret?: number;
  activeBox?: FretBoxRange | null;
  useSharps?: boolean;
}): FretboardCell[][] {
  const {
    rootPc,
    scale,
    tuningMidis,
    maxFret = 15,
    activeBox = null,
    useSharps = true,
  } = options;

  const normalizedRoot = ((rootPc % 12) + 12) % 12;
  const intervalSet = new Set(scale.intervals);
  const chordToneSet = new Set(scale.chordTones);
  const blueNoteSet = new Set(scale.blueNotes || []);

  // Return rows ordered visually from String 1 (high E, top) down to String 6 (low E, bottom)
  const rows: FretboardCell[][] = [];
  for (let i = tuningMidis.length - 1; i >= 0; i--) {
    const stringNumber = tuningMidis.length - i; // 1 for highest, 6 for lowest
    const openMidi = tuningMidis[i];
    const row: FretboardCell[] = [];

    for (let fret = 0; fret <= maxFret; fret++) {
      const midi = openMidi + fret;
      const pc = ((midi % 12) + 12) % 12;
      const semitonesFromRoot = (((pc - normalizedRoot) % 12) + 12) % 12;
      const isInScale = intervalSet.has(semitonesFromRoot);
      const inActiveBox = activeBox
        ? fret >= activeBox.startFret && fret <= activeBox.endFret
        : true;

      row.push({
        string: stringNumber,
        fret,
        midi,
        pitchClass: pc,
        noteName: midiToNoteName(midi, useSharps),
        fullNote: midiToFullNote(midi, useSharps),
        interval: INTERVAL_LABELS[semitonesFromRoot] || `${semitonesFromRoot}`,
        semitonesFromRoot,
        isInScale,
        isRoot: isInScale && semitonesFromRoot === 0,
        isChordTone: isInScale && chordToneSet.has(semitonesFromRoot),
        isBlueNote: isInScale && blueNoteSet.has(semitonesFromRoot),
        inActiveBox,
      });
    }

    rows.push(row);
  }

  return rows;
}

export interface DiatonicChordInfo {
  degree: string;
  chord: string;
  roleEn: string;
  roleId: string;
}

export function getDiatonicChords(
  rootPc: number,
  scale: ScaleDefinition,
  useSharps = true
): DiatonicChordInfo[] {
  const mode = scale.diatonicMode;
  if (!mode) return [];

  const r = ((rootPc % 12) + 12) % 12;
  const note = (offset: number) => midiToNoteName(r + offset, useSharps);

  if (mode === "major") {
    return [
      { degree: "I", chord: note(0), roleEn: "Tonic", roleId: "Tonika" },
      { degree: "ii", chord: `${note(2)}m`, roleEn: "Subdominant", roleId: "Subdominan" },
      { degree: "iii", chord: `${note(4)}m`, roleEn: "Tonic", roleId: "Tonika" },
      { degree: "IV", chord: note(5), roleEn: "Subdominant", roleId: "Subdominan" },
      { degree: "V", chord: note(7), roleEn: "Dominant", roleId: "Dominan" },
      { degree: "vi", chord: `${note(9)}m`, roleEn: "Relative Minor", roleId: "Minor Relatif" },
      { degree: "vii°", chord: `${note(11)}dim`, roleEn: "Leading", roleId: "Leading" },
    ];
  }

  if (mode === "harmonic_minor") {
    return [
      { degree: "i", chord: `${note(0)}m`, roleEn: "Tonic", roleId: "Tonika" },
      { degree: "ii°", chord: `${note(2)}dim`, roleEn: "Subdominant", roleId: "Subdominan" },
      { degree: "III+", chord: `${note(3)}aug`, roleEn: "Mediant", roleId: "Median" },
      { degree: "iv", chord: `${note(5)}m`, roleEn: "Subdominant", roleId: "Subdominan" },
      { degree: "V7", chord: `${note(7)}7`, roleEn: "Dominant", roleId: "Dominan" },
      { degree: "VI", chord: note(8), roleEn: "Submediant", roleId: "Submedian" },
      { degree: "vii°", chord: `${note(11)}dim`, roleEn: "Leading", roleId: "Leading" },
    ];
  }

  // Natural minor / Dorian / Phrygian base family
  return [
    { degree: "i", chord: `${note(0)}m`, roleEn: "Tonic", roleId: "Tonika" },
    { degree: "ii°", chord: `${note(2)}dim`, roleEn: "Subdominant", roleId: "Subdominan" },
    { degree: "III", chord: note(3), roleEn: "Relative Major", roleId: "Mayor Relatif" },
    { degree: "iv", chord: `${note(5)}m`, roleEn: "Subdominant", roleId: "Subdominan" },
    { degree: "v", chord: `${note(7)}m`, roleEn: "Minor Dominant", roleId: "Dominan Minor" },
    { degree: "VI", chord: note(8), roleEn: "Submediant", roleId: "Submedian" },
    { degree: "VII", chord: note(10), roleEn: "Subtonic", roleId: "Subtonika" },
  ];
}

export interface PlayableScaleNote {
  string: number;
  fret: number;
  midi: number;
  noteName: string;
  interval: string;
}

export type PlaybackDirection = "up" | "down" | "up_down";

/**
 * Generates an ordered, unique-pitch sequence of playable guitar notes inside the active
 * box (or a clean 1-octave ascending run from the lowest root when viewing the full neck).
 */
export function buildScalePlaybackSequence(options: {
  fretboardRows: FretboardCell[][];
  activeBox: FretBoxRange | null;
  direction: PlaybackDirection;
}): PlayableScaleNote[] {
  const { fretboardRows, activeBox, direction } = options;
  const candidates: FretboardCell[] = [];

  for (const row of fretboardRows) {
    for (const cell of row) {
      if (!cell.isInScale) continue;
      if (activeBox ? cell.inActiveBox : cell.fret <= 12) {
        candidates.push(cell);
      }
    }
  }

  // Pick one ergonomic position per unique MIDI pitch (prefer lower fret / central string)
  const byMidi = new Map<number, FretboardCell>();
  for (const c of candidates) {
    const existing = byMidi.get(c.midi);
    if (!existing || (activeBox ? c.fret < existing.fret : c.string > existing.string)) {
      byMidi.set(c.midi, c);
    }
  }

  let ordered = Array.from(byMidi.values()).sort((a, b) => a.midi - b.midi);

  // For full neck mode, keep a crisp 1-octave+ run starting at the lowest root note
  if (!activeBox && ordered.length > 0) {
    const firstRootIdx = ordered.findIndex((c) => c.isRoot);
    if (firstRootIdx >= 0) {
      const baseMidi = ordered[firstRootIdx].midi;
      ordered = ordered.filter(
        (c) => c.midi >= baseMidi && c.midi <= baseMidi + 12
      );
    } else {
      ordered = ordered.slice(0, 8);
    }
  }

  const mapped: PlayableScaleNote[] = ordered.map((c) => ({
    string: c.string,
    fret: c.fret,
    midi: c.midi,
    noteName: c.noteName,
    interval: c.interval,
  }));

  if (direction === "down") {
    return [...mapped].reverse();
  }
  if (direction === "up_down" && mapped.length > 1) {
    return [...mapped, ...[...mapped].reverse().slice(1)];
  }
  return mapped;
}

/**
 * Parses an analyzed song key string like "A Major", "F# Minor", or "Eb Major"
 * into `{ rootPc, scaleId }`, returning null when unknown/not detected.
 */
export function parseSongKeyToScale(
  keyLabel?: string | null
): { rootPc: number; scaleId: string } | null {
  if (!keyLabel) return null;
  const trimmed = keyLabel.trim();
  const match = trimmed.match(/^([A-G][#b]?)\s*(major|minor|maj|min)?/i);
  if (!match) return null;

  const rawRoot = match[1][0].toUpperCase() + (match[1][1] || "");
  const flatMap: Record<string, string> = {
    Db: "C#",
    Eb: "D#",
    Gb: "F#",
    Ab: "G#",
    Bb: "A#",
  };
  const normRoot = flatMap[rawRoot] || rawRoot;
  const rootPc = CHROMATIC_SHARP.indexOf(
    normRoot as (typeof CHROMATIC_SHARP)[number]
  );
  if (rootPc < 0) return null;

  const quality = (match[2] || "major").toLowerCase();
  const isMinor = quality === "minor" || quality === "min";
  return {
    rootPc,
    scaleId: isMinor ? "minor_pentatonic" : "major_pentatonic",
  };
}
