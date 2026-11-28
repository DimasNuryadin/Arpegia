"use client";

import React, { useState, useMemo } from "react";
import { Volume2, ArrowRight, Music, Crosshair } from "lucide-react";
import { ImprovisationData, ChordData } from "../types";
import { guitarSynth } from "../lib/synth";

interface ImprovisationPanelProps {
  improvisations?: ImprovisationData[];
  activeChord?: ChordData | null;
  onSelectVoicingForDiagram?: (chordName: string) => void;
}

const STYLES: { key: string; label: string }[] = [
  { key: "ALL", label: "All Styles" },
  { key: "Neo Soul", label: "Neo Soul" },
  { key: "Jazz", label: "Jazz" },
  { key: "Pop", label: "Pop" },
  { key: "Fingerstyle", label: "Fingerstyle" },
];

export function ImprovisationPanel({
  improvisations = [],
  activeChord = null,
  onSelectVoicingForDiagram,
}: ImprovisationPanelProps) {
  const [selectedStyle, setSelectedStyle] = useState<string>("ALL");
  const [auditioningChord, setAuditioningChord] = useState<string | null>(null);
  const [filterActiveOnly, setFilterActiveOnly] = useState<boolean>(false);

  const filteredImprovisations = useMemo(() => {
    const list = improvisations || [];
    return list.filter((item) => {
      const matchStyle =
        selectedStyle === "ALL" ||
        item.style.toLowerCase() === selectedStyle.toLowerCase();
      const matchActive =
        !filterActiveOnly ||
        (activeChord &&
          item.original_chord.toLowerCase() ===
            activeChord.chord.toLowerCase());
      return matchStyle && matchActive;
    });
  }, [improvisations, selectedStyle, filterActiveOnly, activeChord]);

  const handleAudition = (chordName: string) => {
    setAuditioningChord(chordName);
    guitarSynth.playChord(chordName, 2.0);
    onSelectVoicingForDiagram?.(chordName);
    setTimeout(() => {
      setAuditioningChord((curr) => (curr === chordName ? null : curr));
    }, 1200);
  };

  return (
    <div className="studio-card w-full rounded-xl p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-border-subtle">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-ink-primary">
            Alternative Voicings &amp; Substitutions
          </h2>
          <p className="text-xs text-ink-secondary mt-0.5">
            Harmonic substitutions and extended guitar voicings grouped by style
          </p>
        </div>

        {activeChord && (
          <button
            type="button"
            onClick={() => setFilterActiveOnly(!filterActiveOnly)}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[34px] px-3 py-1 text-xs font-mono rounded-lg border transition-colors cursor-pointer ${
              filterActiveOnly
                ? "bg-emerald-500/12 border-emerald-600/35 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300 font-semibold"
                : "bg-inset border-border-subtle text-ink-secondary hover:text-ink-primary"
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Follow {activeChord.chord}</span>
          </button>
        )}
      </div>

      {/* Style Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x w-full">
        {STYLES.map((style) => {
          const isSelected = selectedStyle === style.key;
          return (
            <button
              key={style.key}
              type="button"
              onClick={() => setSelectedStyle(style.key)}
              className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg border whitespace-nowrap transition-colors flex-shrink-0 cursor-pointer ${
                isSelected
                  ? "bg-ink-primary text-canvas border-ink-primary font-semibold"
                  : "bg-inset text-ink-secondary border-border-subtle hover:border-border-strong hover:text-ink-primary"
              }`}
            >
              {style.label}
            </button>
          );
        })}
      </div>

      {/* Cards Grid */}
      {filteredImprovisations.length === 0 ? (
        <div className="py-10 text-center rounded-lg bg-inset border border-border-subtle space-y-2">
          <Music className="w-7 h-7 text-ink-muted mx-auto" aria-hidden="true" />
          <p className="text-xs text-ink-secondary">
            No substitutions match the active filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSelectedStyle("ALL");
              setFilterActiveOnly(false);
            }}
            className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline font-mono cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredImprovisations.map((item, idx) => {
            const isActiveNow =
              activeChord &&
              activeChord.chord.toLowerCase() ===
                item.original_chord.toLowerCase();

            return (
              <div
                key={`${item.original_chord}-${item.style}-${idx}`}
                className={`rounded-lg p-3.5 border flex flex-col justify-between transition-colors ${
                  isActiveNow
                    ? "bg-elevated border-emerald-600/40 dark:border-emerald-500/45"
                    : "bg-inset border-border-subtle hover:border-border-strong"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-base font-bold font-mono text-ink-primary">
                        {item.original_chord}
                      </span>
                      {isActiveNow && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-600/25">
                          Playing
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-surface text-ink-secondary border border-border-subtle">
                      {item.style}
                    </span>
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-mono text-ink-muted flex items-center gap-1">
                      <ArrowRight className="w-3 h-3" aria-hidden="true" />
                      <span>Substitutions</span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {item.suggestions.map((suggestion) => {
                        const isAuditioning = auditioningChord === suggestion;
                        return (
                          <button
                            key={suggestion}
                            type="button"
                            onClick={() => handleAudition(suggestion)}
                            title={`Audition ${suggestion}`}
                            className={`inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-md text-xs font-mono font-semibold transition-colors border cursor-pointer active:scale-[0.98] ${
                              isAuditioning
                                ? "bg-emerald-600 text-white border-emerald-600"
                                : "bg-surface hover:bg-elevated text-ink-primary border-border-subtle hover:border-border-strong"
                            }`}
                          >
                            <Volume2
                              className={`w-3 h-3 ${
                                isAuditioning
                                  ? "text-white"
                                  : "text-emerald-600 dark:text-emerald-400"
                              }`}
                              aria-hidden="true"
                            />
                            <span>{suggestion}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
