"use client";

import React, { useState, useMemo } from "react";
import { CHROMATIC_SHARP } from "../lib/music-theory";
import {
  CAGED_SHAPES,
  CHEAT_SHEET_ITEMS,
  resolveCagedShape,
  type CagedLetter,
} from "../lib/theory-phase3";
import { guitarSynth } from "../lib/synth";
import { useLanguage } from "../context/LanguageContext";
import { BookOpen, Search, Volume2, ChevronDown, ChevronUp } from "lucide-react";

function CagedChordSvg({
  frets,
  rootStrings,
  shiftFrets,
}: {
  frets: [number, number, number, number, number, number];
  rootStrings: number[];
  shiftFrets: number;
}) {
  const played = frets.filter((f) => f > 0);
  const minPlayed = played.length > 0 ? Math.min(...played) : 1;
  const startFret = shiftFrets === 0 ? 1 : Math.min(shiftFrets, minPlayed);
  const numRows = 4;
  const left = 44;
  const top = 26;
  const colW = 24;
  const rowH = 26;

  return (
    <svg
      viewBox="0 0 196 150"
      className="w-full max-w-[196px] h-auto select-none"
      role="img"
      aria-label="CAGED chord shape diagram"
    >
      {/* Nut or starting fret label */}
      {startFret === 1 ? (
        <line
          x1={left}
          y1={top}
          x2={left + colW * 5}
          y2={top}
          stroke="var(--ink-primary)"
          strokeWidth="4"
        />
      ) : (
        <text
          x={left - 13}
          y={top + rowH * 0.65}
          textAnchor="end"
          fontSize="11"
          fontFamily="monospace"
          fontWeight="700"
          fill="#10b981"
        >
          {startFret}fr
        </text>
      )}

      {/* Horizontal Fret Lines */}
      {Array.from({ length: numRows + 1 }, (_, r) => (
        <line
          key={`r-${r}`}
          x1={left}
          y1={top + r * rowH}
          x2={left + colW * 5}
          y2={top + r * rowH}
          stroke="var(--border-strong)"
          strokeWidth="1.2"
        />
      ))}

      {/* Vertical String Lines */}
      {Array.from({ length: 6 }, (_, s) => (
        <line
          key={`s-${s}`}
          x1={left + s * colW}
          y1={top}
          x2={left + s * colW}
          y2={top + numRows * rowH}
          stroke="var(--ink-muted)"
          strokeOpacity="0.6"
          strokeWidth={1.6 - s * 0.14}
        />
      ))}

      {/* String Dots / Open / Muted Markers */}
      {frets.map((fret, idx) => {
        const stringNum = 6 - idx;
        const x = left + idx * colW;
        const isRoot = rootStrings.includes(stringNum);

        if (fret < 0) {
          return (
            <text
              key={`m-${idx}`}
              x={x}
              y={top - 9}
              textAnchor="middle"
              fontSize="11"
              fontFamily="monospace"
              fill="var(--ink-muted)"
            >
              ×
            </text>
          );
        }

        if (fret === 0) {
          return (
            <circle
              key={`o-${idx}`}
              cx={x}
              cy={top - 12}
              r="4.5"
              fill={isRoot ? "#10b981" : "none"}
              stroke={isRoot ? "#10b981" : "var(--ink-secondary)"}
              strokeWidth="1.6"
            />
          );
        }

        const relRow = fret - startFret + 1;
        if (relRow < 1 || relRow > numRows) return null;
        const cy = top + (relRow - 0.5) * rowH;

        return (
          <circle
            key={`d-${idx}`}
            cx={x}
            cy={cy}
            r="8.5"
            fill={isRoot ? "#10b981" : "var(--ink-primary)"}
          />
        );
      })}
    </svg>
  );
}

