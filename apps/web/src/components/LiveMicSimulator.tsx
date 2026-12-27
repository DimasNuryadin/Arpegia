"use client";

import React from "react";
import { Radio, Volume2 } from "lucide-react";
import { TuningPreset } from "../types";
import { playReferenceTone } from "../lib/tuner-dsp";
import { guitarSynth } from "../lib/synth";
import { useLanguage } from "../context/LanguageContext";

interface LiveMicSimulatorProps {
  mode: "tuner" | "chord";
  activePreset: TuningPreset;
  onSimulatePitch?: (freq: number, label: string) => void;
  onSimulateChord?: (chord: string) => void;
}

export function LiveMicSimulator({
  mode,
  activePreset,
  onSimulatePitch,
  onSimulateChord,
}: LiveMicSimulatorProps) {
  const { t } = useLanguage();
  const lowE =
    activePreset.strings.find((s) => s.string === 6) || activePreset.strings[0];
  const targetE = lowE.frequency_hz;
  const flatE = Math.round(targetE * Math.pow(2, -18 / 1200) * 100) / 100;
  const inTuneE = targetE;
  const sharpE = Math.round(targetE * Math.pow(2, 22 / 1200) * 100) / 100;

  const handleSimulateString = (freq: number, label: string) => {
    playReferenceTone(freq, 2.0);
    onSimulatePitch?.(freq, label);
  };

  const handleSimulateChordClick = (chordName: string) => {
    guitarSynth.playChord(chordName, 2.0);
    onSimulateChord?.(chordName);
  };

  return (
    <div className="studio-card w-full rounded-xl p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Radio
            className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400"
            aria-hidden="true"
          />
          <h4 className="text-xs font-semibold text-ink-primary">
            {t.tuner.simulator.title}
          </h4>
          <span className="text-xs text-ink-muted hidden sm:inline">
            {t.tuner.simulator.subtitle}
          </span>
        </div>

        <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-elevated text-ink-secondary border border-border-subtle">
          {t.tuner.simulator.badge}
        </span>
      </div>

      {mode === "tuner" ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              handleSimulateString(flatE, `${lowE.note} (Flat: -18c)`)
            }
            className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 rounded-lg bg-amber-500/12 text-amber-800 dark:text-amber-300 border border-amber-600/25 dark:border-amber-500/30 hover:bg-amber-500/20 transition-colors text-xs font-mono whitespace-nowrap flex-shrink-0 cursor-pointer active:scale-[0.98]"
          >
            <Volume2 className="w-3 h-3" aria-hidden="true" />
            <span>
              {lowE.note} {t.tuner.simulator.flat}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleSimulateString(inTuneE, `${lowE.note} (In Tune: 0c)`)
            }
            className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 rounded-lg bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 border border-emerald-600/25 dark:border-emerald-500/30 hover:bg-emerald-500/20 transition-colors text-xs font-mono font-semibold whitespace-nowrap flex-shrink-0 cursor-pointer active:scale-[0.98]"
          >
            <Volume2 className="w-3 h-3" aria-hidden="true" />
            <span>
              {lowE.note} {t.tuner.simulator.inTune}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleSimulateString(sharpE, `${lowE.note} (Sharp: +22c)`)
            }
            className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 rounded-lg bg-rose-500/12 text-rose-800 dark:text-rose-300 border border-rose-600/25 dark:border-rose-500/30 hover:bg-rose-500/20 transition-colors text-xs font-mono whitespace-nowrap flex-shrink-0 cursor-pointer active:scale-[0.98]"
          >
            <Volume2 className="w-3 h-3" aria-hidden="true" />
            <span>
              {lowE.note} {t.tuner.simulator.sharp}
            </span>
          </button>

          <span className="hidden sm:inline-block h-4 w-px bg-border-strong mx-0.5 flex-shrink-0" aria-hidden="true" />

          {activePreset.strings
            .filter((s) => s.string !== 6)
            .map((str) => (
              <button
                key={str.string}
                type="button"
                onClick={() =>
                  handleSimulateString(
                    str.frequency_hz,
                    `${str.note} (In Tune)`
                  )
                }
                className="inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1.5 rounded-lg bg-elevated hover:bg-inset text-ink-secondary hover:text-ink-primary border border-border-subtle transition-colors text-xs font-mono whitespace-nowrap flex-shrink-0 cursor-pointer active:scale-[0.98]"
              >
                <Volume2 className="w-3 h-3 text-ink-muted" aria-hidden="true" />
                <span>
                  S{str.string} ({str.note})
                </span>
              </button>
            ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          {["G", "Em7", "Cmaj7", "D7", "Am", "Fadd9"].map((chord) => (
            <button
              key={chord}
              type="button"
              onClick={() => handleSimulateChordClick(chord)}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-elevated hover:bg-inset text-ink-primary border border-border-subtle hover:border-border-strong transition-colors text-xs font-mono font-medium whitespace-nowrap flex-shrink-0 cursor-pointer active:scale-[0.98]"
            >
              <Volume2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>{t.tuner.simulator.strum} {chord}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
