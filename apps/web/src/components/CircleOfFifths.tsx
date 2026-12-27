"use client";

import React, { useState, useMemo } from "react";
import {
  CIRCLE_OF_FIFTHS,
  getCircleNeighbors,
  getKeyDiatonicTable,
} from "../lib/theory-harmony";
import { guitarSynth } from "../lib/synth";
import { useLanguage } from "../context/LanguageContext";
import { Volume2, Compass, ArrowRight } from "lucide-react";

interface CircleOfFifthsProps {
  onOpenScale?: (rootPc: number, scaleId: string) => void;
}

const CX = 180;
const CY = 180;
const R_OUTER = 164;
const R_MID = 112;
const R_INNER = 64;

function polar(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeWedge(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  startDeg: number,
  endDeg: number
): string {
  const p1 = polar(cx, cy, rOut, startDeg);
  const p2 = polar(cx, cy, rOut, endDeg);
  const p3 = polar(cx, cy, rIn, endDeg);
  const p4 = polar(cx, cy, rIn, startDeg);
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 0 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export function CircleOfFifths({ onOpenScale }: CircleOfFifthsProps) {
  const { locale, t } = useLanguage();
  const [selectedIdx, setSelectedIdx] = useState<number>(0); // C Major / A Minor
  const [selectedMode, setSelectedMode] = useState<"major" | "minor">("major");
  const [showSeventh, setShowSeventh] = useState<boolean>(false);

  const selectedEntry = CIRCLE_OF_FIFTHS[selectedIdx];
  const { subdominantIdx, dominantIdx } = useMemo(
    () => getCircleNeighbors(selectedIdx),
    [selectedIdx]
  );

  const diatonicTable = useMemo(
    () => getKeyDiatonicTable(selectedEntry, selectedMode),
    [selectedEntry, selectedMode]
  );

  const activeKeyName =
    selectedMode === "major"
      ? `${selectedEntry.majorLabel} Major`
      : `${selectedEntry.minorLabel.replace(/m$/, "")} Minor`;

  const handlePickSlice = (idx: number, mode: "major" | "minor") => {
    setSelectedIdx(idx);
    setSelectedMode(mode);
    const entry = CIRCLE_OF_FIFTHS[idx];
    guitarSynth.playChord(mode === "major" ? entry.majorLabel : entry.minorLabel, 1.4);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[400px_1fr] gap-4 items-start">
      {/* Interactive Dual-Ring SVG Wheel */}
      <div className="studio-card rounded-2xl p-4 flex flex-col items-center">
        <div className="w-full flex items-center justify-between mb-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-ink-primary">
            <Compass className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
            <span>{t.theory.circleTitle}</span>
          </span>
          <span className="text-[10px] font-mono text-ink-muted">
            {t.theory.tapKeyHint}
          </span>
        </div>

        <svg
          viewBox="0 0 360 360"
          className="w-full max-w-[340px] h-auto select-none"
          role="group"
          aria-label="Interactive Circle of Fifths"
        >
          {CIRCLE_OF_FIFTHS.map((entry, idx) => {
            const startDeg = idx * 30 - 15;
            const endDeg = idx * 30 + 15;
            const midDeg = idx * 30;

            const isSelected = idx === selectedIdx;
            const isSubdom = idx === subdominantIdx;
            const isDom = idx === dominantIdx;

            const majorPos = polar(CX, CY, (R_OUTER + R_MID) / 2, midDeg);
            const minorPos = polar(CX, CY, (R_MID + R_INNER) / 2, midDeg);

            const majorFill =
              isSelected && selectedMode === "major"
                ? "#10b981"
                : isSelected && selectedMode === "minor"
                ? "rgba(16, 185, 129, 0.25)"
                : isSubdom
                ? "rgba(14, 165, 233, 0.22)"
                : isDom
                ? "rgba(245, 158, 11, 0.24)"
                : "var(--bg-inset)";

            const minorFill =
              isSelected && selectedMode === "minor"
                ? "#10b981"
                : isSelected && selectedMode === "major"
                ? "rgba(16, 185, 129, 0.22)"
                : isSubdom
                ? "rgba(14, 165, 233, 0.14)"
                : isDom
                ? "rgba(245, 158, 11, 0.16)"
                : "var(--bg-elevated)";

            return (
              <g key={entry.majorLabel}>
                {/* Outer Major Slice */}
                <path
                  d={describeWedge(CX, CY, R_MID, R_OUTER, startDeg, endDeg)}
                  fill={majorFill}
                  stroke="var(--border-strong)"
                  strokeWidth="1"
                  onClick={() => handlePickSlice(idx, "major")}
                  className="cursor-pointer transition-colors hover:opacity-90"
                />
                <text
                  x={majorPos.x}
                  y={majorPos.y + 4.5}
                  textAnchor="middle"
                  fontSize="13"
                  fontFamily="monospace"
                  fontWeight={isSelected ? "700" : "600"}
                  fill={
                    isSelected && selectedMode === "major"
                      ? "#ffffff"
                      : "var(--ink-primary)"
                  }
                  className="pointer-events-none"
                >
                  {entry.majorLabel}
                </text>

                {/* Inner Relative Minor Slice */}
                <path
                  d={describeWedge(CX, CY, R_INNER, R_MID, startDeg, endDeg)}
                  fill={minorFill}
                  stroke="var(--border-strong)"
                  strokeWidth="1"
                  onClick={() => handlePickSlice(idx, "minor")}
                  className="cursor-pointer transition-colors hover:opacity-90"
                />
                <text
                  x={minorPos.x}
                  y={minorPos.y + 3.5}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontFamily="monospace"
                  fontWeight={isSelected ? "700" : "500"}
                  fill={
                    isSelected && selectedMode === "minor"
                      ? "#ffffff"
                      : "var(--ink-secondary)"
                  }
                  className="pointer-events-none"
                >
                  {entry.minorLabel}
                </text>
              </g>
            );
          })}

          {/* Center Readout Hub */}
          <circle
            cx={CX}
            cy={CY}
            r={R_INNER - 2}
            fill="var(--bg-surface)"
            stroke="var(--border-strong)"
            strokeWidth="1.5"
          />
          <text
            x={CX}
            y={CY - 8}
            textAnchor="middle"
            fontSize="20"
            fontFamily="monospace"
            fontWeight="700"
            fill="var(--ink-primary)"
          >
            {selectedMode === "major"
              ? selectedEntry.majorLabel
              : selectedEntry.minorLabel}
          </text>
          <text
            x={CX}
            y={CY + 10}
            textAnchor="middle"
            fontSize="10"
            fontFamily="monospace"
            fill="var(--ink-muted)"
          >
            {selectedMode === "major" ? "MAJOR" : "MINOR"}
          </text>
          <text
            x={CX}
            y={CY + 26}
            textAnchor="middle"
            fontSize="9.5"
            fontFamily="monospace"
            fill="#10b981"
          >
            {selectedEntry.signatureText.split(" (")[0]}
          </text>
        </svg>

        {/* Harmonic Neighbor Legend */}
        <div className="flex flex-wrap items-center justify-center gap-3 mt-2 text-[10px] font-mono text-ink-secondary">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
            {t.theory.legendTonic}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-sky-500/40 border border-sky-500/60" />
            {t.theory.legendSubdom}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-amber-500/40 border border-amber-500/60" />
            {t.theory.legendDom}
          </span>
        </div>
      </div>

      {/* Right Key Detail & Diatonic Chord Table */}
      <div className="studio-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold font-mono tracking-tight text-ink-primary">
              {activeKeyName}
            </h3>
            <p className="text-xs font-mono text-ink-secondary mt-0.5">
              {t.theory.keySigLabel}:{" "}
              <strong className="text-ink-primary">
                {selectedEntry.signatureText}
              </strong>
            </p>
          </div>

          {onOpenScale && (
            <button
              type="button"
              onClick={() =>
                onOpenScale(
                  selectedMode === "major"
                    ? selectedEntry.majorPc
                    : selectedEntry.minorPc,
                  selectedMode === "major" ? "major" : "natural_minor"
                )
              }
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-semibold cursor-pointer active:scale-95 transition-colors shadow-xs"
            >
              <span>{t.theory.openOnFretboard}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Relative & Neighbor Quick Chips */}
        <div className="grid grid-cols-3 gap-2 text-xs font-mono">
          <button
            type="button"
            onClick={() =>
              handlePickSlice(
                selectedIdx,
                selectedMode === "major" ? "minor" : "major"
              )
            }
            className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-left hover:bg-emerald-500/18 cursor-pointer transition-colors"
          >
            <div className="text-[10px] text-ink-muted">
              {t.theory.relativeLabel}
            </div>
            <div className="font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">
              {selectedMode === "major"
                ? selectedEntry.minorLabel
                : selectedEntry.majorLabel}
            </div>
          </button>

          <button
            type="button"
            onClick={() => handlePickSlice(subdominantIdx, selectedMode)}
            className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/35 text-left hover:bg-sky-500/18 cursor-pointer transition-colors"
          >
            <div className="text-[10px] text-ink-muted">IV / iv</div>
            <div className="font-bold text-sky-700 dark:text-sky-300 mt-0.5">
              {selectedMode === "major"
                ? CIRCLE_OF_FIFTHS[subdominantIdx].majorLabel
                : CIRCLE_OF_FIFTHS[subdominantIdx].minorLabel}
            </div>
          </button>

          <button
            type="button"
            onClick={() => handlePickSlice(dominantIdx, selectedMode)}
            className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-left hover:bg-amber-500/18 cursor-pointer transition-colors"
          >
            <div className="text-[10px] text-ink-muted">V / v</div>
            <div className="font-bold text-amber-700 dark:text-amber-300 mt-0.5">
              {selectedMode === "major"
                ? CIRCLE_OF_FIFTHS[dominantIdx].majorLabel
                : CIRCLE_OF_FIFTHS[dominantIdx].minorLabel}
            </div>
          </button>
        </div>

        {/* Diatonic Triads vs 7th Chords Toggle */}
        <div className="space-y-2.5 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink-primary">
              {t.theory.diatonicFamily}
            </span>
            <div className="inline-flex p-0.5 rounded-lg bg-inset border border-border-subtle">
              <button
                type="button"
                onClick={() => setShowSeventh(false)}
                className={`h-7 px-2.5 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                  !showSeventh
                    ? "bg-surface text-ink-primary font-semibold shadow-xs"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                {t.theory.triads}
              </button>
              <button
                type="button"
                onClick={() => setShowSeventh(true)}
                className={`h-7 px-2.5 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                  showSeventh
                    ? "bg-surface text-ink-primary font-semibold shadow-xs"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                {t.theory.sevenths}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {diatonicTable.map((item) => {
              const chord = showSeventh ? item.seventh : item.triad;
              const borderClass =
                item.functionGroup === "tonic"
                  ? "hover:border-emerald-500/50"
                  : item.functionGroup === "subdominant"
                  ? "hover:border-sky-500/50"
                  : "hover:border-amber-500/50";

              return (
                <button
                  key={item.degree}
                  type="button"
                  onClick={() => guitarSynth.playChord(chord, 1.8)}
                  className={`flex flex-col items-start p-3 rounded-xl bg-inset hover:bg-elevated border border-border-subtle ${borderClass} transition-colors cursor-pointer active:scale-95 text-left group`}
                >
                  <div className="w-full flex items-center justify-between text-[10px] font-mono text-ink-muted">
                    <span>{item.degree}</span>
                    <Volume2
                      className="w-3 h-3 opacity-50 group-hover:opacity-100 group-hover:text-emerald-500 transition-opacity"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="text-base font-bold font-mono text-ink-primary mt-0.5">
                    {chord}
                  </div>
                  <div className="text-[10px] text-ink-muted truncate max-w-full">
                    {locale === "id" ? item.roleId : item.roleEn}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
