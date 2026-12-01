"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Search,
  Music2,
  ArrowDown,
  ArrowUp,
  RotateCcw,
  Languages,
  Loader2,
  Edit3,
  Check,
  Sparkles,
  Play,
  Pause,
  FileText,
  AlertCircle,
  X,
  Volume2,
  PlayCircle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  CheckCircle2,
  BookOpenText,
} from "lucide-react";
import {
  extractUniqueChords,
  isChordToken,
  parseAndTransposeSong,
  ParsedSongLine,
  resolveDynamicChordDiagram,
  transposeChord,
} from "../lib/chord-transposer";
import { ChordVoicingDiagram } from "./ChordVoicingDiagram";
import { guitarSynth } from "../lib/synth";
import {
  api,
  LyricsTranslatedLine,
  resolveLyricsYouTubeVideo,
  suggestLyricsSongs,
  transliterateLyricsToRomaji,
} from "@/lib/api";
import {
  ChordLyricsSongItem,
  ChordLyricsSuggestion,
  DEFAULT_GUITAR_TUNING,
} from "@/types";

const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const JAPANESE_CHAR_RE = /[\u3040-\u30ff\u4e00-\u9faf]/;
const SUGGEST_LISTBOX_ID = "lyrics-suggest-listbox";
const SUGGEST_DEBOUNCE_MS = 250;
const SUGGEST_MIN_QUERY_LENGTH = 2;

