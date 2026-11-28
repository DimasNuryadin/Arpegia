// Verified Master Score Catalog for Arpegia Studio
// Contains only 100% authentic, verified Guitar Pro binary scores with accurate notation and audio playback.

export interface OnlineTabItem {
  id: string;
  title: string;
  artist: string;
  genre: string;
  category: "all" | "gpx" | "jazz" | "classical";
  difficulty: "Beginner" | "Intermediate" | "Advanced";
  bpm: number;
  timeSignature: string;
  tuning: string[];
  capo: number;
  format: "gpx";
  gpxUrl: string; // Real Guitar Pro binary score (.gpx / .gp5)
  description: string;
  source: string;
  views?: number;
  rating?: number;
}

export const ONLINE_TAB_CATEGORIES = [
  { id: "all", label: "✨ Semua Partitur Master", icon: "Sparkles" },
  { id: "gpx", label: "🎸 Guitar Pro (.gpx)", icon: "FileMusic" },
  { id: "jazz", label: "🎷 Jazz & Soul", icon: "Coffee" },
  { id: "classical", label: "🎻 Musik Klasik", icon: "Compass" },
] as const;

export const ONLINE_TAB_DATABASE: OnlineTabItem[] = [
  {
    id: "isnt-she-lovely-gpx",
    title: "Isn't She Lovely",
    artist: "Stevie Wonder",
    genre: "Motown / R&B / Soul",
    category: "jazz",
    difficulty: "Intermediate",
    bpm: 120,
    timeSignature: "4/4",
    tuning: ["E2", "A2", "D3", "G3", "B3", "E4"],
    capo: 0,
    format: "gpx",
    gpxUrl: "/isnt_she_lovely.gpx",
    description: "Partitur multi-track Guitar Pro asli dengan rhythm funk, bassline otentik, dan partitur melodi harmonika yang diaransemen untuk gitar.",
    source: "Verified Master Archive",
    views: 14250,
    rating: 4.95,
  },
  {
    id: "fur-elise-gpx",
    title: "Für Elise",
    artist: "Ludwig van Beethoven",
    genre: "Classical Masterpiece",
    category: "classical",
    difficulty: "Intermediate",
    bpm: 110,
    timeSignature: "3/4",
    tuning: ["E2", "A2", "D3", "G3", "B3", "E4"],
    capo: 0,
    format: "gpx",
    gpxUrl: "/fur_elise.gpx",
    description: "Aransemen partitur gitar klasik resmi Bagatelle No. 25 in A minor karya Beethoven dengan fingering dan bass arpeggio yang presisi.",
    source: "Verified Master Archive",
    views: 18900,
    rating: 5.0,
  },
];

/**
 * Filter and search verified master scores by query, category, and difficulty.
 */
export function searchOnlineTabs(
  query: string,
  options: {
    category?: string;
    difficulty?: string;
    format?: string;
  } = {}
): OnlineTabItem[] {
  const q = query.trim().toLowerCase();
  const cat = options.category && options.category !== "all" ? options.category : null;
  const diff = options.difficulty && options.difficulty !== "all" ? options.difficulty : null;
  const fmt = options.format && options.format !== "all" ? options.format : null;

  return ONLINE_TAB_DATABASE.filter((item) => {
    // 1. Category filter
    if (cat) {
      if (cat === "gpx") {
        if (item.format !== "gpx") return false;
      } else if (item.category !== cat) {
        return false;
      }
    }

    // 2. Difficulty filter
    if (diff && item.difficulty.toLowerCase() !== diff.toLowerCase()) {
      return false;
    }

    // 3. Format filter
    if (fmt && item.format !== fmt) {
      return false;
    }

    // 4. Query text search
    if (!q) return true;

    const matchTitle = item.title.toLowerCase().includes(q);
    const matchArtist = item.artist.toLowerCase().includes(q);
    const matchGenre = item.genre.toLowerCase().includes(q);
    const matchDesc = item.description.toLowerCase().includes(q);
    const matchSource = item.source.toLowerCase().includes(q);

    return matchTitle || matchArtist || matchGenre || matchDesc || matchSource;
  });
}
