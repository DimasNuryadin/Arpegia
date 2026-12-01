"use client";

import React, { useMemo } from "react";
import { ChordDiagram, DEFAULT_GUITAR_TUNING } from "../types";
import { resolveChordDiagram } from "../lib/mock-data";
import { guitarSynth } from "../lib/synth";
import { computeMidiAndNoteName } from "../lib/tab-utils";
import { Volume2, Grid } from "lucide-react";

interface ChordVoicingDiagramProps {
  selectedChordName: string;
  activeChordName?: string | null;
  chordDiagrams: ChordDiagram[];
  tuning?: string[];
  capo?: number;
  compact?: boolean;
  onSelectChord?: (chordName: string) => void;
}

const STRING_LABELS = ["E", "A", "D", "G", "B", "e"];
const FINGER_NAMES: Record<number, string> = {
  1: "Index (1)",
  2: "Middle (2)",
  3: "Ring (3)",
  4: "Pinky (4)",
};

export function ChordVoicingDiagram({
  selectedChordName,
  activeChordName,
  chordDiagrams,
  tuning = DEFAULT_GUITAR_TUNING,
  capo = 0,
  compact = false,
  onSelectChord,
}: ChordVoicingDiagramProps) {
  const isNoChord =
    !selectedChordName || selectedChordName.trim().toUpperCase() === "N";

  const currentDiagram = useMemo(() => {
    if (isNoChord) {
      return {
        chord: "N",
        frets: [-1, -1, -1, -1, -1, -1],
        fingers: [0, 0, 0, 0, 0, 0],
        base_fret: 1,
      };
    }
    return resolveChordDiagram(selectedChordName || "G", chordDiagrams);
  }, [selectedChordName, chordDiagrams, isNoChord]);

  const displayBaseFret = useMemo(() => {
    const positiveFrets = currentDiagram.frets.filter((f) => f > 0);
    if (positiveFrets.length === 0) return 1;
    const maxFret = Math.max(...positiveFrets);
    const minFret = Math.min(...positiveFrets);
    if (currentDiagram.base_fret && currentDiagram.base_fret > 1) {
      return currentDiagram.base_fret;
    }
    if (maxFret <= 5) return 1;
    return Math.max(1, minFret);
  }, [currentDiagram]);

  const stringNotes = useMemo(() => {
    return currentDiagram.frets.map((fret, idx) => {
      if (fret < 0) return "Muted";
      const stringNum = 6 - idx;
      return computeMidiAndNoteName(stringNum, fret, tuning, capo).note_name;
    });
  }, [currentDiagram, tuning, capo]);

  const handleStrumCurrent = () => {
    if (isNoChord) return;
    guitarSynth.playChordDiagram(currentDiagram, tuning, capo, 1.8);
  };

  const handlePluckSingleString = (arrayIdx: number) => {
    const fret = currentDiagram.frets[arrayIdx];
    if (fret < 0) return;
    const stringNum = 6 - arrayIdx;
    const { midi } = computeMidiAndNoteName(stringNum, fret, tuning, capo);
    guitarSynth.playTabNote(
      {
        string: stringNum,
        fret,
        midi,
        duration: 1.1,
        technique: "normal",
      },
      tuning,
      capo
    );
  };

  const svgWidth = 240;
  const svgHeight = 250;
  const gridLeft = 42;
  const gridRight = 202;
  const gridTop = 44;
  const gridBottom = 204;
  const numStrings = 6;
  const numFrets = 5;
  const stringSpacing = (gridRight - gridLeft) / (numStrings - 1);
  const fretSpacing = (gridBottom - gridTop) / numFrets;

  return (
    <div
      className={`studio-card w-full rounded-xl ${
        compact ? "p-3.5 space-y-3" : "p-4 sm:p-5 space-y-4"
      }`}
    >
      {/* Header */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle ${
          compact ? "pb-2.5" : "pb-3"
        }`}
      >
        <div className="flex items-center gap-2">
          <Grid className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <h3 className="text-xs font-semibold text-ink-primary">
            Chord Voicing Diagram
          </h3>
        </div>

        <div className="flex items-center gap-2">
          {activeChordName &&
            activeChordName.toLowerCase() ===
              currentDiagram.chord.toLowerCase() && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-mono bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-600/25 dark:border-emerald-500/30">
                Synced
              </span>
            )}
          <button
            type="button"
            onClick={handleStrumCurrent}
            title={`Strum ${currentDiagram.chord}`}
            className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg bg-elevated hover:bg-inset text-ink-primary border border-border-subtle transition-colors cursor-pointer active:scale-[0.98]"
          >
            <Volume2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Strum {currentDiagram.chord}</span>
          </button>
        </div>
      </div>

      {/* Main SVG Chord Box + Voicing Metadata */}
      <div
        className={`flex items-center justify-between bg-inset border border-border-subtle rounded-lg ${
          compact
            ? "flex-col gap-3 p-2.5"
            : "flex-col sm:flex-row lg:flex-col xl:flex-row gap-4 p-3"
        }`}
      >
        <div className="relative flex-shrink-0 max-w-full">
          <svg
            width={svgWidth}
            height={svgHeight}
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className={`select-none overflow-visible max-w-full h-auto ${
              compact ? "w-[196px]" : ""
            }`}
            role="img"
            aria-label={`Guitar chord diagram for ${currentDiagram.chord}`}
          >
            {displayBaseFret > 1 && (
              <text
                x={gridLeft - 14}
                y={gridTop + fretSpacing * 0.65}
                textAnchor="end"
                className="fill-emerald-700 dark:fill-emerald-400 font-mono text-xs font-bold"
              >
                {displayBaseFret}fr
              </text>
            )}

            {/* Top Nut */}
            <line
              x1={gridLeft}
              y1={gridTop}
              x2={gridRight}
              y2={gridTop}
              stroke={displayBaseFret === 1 ? "var(--fret-nut)" : "var(--fret-wire)"}
              strokeWidth={displayBaseFret === 1 ? 5 : 2}
              strokeLinecap="round"
            />

            {/* Horizontal Fret Lines */}
            {Array.from({ length: numFrets }).map((_, fretIdx) => {
              const y = gridTop + (fretIdx + 1) * fretSpacing;
              return (
                <line
                  key={`fret-${fretIdx}`}
                  x1={gridLeft}
                  y1={y}
                  x2={gridRight}
                  y2={y}
                  stroke="var(--fret-wire)"
                  strokeWidth={1.5}
                />
              );
            })}

            {/* Vertical String Lines */}
            {Array.from({ length: numStrings }).map((_, strIdx) => {
              const x = gridLeft + strIdx * stringSpacing;
              const strokeW = 2.2 - strIdx * 0.22;
              const fretVal = currentDiagram.frets[strIdx];
              const fingerVal = currentDiagram.fingers?.[strIdx] ?? 0;

              const relFret =
                fretVal > 0 ? fretVal - displayBaseFret + 1 : 0;
              const clampedRelFret = Math.max(1, Math.min(numFrets, relFret));
              const dotY = gridTop + (clampedRelFret - 0.5) * fretSpacing;

              return (
                <g
                  key={`string-${strIdx}`}
                  onClick={() => handlePluckSingleString(strIdx)}
                  className={
                    fretVal >= 0 ? "cursor-pointer group" : "cursor-not-allowed"
                  }
                >
                  <rect
                    x={x - 12}
                    y={gridTop - 28}
                    width={24}
                    height={gridBottom - gridTop + 56}
                    fill="transparent"
                  />

                  <line
                    x1={x}
                    y1={gridTop}
                    x2={x}
                    y2={gridBottom}
                    stroke={
                      fretVal < 0 ? "var(--fret-string-muted)" : "var(--fret-string)"
                    }
                    strokeWidth={strokeW}
                    strokeDasharray={fretVal < 0 ? "3 3" : undefined}
                  />

                  {fretVal === -1 && (
                    <text
                      x={x}
                      y={gridTop - 12}
                      textAnchor="middle"
                      className="fill-rose-600 dark:fill-rose-400 font-mono text-xs font-bold"
                    >
                      ✕
                    </text>
                  )}
                  {fretVal === 0 && (
                    <circle
                      cx={x}
                      cy={gridTop - 16}
                      r={5.5}
                      fill="none"
                      stroke="#10b981"
                      strokeWidth={2}
                    />
                  )}

                  {fretVal > 0 && (
                    <g>
                      <circle
                        cx={x}
                        cy={dotY}
                        r={10.5}
                        fill="#10b981"
                        className="transition-opacity group-hover:opacity-85"
                      />
                      <text
                        x={x}
                        y={dotY + 3.8}
                        textAnchor="middle"
                        fill="#ffffff"
                        className="font-mono text-[11px] font-bold pointer-events-none"
                      >
                        {fingerVal > 0 ? fingerVal : fretVal}
                      </text>
                    </g>
                  )}

                  <text
                    x={x}
                    y={gridBottom + 18}
                    textAnchor="middle"
                    fill="var(--ink-secondary)"
                    className="font-mono text-[11px] font-semibold"
                  >
                    {STRING_LABELS[strIdx]}
                  </text>
                  <text
                    x={x}
                    y={gridBottom + 33}
                    textAnchor="middle"
                    fill={
                      fretVal < 0 ? "var(--ink-muted)" : "var(--ink-primary)"
                    }
                    className="font-mono text-[9px]"
                  >
                    {fretVal < 0 ? "—" : stringNotes[strIdx]}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Voicing Breakdown */}
        <div className="flex-1 w-full min-w-0 space-y-2 text-xs font-mono">
          <div className="flex items-center justify-between border-b border-border-subtle pb-2">
            <span className="text-ink-muted">Chord</span>
            <span className="text-lg font-bold text-ink-primary">
              {currentDiagram.chord}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-ink-muted">Position</span>
            <span className="text-ink-primary font-semibold">
              Fret {displayBaseFret}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-ink-muted">Frets</span>
            <span className="px-2 py-0.5 rounded bg-surface border border-border-subtle text-ink-primary">
              [{currentDiagram.frets.map((f) => (f < 0 ? "X" : f)).join(", ")}]
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-ink-muted">Fingers</span>
            <span className="px-2 py-0.5 rounded bg-surface border border-border-subtle text-ink-secondary">
              [
              {(currentDiagram.fingers || [0, 0, 0, 0, 0, 0])
                .map((f) => (f === 0 ? "-" : f))
                .join(", ")}
              ]
            </span>
          </div>

          <div className="pt-1 flex flex-wrap gap-1.5">
            {Array.from(
              new Set(
                (currentDiagram.fingers || []).filter((f) => f >= 1 && f <= 4)
              )
            )
              .sort()
              .map((fingerNum) => (
                <span
                  key={fingerNum}
                  className="text-[10px] px-2 py-0.5 rounded-md bg-surface text-ink-secondary border border-border-subtle"
                >
                  {FINGER_NAMES[fingerNum]}
                </span>
              ))}
          </div>

          <p className="text-[10px] text-ink-muted pt-1">
            Tap any vertical string on the diagram to audition it individually.
          </p>
        </div>
      </div>

      {/* Song Chord Diagrams Quick Selector Strip */}
      {chordDiagrams && chordDiagrams.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-[11px] font-mono text-ink-muted">
            <span>Song Voicings ({chordDiagrams.length})</span>
            <span>Click to inspect</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {chordDiagrams.map((diag, idx) => {
              const isSelected =
                diag.chord.toLowerCase() ===
                currentDiagram.chord.toLowerCase();
              const isTimelineActive =
                activeChordName &&
                activeChordName.toLowerCase() === diag.chord.toLowerCase();

              return (
                <button
                  key={`${diag.chord}-${idx}`}
                  type="button"
                  onClick={() => {
                    onSelectChord?.(diag.chord);
                    guitarSynth.playChordDiagram(diag, tuning, capo, 1.6);
                  }}
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition-colors border cursor-pointer flex items-center gap-1.5 active:scale-[0.98] ${
                    isSelected
                      ? "bg-ink-primary text-canvas border-ink-primary"
                      : isTimelineActive
                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-600/35 dark:border-emerald-500/40"
                      : "bg-inset text-ink-secondary border-border-subtle hover:border-border-strong hover:text-ink-primary"
                  }`}
                >
                  <span>{diag.chord}</span>
                  {isTimelineActive && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isSelected ? "bg-emerald-400" : "bg-emerald-500"
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
