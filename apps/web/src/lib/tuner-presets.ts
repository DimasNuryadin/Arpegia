/**
 * Extended Guitar Tuning Catalog & Dynamic Transpose / Reference Pitch Utilities
 *
 * Preserves full compatibility with the 5 canonical FastAPI presets
 * (standard, drop_d, half_step_down, open_g, dadgad) while providing a complete
 * catalog of standard, down-tuned, drop, baritone, open, and alternate tunings
 * plus arbitrary semitone transpose (-6 to +2) and A4 concert pitch scaling.
 */

import type { TuningPreset, TuningPresetId, TuningStringTarget } from "../types";

export type TuningCategory = "standard" | "drop" | "open" | "alternate";

export interface TunerCatalogItem {
  id: string;
  canonicalId: TuningPresetId;
  category: TuningCategory;
  name: string;
  shortName: string;
  description: string;
  popularSongs?: string;
  useSharps?: boolean;
  /** MIDI note numbers ordered string 6 (lowest) to string 1 (highest) */
  midis: [number, number, number, number, number, number];
}

export interface CategoryMeta {
  id: TuningCategory | "all";
  label: string;
}

export const TUNING_CATEGORIES: CategoryMeta[] = [
  { id: "all", label: "Semua" },
  { id: "standard", label: "Standard & Turun" },
  { id: "drop", label: "Drop" },
  { id: "open", label: "Open" },
  { id: "alternate", label: "Alternate" },
];

export const REFERENCE_A4_OPTIONS = [432, 436, 440, 442, 444] as const;

export interface SemitoneOffsetOption {
  semitones: number;
  shortLabel: string;
  label: string;
}

export const SEMITONE_OFFSET_OPTIONS: SemitoneOffsetOption[] = [
  { semitones: 0, shortLabel: "0", label: "Asli (0 st)" },
  { semitones: -1, shortLabel: "-½", label: "Turun ½ nada (-1 st)" },
  { semitones: -2, shortLabel: "-1", label: "Turun 1 nada (-2 st)" },
  { semitones: -3, shortLabel: "-1½", label: "Turun 1½ nada (-3 st)" },
  { semitones: -4, shortLabel: "-2", label: "Turun 2 nada (-4 st)" },
  { semitones: -5, shortLabel: "-2½", label: "Turun 2½ nada (-5 st)" },
  { semitones: -6, shortLabel: "-3", label: "Turun 3 nada (-6 st)" },
  { semitones: 1, shortLabel: "+½", label: "Naik ½ nada (+1 st)" },
  { semitones: 2, shortLabel: "+1", label: "Naik 1 nada (+2 st)" },
];