export function TheoryCheatSheet() {
  const { locale, t } = useLanguage();
  const [cagedRootPc, setCagedRootPc] = useState<number>(7); // G
  const [selectedLetter, setSelectedLetter] = useState<CagedLetter>("E");
  const [search, setSearch] = useState<string>("");
  const [openId, setOpenId] = useState<string | null>("steps");

  const resolved = useMemo(
    () => resolveCagedShape(selectedLetter, cagedRootPc),
    [selectedLetter, cagedRootPc]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return CHEAT_SHEET_ITEMS;
    return CHEAT_SHEET_ITEMS.filter(
      (item) =>
        item.titleEn.toLowerCase().includes(q) ||
        item.titleId.toLowerCase().includes(q) ||
        item.bodyEn.toLowerCase().includes(q) ||
        item.bodyId.toLowerCase().includes(q) ||
        (item.formula || "").toLowerCase().includes(q)
    );
  }, [search]);

  return (
    <div className="space-y-5">
      {/* CAGED System Interactive Card */}
      <div className="studio-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-ink-primary">
              {t.theory.caged.title}
            </h3>
            <p className="text-xs text-ink-secondary mt-0.5">
              {t.theory.caged.subtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={() => guitarSynth.playChord(resolved.chordSymbol, 2.0)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-semibold cursor-pointer active:scale-95 shadow-xs"
          >
            <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {t.theory.strum} {resolved.chordSymbol}
            </span>
          </button>
        </div>

        {/* Target Root Pills */}
        <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
          {CHROMATIC_SHARP.map((note, idx) => (
            <button
              key={`cg-${note}`}
              type="button"
              onClick={() => setCagedRootPc(idx)}
              className={`h-8 rounded-lg text-xs font-mono font-semibold cursor-pointer border transition-colors ${
                cagedRootPc === idx
                  ? "bg-emerald-600 text-white border-emerald-600"
                  : "bg-inset text-ink-secondary hover:text-ink-primary border-border-subtle"
              }`}
            >
              {note}
            </button>
          ))}
        </div>

        {/* 5 CAGED Shapes Selector + SVG Diagram */}
        <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-4 items-center p-4 rounded-xl bg-inset border border-border-subtle">
          <div className="flex flex-col items-center">
            <CagedChordSvg
              frets={resolved.frets}
              rootStrings={resolved.shape.rootStrings}
              shiftFrets={resolved.shiftFrets}
            />
            <span className="text-[11px] font-mono text-ink-muted mt-1">
              {t.theory.caged.barreLabel}:{" "}
              <strong className="text-ink-primary">
                {resolved.shiftFrets === 0
                  ? t.theory.caged.openPos
                  : `Fret ${resolved.shiftFrets}`}
              </strong>
            </span>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {CAGED_SHAPES.map((shape) => {
                const active = shape.letter === selectedLetter;
                return (
                  <button
                    key={shape.letter}
                    type="button"
                    onClick={() => setSelectedLetter(shape.letter)}
                    className={`w-11 h-11 rounded-xl font-mono text-base font-bold border transition-all cursor-pointer active:scale-95 ${
                      active
                        ? "bg-ink-primary text-canvas border-ink-primary shadow-sm"
                        : "bg-surface text-ink-primary border-border-subtle hover:border-border-strong"
                    }`}
                  >
                    {shape.letter}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1">
              <div className="text-sm font-semibold font-mono text-ink-primary">
                {resolved.chordSymbol} {t.theory.caged.usingShape}{" "}
                <span className="text-emerald-600 dark:text-emerald-400">
                  {selectedLetter}-Shape
                </span>
              </div>
              <p className="text-xs text-ink-secondary leading-relaxed">
                {locale === "id" ? resolved.shape.tipId : resolved.shape.tipEn}
              </p>
              <div className="text-[11px] font-mono text-ink-muted pt-1">
                {t.theory.caged.greenDotHint}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Searchable Bilingual Theory Cheat Sheet */}
      <div className="studio-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-emerald-500" aria-hidden="true" />
            <h3 className="text-base font-semibold tracking-tight text-ink-primary">
              {t.theory.cheat.title}
            </h3>
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.theory.cheat.searchPlaceholder}
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-inset border border-border-subtle text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-emerald-500/60"
            />
          </div>
        </div>

        <div className="space-y-2">
          {filteredItems.map((item) => {
            const isOpen = openId === item.id;
            return (
              <div
                key={item.id}
                className="rounded-xl border border-border-subtle bg-inset/70 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenId(isOpen ? null : item.id)}
                  aria-expanded={isOpen}
                  className="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left hover:bg-elevated/60 cursor-pointer transition-colors"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded bg-surface border border-border-subtle text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                      {locale === "id" ? item.tagId : item.tagEn}
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-ink-primary">
                      {locale === "id" ? item.titleId : item.titleEn}
                    </span>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-ink-muted flex-shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-ink-muted flex-shrink-0" aria-hidden="true" />
                  )}
                </button>

                {isOpen && (
                  <div className="px-3.5 pb-3.5 pt-2 border-t border-border-subtle/70 space-y-2">
                    {item.formula && (
                      <div className="px-2.5 py-1.5 rounded-lg bg-surface border border-border-subtle font-mono text-[11px] text-emerald-700 dark:text-emerald-300 overflow-x-auto">
                        {item.formula}
                      </div>
                    )}
                    <p className="text-xs text-ink-secondary leading-relaxed">
                      {locale === "id" ? item.bodyId : item.bodyEn}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
