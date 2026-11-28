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
} from "lucide-react";
import {
  extractUniqueChords,
  isChordToken,
  parseAndTransposeSong,
  resolveDynamicChordDiagram,
  transposeChord,
} from "../lib/chord-transposer";
import { ChordVoicingDiagram } from "./ChordVoicingDiagram";
import { guitarSynth } from "../lib/synth";
import { DEFAULT_GUITAR_TUNING } from "../types";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL?.trim() || "http://127.0.0.1:8000"
).replace(/\/api\/v1\/analyze$/, "");

interface SongSearchItem {
  id: string;
  title: string;
  artist: string;
  album?: string;
  key: string;
  bpm?: number;
  has_chords: boolean;
  source: string;
  content: string;
}

interface TranslatedLine {
  original_line: string;
  stripped_lyrics: string;
  translated_lyrics: string;
}

const TARGET_LANGUAGES = [
  { code: "id", label: "🇮🇩 Indonesia" },
  { code: "en", label: "🇺🇸 Inggris" },
  { code: "ja", label: "🇯🇵 Jepang" },
  { code: "ko", label: "🇰🇷 Korea" },
  { code: "ms", label: "🇲🇾 Melayu" },
  { code: "es", label: "🇪🇸 Spanyol" },
];

export function LyricsChordsStudio() {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SongSearchItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedSong, setSelectedSong] = useState<SongSearchItem | null>(null);
  const [semitones, setSemitones] = useState(0);
  const [preferFlat, setPreferFlat] = useState(false);
  const [fontSize, setFontSize] = useState<"sm" | "base" | "lg">("base");

  // Custom Paste / Edit Mode
  const [isEditingContent, setIsEditingContent] = useState(false);
  const [draftContent, setDraftContent] = useState("");

  // Translation State
  const [targetLang, setTargetLang] = useState("id");
  const [isTranslating, setIsTranslating] = useState(false);
  const [translatedLines, setTranslatedLines] = useState<TranslatedLine[] | null>(null);
  const [translateMode, setTranslateMode] = useState<"bilingual" | "translated" | "original">("bilingual");
  const [translateError, setTranslateError] = useState<string | null>(null);

  // Auto-Scroll State
  const [isAutoScrolling, setIsAutoScrolling] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Inspected Chord Diagram + Audio Preview State
  const [inspectedChord, setInspectedChord] = useState<string | null>(null);

  const handleInspectChord = (chordName: string) => {
    const clean = chordName.trim();
    if (!clean) return;
    setInspectedChord(clean);
    const diagram = resolveDynamicChordDiagram(clean);
    guitarSynth.playChordDiagram(diagram, DEFAULT_GUITAR_TUNING, 0, 1.5);
  };

  const dynamicChordDiagrams = useMemo(() => {
    if (!inspectedChord) return [];
    return [resolveDynamicChordDiagram(inspectedChord)];
  }, [inspectedChord]);

  const handleSearch = useCallback(
    async (queryOverride?: string) => {
      const q = queryOverride !== undefined ? queryOverride : searchQuery;
      setIsSearching(true);
      setSearchError(null);
      try {
        const res = await fetch(
          `${API_BASE}/api/v1/chords-lyrics/search?q=${encodeURIComponent(q)}`
        );
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        const items: SongSearchItem[] = data.results || [];
        setSearchResults(items);
        if (items.length > 0 && !q) {
          setSelectedSong((prev) => prev ?? items[0]);
        }
      } catch (err) {
        setSearchError(
          err instanceof Error
            ? `Gagal mencari lagu: ${err.message}`
            : "Gagal menghubungi server pencarian lirik."
        );
      } finally {
        setIsSearching(false);
      }
    },
    [searchQuery]
  );

  // Load initial curated songs on mount
  useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/api/v1/chords-lyrics/search?q=`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const items: SongSearchItem[] = data.results || [];
        if (!active) return;
        setSearchResults(items);
        if (items.length > 0) {
          setSelectedSong((prev) => prev ?? items[0]);
        }
      })
      .catch((err) => {
        if (!active) return;
        setSearchError(
          err instanceof Error
            ? `Gagal mencari lagu: ${err.message}`
            : "Gagal menghubungi server pencarian lirik."
        );
      });
    return () => {
      active = false;
    };
  }, []);

  // Auto-scroll effect
  useEffect(() => {
    if (!isAutoScrolling) return;
    const interval = setInterval(() => {
      window.scrollBy({ top: 1, behavior: "auto" });
    }, 60);
    return () => clearInterval(interval);
  }, [isAutoScrolling]);

  const handleSelectSong = (song: SongSearchItem) => {
    setSelectedSong(song);
    setSemitones(0);
    setTranslatedLines(null);
    setTranslateError(null);
    setIsEditingContent(false);
    setIsAutoScrolling(false);
  };

  const handleCreateCustomSong = () => {
    const custom: SongSearchItem = {
      id: `custom-${Date.now()}`,
      title: "Lagu Kustom / Paste Chord",
      artist: "Editor Mandiri",
      key: "C",
      has_chords: true,
      source: "Custom Input",
      content: `[Verse 1]