const SHARP_NOTES = [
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

const FLAT_NOTES = [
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

export function midiToFrequency(midi: number, referenceA4Hz = 440): number {
  const freq = referenceA4Hz * Math.pow(2, (midi - 69) / 12);
  return Math.round(freq * 100) / 100;
}

export function midiToNoteName(midi: number, useSharps = true): string {
  const notes = useSharps ? SHARP_NOTES : FLAT_NOTES;
  const idx = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${notes[idx]}${octave}`;
}

export function midiToPitchClass(midi: number, useSharps = true): string {
  const notes = useSharps ? SHARP_NOTES : FLAT_NOTES;
  return notes[((midi % 12) + 12) % 12];
}

export function formatTuningNotes(
  midis: readonly number[],
  useSharps = true,
  separator = " - "
): string {
  return midis.map((m) => midiToPitchClass(m, useSharps)).join(separator);
}

/**
 * Complete curated tuning catalog including all user-requested tunings
 * and widely used standard, down-tuned, drop, baritone, open, and alternate tunings.
 */
export const TUNING_CATALOG: TunerCatalogItem[] = [
  // --- Standard & Down-Tuned ---
  {
    id: "standard",
    canonicalId: "standard",
    category: "standard",
    name: "Standard Tuning",
    shortName: "Standard",
    description: "Standard guitar tuning (E2 A2 D3 G3 B3 E4)",
    popularSongs: "River Flows in You, Akad (Capo 2)",
    useSharps: true,
    midis: [40, 45, 50, 55, 59, 64], // E2 A2 D3 G3 B3 E4
  },
  {
    id: "half_step_down",
    canonicalId: "half_step_down",
    category: "standard",
    name: "Half-Step Down (Eb)",
    shortName: "Half-Step Down",
    description: "Semua senar turun ½ nada (D# G# C# F# A# D# / Eb)",
    popularSongs: "Raining in Manila, Sweet Child O' Mine",
    useSharps: true,
    midis: [39, 44, 49, 54, 58, 63], // D#2 G#2 C#3 F#3 A#3 D#4
  },
  {
    id: "d_standard",
    canonicalId: "standard",
    category: "standard",
    name: "D Standard (-1 Nada)",
    shortName: "D Standard",
    description: "Turun 1 nada penuh / 2 semitone dari Standard",
    popularSongs: "Sad But True, Come As You Are",
    useSharps: true,
    midis: [38, 43, 48, 53, 57, 62], // D2 G2 C3 F3 A3 D4
  },
  {
    id: "csharp_standard",
    canonicalId: "standard",
    category: "standard",
    name: "C# Standard (-1½ Nada)",
    shortName: "C# Standard",
    description: "Turun 1½ nada / 3 semitone dari Standard",
    popularSongs: "Black Sabbath, Alternative Rock",
    useSharps: true,
    midis: [37, 42, 47, 52, 56, 61], // C#2 F#2 B2 E3 G#3 C#4
  },
  {
    id: "c_standard",
    canonicalId: "standard",
    category: "standard",
    name: "C Standard (-2 Nada)",
    shortName: "C Standard",
    description: "Turun 2 nada penuh / 4 semitone dari Standard",
    popularSongs: "No One Knows, Stoner / Doom Rock",
    useSharps: false,
    midis: [36, 41, 46, 51, 55, 60], // C2 F2 Bb2 Eb3 G3 C4
  },
  {
    id: "baritone",
    canonicalId: "standard",
    category: "standard",
    name: "Baritone Tuning (B Standard)",
    shortName: "Baritone",
    description: "Turun 2½ nada / 5 semitone (gitar baritone)",
    popularSongs: "Gravity, Flaming (gitar baritone)",
    useSharps: true,
    midis: [35, 40, 45, 50, 54, 59], // B1 E2 A2 D3 F#3 B3
  },
  {
    id: "bflat_standard",
    canonicalId: "standard",
    category: "standard",
    name: "Bb Standard (-3 Nada)",
    shortName: "Bb Standard",
    description: "Turun 3 nada penuh / 6 semitone dari Standard",
    popularSongs: "Baritone Heavy / Low-Tuned Metal",
    useSharps: false,
    midis: [34, 39, 44, 49, 53, 58], // Bb1 Eb2 Ab2 Db3 F3 Bb3
  },
  {
    id: "a_standard",
    canonicalId: "standard",
    category: "standard",
    name: "A Standard (-3½ Nada)",
    shortName: "A Standard",
    description: "Turun 3½ nada / 7 semitone dari Standard",
    popularSongs: "7-String Standard Equivalent",
    useSharps: true,
    midis: [33, 38, 43, 48, 52, 57], // A1 D2 G2 C3 E3 A3
  },

  // --- Drop Tunings ---
  {
    id: "drop_d",
    canonicalId: "drop_d",
    category: "drop",
    name: "Drop D Tuning",
    shortName: "Drop D",
    description: "Senar 6 diturunkan 1 nada ke D2",
    popularSongs: "Canon Rock, Haru Haru (Big Bang)",
    useSharps: true,
    midis: [38, 45, 50, 55, 59, 64], // D2 A2 D3 G3 B3 E4
  },
  {
    id: "drop_csharp",
    canonicalId: "drop_d",
    category: "drop",
    name: "Drop C# (Db)",
    shortName: "Drop C#",
    description: "Drop D turun ½ nada (-1 st)",
    popularSongs: "Toxicity (Live), Modern Rock",
    useSharps: true,
    midis: [37, 44, 49, 54, 58, 63], // C#2 G#2 C#3 F#3 A#3 D#4
  },
  {
    id: "drop_c",
    canonicalId: "drop_d",
    category: "drop",
    name: "Drop C",
    shortName: "Drop C",
    description: "D Standard dengan senar 6 turun ke C2",
    popularSongs: "Chop Suey!, Tears Don't Fall",
    useSharps: true,
    midis: [36, 43, 48, 53, 57, 62], // C2 G2 C3 F3 A3 D4
  },
  {
    id: "drop_b",
    canonicalId: "drop_d",
    category: "drop",
    name: "Drop B",
    shortName: "Drop B",
    description: "C# Standard dengan senar 6 turun ke B1",
    popularSongs: "Wait and Bleed, Heavy Rock",
    useSharps: true,
    midis: [35, 42, 47, 52, 56, 61], // B1 F#2 B2 E3 G#3 C#4
  },
  {
    id: "drop_a",
    canonicalId: "drop_d",
    category: "drop",
    name: "Drop A",
    shortName: "Drop A",
    description: "B Standard / Baritone dengan senar 6 turun ke A1",
    popularSongs: "Baritone Drop / Modern Metal",
    useSharps: true,
    midis: [33, 40, 45, 50, 54, 59], // A1 E2 A2 D3 F#3 B3
  },
  {
    id: "double_drop_d",
    canonicalId: "drop_d",
    category: "drop",
    name: "Double Drop D",
    shortName: "Double Drop D",
    description: "Senar 6 dan senar 1 sama-sama diturunkan ke D",
    popularSongs: "Cinnamon Girl, Ohio",
    useSharps: true,
    midis: [38, 45, 50, 55, 59, 62], // D2 A2 D3 G3 B3 D4
  },

  // --- Open Tunings ---
  {
    id: "custom_c",
    canonicalId: "open_g",
    category: "open",
    name: "Open / Custom C",
    shortName: "Custom C",
    description: "Susunan atmosferik fingerstyle (C G D G A D)",
    popularSongs: "Dreaming (karya orisinal)",
    useSharps: true,
    midis: [36, 43, 50, 55, 57, 62], // C2 G2 D3 G3 A3 D4
  },
  {
    id: "open_g",
    canonicalId: "open_g",
    category: "open",
    name: "Open G Tuning",
    shortName: "Open G",
    description: "Chord G mayor terbuka, populer untuk blues & slide",
    popularSongs: "Start Me Up, Honky Tonk Women",
    useSharps: true,
    midis: [38, 43, 50, 55, 59, 62], // D2 G2 D3 G3 B3 D4
  },
  {
    id: "open_c",
    canonicalId: "open_g",
    category: "open",
    name: "Open C Tuning",
    shortName: "Open C",
    description: "Chord C mayor terbuka yang hangat dan resonan",
    popularSongs: "Bron-Yr-Aur, Acoustic Fingerstyle",
    useSharps: true,
    midis: [36, 43, 48, 55, 60, 64], // C2 G2 C3 G3 C4 E4
  },
  {
    id: "open_d",
    canonicalId: "dadgad",
    category: "open",
    name: "Open D Tuning",
    shortName: "Open D",
    description: "Chord D mayor terbuka untuk slide & folk",
    popularSongs: "She Talks to Angels, Big Yellow Taxi",
    useSharps: true,
    midis: [38, 45, 50, 54, 57, 62], // D2 A2 D3 F#3 A3 D4
  },
  {
    id: "open_e",
    canonicalId: "open_g",
    category: "open",
    name: "Open E Tuning",
    shortName: "Open E",
    description: "Chord E mayor terbuka untuk blues slide elektrik",
    popularSongs: "Statesboro Blues, Little Martha",
    useSharps: true,
    midis: [40, 47, 52, 56, 59, 64], // E2 B2 E3 G#3 B3 E4
  },
  {
    id: "open_f",
    canonicalId: "open_g",
    category: "open",
    name: "Open F Tuning",
    shortName: "Open F",
    description: "Chord F mayor terbuka (F A C F C F)",
    popularSongs: "Slide & Fingerstyle ballads",
    useSharps: true,
    midis: [41, 45, 48, 53, 60, 65], // F2 A2 C3 F3 C4 F4
  },
  {
    id: "open_a",
    canonicalId: "open_g",
    category: "open",
    name: "Open A Tuning",
    shortName: "Open A",
    description: "Chord A mayor terbuka (E A E A C# E)",
    popularSongs: "In My Time of Dying, Classic Blues",
    useSharps: true,
    midis: [40, 45, 52, 57, 61, 64], // E2 A2 E3 A3 C#4 E4
  },

  // --- Alternate / Modal Tunings ---
  {
    id: "dadgad",
    canonicalId: "dadgad",
    category: "alternate",
    name: "DADGAD Tuning",
    shortName: "DADGAD",
    description: "Modal open tuning Celtic / fingerstyle (D A D G A D)",
    popularSongs: "The Milky Way (Capo 4), Kashmir",
    useSharps: true,
    midis: [38, 45, 50, 55, 57, 62], // D2 A2 D3 G3 A3 D4
  },
  {
    id: "all_fourths",
    canonicalId: "standard",
    category: "alternate",
    name: "All Fourths (E A D G C F)",
    shortName: "All Fourths",
    description: "Interval keempat sempurna di semua senar (jazz/fusion)",
    popularSongs: "Jazz Improvisation & Scales",
    useSharps: true,
    midis: [40, 45, 50, 55, 60, 65], // E2 A2 D3 G3 C4 F4
  },
  {
    id: "new_standard",
    canonicalId: "open_g",
    category: "alternate",
    name: "New Standard (C G D A E G)",
    shortName: "New Standard",
    description: "Interval kelima modern ala Robert Fripp",
    popularSongs: "Progressive & Ambient Acoustic",
    useSharps: true,
    midis: [36, 43, 50, 57, 64, 67], // C2 G2 D3 A3 E4 G4
  },
  {
    id: "facgce",
    canonicalId: "open_g",
    category: "alternate",
    name: "FACGCE (Midwest Emo)",
    shortName: "FACGCE",
    description: "Open Fmaj9 terang untuk tapping & emo/math rock",
    popularSongs: "Never Meant, Midwest Emo Fingerstyle",
    useSharps: true,
    midis: [41, 45, 48, 55, 60, 64], // F2 A2 C3 G3 C4 E4
  },
  {
    id: "daeac_sharp_e",
    canonicalId: "open_g",
    category: "alternate",
    name: "DAEAC#E (Open A9)",
    shortName: "DAEAC#E",
    description: "Tuning math rock / modern acoustic fingerstyle",
    popularSongs: "Modern Indie & Acoustic Tapping",
    useSharps: true,
    midis: [38, 45, 52, 57, 61, 64], // D2 A2 E3 A3 C#4 E4
  },
];

export const DEFAULT_CATALOG_ITEM: TunerCatalogItem = TUNING_CATALOG[0];

export function findCatalogItem(id: string): TunerCatalogItem {
  return TUNING_CATALOG.find((item) => item.id === id) || DEFAULT_CATALOG_ITEM;
}

/**
 * Generates an active TuningPreset dynamically shifted by `semitoneOffset`
 * and calibrated to `referenceA4Hz`.
 */
export function buildTuningPreset(
  item: TunerCatalogItem,
  options?: {
    semitoneOffset?: number;
    referenceA4Hz?: number;
    preferSharps?: boolean;
  }
): TuningPreset {
  const semitoneOffset = options?.semitoneOffset ?? 0;
  const referenceA4Hz = options?.referenceA4Hz ?? 440;
  const useSharps = options?.preferSharps ?? item.useSharps ?? true;

  const shiftedMidis = item.midis.map((m) => m + semitoneOffset);
  const strings: TuningStringTarget[] = shiftedMidis.map((midi, idx) => ({
    string: 6 - idx,
    note: midiToNoteName(midi, useSharps),
    frequency_hz: midiToFrequency(midi, referenceA4Hz),
    midi,
  }));

  const notesJoined = formatTuningNotes(shiftedMidis, useSharps, " ");
  const offsetSuffix =
    semitoneOffset === 0
      ? ""
      : semitoneOffset < 0
      ? ` ${semitoneOffset} st`
      : ` +${semitoneOffset} st`;

  return {
    id: item.canonicalId,
    name: `${item.shortName}${offsetSuffix} (${notesJoined})`,
    description: item.description,
    reference_a4_hz: referenceA4Hz,
    strings,
  };
}

/**
 * Computes the 12-tone chromatic target closest to any detected frequency.
 */
export function evaluateChromaticPitch(
  detectedFreq: number,
  referenceA4Hz = 440,
  useSharps = true
): {
  note: string;
  midi: number;
  targetFreq: number;
  cents: number;
  status: "flat" | "in_tune" | "sharp";
} {
  const exactMidi = 69 + 12 * Math.log2(detectedFreq / referenceA4Hz);
  const nearestMidi = Math.round(exactMidi);
  const targetFreq = midiToFrequency(nearestMidi, referenceA4Hz);
  const rawCents = 1200 * Math.log2(detectedFreq / targetFreq);
  const cents = Math.max(-50, Math.min(50, Math.round(rawCents * 10) / 10));
  const status =
    Math.abs(cents) <= 3.5 ? "in_tune" : cents < 0 ? "flat" : "sharp";

  return {
    note: midiToNoteName(nearestMidi, useSharps),
    midi: nearestMidi,
    targetFreq,
    cents,
    status,
  };
}

/**
 * Computes optimal DSP frequency bounds for any tuning preset (including Baritone B1
 * and Drop A1) without lowering the 65 Hz hum-rejection floor for standard tunings.
 */
export function getPresetFrequencyBounds(
  preset: TuningPreset,
  chromaticMode = false
): { minFreqHz: number; maxFreqHz: number } {
  if (chromaticMode) {
    return { minFreqHz: 50, maxFreqHz: 520 };
  }
  const freqs = preset.strings.map((s) => s.frequency_hz);
  const lowest = Math.min(...freqs);
  const highest = Math.max(...freqs);

  // Preserve exact 65 Hz floor for standard/drop-D (D2 = 73.42 Hz) so 50/60 Hz hum
  // rejection remains razor-sharp; lower adaptively only for baritone/C/B/A strings.
  const minFreqHz =
    lowest < 69 ? Math.max(44, Math.floor(lowest * 0.85)) : 65;
  const maxFreqHz = Math.max(370, Math.ceil(highest * 1.18));

  return { minFreqHz, maxFreqHz };
}

export function formatOrdinalString(stringNum: number): string {
  switch (stringNum) {
    case 1:
      return "1st";
    case 2:
      return "2nd";
    case 3:
      return "3rd";
    default:
      return `${stringNum}th`;
  }
}
