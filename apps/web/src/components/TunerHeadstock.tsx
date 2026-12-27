"use client";

import React from "react";
import type { TuningPreset, TuningStatus, TuningStringTarget } from "../types";
import { formatOrdinalString } from "../lib/tuner-presets";
import { useLanguage } from "../context/LanguageContext";

interface TunerHeadstockProps {
  preset: TuningPreset;
  targetString: TuningStringTarget;
  isLocked: boolean;
  tuningStatus: TuningStatus | null;
  cents: number;
  isSilent: boolean;
  onSelectString: (str: TuningStringTarget) => void;
}

interface PegPosition {
  stringNum: number;
  side: "left" | "right";
  postX: number;
  postY: number;
  pegX: number;
  pegY: number;
  nutX: number;
}

// 3x3 Acoustic Headstock geometry (viewBox 0 0 240 270)
// Left side (bottom -> top): String 6 (Low), String 5, String 4
// Right side (top -> bottom): String 3, String 2, String 1 (High)
const PEG_LAYOUT: PegPosition[] = [
  { stringNum: 6, side: "left", postX: 90, postY: 162, pegX: 48, pegY: 162, nutX: 95 },
  { stringNum: 5, side: "left", postX: 88, postY: 112, pegX: 46, pegY: 112, nutX: 105 },
  { stringNum: 4, side: "left", postX: 86, postY: 62, pegX: 44, pegY: 62, nutX: 115 },
  { stringNum: 3, side: "right", postX: 154, postY: 62, pegX: 196, pegY: 62, nutX: 125 },
  { stringNum: 2, side: "right", postX: 152, postY: 112, pegX: 194, pegY: 112, nutX: 135 },
  { stringNum: 1, side: "right", postX: 150, postY: 162, pegX: 192, pegY: 162, nutX: 145 },
];