function getSuggestOptionId(index: number): string {
  return `lyrics-suggest-option-${index}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const trimmed = query.trim();
  if (!trimmed || !text) return text;

  const rawTerms = [
    trimmed,
    ...trimmed.split(/\s+/).filter((token) => token.length >= 2),
  ];
  const uniqueTerms = Array.from(
    new Set(rawTerms.map((term) => term.toLowerCase()))
  )
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp);

  if (uniqueTerms.length === 0) return text;

  const regex = new RegExp(`(${uniqueTerms.join("|")})`, "gi");
  const parts = text.split(regex);

  return parts.map((part, idx) => {
    if (!part) return null;
    if (idx % 2 !== 1) {
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    }
    return (
      <mark
        key={idx}
        className="bg-emerald-500/20 text-emerald-800 dark:bg-emerald-500/25 dark:text-emerald-200 font-semibold rounded-[3px] px-0.5"
      >
        {part}
      </mark>
    );
  });
}

function findMatchingSong(
  items: ChordLyricsSongItem[],
  suggestion: ChordLyricsSuggestion
): ChordLyricsSongItem | undefined {
  const byId = items.find((song) => song.id === suggestion.id);
  if (byId) return byId;

  const normalize = (value: string) => value.trim().toLowerCase();
  const targetTitle = normalize(suggestion.title);
  const targetArtist = normalize(suggestion.artist);

  const byTitleAndArtist = items.find(
    (song) =>
      normalize(song.title) === targetTitle &&
      normalize(song.artist) === targetArtist
  );
  if (byTitleAndArtist) return byTitleAndArtist;

  const byTitle = items.find((song) => normalize(song.title) === targetTitle);
  return byTitle ?? items[0];
}

type JapaneseDisplayMode = "original" | "romaji" | "interlinear";
type TranslateDisplayMode = "bilingual" | "translated" | "original";

const TARGET_LANGUAGES = [
  { code: "id", label: "Indonesia" },
  { code: "en", label: "Inggris" },
  { code: "ja", label: "Jepang" },
  { code: "ko", label: "Korea" },
  { code: "ms", label: "Melayu" },
  { code: "es", label: "Spanyol" },
];

/**
 * Strictly extracts and validates an 11-character YouTube video ID from a watch URL,
 * youtu.be short link, /shorts/ URL, /embed/ URL, or raw 11-char ID.
 */
function extractYouTubeVideoId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (YOUTUBE_VIDEO_ID_RE.test(trimmed)) {
    return trimmed;
  }

  try {
    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const url = new URL(withProtocol);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");

    let candidate: string | null = null;
    if (host === "youtu.be") {
      candidate = url.pathname.split("/").filter(Boolean)[0] ?? null;
    } else if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com" ||
      host === "youtube-nocookie.com"
    ) {
      const segments = url.pathname.split("/").filter(Boolean);
      if (
        segments.length >= 2 &&
        (segments[0] === "shorts" ||
          segments[0] === "embed" ||
          segments[0] === "live" ||
          segments[0] === "v")
      ) {
        candidate = segments[1];
      } else {
        candidate = url.searchParams.get("v");
      }
    }

    if (candidate && YOUTUBE_VIDEO_ID_RE.test(candidate)) {
      return candidate;
    }
  } catch {
    return null;
  }

  return null;
}

function getSongContent(song: ChordLyricsSongItem | null): string {
  if (!song) return "";
  return song.lyrics_with_chords || song.content || "";
}

function getRomajiPlainText(line: ParsedSongLine | undefined): string {
  if (!line) return "";
  if (line.type === "inline-chords" && line.segments) {
    return line.segments.map((seg) => seg.text).join("").trim();
  }
  if (line.type === "plain") {
    return line.raw.trim();
  }
  return "";
}

function getChordStatusBadgeText(song: ChordLyricsSongItem): string {
  if (song.has_chords) {
    return `Chord Tersedia (${song.chord_source ?? song.source})`;
  }
  const sourceLabel = song.source.toLowerCase().includes("lrclib")
    ? "LRCLIB"
    : song.source;
  return `Lirik Saja (${sourceLabel})`;
}

export function LyricsChordsStudio() {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ChordLyricsSongItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Typeahead Combobox Suggestions State
  const [suggestions, setSuggestions] = useState<ChordLyricsSuggestion[]>([]);
  const [isSuggestOpen, setIsSuggestOpen] = useState(false);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [hasCompletedSuggest, setHasCompletedSuggest] = useState(false);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);

  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const suggestRequestIdRef = useRef(0);
  const suppressedSuggestQueryRef = useRef<string | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchRequestIdRef = useRef(0);

  const [selectedSong, setSelectedSong] = useState<ChordLyricsSongItem | null>(
    null
  );
  const [semitones, setSemitones] = useState(0);
  const [preferFlat, setPreferFlat] = useState(false);
  const [fontSize, setFontSize] = useState<"sm" | "base" | "lg">("base");

  // Custom Paste / Edit Mode
  const [isEditingContent, setIsEditingContent] = useState(false);
  const [draftContent, setDraftContent] = useState("");

  // Translation State
  const [targetLang, setTargetLang] = useState("id");
  const [isTranslating, setIsTranslating] = useState(false);
  const [translatedLines, setTranslatedLines] = useState<
    LyricsTranslatedLine[] | null
  >(null);
  const [translateMode, setTranslateMode] =
    useState<TranslateDisplayMode>("bilingual");
  const [translateError, setTranslateError] = useState<string | null>(null);

  // Japanese Romaji State
  const [japaneseMode, setJapaneseMode] =
    useState<JapaneseDisplayMode>("interlinear");
  const [resolvedRomaji, setResolvedRomaji] = useState<{
    cacheKey: string;
    romajiLyrics: string | null;
    error: string | null;
  } | null>(null);
  const romajiRequestIdRef = useRef(0);

  // YouTube Embed Player State
  const [resolvedYoutube, setResolvedYoutube] = useState<{
    songId: string;
    videoId: string | null;
    title: string | null;
    note: string | null;
  } | null>(null);
  const [manualYoutube, setManualYoutube] = useState<{
    songId: string;
    videoId: string;
    title: string | null;
  } | null>(null);
  const [isYoutubeExpanded, setIsYoutubeExpanded] = useState(true);
  const [youtubeInput, setYoutubeInput] = useState("");
  const [youtubeInputError, setYoutubeInputError] = useState<string | null>(null);
  const youtubeRequestIdRef = useRef(0);

  // Auto-Scroll State
  const [isAutoScrolling, setIsAutoScrolling] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Inspected Chord Diagram + Audio Preview State
  const [inspectedChord, setInspectedChord] = useState<string | null>(null);

  const songContent = useMemo(() => getSongContent(selectedSong), [selectedSong]);

  const hasJapanese = useMemo(() => {
    if (!selectedSong) return false;
    return Boolean(
      selectedSong.has_japanese || JAPANESE_CHAR_RE.test(songContent)
    );
  }, [selectedSong, songContent]);

  const romajiCacheKey = useMemo(() => {
    if (!selectedSong || !hasJapanese || selectedSong.romaji_lyrics) {
      return null;
    }
    if (!songContent.trim()) return null;
    return `${selectedSong.id}::${songContent}`;
  }, [selectedSong, hasJapanese, songContent]);

  const isTransliteratingRomaji = Boolean(
    romajiCacheKey && resolvedRomaji?.cacheKey !== romajiCacheKey
  );

  const romajiError =
    romajiCacheKey && resolvedRomaji?.cacheKey === romajiCacheKey
      ? resolvedRomaji.error
      : null;

  const activeRomajiText = useMemo(() => {
    if (!selectedSong || !hasJapanese) return null;
    if (selectedSong.romaji_lyrics) return selectedSong.romaji_lyrics;
    if (romajiCacheKey && resolvedRomaji?.cacheKey === romajiCacheKey) {
      return resolvedRomaji.romajiLyrics;
    }
    return null;
  }, [selectedSong, hasJapanese, romajiCacheKey, resolvedRomaji]);

  const hasBuiltinYoutubeId = Boolean(
    selectedSong?.youtube_video_id &&
      YOUTUBE_VIDEO_ID_RE.test(selectedSong.youtube_video_id)
  );
  const manualYtMatch =
    selectedSong && manualYoutube?.songId === selectedSong.id
      ? manualYoutube
      : null;
  const resolvedYtMatch =
    selectedSong && resolvedYoutube?.songId === selectedSong.id
      ? resolvedYoutube
      : null;
  const isResolvingYoutube = Boolean(
    selectedSong &&
      selectedSong.source !== "Custom Input" &&
      !hasBuiltinYoutubeId &&
      !manualYtMatch &&
      !resolvedYtMatch
  );
  const youtubeVideoId =
    manualYtMatch?.videoId ??
    (hasBuiltinYoutubeId ? selectedSong?.youtube_video_id ?? null : null) ??
    resolvedYtMatch?.videoId ??
    null;
  const youtubeVideoTitle =
    manualYtMatch?.title ??
    (hasBuiltinYoutubeId && selectedSong
      ? `${selectedSong.title} — ${selectedSong.artist}`
      : null) ??
    resolvedYtMatch?.title ??
    null;
  const youtubeResolveNote =
    selectedSong?.source === "Custom Input" && !manualYtMatch
      ? "Tempel link atau ID YouTube secara manual untuk memutar referensi audio."
      : resolvedYtMatch?.note ?? null;
  const isYoutubeManualOverride = Boolean(manualYtMatch);

  const handleInspectChord = useCallback((chordName: string) => {
    const clean = chordName.trim();
    if (!clean) return;
    setInspectedChord(clean);
    const diagram = resolveDynamicChordDiagram(clean);
    guitarSynth.playChordDiagram(diagram, DEFAULT_GUITAR_TUNING, 0, 1.5);
  }, []);

  const dynamicChordDiagrams = useMemo(() => {
    if (!inspectedChord) return [];
    return [resolveDynamicChordDiagram(inspectedChord)];
  }, [inspectedChord]);

  const handleSelectSong = useCallback((song: ChordLyricsSongItem) => {
    setSelectedSong(song);
    setSemitones(0);
    setTranslatedLines(null);
    setTranslateError(null);
    setIsEditingContent(false);
    setIsAutoScrolling(false);
    setInspectedChord(null);
    setJapaneseMode("interlinear");
    setYoutubeInput("");
    setYoutubeInputError(null);
  }, []);

  const handleSearch = useCallback(
    async (
      queryOverride?: string,
      targetSuggestion?: ChordLyricsSuggestion
    ) => {
      const q = queryOverride !== undefined ? queryOverride : searchQuery;

      // Cancel any pending typeahead suggest request and close dropdown
      suggestAbortRef.current?.abort();
      suggestAbortRef.current = null;
      suggestRequestIdRef.current += 1;
      setIsSuggestOpen(false);
      setIsSuggesting(false);
      setActiveSuggestionIndex(-1);

      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      const requestId = ++searchRequestIdRef.current;

      setIsSearching(true);
      setSearchError(null);
      try {
        const data = await api.searchLyricsChords(q, controller.signal);
        if (
          controller.signal.aborted ||
          requestId !== searchRequestIdRef.current
        ) {
          return;
        }
        const items = data.results || [];
        setSearchResults(items);
        if (targetSuggestion) {
          const matched = findMatchingSong(items, targetSuggestion);
          if (matched) {
            handleSelectSong(matched);
          }
        } else if (items.length > 0 && !q) {
          setSelectedSong((prev) => prev ?? items[0]);
        }
      } catch (err) {
        if (
          controller.signal.aborted ||
          requestId !== searchRequestIdRef.current
        ) {
          return;
        }
        if (err instanceof Error && err.name === "AbortError") return;
        setSearchError(
          err instanceof Error
            ? `Gagal mencari lagu: ${err.message}. Pastikan backend FastAPI berjalan.`
            : "Gagal menghubungi server pencarian lirik."
        );
      } finally {
        if (requestId === searchRequestIdRef.current) {
          setIsSearching(false);
        }
      }
    },
    [searchQuery, handleSelectSong]
  );

  const handleSelectSuggestion = useCallback(
    (item: ChordLyricsSuggestion) => {
      const nextQuery = `${item.title} ${item.artist}`.trim();
      suppressedSuggestQueryRef.current = nextQuery;
      setSearchQuery(nextQuery);
      setSuggestions([]);
      setIsSuggestOpen(false);
      setActiveSuggestionIndex(-1);
      setHasCompletedSuggest(false);
      setSuggestError(null);
      void handleSearch(nextQuery, item);
    },
    [handleSearch]
  );

  const clearSuggestState = useCallback(() => {
    suggestAbortRef.current?.abort();
    suggestAbortRef.current = null;
    suggestRequestIdRef.current += 1;
    setSuggestions([]);
    setIsSuggestOpen(false);
    setIsSuggesting(false);
    setHasCompletedSuggest(false);
    setSuggestError(null);
    setActiveSuggestionIndex(-1);
  }, []);

  const handleSearchInputChange = (nextValue: string) => {
    suppressedSuggestQueryRef.current = null;
    setSearchQuery(nextValue);

    const trimmed = nextValue.trim();
    if (trimmed.length < SUGGEST_MIN_QUERY_LENGTH) {
      clearSuggestState();
    } else {
      setActiveSuggestionIndex(-1);
      setIsSuggesting(true);
      setSuggestError(null);
      setHasCompletedSuggest(false);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      if (suggestions.length > 0) {
        e.preventDefault();
        if (!isSuggestOpen) {
          setIsSuggestOpen(true);
          setActiveSuggestionIndex(0);
        } else {
          setActiveSuggestionIndex((prev) =>
            prev < suggestions.length - 1 ? prev + 1 : 0
          );
        }
      }
      return;
    }

    if (e.key === "ArrowUp") {
      if (suggestions.length > 0) {
        e.preventDefault();
        if (!isSuggestOpen) {
          setIsSuggestOpen(true);
          setActiveSuggestionIndex(suggestions.length - 1);
        } else {
          setActiveSuggestionIndex((prev) =>
            prev > 0 ? prev - 1 : suggestions.length - 1
          );
        }
      }
      return;
    }

    if (e.key === "Enter") {
      if (
        isSuggestOpen &&
        activeSuggestionIndex >= 0 &&
        activeSuggestionIndex < suggestions.length
      ) {
        e.preventDefault();
        handleSelectSuggestion(suggestions[activeSuggestionIndex]);
      }
      return;
    }

    if (e.key === "Escape") {
      if (isSuggestOpen) {
        e.preventDefault();
        setIsSuggestOpen(false);
        setActiveSuggestionIndex(-1);
      }
    }
  };

  // Debounced 250ms typeahead suggestions with AbortController + sequence guard
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (
      trimmed.length < SUGGEST_MIN_QUERY_LENGTH ||
      (suppressedSuggestQueryRef.current !== null &&
        trimmed === suppressedSuggestQueryRef.current)
    ) {
      return;
    }

    suggestAbortRef.current?.abort();
    const controller = new AbortController();
    suggestAbortRef.current = controller;
    const requestId = ++suggestRequestIdRef.current;

    const timer = setTimeout(() => {
      suggestLyricsSongs(trimmed, 8, controller.signal)
        .then((res) => {
          if (
            controller.signal.aborted ||
            requestId !== suggestRequestIdRef.current
          ) {
            return;
          }
          setSuggestions(res.suggestions || []);
          setActiveSuggestionIndex(-1);
          setIsSuggestOpen(true);
          setHasCompletedSuggest(true);
          setIsSuggesting(false);
        })
        .catch((err) => {
          if (
            controller.signal.aborted ||
            requestId !== suggestRequestIdRef.current
          ) {
            return;
          }
          if (err instanceof Error && err.name === "AbortError") return;
          setSuggestions([]);
          setActiveSuggestionIndex(-1);
          setSuggestError(
            err instanceof Error
              ? err.message
              : "Gagal memuat saran pencarian."
          );
          setIsSuggestOpen(true);
          setHasCompletedSuggest(true);
          setIsSuggesting(false);
        });
    }, SUGGEST_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
      if (suggestAbortRef.current === controller) {
        suggestAbortRef.current = null;
      }
    };
  }, [searchQuery]);

  // Close suggestions dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setIsSuggestOpen(false);
        setActiveSuggestionIndex(-1);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Scroll highlighted option into view during keyboard navigation
  useEffect(() => {
    if (!isSuggestOpen || activeSuggestionIndex < 0) return;
    const activeEl = document.getElementById(
      getSuggestOptionId(activeSuggestionIndex)
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [activeSuggestionIndex, isSuggestOpen]);

  // Abort any active manual search on unmount
  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  // Load initial curated songs on mount
  useEffect(() => {
    const controller = new AbortController();
    api
      .searchLyricsChords("", controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        const items = data.results || [];
        setSearchResults(items);
        if (items.length > 0) {
          setSelectedSong((prev) => prev ?? items[0]);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setSearchError(
          err instanceof Error
            ? `Gagal mencari lagu: ${err.message}.`
            : "Gagal menghubungi server pencarian lirik."
        );
      });
    return () => {
      controller.abort();
    };
  }, []);

  // Resolve YouTube Video ID when selected song changes (with cleanup & race-condition guard)
  useEffect(() => {
    if (
      !selectedSong ||
      selectedSong.source === "Custom Input" ||
      hasBuiltinYoutubeId ||
      manualYtMatch ||
      resolvedYtMatch
    ) {
      return;
    }

    const requestId = ++youtubeRequestIdRef.current;
    const controller = new AbortController();
    const targetSongId = selectedSong.id;
    const fallbackTitle = `${selectedSong.title} — ${selectedSong.artist}`;
    const query = `${selectedSong.title} ${selectedSong.artist}`.trim();

    resolveLyricsYouTubeVideo(query, controller.signal)
      .then((res) => {
        if (
          controller.signal.aborted ||
          requestId !== youtubeRequestIdRef.current
        ) {
          return;
        }
        if (
          res.success &&
          res.video_id &&
          YOUTUBE_VIDEO_ID_RE.test(res.video_id)
        ) {
          setResolvedYoutube({
            songId: targetSongId,
            videoId: res.video_id,
            title: res.title || fallbackTitle,
            note: null,
          });
        } else {
          setResolvedYoutube({
            songId: targetSongId,
            videoId: null,
            title: null,
            note: "Video YouTube otomatis tidak ditemukan. Tempel link YouTube di bawah ini.",
          });
        }
      })
      .catch((err) => {
        if (
          controller.signal.aborted ||
          requestId !== youtubeRequestIdRef.current
        ) {
          return;
        }
        if (err instanceof Error && err.name === "AbortError") return;
        setResolvedYoutube({
          songId: targetSongId,
          videoId: null,
          title: null,
          note: "Gagal mencari video YouTube otomatis. Anda tetap bisa menempel link secara manual.",
        });
      });

    return () => {
      controller.abort();
    };
  }, [selectedSong, hasBuiltinYoutubeId, manualYtMatch, resolvedYtMatch]);

  // Transliterate Japanese lyrics to Romaji when needed (including manual paste/edit)
  useEffect(() => {
    if (!romajiCacheKey || resolvedRomaji?.cacheKey === romajiCacheKey) {
      return;
    }

    const requestId = ++romajiRequestIdRef.current;
    const controller = new AbortController();
    const targetKey = romajiCacheKey;

    transliterateLyricsToRomaji(songContent, controller.signal)
      .then((res) => {
        if (
          controller.signal.aborted ||
          requestId !== romajiRequestIdRef.current
        ) {
          return;
        }
        setResolvedRomaji({
          cacheKey: targetKey,
          romajiLyrics:
            res.success && res.romaji_lyrics ? res.romaji_lyrics : null,
          error: null,
        });
      })
      .catch((err) => {
        if (
          controller.signal.aborted ||
          requestId !== romajiRequestIdRef.current
        ) {
          return;
        }
        if (err instanceof Error && err.name === "AbortError") return;
        setResolvedRomaji({
          cacheKey: targetKey,
          romajiLyrics: null,
          error:
            err instanceof Error
              ? `Gagal mengonversi Romaji: ${err.message}`
              : "Gagal mengonversi teks Jepang ke Romaji.",
        });
      });

    return () => {
      controller.abort();
    };
  }, [romajiCacheKey, songContent, resolvedRomaji?.cacheKey]);

  // Auto-scroll effect (targets AppShell <main> container or falls back to window)
  useEffect(() => {
    if (!isAutoScrolling) return;
    const mainScroller = scrollContainerRef.current?.closest("main");
    const interval = setInterval(() => {
      if (mainScroller && mainScroller.scrollHeight > mainScroller.clientHeight) {
        mainScroller.scrollBy({ top: 1, behavior: "auto" });
      } else {
        window.scrollBy({ top: 1, behavior: "auto" });
      }
    }, 60);
    return () => clearInterval(interval);
  }, [isAutoScrolling]);

  const handleCreateCustomSong = () => {
    const initialContent = `[Verse 1]
[C]Tulis atau paste chord & lirik [G]di sini
[Am]Bisa pakai kurung siku atau chord di [F]atas lirik

C       G           Am         F
Atau tempel format ChordTela / Ultimate Guitar!`;

    const custom: ChordLyricsSongItem = {
      id: `custom-${Date.now()}`,
      title: "Lagu Kustom / Paste Chord",
      artist: "Editor Mandiri",
      album: "Editor Mandiri",
      key: "C",
      bpm: 100,
      source: "Custom Input",
      has_chords: true,
      chord_source: "Custom Input",
      has_japanese: false,
      youtube_video_id: null,
      youtube_url: null,
      lyrics_with_chords: initialContent,
      content: initialContent,
      romaji_lyrics: null,
    };
    setSelectedSong(custom);
    setDraftContent(initialContent);
    setSemitones(0);
    setTranslatedLines(null);
    setTranslateError(null);
    setInspectedChord(null);
    setIsEditingContent(true);
    setJapaneseMode("interlinear");
    setYoutubeInput("");
    setYoutubeInputError(null);
  };

  const handleSaveEditedContent = () => {
    if (!selectedSong) return;
    const hasJp = JAPANESE_CHAR_RE.test(draftContent);
    setSelectedSong({
      ...selectedSong,
      lyrics_with_chords: draftContent,
      content: draftContent,
      has_chords: true,
      has_japanese: hasJp,
      romaji_lyrics: null,
    });
    setTranslatedLines(null);
    setIsEditingContent(false);
  };

  const handleApplyYoutubeLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSong) return;
    const extracted = extractYouTubeVideoId(youtubeInput);
    if (!extracted) {
      setYoutubeInputError(
        "Link atau ID YouTube tidak valid. Gunakan URL youtube.com/watch?v=…, youtu.be/…, /shorts/…, atau ID 11 karakter (a-z, A-Z, 0-9, _, -)."
      );
      return;
    }
    setYoutubeInputError(null);
    setManualYoutube({
      songId: selectedSong.id,
      videoId: extracted,
      title: `${selectedSong.title} — ${selectedSong.artist}`,
    });
    setIsYoutubeExpanded(true);
    setYoutubeInput("");
  };

  const handleResetYoutubeOverride = () => {
    if (!selectedSong) return;
    setManualYoutube(null);
    setYoutubeInputError(null);
    setResolvedYoutube((prev) =>
      prev?.songId === selectedSong.id ? null : prev
    );
  };

  const handleTranslate = async () => {
    if (!selectedSong) return;
    setIsTranslating(true);
    setTranslateError(null);
    try {
      const data = await api.translateLyricsChords({
        content: songContent,
        target_lang: targetLang,
        source_lang: "auto",
      });
      setTranslatedLines(data.lines || []);
      setTranslateMode("bilingual");
    } catch (err) {
      setTranslateError(
        err instanceof Error
          ? `Gagal menerjemahkan: ${err.message}`
          : "Gagal menerjemahkan lirik."
      );
    } finally {
      setIsTranslating(false);
    }
  };

  const parsedOriginalLines = useMemo(() => {
    if (!selectedSong) return [];
    return parseAndTransposeSong(songContent, semitones, preferFlat);
  }, [selectedSong, songContent, semitones, preferFlat]);

  const parsedRomajiLines = useMemo(() => {
    if (!activeRomajiText) return null;
    return parseAndTransposeSong(activeRomajiText, semitones, preferFlat);
  }, [activeRomajiText, semitones, preferFlat]);

  const uniqueChords = useMemo(() => {
    if (!selectedSong) return [];
    return extractUniqueChords(songContent, semitones, preferFlat);
  }, [selectedSong, songContent, semitones, preferFlat]);

  const currentKey = useMemo(() => {
    if (!selectedSong?.key) return "--";
    return transposeChord(selectedSong.key, semitones, preferFlat);
  }, [selectedSong, semitones, preferFlat]);

  const textSizeClass =
    fontSize === "sm"
      ? "text-xs sm:text-sm"
      : fontSize === "lg"
      ? "text-base sm:text-lg"
      : "text-sm sm:text-base";

  const showRomajiControls = hasJapanese && !isEditingContent;
  const effectiveJapaneseMode: JapaneseDisplayMode = showRomajiControls
    ? japaneseMode
    : "original";

  return (
    <div className="w-full max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border-subtle">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/12 px-2 py-0.5 text-[11px] font-mono font-medium text-emerald-700 dark:text-emerald-300 border border-emerald-600/25 dark:border-emerald-500/30">
              <Music2 className="w-3 h-3" aria-hidden="true" />
              <span>Lyrics, Chords &amp; Romaji Studio</span>
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-ink-primary mt-1.5 text-balance">
            Cari Lirik, Chord Gitar &amp; Transpose
          </h2>
          <p className="text-xs sm:text-sm text-ink-secondary mt-0.5">
            Cari chord &amp; lirik multi-sumber, putar referensi YouTube, ubah nada instan, dan tampilkan Romaji lagu Jepang.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCreateCustomSong}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border-strong bg-surface hover:bg-elevated text-xs font-mono font-semibold text-ink-primary transition-colors active:scale-[0.98] cursor-pointer self-start sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
        >
          <Edit3 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <span>Paste / Tulis Chord Sendiri</span>
        </button>
      </div>

      {/* Search Bar with Accessible Typeahead Combobox */}
      <div ref={searchContainerRef} className="relative">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSearch();
          }}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1 min-w-0">
            <label htmlFor="lyrics-search-input" className="sr-only">
              Cari judul lagu atau nama artis
            </label>
            <Search
              className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              id="lyrics-search-input"
              name="song-search"
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-haspopup="listbox"
              aria-expanded={isSuggestOpen && suggestions.length > 0}
              aria-controls={
                isSuggestOpen && suggestions.length > 0
                  ? SUGGEST_LISTBOX_ID
                  : undefined
              }
              aria-activedescendant={
                isSuggestOpen &&
                activeSuggestionIndex >= 0 &&
                activeSuggestionIndex < suggestions.length
                  ? getSuggestOptionId(activeSuggestionIndex)
                  : undefined
              }
              autoComplete="off"
              spellCheck={false}
              value={searchQuery}
              onChange={(e) => handleSearchInputChange(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              onFocus={() => {
                if (
                  searchQuery.trim().length >= SUGGEST_MIN_QUERY_LENGTH &&
                  suppressedSuggestQueryRef.current === null &&
                  (suggestions.length > 0 || hasCompletedSuggest)
                ) {
                  setIsSuggestOpen(true);
                }
              }}
              onBlur={(e) => {
                const nextFocused = e.relatedTarget as Node | null;
                if (
                  nextFocused &&
                  searchContainerRef.current &&
                  !searchContainerRef.current.contains(nextFocused)
                ) {
                  setIsSuggestOpen(false);
                  setActiveSuggestionIndex(-1);
                }
              }}
              placeholder="Cari judul lagu atau artis (contoh: Sukidakara Yuika, Sheila On 7, Ed Sheeran…)"
              className="w-full pl-10 pr-16 py-2.5 rounded-lg border border-border-strong bg-surface text-sm text-ink-primary placeholder:text-ink-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
            />
            <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
              {isSuggesting && (
                <Loader2
                  className="w-3.5 h-3.5 animate-spin text-ink-muted"
                  aria-hidden="true"
                />
              )}
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    suppressedSuggestQueryRef.current = null;
                    setSearchQuery("");
                    clearSuggestState();
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Hapus kata kunci pencarian"
                  className="p-1 rounded-md text-ink-muted hover:text-ink-primary hover:bg-elevated transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <button
            type="submit"
            disabled={isSearching}
            className="px-4 py-2.5 rounded-lg bg-ink-primary hover:opacity-90 disabled:opacity-60 text-canvas text-xs sm:text-sm font-mono font-semibold transition-opacity active:scale-[0.98] cursor-pointer flex items-center gap-1.5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
          >
            {isSearching ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Search className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{isSearching ? "Mencari…" : "Cari"}</span>
          </button>
        </form>

        {/* Typeahead Dropdown */}
        {isSuggestOpen &&
          searchQuery.trim().length >= SUGGEST_MIN_QUERY_LENGTH && (
            <div className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-xl border border-border-strong bg-surface shadow-lg shadow-black/10 dark:shadow-black/45 overflow-hidden">
              {suggestions.length > 0 ? (
                <>
                  <div
                    id={SUGGEST_LISTBOX_ID}
                    role="listbox"
                    aria-label="Rekomendasi lagu dan artis"
                    className="max-h-80 overflow-y-auto p-1.5 space-y-0.5 overscroll-contain"
                  >
                    {suggestions.map((item, idx) => {
                      const isActive = activeSuggestionIndex === idx;
                      return (
                        <button
                          key={`${item.id}-${idx}`}
                          id={getSuggestOptionId(idx)}
                          type="button"
                          role="option"
                          tabIndex={-1}
                          aria-selected={isActive}
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => setActiveSuggestionIndex(idx)}
                          onClick={() => handleSelectSuggestion(item)}
                          className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                            isActive
                              ? "bg-elevated text-ink-primary ring-1 ring-emerald-600/35 dark:ring-emerald-500/40"
                              : "text-ink-primary hover:bg-elevated/70"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <Music2
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isActive
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-ink-muted"
                              }`}
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium truncate text-ink-primary">
                                {renderHighlightedText(item.title, searchQuery)}
                              </p>
                              <p className="text-xs truncate text-ink-secondary">
                                {renderHighlightedText(item.artist, searchQuery)}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {item.has_japanese && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-amber-500/12 border border-amber-600/25 dark:border-amber-500/30 text-amber-700 dark:text-amber-300">
                                JP
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-medium border ${
                                item.has_chords
                                  ? "bg-emerald-500/12 border-emerald-600/25 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                                  : "bg-sky-500/12 border-sky-600/25 dark:border-sky-500/30 text-sky-700 dark:text-sky-300"
                              }`}
                            >
                              {item.has_chords ? (
                                <CheckCircle2
                                  className="w-2.5 h-2.5"
                                  aria-hidden="true"
                                />
                              ) : (
                                <BookOpenText
                                  className="w-2.5 h-2.5"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{item.has_chords ? "Chord" : "Lirik"}</span>
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="px-3 py-1.5 border-t border-border-subtle bg-inset flex items-center justify-between text-[10px] font-mono text-ink-muted">
                    <span className="tabular-nums">
                      {suggestions.length} saran lagu
                    </span>
                    <span className="hidden sm:inline">
                      ↑↓ Pilih · Enter Muat · Esc Tutup
                    </span>
                  </div>
                </>
              ) : (
                <div
                  role="status"
                  aria-live="polite"
                  className="px-3.5 py-3 text-xs font-mono text-ink-muted flex items-center gap-2"
                >
                  {suggestError ? (
                    <>
                      <AlertCircle
                        className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="text-rose-700 dark:text-rose-300">
                        Saran tidak tersedia ({suggestError})
                      </span>
                    </>
                  ) : isSuggesting ? (
                    <>
                      <Loader2
                        className="w-3.5 h-3.5 animate-spin shrink-0"
                        aria-hidden="true"
                      />
                      <span>Mencari saran lagu…</span>
                    </>
                  ) : (
                    <span>
                      Tidak ada saran instan — tekan Enter untuk cari penuh.
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
      </div>

      {searchError && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 p-3 rounded-lg bg-rose-500/10 border border-rose-600/25 dark:border-rose-500/30 text-xs font-mono text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{searchError}</span>
        </div>
      )}

      {/* Main Split Grid: Results List (Left) + Studio Reader/Player/Transposer (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Search Results */}
        <aside className="lg:col-span-4 studio-card rounded-xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-mono font-medium uppercase tracking-wider text-ink-muted tabular-nums">
              Hasil Lagu ({searchResults.length})
            </span>
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  suppressedSuggestQueryRef.current = null;
                  setSearchQuery("");
                  clearSuggestState();
                  handleSearch("");
                }}
                className="text-[11px] font-mono font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 rounded"
              >
                Reset
              </button>
            )}
          </div>

          <div className="space-y-1.5 max-h-[540px] overflow-y-auto pr-1">
            {searchResults.map((song) => {
              const isSelected = selectedSong?.id === song.id;
              return (
                <button
                  key={song.id}
                  type="button"
                  onClick={() => handleSelectSong(song)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
                    isSelected
                      ? "bg-elevated border-emerald-600/40 dark:border-emerald-500/45"
                      : "bg-inset border-border-subtle hover:border-border-strong hover:bg-elevated"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold truncate text-ink-primary">
                        {song.title}
                      </p>
                      <p className="text-xs text-ink-secondary truncate">
                        {song.artist}
                      </p>
                    </div>
                    {song.has_japanese && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-amber-500/12 border border-amber-600/25 dark:border-amber-500/30 text-amber-700 dark:text-amber-300 shrink-0">
                        JP
                      </span>
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                        song.has_chords
                          ? "bg-emerald-500/12 border-emerald-600/25 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                          : "bg-sky-500/12 border-sky-600/25 dark:border-sky-500/30 text-sky-700 dark:text-sky-300"
                      }`}
                    >
                      {song.has_chords ? (
                        <CheckCircle2 className="w-2.5 h-2.5" aria-hidden="true" />
                      ) : (
                        <BookOpenText className="w-2.5 h-2.5" aria-hidden="true" />
                      )}
                      <span>{getChordStatusBadgeText(song)}</span>
                    </span>
                  </div>
                </button>
              );
            })}

            {searchResults.length === 0 && !isSearching && (
              <div className="py-8 text-center text-xs font-mono text-ink-muted">
                Tidak ada hasil ditemukan. Coba kata kunci lain atau klik &ldquo;Paste / Tulis Chord Sendiri&rdquo;.
              </div>
            )}
          </div>
        </aside>

        {/* Right: Chord Sheet, YouTube Player, Romaji, Transposer & Translator */}
        <div className="lg:col-span-8 space-y-4 min-w-0">
          {selectedSong ? (
            <>
              {/* Control Bar */}
              <div className="studio-card rounded-xl p-4 space-y-3.5">
                {/* Song Title, Source Status Badge & Sheet Actions */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold tracking-tight text-ink-primary truncate">
                        {selectedSong.title}
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-medium border ${
                          selectedSong.has_chords
                            ? "bg-emerald-500/12 border-emerald-600/25 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                            : "bg-sky-500/12 border-sky-600/25 dark:border-sky-500/30 text-sky-700 dark:text-sky-300"
                        }`}
                      >
                        {selectedSong.has_chords ? (
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        ) : (
                          <BookOpenText className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>{getChordStatusBadgeText(selectedSong)}</span>
                      </span>
                    </div>
                    <p className="text-xs font-mono text-ink-secondary">
                      {selectedSong.artist}
                      {selectedSong.album ? ` · ${selectedSong.album}` : ""}
                      {selectedSong.bpm ? ` · ${selectedSong.bpm} BPM` : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsAutoScrolling((p) => !p)}
                      aria-pressed={isAutoScrolling}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-mono font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
                        isAutoScrolling
                          ? "bg-emerald-500/15 border-emerald-600/35 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                          : "bg-inset border-border-subtle text-ink-secondary hover:text-ink-primary hover:border-border-strong"
                      }`}
                    >
                      {isAutoScrolling ? (
                        <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>Auto-Scroll</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!isEditingContent) {
                          setDraftContent(songContent);
                          setIsEditingContent(true);
                        } else {
                          handleSaveEditedContent();
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border-subtle bg-inset hover:bg-elevated hover:border-border-strong text-xs font-mono font-medium text-ink-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                    >
                      {isEditingContent ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          <span>Simpan</span>
                        </>
                      ) : (
                        <>
                          <Edit3 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                          <span>Edit / Tambah Chord</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Transpose Controls Row */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-mono uppercase text-ink-muted">
                      Transpose Nada:
                    </span>
                    <div className="inline-flex items-center rounded-lg border border-border-subtle bg-inset p-0.5">
                      <button
                        type="button"
                        onClick={() => setSemitones((s) => Math.max(-12, s - 1))}
                        className="px-2.5 py-1 rounded-md hover:bg-elevated text-ink-primary text-xs font-mono font-bold flex items-center gap-1 cursor-pointer active:scale-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                        title="Turunkan 1/2 nada (-1 semitone)"
                        aria-label="Turunkan 1 semitone"
                      >
                        <ArrowDown className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                        <span>-1</span>
                      </button>

                      <span className="px-3 text-xs font-mono font-bold text-ink-primary min-w-[84px] text-center tabular-nums">
                        {semitones === 0
                          ? "Asli (0)"
                          : `${semitones > 0 ? "+" : ""}${semitones} Nada`}
                      </span>

                      <button
                        type="button"
                        onClick={() => setSemitones((s) => Math.min(12, s + 1))}
                        className="px-2.5 py-1 rounded-md hover:bg-elevated text-ink-primary text-xs font-mono font-bold flex items-center gap-1 cursor-pointer active:scale-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                        title="Naikkan 1/2 nada (+1 semitone)"
                        aria-label="Naikkan 1 semitone"
                      >
                        <span>+1</span>
                        <ArrowUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      </button>
                    </div>

                    {semitones !== 0 && (
                      <button
                        type="button"
                        onClick={() => setSemitones(0)}
                        className="p-1.5 rounded-lg border border-border-subtle bg-inset hover:bg-elevated text-ink-secondary hover:text-ink-primary cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                        title="Reset ke nada asli"
                        aria-label="Reset transpose ke nada asli"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setPreferFlat((p) => !p)}
                      className="px-2.5 py-1 rounded-lg border border-border-subtle bg-inset hover:bg-elevated text-xs font-mono text-ink-secondary hover:text-ink-primary cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                      title="Ganti tampilan Sharp (#) atau Flat (b)"
                    >
                      {preferFlat ? "♭ Flat" : "♯ Sharp"}
                    </button>

                    {selectedSong.has_chords && (
                      <span className="text-xs font-mono text-ink-secondary ml-1">
                        Key:{" "}
                        <strong className="text-ink-primary tabular-nums">
                          {currentKey}
                        </strong>
                      </span>
                    )}
                  </div>

                  {/* Font Size */}
                  <div
                    role="group"
                    aria-label="Ukuran teks lirik"
                    className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-inset p-0.5 text-[11px] font-mono"
                  >
                    {(["sm", "base", "lg"] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setFontSize(sz)}
                        aria-pressed={fontSize === sz}
                        className={`px-2 py-0.5 rounded cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
                          fontSize === sz
                            ? "bg-surface text-ink-primary border border-border-strong font-bold"
                            : "text-ink-muted hover:text-ink-primary border border-transparent"
                        }`}
                      >
                        {sz === "sm" ? "A-" : sz === "base" ? "A" : "A+"}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Japanese Romaji Mode Row (Auto-detected) */}
                {hasJapanese && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-mono uppercase text-ink-muted flex items-center gap-1.5">
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-500" />
                        <span>Lirik Jepang (Alfabet / Romaji):</span>
                      </span>
                      {isTransliteratingRomaji && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono text-ink-secondary">
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          <span>Mengonversi Romaji…</span>
                        </span>
                      )}
                    </div>

                    <div
                      role="group"
                      aria-label="Mode tampilan aksara Jepang"
                      className="inline-flex items-center rounded-lg border border-border-subtle bg-inset p-0.5 text-[11px] font-mono"
                    >
                      {(
                        [
                          { id: "original", label: "Asli" },
                          { id: "romaji", label: "Romaji" },
                          { id: "interlinear", label: "Asli + Romaji" },
                        ] as const
                      ).map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => setJapaneseMode(mode.id)}
                          aria-pressed={japaneseMode === mode.id}
                          className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
                            japaneseMode === mode.id
                              ? "bg-surface text-ink-primary border border-border-strong font-bold"
                              : "text-ink-muted hover:text-ink-primary border border-transparent"
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {romajiError && (
                  <p
                    role="status"
                    aria-live="polite"
                    className="text-xs font-mono text-rose-700 dark:text-rose-400"
                  >
                    {romajiError}
                  </p>
                )}

                {/* Translate Controls Row */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor="lyrics-target-lang"
                      className="text-[11px] font-mono uppercase text-ink-muted flex items-center gap-1"
                    >
                      <Languages className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                      <span>Terjemahkan:</span>
                    </label>
                    <select
                      id="lyrics-target-lang"
                      name="target-lang"
                      value={targetLang}
                      onChange={(e) => setTargetLang(e.target.value)}
                      className="px-2.5 py-1 rounded-lg border border-border-subtle bg-inset text-xs font-mono text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                    >
                      {TARGET_LANGUAGES.map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={handleTranslate}
                      disabled={isTranslating}
                      className="px-3 py-1 rounded-lg bg-sky-500/12 hover:bg-sky-500/20 border border-sky-600/25 dark:border-sky-500/35 text-sky-700 dark:text-sky-200 text-xs font-mono font-semibold transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/70"
                    >
                      {isTranslating ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{isTranslating ? "Menerjemahkan…" : "Translate Lirik"}</span>
                    </button>
                  </div>

                  {translatedLines && (
                    <div
                      role="group"
                      aria-label="Mode tampilan terjemahan"
                      className="inline-flex items-center rounded-lg border border-border-subtle bg-inset p-0.5 text-[11px] font-mono"
                    >
                      {(
                        [
                          { id: "bilingual", label: "Bilingual" },
                          { id: "translated", label: "Terjemahan" },
                          { id: "original", label: "Asli" },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setTranslateMode(m.id)}
                          aria-pressed={translateMode === m.id}
                          className={`px-2 py-0.5 rounded cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/70 ${
                            translateMode === m.id
                              ? "bg-surface text-sky-700 dark:text-sky-300 border border-border-strong font-bold"
                              : "text-ink-muted hover:text-ink-primary border border-transparent"
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {translateError && (
                  <p
                    role="status"
                    aria-live="polite"
                    className="text-xs font-mono text-rose-700 dark:text-rose-400"
                  >
                    {translateError}
                  </p>
                )}

                {/* Unique Chords Used Summary */}
                {uniqueChords.length > 0 && !isEditingContent && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border-subtle">
                    <span className="text-[11px] font-mono text-ink-muted mr-1 flex items-center gap-1">
                      <Volume2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      <span>Chord Dipakai (Klik untuk diagram &amp; bunyi):</span>
                    </span>
                    {uniqueChords.map((ch) => {
                      const isActive = inspectedChord === ch;
                      return (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => handleInspectChord(ch)}
                          className={`px-2.5 py-0.5 rounded-md border text-xs font-mono font-bold transition-colors cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
                            isActive
                              ? "bg-ink-primary text-canvas border-ink-primary"
                              : "bg-amber-500/12 border-amber-600/25 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20"
                          }`}
                        >
                          {ch}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Collapsible YouTube Reference Player */}
              <div className="studio-card rounded-xl overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-border-subtle bg-inset">
                  <div className="flex items-center gap-2 min-w-0">
                    <PlayCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-mono font-semibold text-ink-primary truncate">
                      Referensi Audio YouTube
                    </span>
                    {isResolvingYoutube && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-ink-muted">
                        <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                        <span>Mencari video…</span>
                      </span>
                    )}
                    {youtubeVideoId && !isResolvingYoutube && (
                      <span className="hidden sm:inline text-[11px] font-mono text-ink-muted truncate max-w-[240px]">
                        · {youtubeVideoTitle || youtubeVideoId}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {youtubeVideoId && (
                      <a
                        href={`https://www.youtube.com/watch?v=${youtubeVideoId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border-subtle bg-surface hover:bg-elevated text-[11px] font-mono text-ink-secondary hover:text-ink-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                      >
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        <span className="hidden sm:inline">YouTube</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsYoutubeExpanded((prev) => !prev)}
                      aria-expanded={isYoutubeExpanded}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-border-subtle bg-surface hover:bg-elevated text-[11px] font-mono font-medium text-ink-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                    >
                      {isYoutubeExpanded ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Sembunyikan</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Tampilkan Player</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {isYoutubeExpanded && (
                  <div className="p-4 space-y-3">
                    {youtubeVideoId && YOUTUBE_VIDEO_ID_RE.test(youtubeVideoId) ? (
                      <div className="aspect-video w-full overflow-hidden rounded-lg border border-border-subtle bg-black">
                        <iframe
                          key={youtubeVideoId}
                          src={`https://www.youtube-nocookie.com/embed/${youtubeVideoId}`}
                          title={
                            youtubeVideoTitle ||
                            `YouTube player untuk ${selectedSong.title}`
                          }
                          className="w-full h-full border-0"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                          allowFullScreen
                          referrerPolicy="strict-origin-when-cross-origin"
                        />
                      </div>
                    ) : (
                      <div className="rounded-lg border border-dashed border-border-strong bg-inset px-4 py-5 text-center space-y-1">
                        {isResolvingYoutube ? (
                          <div className="flex items-center justify-center gap-2 text-xs font-mono text-ink-secondary">
                            <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            <span>Mencari video YouTube untuk &ldquo;{selectedSong.title}&rdquo;…</span>
                          </div>
                        ) : (
                          <p className="text-xs font-mono text-ink-muted">
                            {youtubeResolveNote ||
                              "Belum ada video YouTube terpasang. Tempel URL atau ID YouTube di bawah ini."}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Quick Input: Ganti Link YouTube */}
                    <form
                      onSubmit={handleApplyYoutubeLink}
                      className="flex flex-col sm:flex-row sm:items-center gap-2"
                    >
                      <label
                        htmlFor="youtube-override-input"
                        className="text-[11px] font-mono font-medium text-ink-secondary shrink-0"
                      >
                        Ganti Link YouTube:
                      </label>
                      <div className="flex flex-1 items-center gap-2 min-w-0">
                        <input
                          id="youtube-override-input"
                          name="youtube-url-or-id"
                          type="text"
                          autoComplete="off"
                          spellCheck={false}
                          value={youtubeInput}
                          onChange={(e) => {
                            setYoutubeInput(e.target.value);
                            if (youtubeInputError) setYoutubeInputError(null);
                          }}
                          placeholder="https://youtu.be/… atau watch?v=… atau ID 11 karakter"
                          className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-border-subtle bg-inset text-xs font-mono text-ink-primary placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded-lg border border-border-strong bg-elevated hover:bg-surface text-xs font-mono font-semibold text-ink-primary transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                        >
                          Terapkan
                        </button>
                        {isYoutubeManualOverride &&
                          selectedSong.source !== "Custom Input" && (
                            <button
                              type="button"
                              onClick={handleResetYoutubeOverride}
                              className="px-2.5 py-1.5 rounded-lg border border-border-subtle bg-inset hover:bg-elevated text-[11px] font-mono text-ink-secondary hover:text-ink-primary transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                              title="Kembalikan ke video hasil pencarian otomatis"
                            >
                              Auto
                            </button>
                          )}
                      </div>
                    </form>

                    {youtubeInputError && (
                      <p
                        role="status"
                        aria-live="polite"
                        className="text-[11px] font-mono text-rose-700 dark:text-rose-400"
                      >
                        {youtubeInputError}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Interactive Chord Diagram & Audio Preview Panel */}
              {inspectedChord && !isEditingContent && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setInspectedChord(null)}
                    aria-label="Tutup diagram chord"
                    className="absolute top-3.5 right-3.5 z-10 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-elevated hover:bg-inset border border-border-subtle text-[11px] font-mono text-ink-secondary hover:text-ink-primary cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                    title="Tutup diagram chord"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                    <span>Tutup</span>
                  </button>
                  <ChordVoicingDiagram
                    selectedChordName={inspectedChord}
                    chordDiagrams={dynamicChordDiagrams}
                    tuning={DEFAULT_GUITAR_TUNING}
                    capo={0}
                  />
                </div>
              )}

              {/* Song Sheet / Editor Body */}
              <div
                ref={scrollContainerRef}
                className="studio-card rounded-xl p-5 sm:p-7"
              >
                {isEditingContent ? (
                  <div className="space-y-3">
                    <label
                      htmlFor="lyrics-editor-textarea"
                      className="block text-xs font-mono text-ink-secondary"
                    >
                      Gunakan format{" "}
                      <code className="text-amber-700 dark:text-amber-300 font-semibold">
                        [C]Lirik
                      </code>{" "}
                      atau tempel chord di baris atas lirik. Mendukung aksara Jepang (otomatis dikonversi ke Romaji setelah disimpan).
                    </label>
                    <textarea
                      id="lyrics-editor-textarea"
                      value={draftContent}
                      onChange={(e) => setDraftContent(e.target.value)}
                      rows={16}
                      className="w-full p-4 rounded-lg border border-border-strong bg-inset font-mono text-sm text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 leading-relaxed"
                    />
                  </div>
                ) : (
                  <div className={`font-mono leading-relaxed space-y-1.5 ${textSizeClass}`}>
                    {parsedOriginalLines.map((origLine, idx) => {
                      const romLine =
                        parsedRomajiLines &&
                        parsedRomajiLines.length === parsedOriginalLines.length
                          ? parsedRomajiLines[idx]
                          : parsedRomajiLines?.[idx];

                      // In "romaji" mode, render the transposed Romaji parsed line when available
                      const line =
                        effectiveJapaneseMode === "romaji" && romLine
                          ? romLine
                          : origLine;

                      const tr =
                        translatedLines && idx < translatedLines.length
                          ? translatedLines[idx]
                          : null;

                      if (line.type === "empty") {
                        return <div key={idx} className="h-3" />;
                      }

                      if (line.type === "section") {
                        return (
                          <div key={idx} className="pt-3 pb-1">
                            <span className="inline-block px-2.5 py-0.5 rounded-md bg-elevated border border-border-subtle text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                              {line.sectionLabel}
                            </span>
                          </div>
                        );
                      }

                      if (line.type === "chord-only") {
                        return (
                          <div
                            key={idx}
                            className="whitespace-pre text-amber-700 dark:text-amber-400 font-bold tracking-wide pt-1"
                          >
                            {line.raw.split(/(\s+)/).map((part, pIdx) =>
                              isChordToken(part) ? (
                                <button
                                  key={pIdx}
                                  type="button"
                                  onClick={() => handleInspectChord(part)}
                                  className="hover:underline hover:text-amber-600 dark:hover:text-amber-200 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 rounded"
                                  title={`Lihat diagram & dengar ${part}`}
                                >
                                  {part}
                                </button>
                              ) : (
                                <span key={pIdx}>{part}</span>
                              )
                            )}
                          </div>
                        );
                      }

                      const interlinearRomajiText =
                        effectiveJapaneseMode === "interlinear"
                          ? getRomajiPlainText(romLine)
                          : "";
                      const origPlainForCompare = getRomajiPlainText(origLine);
                      const showInterlinearRomaji =
                        Boolean(interlinearRomajiText) &&
                        interlinearRomajiText !== origPlainForCompare;

                      if (line.type === "inline-chords" && line.segments) {
                        const showOriginal =
                          translateMode !== "translated" || !tr?.translated_lyrics;
                        const showTranslation =
                          tr?.translated_lyrics && translateMode !== "original";

                        return (
                          <div key={idx} className="space-y-0.5">
                            {showOriginal && (
                              <div className="flex flex-wrap items-end leading-tight pt-1">
                                {line.segments.map((seg, sIdx) => (
                                  <span
                                    key={sIdx}
                                    className="inline-flex flex-col items-start mr-0.5"
                                  >
                                    {seg.chord ? (
                                      <button
                                        type="button"
                                        onClick={() => handleInspectChord(seg.chord!)}
                                        className="text-amber-700 dark:text-amber-400 hover:text-amber-600 dark:hover:text-amber-200 hover:underline font-bold text-[0.85em] min-h-[1.2em] select-none pr-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 rounded"
                                        title={`Lihat diagram & dengar ${seg.chord}`}
                                      >
                                        {seg.chord}
                                      </button>
                                    ) : (
                                      <span className="text-[0.85em] min-h-[1.2em] select-none pr-1">
                                        {"\u00A0"}
                                      </span>
                                    )}
                                    <span className="text-ink-primary whitespace-pre">
                                      {seg.text || "\u00A0"}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )}
                            {showOriginal && showInterlinearRomaji && (
                              <p className="text-emerald-700 dark:text-emerald-300/90 text-[0.88em] pl-0.5">
                                {interlinearRomajiText}
                              </p>
                            )}
                            {showTranslation && (
                              <p className="text-sky-700 dark:text-sky-300/90 italic text-[0.9em] pl-0.5">
                                ↳ {tr.translated_lyrics}
                              </p>
                            )}
                          </div>
                        );
                      }

                      // Plain lyrics
                      const showOrigPlain =
                        translateMode !== "translated" || !tr?.translated_lyrics;
                      const showTrPlain =
                        tr?.translated_lyrics && translateMode !== "original";

                      return (
                        <div key={idx} className="space-y-0.5">
                          {showOrigPlain && (
                            <p className="text-ink-primary whitespace-pre-wrap">
                              {line.raw}
                            </p>
                          )}
                          {showOrigPlain && showInterlinearRomaji && (
                            <p className="text-emerald-700 dark:text-emerald-300/90 text-[0.88em]">
                              {interlinearRomajiText}
                            </p>
                          )}
                          {showTrPlain && (
                            <p className="text-sky-700 dark:text-sky-300/90 italic text-[0.9em]">
                              {translateMode === "bilingual" ? "↳ " : ""}
                              {tr.translated_lyrics}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="studio-card rounded-xl border-dashed py-16 flex flex-col items-center justify-center text-center px-4">
              <FileText className="w-10 h-10 text-ink-muted mb-3" aria-hidden="true" />
              <p className="text-sm font-semibold text-ink-primary">
                Pilih lagu di sebelah kiri atau cari judul lagu
              </p>
              <p className="text-xs text-ink-secondary mt-1 max-w-md">
                Anda dapat memutar referensi YouTube, menaikkan/menurunkan nada chord secara instan, mengonversi lirik Jepang ke Romaji, dan menerjemahkan lirik.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
