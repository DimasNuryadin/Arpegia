"use client";

import React, { useState } from "react";
import {
  ArrangementRequest,
  ArrangementStyle,
  ArrangementVariation,
  DifficultyLevel,
  TablatureData,
} from "../types";
import { guitarSynth } from "../lib/synth";
import {
  Wand2,
  Loader2,
  Music,
  Sliders,
  Volume2,
  Layers,
  Gauge,
  CheckCircle2,
} from "lucide-react";

export interface ArrangementStudioPanelProps {
  jobId: string;
  originalTablature: TablatureData;
  arrangements: ArrangementVariation[];
  activeArrangementId: string | null;
  onSelectArrangement: (arrangementId: string | null) => void;
  onGenerateArrangement: (request: ArrangementRequest) => Promise<void>;
  onSelectChordForDiagram?: (chordName: string) => void;
}

const ARRANGEMENT_STYLES: {
  style: ArrangementStyle;
  badge: string;
  tagline: string;
}[] = [
  {
    style: "Fingerstyle",
    badge: "Thumb + Melody",
    tagline:
      "Alternating thumb bass on strings 5–6 with lyrical fingerpicked melody and open harmonics.",
  },
  {
    style: "Neo Soul",
    badge: "9th / 11th Voicings",
    tagline:
      "Extended R&B shell chords, double-stop embellishments, and syncopated ghost notes.",
  },
  {
    style: "Jazz Chord Melody",
    badge: "Drop-2 & Walking",
    tagline:
      "Jazz voice leading, tritone substitutions, and chromatic walking bass motion.",
  },
  {
    style: "Acoustic Strumming",
    badge: "Rhythmic Folk / Pop",
    tagline:
      "Dynamic root-strum patterns with open-string resonance and percussive muting.",
  },
];

const DIFFICULTY_LEVELS: DifficultyLevel[] = [
  "Beginner",
  "Intermediate",
  "Advanced",
];

const TEMPO_PRESETS = [0.5, 0.75, 0.9, 1.0];

