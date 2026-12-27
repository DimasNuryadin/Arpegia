"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  TUNING_CATALOG,
  TUNING_CATEGORIES,
  SEMITONE_OFFSET_OPTIONS,
  formatTuningNotes,
  type TunerCatalogItem,
  type TuningCategory,
} from "../lib/tuner-presets";
import { useLanguage } from "../context/LanguageContext";
import { ChevronDown, Search, RotateCcw, Check, Music2 } from "lucide-react";

interface TuningPickerProps {
  selectedItem: TunerCatalogItem;
  semitoneOffset: number;
  onSelectItem: (item: TunerCatalogItem) => void;
  onChangeSemitoneOffset: (offset: number) => void;
}

export function TuningPicker({
  selectedItem,
  semitoneOffset,
  onSelectItem,
  onChangeSemitoneOffset,
}: TuningPickerProps) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<TuningCategory | "all">("all");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return TUNING_CATALOG.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (!q) return true;
      const notesStr = formatTuningNotes(item.midis, item.useSharps ?? true, " ");
      return (
        item.name.toLowerCase().includes(q) ||
        item.shortName.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.popularSongs || "").toLowerCase().includes(q) ||
        notesStr.toLowerCase().includes(q)
      );
    });
  }, [search, category]);

  const currentNotes = formatTuningNotes(
    selectedItem.midis.map((m) => m + semitoneOffset),
    selectedItem.useSharps ?? true,
    " "
  );

  const offsetBadge =
    semitoneOffset === 0
      ? null
      : semitoneOffset < 0
      ? `${semitoneOffset} st`
      : `+${semitoneOffset} st`;

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0 max-w-full sm:max-w-[360px]">
      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="w-full flex items-center justify-between gap-2 min-h-[38px] px-3 py-1.5 rounded-lg bg-inset hover:bg-elevated border border-border-subtle hover:border-border-strong text-left transition-colors cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
      >
        <span className="flex items-center gap-2 min-w-0">
          <Music2
            className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 flex-shrink-0"
            aria-hidden="true"
          />
          <span className="text-xs font-semibold text-ink-primary truncate">
            {selectedItem.shortName}
          </span>
          <span className="text-[11px] font-mono text-ink-secondary truncate hidden xs:inline">
            ({currentNotes})
          </span>
          {offsetBadge && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-mono font-semibold flex-shrink-0">
              {offsetBadge}
            </span>
          )}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-ink-muted flex-shrink-0 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {/* Dropdown Panel */}
      {open && (
        <div
          role="dialog"
          aria-label={t.tuner.pickTuningAria}
          className="absolute left-0 right-0 sm:right-auto sm:w-[420px] top-[calc(100%+8px)] z-50 rounded-xl bg-surface border border-border-strong shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-100"
        >
          {/* Search Input */}
          <div className="p-2.5 border-b border-border-subtle">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.tuner.searchPlaceholder}
                className="w-full h-8 pl-8 pr-3 rounded-lg bg-inset border border-border-subtle text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-emerald-500/60"
                autoFocus
              />
            </div>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pt-2 pb-0.5">
              {TUNING_CATEGORIES.map((cat) => {
                const active = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategory(cat.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer flex-shrink-0 ${
                      active
                        ? "bg-ink-primary text-canvas font-semibold"
                        : "bg-inset text-ink-secondary hover:text-ink-primary hover:bg-elevated"
                    }`}
                  >
                    {t.tuner.categories[cat.id]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Down-Tune / Transpose Bar */}
          <div className="px-2.5 py-2 bg-inset/60 border-b border-border-subtle">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                {t.tuner.transposeTitle}
              </span>
              {semitoneOffset !== 0 && (
                <button
                  type="button"
                  onClick={() => onChangeSemitoneOffset(0)}
                  className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
                  <span>{t.tuner.reset}</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-5 sm:grid-cols-9 gap-1">
              {SEMITONE_OFFSET_OPTIONS.map((opt) => {
                const active = semitoneOffset === opt.semitones;
                return (
                  <button
                    key={opt.semitones}
                    type="button"
                    title={
                      t.tuner.offsets[
                        String(opt.semitones) as keyof typeof t.tuner.offsets
                      ] || opt.label
                    }
                    onClick={() => onChangeSemitoneOffset(opt.semitones)}
                    className={`h-7 rounded-md text-[11px] font-mono font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-emerald-600 text-white font-semibold"
                        : "bg-surface border border-border-subtle text-ink-secondary hover:text-ink-primary hover:border-border-strong"
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tuning List */}
          <ul
            role="listbox"
            className="max-h-[290px] overflow-y-auto divide-y divide-border-subtle/70"
          >
            {filteredItems.length === 0 ? (
              <li className="px-4 py-6 text-center text-xs text-ink-muted">
                {t.tuner.emptySearch} &ldquo;{search}&rdquo;
              </li>
            ) : (
              filteredItems.map((item) => {
                const isSelected = item.id === selectedItem.id;
                const notesLine = formatTuningNotes(
                  item.midis.map((m) => m + semitoneOffset),
                  item.useSharps ?? true,
                  " - "
                );
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onSelectItem(item);
                        setOpen(false);
                      }}
                      className={`w-full px-3 py-2.5 text-left flex items-start justify-between gap-2 transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-emerald-500/10"
                          : "hover:bg-elevated/80"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-xs font-semibold ${
                              isSelected
                                ? "text-emerald-700 dark:text-emerald-300"
                                : "text-ink-primary"
                            }`}
                          >
                            {item.name}
                          </span>
                          <span className="text-[11px] font-mono text-ink-secondary bg-inset px-1.5 py-0.5 rounded border border-border-subtle">
                            {notesLine}
                          </span>
                        </div>
                        {item.popularSongs && (
                          <div className="text-[11px] text-ink-muted mt-0.5 truncate">
                            {t.tuner.exampleLabel} {item.popularSongs}
                          </div>
                        )}
                      </div>
                      {isSelected && (
                        <Check
                          className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
