"use client";

import React, { useEffect, useRef } from "react";
import type { FretBoxRange, FretboardCell } from "../lib/music-theory";
import { useLanguage } from "../context/LanguageContext";

interface ScaleFretboardProps {
  rows: FretboardCell[][]; // ordered String 1 (top) -> String 6 (bottom)
  labelMode: "note" | "interval";
  activeBox: FretBoxRange | null;
  playingPos: { string: number; fret: number } | null;
  onPlayCell: (cell: FretboardCell) => void;
}

const INLAY_FRETS = new Set([3, 5, 7, 9, 15, 17]);

export function ScaleFretboard({
  rows,
  labelMode,
  activeBox,
  playingPos,
  onPlayCell,
}: ScaleFretboardProps) {
  const { t } = useLanguage();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const fretCount = rows[0]?.length ?? 16;

  // Auto-scroll smoothly toward the selected Box on mobile/compact screens
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || !activeBox) return;
    const fretWidth = 54; // matches min-w-[54px] per fret cell
    const targetScrollLeft = Math.max(0, (activeBox.startFret - 1) * fretWidth);
    container.scrollTo({ left: targetScrollLeft, behavior: "smooth" });
  }, [activeBox]);

  return (
    <div className="space-y-3">
      {/* Legend & Hint Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5 text-ink-secondary">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-500/30" />
            {t.theory.legendRoot}
          </span>
          <span className="inline-flex items-center gap-1.5 text-ink-secondary">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-500/25 border-2 border-sky-500" />
            {t.theory.legendChordTone}
          </span>
          <span className="inline-flex items-center gap-1.5 text-ink-secondary">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            {t.theory.legendBlueNote}
          </span>
          <span className="inline-flex items-center gap-1.5 text-ink-secondary">
            <span className="w-2.5 h-2.5 rounded-full bg-zinc-400 dark:bg-zinc-600" />
            {t.theory.legendScale}
          </span>
        </div>

        <span className="text-[10px] text-ink-muted">{t.theory.tapToHear}</span>
      </div>

      {/* Horizontal Scrollable Fretboard Container (sticky left open-string rail) */}
      <div
        ref={scrollContainerRef}
        className="w-full overflow-x-auto touch-pan-x rounded-xl border border-border-subtle bg-inset pb-1"
      >
        <div className="min-w-max">
          {/* Fret Numbers Header */}
          <div className="flex border-b border-border-subtle bg-surface/60">
            <div className="sticky left-0 z-20 w-[52px] flex-shrink-0 bg-surface border-r border-border-strong px-2 py-1.5 text-center text-[10px] font-mono text-ink-muted">
              0
            </div>
            {Array.from({ length: fretCount - 1 }, (_, i) => i + 1).map((fret) => {
              const inBox = activeBox
                ? fret >= activeBox.startFret && fret <= activeBox.endFret
                : false;
              return (
                <div
                  key={`hdr-${fret}`}
                  className={`w-[54px] flex-shrink-0 py-1.5 text-center text-[10px] font-mono tabular-nums border-r border-border-subtle/50 ${
                    inBox
                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-bold"
                      : "text-ink-muted"
                  }`}
                >
                  {fret}
                </div>
              );
            })}
          </div>

          {/* 6 String Rows (High E top -> Low E bottom) */}
          <div className="relative divide-y divide-border-subtle/40">
            {rows.map((row, rowIdx) => {
              const openCell = row[0];
              const stringThickness = 1 + rowIdx * 0.35; // thin top, thick bottom
              const isOpenPlaying =
                playingPos?.string === openCell.string && playingPos?.fret === 0;

              return (
                <div key={`str-${openCell.string}`} className="flex items-stretch">
                  {/* Sticky Open String / Nut Column */}
                  <div className="sticky left-0 z-20 w-[52px] flex-shrink-0 h-[44px] bg-surface border-r-[3px] border-border-strong flex items-center justify-center">
                    {openCell.isInScale ? (
                      <button
                        type="button"
                        onClick={() => onPlayCell(openCell)}
                        aria-label={`String ${openCell.string} open ${openCell.fullNote}`}
                        className={`w-8 h-8 rounded-full text-[11px] font-mono font-bold flex items-center justify-center transition-all duration-100 cursor-pointer active:scale-90 ${
                          isOpenPlaying
                            ? "ring-4 ring-emerald-400/60 scale-110 z-10"
                            : ""
                        } ${
                          openCell.inActiveBox ? "opacity-100" : "opacity-30"
                        } ${
                          openCell.isRoot
                            ? "bg-emerald-500 text-white shadow-sm"
                            : openCell.isBlueNote
                            ? "bg-amber-500 text-zinc-950"
                            : openCell.isChordTone
                            ? "bg-sky-500/20 text-sky-700 dark:text-sky-300 border-2 border-sky-500"
                            : "bg-elevated text-ink-primary border border-border-strong"
                        }`}
                      >
                        {labelMode === "note" ? openCell.noteName : openCell.interval}
                      </button>
                    ) : (
                      <span className="text-[11px] font-mono text-ink-muted">
                        {openCell.noteName}
                      </span>
                    )}
                  </div>

                  {/* Frets 1..maxFret */}
                  {row.slice(1).map((cell) => {
                    const isPlaying =
                      playingPos?.string === cell.string &&
                      playingPos?.fret === cell.fret;
                    const inBox = activeBox
                      ? cell.fret >= activeBox.startFret &&
                        cell.fret <= activeBox.endFret
                      : false;

                    return (
                      <div
                        key={`c-${cell.string}-${cell.fret}`}
                        className={`relative w-[54px] flex-shrink-0 h-[44px] flex items-center justify-center border-r border-border-strong/60 ${
                          inBox ? "bg-emerald-500/[0.06]" : ""
                        }`}
                      >
                        {/* Metallic Guitar String Line */}
                        <div
                          className="absolute inset-x-0 top-1/2 -translate-y-1/2 bg-zinc-400/55 dark:bg-zinc-500/50 pointer-events-none"
                          style={{ height: `${stringThickness}px` }}
                          aria-hidden="true"
                        />

                        {/* Note Token */}
                        {cell.isInScale && (
                          <button
                            type="button"
                            onClick={() => onPlayCell(cell)}
                            aria-label={`String ${cell.string} fret ${cell.fret} ${cell.fullNote} (${cell.interval})`}
                            className={`relative z-10 w-8 h-8 rounded-full text-[11px] font-mono font-bold flex items-center justify-center transition-all duration-100 cursor-pointer active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                              isPlaying
                                ? "ring-4 ring-emerald-400/70 scale-115 shadow-lg"
                                : ""
                            } ${cell.inActiveBox ? "opacity-100" : "opacity-25 hover:opacity-75"} ${
                              cell.isRoot
                                ? "bg-emerald-500 text-white shadow-[0_0_12px_rgba(16,185,129,0.4)]"
                                : cell.isBlueNote
                                ? "bg-amber-500 text-zinc-950 shadow-sm"
                                : cell.isChordTone
                                ? "bg-surface text-sky-700 dark:text-sky-300 border-2 border-sky-500"
                                : "bg-surface text-ink-primary border border-border-strong"
                            }`}
                          >
                            {labelMode === "note" ? cell.noteName : cell.interval}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>

          {/* Fretboard Position Inlay Markers Footer */}
          <div className="flex bg-surface/50 border-t border-border-subtle">
            <div className="sticky left-0 z-20 w-[52px] flex-shrink-0 bg-surface border-r border-border-strong h-6" />
            {Array.from({ length: fretCount - 1 }, (_, i) => i + 1).map((fret) => (
              <div
                key={`inlay-${fret}`}
                className="w-[54px] flex-shrink-0 h-6 flex items-center justify-center gap-1 border-r border-border-subtle/30"
              >
                {fret === 12 ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-zinc-400/50 dark:bg-zinc-600/70" />
                    <span className="w-2 h-2 rounded-full bg-zinc-400/50 dark:bg-zinc-600/70" />
                  </>
                ) : INLAY_FRETS.has(fret) ? (
                  <span className="w-2 h-2 rounded-full bg-zinc-400/50 dark:bg-zinc-600/70" />
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
