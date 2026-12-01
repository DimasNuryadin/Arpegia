"use client";

import React, { useState, useMemo } from "react";
import {
  Search,
  X,
  FileMusic,
  Music,
  Flame,
  Compass,
  Coffee,
  Heart,
  Gamepad2,
  Sparkles,
  Play,
  Globe,
  SlidersHorizontal,
  ChevronRight,
  ExternalLink,
  Check,
  Download,
  Star,
} from "lucide-react";
import {
  OnlineTabItem,
  ONLINE_TAB_CATEGORIES,
  ONLINE_TAB_DATABASE,
  searchOnlineTabs,
} from "../lib/online-tabs";

interface OnlineTabExplorerProps {
  onSelectTab: (item: OnlineTabItem) => void;
  onLoadCustomUrl?: (url: string) => Promise<void>;
  isOpen?: boolean;
  onClose?: () => void;
  variant?: "modal" | "embedded";
}

const CATEGORY_ICON_MAP: Record<string, React.ReactNode> = {
  all: <Sparkles className="w-3.5 h-3.5" />,
  gpx: <FileMusic className="w-3.5 h-3.5 text-amber-400" />,
  jazz: <Coffee className="w-3.5 h-3.5 text-amber-300" />,
  classical: <Compass className="w-3.5 h-3.5 text-emerald-400" />,
};