export function TunerHeadstock({
  preset,
  targetString,
  isLocked,
  tuningStatus,
  cents,
  isSilent,
  onSelectString,
}: TunerHeadstockProps) {
  const { t } = useLanguage();
  const accentStroke = isSilent
    ? "#10b981"
    : tuningStatus === "in_tune"
    ? "#10b981"
    : tuningStatus === "flat"
    ? "#f59e0b"
    : "#f43f5e";

  const accentBgClass = isSilent
    ? "bg-emerald-500"
    : tuningStatus === "in_tune"
    ? "bg-emerald-500"
    : tuningStatus === "flat"
    ? "bg-amber-500"
    : "bg-rose-500";

  const sliderPercent = Math.max(4, Math.min(96, ((cents + 50) / 100) * 100));

  return (
    <div className="studio-card rounded-2xl p-4 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-mono uppercase tracking-wider text-ink-muted">
          {t.tuner.headstock}
        </span>
        <span className="text-[11px] font-mono text-ink-secondary">
          {isLocked ? t.tuner.locked : t.tuner.auto}
        </span>
      </div>

      {/* Interactive 3x3 Guitar Headstock SVG */}
      <div className="relative flex-1 flex items-center justify-center min-h-[240px]">
        <svg
          viewBox="-14 0 268 270"
          className="w-full max-w-[244px] h-auto select-none"
          role="group"
          aria-label="Interactive guitar headstock tuning pegs"
        >
          <defs>
            <filter id="pegGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <linearGradient id="headstockFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--bg-elevated)" />
              <stop offset="100%" stopColor="var(--bg-inset)" />
            </linearGradient>
          </defs>

          {/* Headstock Body Silhouette */}
          <path
            d="M 76 28 Q 120 40 164 28 Q 176 36 172 64 L 168 182 Q 156 196 154 214 L 154 268 L 86 268 L 86 214 Q 84 196 72 182 L 68 64 Q 64 36 76 28 Z"
            fill="url(#headstockFill)"
            stroke="var(--border-strong)"
            strokeWidth="1.5"
          />

          {/* Subtle Inner Contour */}
          <path
            d="M 82 36 Q 120 47 158 36 Q 166 43 163 66 L 160 179 Q 150 192 148 212 L 92 212 Q 90 192 80 179 L 77 66 Q 74 43 82 36 Z"
            fill="none"
            stroke="var(--border-subtle)"
            strokeWidth="1"
          />

          {/* Nut & Upper Fretboard */}
          <rect
            x="86"
            y="214"
            width="68"
            height="6"
            rx="1.5"
            fill="var(--ink-muted)"
            fillOpacity="0.45"
          />
          <line
            x1="86"
            y1="252"
            x2="154"
            y2="252"
            stroke="var(--border-strong)"
            strokeWidth="1.5"
          />

          {/* Strings running from nut to tuning posts */}
          {PEG_LAYOUT.map((peg) => {
            const isTarget = targetString.string === peg.stringNum;
            const stringWidth = 1.0 + (peg.stringNum - 1) * 0.3;
            return (
              <path
                key={`str-${peg.stringNum}`}
                d={`M ${peg.nutX} 268 L ${peg.nutX} 217 L ${peg.postX} ${peg.postY}`}
                fill="none"
                stroke={isTarget ? accentStroke : "var(--ink-muted)"}
                strokeOpacity={isTarget ? 0.95 : 0.35}
                strokeWidth={isTarget ? stringWidth + 0.6 : stringWidth}
                strokeLinecap="round"
                filter={isTarget && !isSilent ? "url(#pegGlow)" : undefined}
              />
            );
          })}

          {/* Tuning Pegs & Posts (clickable!) */}
          {PEG_LAYOUT.map((peg) => {
            const strTarget =
              preset.strings.find((s) => s.string === peg.stringNum) ||
              preset.strings[0];
            const isTarget = targetString.string === peg.stringNum;
            const shaftStartX = peg.side === "left" ? peg.pegX + 9 : peg.pegX - 9;
            const shaftEndX = peg.side === "left" ? peg.postX - 9 : peg.postX + 9;
            const labelX = peg.side === "left" ? 16 : 224;
            const noteShort = strTarget.note.replace(/\d+$/, "");

            return (
              <g
                key={`peg-${peg.stringNum}`}
                onClick={() => onSelectString(strTarget)}
                className="cursor-pointer focus:outline-none"
                role="button"
                tabIndex={0}
                aria-label={`String ${peg.stringNum} (${strTarget.note}) ${strTarget.frequency_hz.toFixed(1)} Hz`}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectString(strTarget);
                  }
                }}
              >
                {/* Larger invisible hit area */}
                <rect
                  x={peg.side === "left" ? 6 : 148}
                  y={peg.pegY - 22}
                  width="86"
                  height="44"
                  fill="transparent"
                />

                {/* Tuning peg shaft */}
                <line
                  x1={shaftStartX}
                  y1={peg.pegY}
                  x2={shaftEndX}
                  y2={peg.postY}
                  stroke={isTarget ? accentStroke : "var(--border-strong)"}
                  strokeWidth={isTarget ? 4 : 3.5}
                />

                {/* Peg button */}
                <rect
                  x={peg.pegX - 9}
                  y={peg.pegY - 14}
                  width="18"
                  height="28"
                  rx="6"
                  fill={isTarget ? accentStroke : "var(--bg-elevated)"}
                  fillOpacity={isTarget ? (isSilent ? 0.28 : 0.9) : 1}
                  stroke={isTarget ? accentStroke : "var(--border-strong)"}
                  strokeWidth="1.5"
                  filter={isTarget ? "url(#pegGlow)" : undefined}
                />

                {/* Tuning post ring */}
                <circle
                  cx={peg.postX}
                  cy={peg.postY}
                  r="8"
                  fill="var(--bg-inset)"
                  stroke={isTarget ? accentStroke : "var(--border-strong)"}
                  strokeWidth={isTarget ? 2 : 1.5}
                  filter={isTarget && !isSilent ? "url(#pegGlow)" : undefined}
                />
                <circle
                  cx={peg.postX}
                  cy={peg.postY}
                  r="3.2"
                  fill={isTarget ? accentStroke : "var(--ink-muted)"}
                />

                {/* Active / hover label outside peg */}
                <text
                  x={labelX}
                  y={peg.pegY - 2}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight={isTarget ? "700" : "600"}
                  fontFamily="monospace"
                  fill={isTarget ? accentStroke : "var(--ink-secondary)"}
                >
                  {isTarget ? strTarget.note : noteShort}
                </text>
                <text
                  x={labelX}
                  y={peg.pegY + 11}
                  textAnchor="middle"
                  fontSize="9"
                  fontFamily="monospace"
                  fill="var(--ink-muted)"
                >
                  ({formatOrdinalString(peg.stringNum)})
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Peg Status Footer */}
      <div className="pt-3 border-t border-border-subtle flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
            {t.tuner.pegStatus}
          </div>
          <div className="text-sm font-mono font-semibold text-ink-primary truncate tabular-nums">
            {t.tuner.target} {targetString.note}
          </div>
        </div>

        {/* Mini horizontal alignment bar */}
        <div className="relative w-24 h-7 rounded-lg bg-inset border border-border-subtle px-2 flex items-center flex-shrink-0">
          <div className="relative w-full h-1 rounded-full bg-elevated">
            <div className="absolute left-1/2 -translate-x-1/2 -top-1.5 w-0.5 h-4 bg-ink-muted/35" />
            <div
              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full shadow-xs transition-[left] duration-75 ${accentBgClass} ${
                isSilent ? "opacity-50" : "opacity-100"
              }`}
              style={{ left: `${isSilent ? 50 : sliderPercent}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