export function ArrangementStudioPanel({
  jobId,
  originalTablature,
  arrangements,
  activeArrangementId,
  onSelectArrangement,
  onGenerateArrangement,
  onSelectChordForDiagram,
}: ArrangementStudioPanelProps) {
  const [style, setStyle] = useState<ArrangementStyle>("Fingerstyle");
  const [difficulty, setDifficulty] =
    useState<DifficultyLevel>("Intermediate");
  const [capo, setCapo] = useState<number>(0);
  const [tempoScale, setTempoScale] = useState<number>(1.0);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);

  const activeVariation =
    arrangements.find((a) => a.arrangement_id === activeArrangementId) || null;

  const handleGenerate = async () => {
    setIsGenerating(true);
    try {
      await onGenerateArrangement({
        style,
        difficulty,
        capo,
        tempo_scale: tempoScale,
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const getDifficultyBadgeClass = (diff: DifficultyLevel) => {
    switch (diff) {
      case "Beginner":
        return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-600/25";
      case "Intermediate":
        return "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-600/25";
      case "Advanced":
        return "bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-600/25";
      default:
        return "bg-elevated text-ink-secondary border-border-subtle";
    }
  };

  return (
    <div
      className="studio-card w-full rounded-xl p-4 sm:p-5 space-y-5"
      aria-label="Guitar Arrangement Studio Panel"
      data-job-id={jobId}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border-subtle">
        <div>
          <div className="flex items-center gap-2">
            <Wand2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold tracking-tight text-ink-primary">
              Arrangement Studio
            </h2>
          </div>
          <p className="text-xs text-ink-secondary mt-1">
            Generate polyphonic guitar variations with separated bass, melody, and inner harmony voices.
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-xs font-mono text-ink-secondary">
          <Layers className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          <span>
            Variations:{" "}
            <strong className="text-ink-primary">
              {arrangements.length + 1}
            </strong>
          </span>
        </div>
      </div>

      {/* Generator Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 1. Style Selector */}
        <div className="lg:col-span-6 min-w-0 space-y-2">
          <span className="block text-xs font-medium text-ink-secondary">
            Arrangement Style
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {ARRANGEMENT_STYLES.map((item) => {
              const isSelected = style === item.style;
              return (
                <button
                  key={item.style}
                  type="button"
                  onClick={() => setStyle(item.style)}
                  className={`text-left p-3 rounded-lg border transition-colors cursor-pointer flex flex-col justify-between ${
                    isSelected
                      ? "bg-elevated border-emerald-600/50 dark:border-emerald-500/50"
                      : "bg-inset border-border-subtle hover:border-border-strong"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink-primary">
                      {item.style}
                    </span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                        isSelected
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-600/30"
                          : "bg-surface text-ink-muted border-border-subtle"
                      }`}
                    >
                      {item.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-secondary mt-1.5 line-clamp-2 leading-snug">
                    {item.tagline}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Difficulty, Capo & Tempo Scale */}
        <div className="lg:col-span-6 min-w-0 flex flex-col justify-between gap-4 bg-inset border border-border-subtle rounded-lg p-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Difficulty */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-ink-secondary block">
                Difficulty
              </span>
              <div className="flex flex-col gap-1.5">
                {DIFFICULTY_LEVELS.map((lvl) => {
                  const isSelected = difficulty === lvl;
                  return (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setDifficulty(lvl)}
                      className={`min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer text-left flex items-center justify-between ${
                        isSelected
                          ? "bg-ink-primary text-canvas border-ink-primary font-semibold"
                          : "bg-surface text-ink-secondary border-border-subtle hover:border-border-strong hover:text-ink-primary"
                      }`}
                    >
                      <span>{lvl}</span>
                      {isSelected && <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Capo */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-ink-secondary font-medium flex items-center gap-1">
                  <Sliders className="w-3 h-3 text-ink-muted" aria-hidden="true" />
                  Capo
                </span>
                <span className="px-1.5 py-0.5 rounded bg-surface text-ink-primary border border-border-subtle font-semibold">
                  {capo === 0 ? "Open" : `Fret ${capo}`}
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={12}
                step={1}
                value={capo}
                aria-label="Arrangement Capo Position"
                onChange={(e) =>
                  setCapo(
                    Math.max(0, Math.min(12, parseInt(e.target.value, 10) || 0))
                  )
                }
                className="w-full h-1.5 accent-emerald-500 rounded-lg cursor-pointer"
              />

              <div className="grid grid-cols-4 gap-1">
                {[0, 2, 4, 7].map((presetCapo) => (
                  <button
                    key={presetCapo}
                    type="button"
                    onClick={() => setCapo(presetCapo)}
                    className={`py-1 rounded text-[10px] font-mono border cursor-pointer ${
                      capo === presetCapo
                        ? "bg-ink-primary text-canvas border-ink-primary font-semibold"
                        : "bg-surface text-ink-secondary border-border-subtle hover:text-ink-primary"
                    }`}
                  >
                    {presetCapo === 0 ? "0" : `${presetCapo}f`}
                  </button>
                ))}
              </div>
            </div>

            {/* Tempo Scale */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-ink-secondary font-medium flex items-center gap-1">
                  <Gauge className="w-3 h-3 text-ink-muted" aria-hidden="true" />
                  Tempo
                </span>
                <span className="px-1.5 py-0.5 rounded bg-surface text-ink-primary border border-border-subtle font-semibold tabular-nums">
                  {tempoScale.toFixed(2)}x
                </span>
              </div>

              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.05}
                value={tempoScale}
                aria-label="Arrangement Tempo Scale"
                onChange={(e) =>
                  setTempoScale(
                    Math.max(
                      0.5,
                      Math.min(1.5, parseFloat(e.target.value) || 1.0)
                    )
                  )
                }
                className="w-full h-1.5 accent-emerald-500 rounded-lg cursor-pointer"
              />

              <div className="grid grid-cols-4 gap-1">
                {TEMPO_PRESETS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTempoScale(t)}
                    className={`py-1 rounded text-[10px] font-mono border cursor-pointer ${
                      Math.abs(tempoScale - t) < 0.02
                        ? "bg-ink-primary text-canvas border-ink-primary font-semibold"
                        : "bg-surface text-ink-secondary border-border-subtle hover:text-ink-primary"
                    }`}
                  >
                    {t}x
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Generate CTA */}
          <div className="pt-3 border-t border-border-subtle flex flex-wrap items-center justify-between gap-3">
            <div className="text-[11px] font-mono text-ink-muted">
              <strong className="text-ink-primary">{style}</strong> ·{" "}
              {difficulty} · Capo {capo} · {tempoScale.toFixed(2)}x
            </div>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating}
              className="inline-flex items-center justify-center gap-2 min-h-[38px] px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer disabled:opacity-60 w-full sm:w-auto active:scale-[0.98]"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Generating…</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Generate Arrangement</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Variation Switcher Bar */}
      <div className="space-y-3 pt-3 border-t border-border-subtle">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-ink-primary flex items-center gap-1.5">
            <Music className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            Active Tablature Variations
          </span>
          <span className="text-[11px] text-ink-muted">
            Select a variation to switch the tablature viewer and export target
          </span>
        </div>

        <div
          className="flex flex-wrap items-center gap-2"
          role="tablist"
          aria-label="Tablature variations"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeArrangementId === null}
            onClick={() => onSelectArrangement(null)}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer flex items-center gap-2 ${
              activeArrangementId === null
                ? "bg-ink-primary text-canvas border-ink-primary font-semibold"
                : "bg-inset text-ink-secondary border-border-subtle hover:border-border-strong hover:text-ink-primary"
            }`}
          >
            <span>Original Transcription</span>
            <span className="text-[10px] font-mono opacity-75">
              {originalTablature.difficulty}
            </span>
          </button>

          {arrangements.map((variation) => {
            const isSelected =
              activeArrangementId === variation.arrangement_id;
            return (
              <button
                key={variation.arrangement_id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => onSelectArrangement(variation.arrangement_id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer flex items-center gap-2 ${
                  isSelected
                    ? "bg-ink-primary text-canvas border-ink-primary font-semibold"
                    : "bg-inset text-ink-secondary border-border-subtle hover:border-border-strong hover:text-ink-primary"
                }`}
              >
                <span>{variation.title}</span>
                <span className="text-[10px] font-mono opacity-75">
                  {variation.difficulty}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Variation Details */}
        {activeVariation ? (
          <div className="rounded-lg bg-inset border border-border-subtle p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-ink-primary">
                    {activeVariation.title}
                  </h3>
                  <span className="px-2 py-0.5 text-[10px] font-mono rounded-md bg-surface text-ink-secondary border border-border-subtle">
                    {activeVariation.style}
                  </span>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-mono rounded-md border ${getDifficultyBadgeClass(
                      activeVariation.difficulty
                    )}`}
                  >
                    {activeVariation.difficulty}
                  </span>
                  <span className="px-2 py-0.5 text-[10px] font-mono rounded-md bg-surface text-ink-muted border border-border-subtle">
                    Capo {activeVariation.tablature.capo || 0}
                  </span>
                </div>
                <p className="text-xs text-ink-secondary leading-relaxed">
                  {activeVariation.description}
                </p>
              </div>
            </div>

            {activeVariation.chords_used &&
              activeVariation.chords_used.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border-subtle">
                  <span className="text-[11px] font-mono text-ink-muted">
                    Voicings:
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeVariation.chords_used.map((chordSymbol, idx) => (
                      <button
                        key={`${chordSymbol}-${idx}`}
                        type="button"
                        onClick={() => {
                          guitarSynth.playChord(chordSymbol, 1.8);
                          onSelectChordForDiagram?.(chordSymbol);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-mono font-medium bg-surface hover:bg-elevated text-ink-primary border border-border-subtle transition-colors cursor-pointer"
                      >
                        <Volume2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        <span>{chordSymbol}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
          </div>
        ) : (
          <div className="rounded-lg bg-inset border border-border-subtle px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
            <span>
              Viewing <strong className="text-ink-primary">Original Transcription</strong> (
              {originalTablature.measures.length} measures ·{" "}
              {originalTablature.difficulty} · Capo {originalTablature.capo || 0})
            </span>
            {arrangements[0] && (
              <button
                type="button"
                onClick={() =>
                  onSelectArrangement(arrangements[0].arrangement_id)
                }
                className="text-emerald-700 dark:text-emerald-400 hover:underline font-mono font-semibold cursor-pointer"
              >
                Open {arrangements[0].title}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