[C]Tulis atau paste chord & lirik [G]di sini
[Am]Bisa pakai kurung siku atau chord di [F]atas lirik

C       G           Am         F
Atau tempel format ChordTela / Ultimate Guitar!`,
    };
    setSelectedSong(custom);
    setDraftContent(custom.content);
    setSemitones(0);
    setTranslatedLines(null);
    setIsEditingContent(true);
  };

  const handleSaveEditedContent = () => {
    if (!selectedSong) return;
    setSelectedSong({
      ...selectedSong,
      content: draftContent,
      has_chords: true,
    });
    setTranslatedLines(null);
    setIsEditingContent(false);
  };

  const handleTranslate = async () => {
    if (!selectedSong) return;
    setIsTranslating(true);
    setTranslateError(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/chords-lyrics/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: selectedSong.content,
          target_lang: targetLang,
          source_lang: "auto",
        }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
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

  const parsedLines = useMemo(() => {
    if (!selectedSong) return [];
    return parseAndTransposeSong(selectedSong.content, semitones, preferFlat);
  }, [selectedSong, semitones, preferFlat]);

  const uniqueChords = useMemo(() => {
    if (!selectedSong) return [];
    return extractUniqueChords(selectedSong.content, semitones, preferFlat);
  }, [selectedSong, semitones, preferFlat]);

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

  return (
    <div className="w-full max-w-6xl mx-auto space-y-5 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-mono font-semibold text-amber-300 border border-amber-500/30">
              <Music2 className="w-3 h-3" />
              Live Lyrics + Chord Transposer
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-100 mt-1.5">
            Cari Lirik, Chord Gitar &amp; Transpose
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-0.5">
            Cari lirik lagu secara live, naik/turunkan nada chord secara instan, dan terjemahkan lirik ke berbagai bahasa.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCreateCustomSong}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/[0.12] bg-zinc-900 hover:bg-zinc-800 text-xs font-mono font-semibold text-zinc-200 transition active:scale-95 cursor-pointer self-start sm:self-auto"
        >
          <Edit3 className="w-3.5 h-3.5 text-amber-400" />
          <span>Paste / Tulis Chord Sendiri</span>
        </button>
      </div>

      {/* Search Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSearch();
        }}
        className="flex items-center gap-2"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari judul lagu atau artis (contoh: Sheila On 7, Ed Sheeran, Coldplay, Yiruma...)"
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-white/[0.1] bg-zinc-900/80 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-400"
          />
        </div>
        <button
          type="submit"
          disabled={isSearching}
          className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950 text-xs sm:text-sm font-mono font-bold transition active:scale-95 cursor-pointer flex items-center gap-1.5 shrink-0"
        >
          {isSearching ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Search className="w-4 h-4" />
          )}
          <span>Cari</span>
        </button>
      </form>

      {searchError && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-mono text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{searchError}</span>
        </div>
      )}

      {/* Main Split Grid: Results List (Left) + Song Reader/Transposer/Translator (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Search Results */}
        <div className="lg:col-span-4 rounded-2xl border border-white/[0.08] bg-zinc-900/50 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
              Hasil Lagu ({searchResults.length})
            </span>
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  handleSearch("");
                }}
                className="text-[11px] font-mono text-amber-400 hover:text-amber-300 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          <div className="space-y-1.5 max-h-[520px] overflow-y-auto pr-1">
            {searchResults.map((song) => {
              const isSelected = selectedSong?.id === song.id;
              return (
                <button
                  key={song.id}
                  type="button"
                  onClick={() => handleSelectSong(song)}
                  className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? "bg-amber-500/15 border-amber-500/45 shadow-sm"
                      : "bg-zinc-950/50 border-white/[0.06] hover:border-white/[0.15] hover:bg-zinc-900"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-semibold truncate ${
                          isSelected ? "text-amber-300" : "text-zinc-100"
                        }`}
                      >
                        {song.title}
                      </p>
                      <p className="text-xs text-zinc-400 truncate">{song.artist}</p>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono border shrink-0 ${
                        song.has_chords
                          ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                          : "bg-sky-500/15 border-sky-500/30 text-sky-300"
                      }`}
                    >
                      {song.has_chords ? "Chord + Lirik" : "Lirik Live"}
                    </span>
                  </div>
                </button>
              );
            })}

            {searchResults.length === 0 && !isSearching && (
              <div className="py-8 text-center text-xs font-mono text-zinc-500">
                Tidak ada hasil ditemukan. Coba kata kunci lain atau klik &ldquo;Paste / Tulis Chord Sendiri&rdquo;.
              </div>
            )}
          </div>
        </div>

        {/* Right: Chord Sheet, Transposer & Translator */}
        <div className="lg:col-span-8 space-y-4">
          {selectedSong ? (
            <>
              {/* Sticky Control Bar: Transpose & Translate */}
              <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/80 backdrop-blur-md p-4 space-y-3.5 shadow-lg">
                {/* Song Title & Edit Button */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-zinc-100">
                      {selectedSong.title}
                    </h2>
                    <p className="text-xs font-mono text-zinc-400">
                      {selectedSong.artist} • Sumber: {selectedSong.source}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsAutoScrolling((p) => !p)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-mono transition cursor-pointer ${
                        isAutoScrolling
                          ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                          : "bg-zinc-950 border-white/[0.1] text-zinc-300 hover:text-white"
                      }`}
                    >
                      {isAutoScrolling ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      <span>Auto-Scroll</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!isEditingContent) {
                          setDraftContent(selectedSong.content);
                          setIsEditingContent(true);
                        } else {
                          handleSaveEditedContent();
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/[0.1] bg-zinc-950 hover:bg-zinc-800 text-xs font-mono text-zinc-300 transition cursor-pointer"
                    >
                      {isEditingContent ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Simpan</span>
                        </>
                      ) : (
                        <>
                          <Edit3 className="w-3.5 h-3.5 text-amber-400" />
                          <span>Edit / Tambah Chord</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Transpose Controls Row */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/[0.06]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-mono uppercase text-zinc-400">
                      Transpose Nada:
                    </span>
                    <div className="inline-flex items-center rounded-xl border border-white/[0.1] bg-zinc-950 p-0.5">
                      <button
                        type="button"
                        onClick={() => setSemitones((s) => Math.max(-12, s - 1))}
                        className="px-2.5 py-1 rounded-lg hover:bg-zinc-800 text-zinc-200 text-xs font-mono font-bold flex items-center gap-1 cursor-pointer active:scale-95"
                        title="Turunkan 1/2 nada (-1 semitone)"
                      >
                        <ArrowDown className="w-3.5 h-3.5 text-amber-400" />
                        <span>-1</span>
                      </button>

                      <span className="px-3 text-xs font-mono font-bold text-amber-300 min-w-[82px] text-center">
                        {semitones === 0
                          ? "Asli (0)"
                          : `${semitones > 0 ? "+" : ""}${semitones} Nada`}
                      </span>

                      <button
                        type="button"
                        onClick={() => setSemitones((s) => Math.min(12, s + 1))}
                        className="px-2.5 py-1 rounded-lg hover:bg-zinc-800 text-zinc-200 text-xs font-mono font-bold flex items-center gap-1 cursor-pointer active:scale-95"
                        title="Naikkan 1/2 nada (+1 semitone)"
                      >
                        <span>+1</span>
                        <ArrowUp className="w-3.5 h-3.5 text-emerald-400" />
                      </button>
                    </div>

                    {semitones !== 0 && (
                      <button
                        type="button"
                        onClick={() => setSemitones(0)}
                        className="p-1.5 rounded-lg border border-white/[0.1] bg-zinc-950 hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                        title="Reset ke nada asli"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setPreferFlat((p) => !p)}
                      className="px-2.5 py-1 rounded-lg border border-white/[0.1] bg-zinc-950 hover:bg-zinc-800 text-xs font-mono text-zinc-300 cursor-pointer"
                      title="Ganti tampilan Sharp (#) atau Flat (b)"
                    >
                      {preferFlat ? "♭ Flat" : "♯ Sharp"}
                    </button>

                    {selectedSong.has_chords && (
                      <span className="text-xs font-mono text-zinc-400 ml-1">
                        Key: <strong className="text-zinc-100">{currentKey}</strong>
                      </span>
                    )}
                  </div>

                  {/* Font Size */}
                  <div className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-zinc-950 p-0.5 text-[11px] font-mono">
                    {(["sm", "base", "lg"] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setFontSize(sz)}
                        className={`px-2 py-0.5 rounded cursor-pointer ${
                          fontSize === sz
                            ? "bg-zinc-800 text-amber-300 font-bold"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {sz === "sm" ? "A-" : sz === "base" ? "A" : "A+"}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Translate Controls Row */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/[0.06]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-mono uppercase text-zinc-400 flex items-center gap-1">
                      <Languages className="w-3.5 h-3.5 text-sky-400" />
                      <span>Terjemahkan:</span>
                    </span>
                    <select
                      value={targetLang}
                      onChange={(e) => setTargetLang(e.target.value)}
                      className="px-2.5 py-1 rounded-lg border border-white/[0.1] bg-zinc-950 text-xs font-mono text-zinc-200 focus:outline-none focus:border-sky-400"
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
                      className="px-3 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 text-xs font-mono font-semibold transition cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
                    >
                      {isTranslating ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>Translate Lirik</span>
                    </button>
                  </div>

                  {translatedLines && (
                    <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-zinc-950 p-0.5 text-[11px] font-mono">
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
                          className={`px-2 py-0.5 rounded cursor-pointer ${
                            translateMode === m.id
                              ? "bg-sky-500/25 text-sky-200 font-bold"
                              : "text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {translateError && (
                  <p className="text-xs font-mono text-rose-400">{translateError}</p>
                )}

                {/* Unique Chords Used Summary */}
                {uniqueChords.length > 0 && !isEditingContent && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.06]">
                    <span className="text-[11px] font-mono text-zinc-400 mr-1 flex items-center gap-1">
                      <Volume2 className="w-3 h-3 text-amber-400" />
                      <span>Chord Dipakai (Klik untuk diagram &amp; bunyi):</span>
                    </span>
                    {uniqueChords.map((ch) => {
                      const isActive = inspectedChord === ch;
                      return (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => handleInspectChord(ch)}
                          className={`px-2.5 py-0.5 rounded-md border text-xs font-mono font-bold transition-all cursor-pointer active:scale-95 ${
                            isActive
                              ? "bg-amber-500 text-zinc-950 border-amber-400 shadow-sm"
                              : "bg-amber-500/15 border-amber-500/30 text-amber-300 hover:bg-amber-500/25 hover:border-amber-400/50"
                          }`}
                        >
                          {ch}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Interactive Chord Diagram & Audio Preview Panel */}
              {inspectedChord && !isEditingContent && (
                <div className="relative animate-in fade-in duration-150">
                  <button
                    type="button"
                    onClick={() => setInspectedChord(null)}
                    className="absolute top-3.5 right-3.5 z-10 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-[11px] font-mono text-slate-300 hover:text-white cursor-pointer"
                    title="Tutup diagram chord"
                  >
                    <X className="w-3 h-3" />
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
                className="rounded-2xl border border-white/[0.08] bg-zinc-950/90 p-5 sm:p-7 shadow-xl"
              >
                {isEditingContent ? (
                  <div className="space-y-3">
                    <p className="text-xs font-mono text-zinc-400">
                      Gunakan format <code className="text-amber-300">[C]Lirik</code> atau tempel chord di baris atas lirik. Semua chord akan otomatis terdeteksi &amp; bisa di-transpose.
                    </p>
                    <textarea
                      value={draftContent}
                      onChange={(e) => setDraftContent(e.target.value)}
                      rows={16}
                      className="w-full p-4 rounded-xl border border-white/[0.12] bg-zinc-900 font-mono text-sm text-zinc-100 focus:outline-none focus:border-amber-400 leading-relaxed"
                    />
                  </div>
                ) : (
                  <div className={`font-mono leading-relaxed space-y-1.5 ${textSizeClass}`}>
                    {parsedLines.map((line, idx) => {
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
                            <span className="inline-block px-2.5 py-0.5 rounded-md bg-zinc-800 border border-white/[0.08] text-xs font-bold uppercase tracking-wider text-amber-300">
                              {line.sectionLabel}
                            </span>
                          </div>
                        );
                      }

                      if (line.type === "chord-only") {
                        return (
                          <div
                            key={idx}
                            className="whitespace-pre text-amber-400 font-bold tracking-wide pt-1"
                          >
                            {line.raw.split(/(\s+)/).map((part, pIdx) =>
                              isChordToken(part) ? (
                                <button
                                  key={pIdx}
                                  type="button"
                                  onClick={() => handleInspectChord(part)}
                                  className="hover:underline hover:text-amber-200 cursor-pointer transition-colors"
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

                      if (line.type === "inline-chords" && line.segments) {
                        const showOriginal = translateMode !== "translated" || !tr?.translated_lyrics;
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
                                        className="text-amber-400 hover:text-amber-200 hover:underline font-bold text-[0.85em] min-h-[1.2em] select-none pr-1 cursor-pointer transition-colors"
                                        title={`Lihat diagram & dengar ${seg.chord}`}
                                      >
                                        {seg.chord}
                                      </button>
                                    ) : (
                                      <span className="text-[0.85em] min-h-[1.2em] select-none pr-1">
                                        {"\u00A0"}
                                      </span>
                                    )}
                                    <span className="text-zinc-100 whitespace-pre">
                                      {seg.text || "\u00A0"}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )}
                            {showTranslation && (
                              <p className="text-sky-300/90 italic text-[0.9em] pl-0.5">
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
                            <p className="text-zinc-200 whitespace-pre-wrap">{line.raw}</p>
                          )}
                          {showTrPlain && (
                            <p className="text-sky-300/90 italic text-[0.9em]">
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
            <div className="rounded-2xl border border-dashed border-white/[0.1] bg-zinc-900/30 py-16 flex flex-col items-center justify-center text-center px-4">
              <FileText className="w-10 h-10 text-zinc-600 mb-3" />
              <p className="text-sm font-semibold text-zinc-300">
                Pilih lagu di sebelah kiri atau cari judul lagu
              </p>
              <p className="text-xs text-zinc-500 mt-1 max-w-md">
                Anda dapat menaikkan/menurunkan nada chord secara instan, mengedit atau menempel chord sendiri, dan menerjemahkan lirik ke Bahasa Indonesia atau bahasa lainnya.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
