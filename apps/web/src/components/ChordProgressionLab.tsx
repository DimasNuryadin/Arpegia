"use client";

import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { CHROMATIC_SHARP } from "../lib/music-theory";
import {
  CHORD_FORMULAS,
  PROGRESSION_TEMPLATES,
  buildChordNotes,
  resolveProgressionChords,
  type ProgressionTemplate,
} from "../lib/theory-harmony";
import { guitarSynth } from "../lib/synth";
import { useLanguage } from "../context/LanguageContext";
import { Play, Square, Volume2, ListMusic, ArrowRight } from "lucide-react";

interface ChordProgressionLabProps {
  onOpenScale?: (rootPc: number, scaleId: string) => void;
}

export function ChordProgressionLab({ onOpenScale }: ChordProgressionLabProps) {
  const { locale, t } = useLanguage();

  // Chord Builder state
  const [builderRootPc, setBuilderRootPc] = useState<number>(0); // C
  const [formulaId, setFormulaId] = useState<string>("maj7");
  const [arpIndex, setArpIndex] = useState<number | null>(null);
  const arpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Progression Lab state
  const [progKeyPc, setProgKeyPc] = useState<number>(7); // G
  const [selectedProgId, setSelectedProgId] = useState<string>("pop_axis");
  const [progBpm, setProgBpm] = useState<number>(95);
  const [isLooping, setIsLooping] = useState<boolean>(false);
  const [activeStepIdx, setActiveStepIdx] = useState<number | null>(null);
  const loopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopAll = useCallback(() => {
    if (arpTimerRef.current !== null) {
      clearTimeout(arpTimerRef.current);
      arpTimerRef.current = null;
    }
    if (loopTimerRef.current !== null) {
      clearTimeout(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    setArpIndex(null);
    setIsLooping(false);
    setActiveStepIdx(null);
  }, []);

  useEffect(() => {
    return () => stopAll();
  }, [stopAll]);

  const activeFormula = useMemo(
    () => CHORD_FORMULAS.find((f) => f.id === formulaId) || CHORD_FORMULAS[0],
    [formulaId]
  );

  const builtChord = useMemo(
    () => buildChordNotes(builderRootPc, activeFormula, true),
    [builderRootPc, activeFormula]
  );

  const activeProgression: ProgressionTemplate = useMemo(
    () =>
      PROGRESSION_TEMPLATES.find((p) => p.id === selectedProgId) ||
      PROGRESSION_TEMPLATES[0],
    [selectedProgId]
  );

  const resolvedSteps = useMemo(
    () => resolveProgressionChords(activeProgression, progKeyPc, true),
    [activeProgression, progKeyPc]
  );

  const handleArpeggiate = () => {
    stopAll();
    const notes = builtChord.notes;
    let i = 0;

    const step = () => {
      const n = notes[i];
      if (!n) {
        setArpIndex(null);
        return;
      }
      setArpIndex(i);
      guitarSynth.playTabNote({ string: 5, fret: 0, midi: n.midi, duration: 0.9 });
      i += 1;
      arpTimerRef.current = setTimeout(step, 320);
    };
    step();
  };

  const handleToggleLoop = () => {
    if (isLooping) {
      stopAll();
      return;
    }
    stopAll();
    setIsLooping(true);
    const barMs = Math.max(850, Math.round((60 / progBpm) * 4000 * 0.5)); // 2-beat feel per chord
    let i = 0;

    const tick = () => {
      const step = resolvedSteps[i];
      if (!step) return;
      setActiveStepIdx(i);
      guitarSynth.playChord(step.chord, barMs / 950);
      i = (i + 1) % resolvedSteps.length;
      loopTimerRef.current = setTimeout(tick, barMs);
    };
    tick();
  };

  return (
    <div className="space-y-5">
      {/* Section 1: Chord Construction Explorer */}
      <div className="studio-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-ink-primary">
              {t.theory.builderTitle}
            </h3>
            <p className="text-xs text-ink-secondary mt-0.5">
              {t.theory.builderSubtitle}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleArpeggiate}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-elevated hover:bg-inset border border-border-subtle hover:border-border-strong text-xs font-mono font-medium text-ink-primary cursor-pointer active:scale-95"
            >
              <Play className="w-3 h-3" aria-hidden="true" />
              <span>{t.theory.arpeggio}</span>
            </button>
            <button
              type="button"
              onClick={() => guitarSynth.playChord(builtChord.symbol, 2.0)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-semibold cursor-pointer active:scale-95 shadow-xs"
            >
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.theory.strum}</span>
            </button>
          </div>
        </div>

        {/* 12 Root Pills */}
        <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
          {CHROMATIC_SHARP.map((note, idx) => (
            <button
              key={`b-${note}`}
              type="button"
              onClick={() => {
                stopAll();
                setBuilderRootPc(idx);
              }}
              className={`h-8 rounded-lg text-xs font-mono font-semibold cursor-pointer border transition-colors ${
                builderRootPc === idx
                  ? "bg-emerald-600 text-white border-emerald-600"
                  : "bg-inset text-ink-secondary hover:text-ink-primary border-border-subtle"
              }`}
            >
              {note}
            </button>
          ))}
        </div>

        {/* Chord Quality Pills */}
        <div className="flex flex-wrap gap-1.5">
          {CHORD_FORMULAS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                stopAll();
                setFormulaId(f.id);
              }}
              className={`h-8 px-2.5 rounded-lg text-xs font-mono cursor-pointer border transition-colors ${
                formulaId === f.id
                  ? "bg-ink-primary text-canvas border-ink-primary font-semibold"
                  : "bg-inset text-ink-secondary hover:text-ink-primary border-border-subtle"
              }`}
            >
              {f.symbol || "maj"}
            </button>
          ))}
        </div>

        {/* Result Note Stack */}
        <div className="p-3.5 rounded-xl bg-inset border border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xl font-bold font-mono text-ink-primary">
              {builtChord.symbol}
              <span className="text-xs font-normal text-ink-secondary ml-2">
                {locale === "id" ? activeFormula.nameId : activeFormula.nameEn}
              </span>
            </div>
            <div className="text-xs text-ink-muted mt-0.5">
              {locale === "id" ? activeFormula.moodId : activeFormula.moodEn}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {builtChord.notes.map((n, idx) => (
              <button
                key={`${n.noteName}-${idx}`}
                type="button"
                onClick={() =>
                  guitarSynth.playTabNote({
                    string: 5,
                    fret: 0,
                    midi: n.midi,
                    duration: 0.9,
                  })
                }
                className={`flex flex-col items-center min-w-[48px] px-2.5 py-1.5 rounded-xl border font-mono cursor-pointer active:scale-95 transition-all ${
                  arpIndex === idx
                    ? "ring-2 ring-emerald-400 scale-105 bg-emerald-500/25 border-emerald-500"
                    : n.isRoot
                    ? "bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300"
                    : "bg-surface border-border-strong text-ink-primary"
                }`}
              >
                <span className="text-sm font-bold">{n.noteName}</span>
                <span className="text-[10px] opacity-75">{n.intervalName}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Section 2: Popular Chord Progressions Lab */}
      <div className="studio-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-ink-primary inline-flex items-center gap-2">
              <ListMusic className="w-4 h-4 text-emerald-500" aria-hidden="true" />
              <span>{t.theory.progTitle}</span>
            </h3>
            <p className="text-xs text-ink-secondary mt-0.5">
              {t.theory.progSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={progKeyPc}
              onChange={(e) => {
                stopAll();
                setProgKeyPc(Number(e.target.value));
              }}
              aria-label="Progression key"
              className="h-8 px-2.5 rounded-lg bg-inset border border-border-subtle text-xs font-mono text-ink-primary cursor-pointer"
            >
              {CHROMATIC_SHARP.map((note, idx) => (
                <option key={`pk-${note}`} value={idx} className="bg-surface">
                  Key: {note} {activeProgression.mode === "minor" ? "m" : ""}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center gap-1.5 h-8 px-2 rounded-lg bg-inset border border-border-subtle text-xs font-mono">
              <input
                type="range"
                min={60}
                max={140}
                step={5}
                value={progBpm}
                onChange={(e) => setProgBpm(Number(e.target.value))}
                aria-label="Progression tempo BPM"
                className="w-16 accent-emerald-500 cursor-pointer"
              />
              <span className="tabular-nums font-semibold w-8 text-right">
                {progBpm}
              </span>
            </div>

            <button
              type="button"
              onClick={handleToggleLoop}
              className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-mono font-semibold cursor-pointer active:scale-95 transition-colors ${
                isLooping
                  ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/35"
                  : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs"
              }`}
            >
              {isLooping ? (
                <>
                  <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                  <span>{t.theory.stop}</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                  <span>{t.theory.playLoop}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Active 4-Chord Loop Display */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {resolvedSteps.map((step, idx) => {
            const playing = activeStepIdx === idx;
            return (
              <button
                key={`${step.roman}-${idx}`}
                type="button"
                onClick={() => guitarSynth.playChord(step.chord, 1.8)}
                className={`p-3.5 rounded-xl border text-center transition-all cursor-pointer active:scale-95 ${
                  playing
                    ? "bg-emerald-500/18 border-emerald-400 shadow-[0_0_16px_rgba(16,185,129,0.28)] scale-[1.02]"
                    : "bg-inset border-border-subtle hover:border-border-strong"
                }`}
              >
                <div className="text-[11px] font-mono text-ink-muted">
                  {step.roman}
                </div>
                <div className="text-xl font-bold font-mono text-ink-primary mt-0.5">
                  {step.chord}
                </div>
              </button>
            );
          })}
        </div>

        {/* Recommended Scale Action */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-ink-secondary">
            {locale === "id"
              ? activeProgression.descId
              : activeProgression.descEn}{" "}
            <span className="font-mono text-ink-muted">
              ({activeProgression.genres})
            </span>
          </span>
          {onOpenScale && (
            <button
              type="button"
              onClick={() =>
                onOpenScale(progKeyPc, activeProgression.recommendedScaleId)
              }
              className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-mono font-semibold hover:underline cursor-pointer"
            >
              <span>{t.theory.soloScaleBtn}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Progression Template Selector Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-border-subtle">
          {PROGRESSION_TEMPLATES.map((tpl) => {
            const active = tpl.id === selectedProgId;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  stopAll();
                  setSelectedProgId(tpl.id);
                }}
                className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  active
                    ? "bg-emerald-500/12 border-emerald-500/50"
                    : "bg-inset/70 border-border-subtle hover:bg-elevated"
                }`}
              >
                <div className="text-xs font-bold font-mono text-ink-primary">
                  {tpl.name}
                </div>
                <div className="text-[10px] text-ink-muted mt-0.5 truncate">
                  {tpl.genres}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