export function OnlineTabExplorer({
  onSelectTab,
  onLoadCustomUrl,
  isOpen = true,
  onClose,
  variant = "embedded",
}: OnlineTabExplorerProps) {
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>("all");
  const [customUrl, setCustomUrl] = useState<string>("");
  const [isUrlImportOpen, setIsUrlImportOpen] = useState<boolean>(false);
  const [isImportingUrl, setIsImportingUrl] = useState<boolean>(false);
  const [urlImportError, setUrlImportError] = useState<string>("");

  // Search Results
  const filteredTabs = useMemo(() => {
    return searchOnlineTabs(searchQuery, {
      category: selectedCategory,
      difficulty: selectedDifficulty,
    });
  }, [searchQuery, selectedCategory, selectedDifficulty]);

  // Handle URL import
  const handleImportUrl = async () => {
    if (!customUrl.trim() || !onLoadCustomUrl) return;
    setUrlImportError("");
    setIsImportingUrl(true);
    try {
      await onLoadCustomUrl(customUrl.trim());
      setCustomUrl("");
      setIsUrlImportOpen(false);
      onClose?.();
    } catch (err) {
      setUrlImportError(
        err instanceof Error
          ? err.message
          : "Gagal memuat partitur dari URL tersebut. Pastikan URL dapat diakses."
      );
    } finally {
      setIsImportingUrl(false);
    }
  };

  const content = (
    <div className="flex flex-col gap-4 w-full">
      {/* Header bar (Search + Filter Controls) */}
      <div className="flex flex-col gap-3">
        {/* Search Bar Input */}
        <div className="relative flex items-center w-full">
          <Search className="absolute left-3.5 w-4 h-4 text-zinc-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari lagu online (misal: Hotel California, Peterpan, Fur Elise, Metallica, Dewa 19)..."
            className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-white/[0.08] bg-zinc-900/90 text-sm text-zinc-100 placeholder-zinc-500 font-sans focus:outline-none focus:border-amber-500/50 focus:ring-1 focus:ring-amber-500/30 transition-all shadow-inner"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-3 p-1 rounded-md text-zinc-400 hover:text-zinc-200 transition"
              title="Hapus pencarian"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Verified Catalog Notice */}
        <div className="flex items-start gap-2 p-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.04] text-[11px] font-mono text-emerald-300/90 leading-relaxed">
          <span className="text-emerald-400 mt-0.5 font-bold">✓</span>
          <span>
            <strong className="text-emerald-300">Koleksi Terverifikasi:</strong> Semua partitur bawaan di bawah ini adalah file Guitar Pro asli (<code className="text-emerald-200">.gpx</code>) dengan notasi dan audio 100% akurat. Untuk lagu lain (seperti Sungha Jung), silakan unduh file <code className="text-emerald-200">.gp5 / .gpx</code> dari situs komunitas dan gunakan tombol <strong>Upload File Lain</strong> atau <strong>Import URL / Web Tab</strong>.
          </span>
        </div>

        {/* Category Horizontal Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar touch-pan-x">
          {ONLINE_TAB_CATEGORIES.map((cat) => {
            const isActive = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono whitespace-nowrap transition-all cursor-pointer active:scale-95 ${
                  isActive
                    ? "bg-amber-500/20 border-amber-500/40 text-amber-300 font-semibold shadow-sm"
                    : "border-white/[0.08] bg-zinc-900/60 text-zinc-400 hover:text-zinc-200 hover:border-white/[0.14] hover:bg-zinc-900"
                }`}
              >
                {CATEGORY_ICON_MAP[cat.id]}
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>

        {/* Secondary Filter Row: Difficulty & Custom URL toggle */}
        <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-mono text-zinc-400 flex items-center gap-1">
              <SlidersHorizontal className="w-3 h-3 text-zinc-400" />
              Tingkat:
            </span>
            {(["all", "Beginner", "Intermediate", "Advanced"] as const).map(
              (lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setSelectedDifficulty(lvl)}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono transition-all cursor-pointer ${
                    selectedDifficulty === lvl
                      ? "bg-zinc-700 text-zinc-100 font-semibold"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {lvl === "all" ? "Semua" : lvl}
                </button>
              )
            )}
          </div>

          {/* Direct URL Importer Button */}
          {onLoadCustomUrl && (
            <button
              type="button"
              onClick={() => setIsUrlImportOpen((prev) => !prev)}
              className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-400 hover:text-amber-400 transition cursor-pointer"
            >
              <Globe className="w-3 h-3 text-amber-400/80" />
              <span>Import URL / Web Tab</span>
              <ChevronRight
                className={`w-3 h-3 transition-transform ${
                  isUrlImportOpen ? "rotate-90" : ""
                }`}
              />
            </button>
          )}
        </div>

        {/* Collapsible Custom URL Importer */}
        {isUrlImportOpen && onLoadCustomUrl && (
          <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.03] flex flex-col gap-2 mt-1">
            <div className="text-xs text-zinc-300 font-mono flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-amber-400" />
              <span>Muat dari URL Web Langsung (.gpx, .gp5, .musicxml, .txt):</span>
            </div>
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <input
                type="url"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://example.com/tabs/song.gpx atau raw tab text..."
                className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-white/[0.1] bg-zinc-950 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                onClick={handleImportUrl}
                disabled={isImportingUrl || !customUrl.trim()}
                className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-semibold font-mono transition-all active:scale-95 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
              >
                {isImportingUrl ? (
                  <span className="animate-spin">⏳</span>
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Muat</span>
              </button>
            </div>
            {urlImportError && (
              <p className="text-[11px] text-rose-400 font-mono mt-0.5">
                {urlImportError}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Results Header */}
      <div className="flex items-center justify-between text-xs font-mono text-zinc-400 pt-1 border-t border-white/[0.06]">
        <span>
          Ditemukan{" "}
          <strong className="text-zinc-200">{filteredTabs.length}</strong> tab
          online
        </span>
        {searchQuery && (
          <span className="text-[11px] text-zinc-400">
            Kata kunci: &ldquo;{searchQuery}&rdquo;
          </span>
        )}
      </div>

      {/* Grid of Tab Cards */}
      {filteredTabs.length === 0 ? (
        <div className="py-12 flex flex-col items-center justify-center text-center rounded-xl border border-dashed border-white/[0.08] bg-zinc-900/40">
          <Music className="w-8 h-8 text-zinc-400 mb-2" />
          <p className="text-sm font-medium text-zinc-300">
            Tidak ada tab yang cocok dengan &ldquo;{searchQuery}&rdquo;
          </p>
          <p className="text-xs text-zinc-400 mt-1 max-w-sm">
            Coba kata kunci lain atau pilih rekomendasi populer di bawah ini:
          </p>
          <div className="flex items-center gap-2 mt-4 flex-wrap justify-center">
            {["Isn't She Lovely", "Für Elise", "Stevie Wonder", "Beethoven"].map(
              (sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => setSearchQuery(sug)}
                  className="px-2.5 py-1 rounded-lg border border-white/[0.08] bg-zinc-900 text-xs font-mono text-amber-300 hover:border-amber-500/40 hover:bg-zinc-800 transition cursor-pointer"
                >
                  {sug}
                </button>
              )
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[520px] overflow-y-auto pr-1">
          {filteredTabs.map((item) => {
            const isGpx = item.format === "gpx";
            const diffColor =
              item.difficulty === "Beginner"
                ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
                : item.difficulty === "Intermediate"
                ? "text-amber-400 bg-amber-500/10 border-amber-500/20"
                : "text-rose-400 bg-rose-500/10 border-rose-500/20";

            return (
              <div
                key={item.id}
                className="group flex flex-col justify-between p-3.5 rounded-xl border border-white/[0.08] bg-zinc-900/60 hover:bg-zinc-900/90 hover:border-amber-500/40 transition-all shadow-sm"
              >
                {/* Card Top: Title, Artist, Badges */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm font-semibold text-zinc-100 group-hover:text-amber-300 transition-colors truncate">
                        {item.title}
                      </h4>
                      <p className="text-xs text-zinc-400 truncate">
                        {item.artist}
                      </p>
                    </div>

                    {/* Format Badge */}
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-medium border shrink-0 ${
                        isGpx
                          ? "bg-amber-500/15 border-amber-500/30 text-amber-300"
                          : "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                      }`}
                    >
                      {isGpx ? "🎸 GPX Score" : "📄 Tab Interaktif"}
                    </span>
                  </div>

                  {/* Description snippet */}
                  <p className="text-[11px] text-zinc-400 line-clamp-2 leading-relaxed">
                    {item.description}
                  </p>
                </div>

                {/* Card Bottom: Meta Tags & Action Button */}
                <div className="flex flex-col gap-2.5 mt-3 pt-2.5 border-t border-white/[0.06]">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-mono text-zinc-400">
                    <div className="flex items-center gap-1.5">
                      <span className={`px-1.5 py-0.2 rounded border ${diffColor}`}>
                        {item.difficulty}
                      </span>
                      <span>♩ {item.bpm} BPM</span>
                    </div>
                    <span className="text-[10px] text-zinc-400 truncate max-w-[120px]">
                      {item.source}
                    </span>
                  </div>

                  {/* Load Button */}
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTab(item);
                      onClose?.();
                    }}
                    className="w-full flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold font-mono transition-all active:scale-[0.97] shadow-sm cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Muat ke Studio</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  // Variant: Modal overlay
  if (variant === "modal") {
    if (!isOpen) return null;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
        <div className="relative w-full max-w-4xl max-h-[90vh] flex flex-col p-5 sm:p-6 rounded-2xl border border-white/[0.12] bg-zinc-950 shadow-2xl overflow-hidden">
          {/* Modal Header */}
          <div className="flex items-center justify-between pb-3.5 border-b border-white/[0.08] mb-4">
            <div className="flex items-center gap-2">
              <span className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
                <Globe className="w-5 h-5" />
              </span>
              <div>
                <h3 className="text-base font-semibold text-zinc-100">
                  Pencarian Tab & Partitur Online
                </h3>
                <p className="text-xs text-zinc-400">
                  Cari dan muat ribuan tab lagu legendaris tanpa perlu upload file
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition cursor-pointer"
              title="Tutup (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Modal Body */}
          <div className="flex-1 overflow-y-auto">{content}</div>
        </div>
      </div>
    );
  }

  // Variant: Embedded on page
  return (
    <div className="w-full p-4 sm:p-5 rounded-2xl border border-white/[0.08] bg-zinc-950/70 backdrop-blur-sm">
      <div className="flex items-center justify-between pb-3.5 border-b border-white/[0.08] mb-4">
        <div className="flex items-center gap-2">
          <span className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <Globe className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-sm sm:text-base font-semibold text-zinc-100 flex flex-wrap items-center gap-2">
              <span>Pencarian Tab & Partitur Online</span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                Online Hub
              </span>
            </h3>
            <p className="text-xs text-zinc-400">
              Pilih dari koleksi lengkap Guitar Pro, Rock, Pop, Klasik, Jazz, dan Lagu Indonesia
            </p>
          </div>
        </div>
      </div>

      {content}
    </div>
  );
}
