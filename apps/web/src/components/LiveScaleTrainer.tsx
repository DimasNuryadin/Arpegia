"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { LiveMicManager } from "../lib/live-mic";
import {
  detectPitchAutocorrelation,
  frequencyToNoteName,
} from "../lib/tuner-dsp";
import {
  CHROMATIC_SHARP,
  SCALE_DEFINITIONS,
  findScale,
  getScaleNotes,
} from "../lib/music-theory";
import { guitarSynth } from "../lib/synth";
import { useLanguage } from "../context/LanguageContext";
import {
  Mic,
  MicOff,
  Volume2,
  RotateCcw,
  CheckCircle2,
  Sparkles,
  AlertCircle,
  Trophy,
  Play,
} from "lucide-react";

const CONFIRM_FRAMES = 4;
const COOLDOWN_MS = 480;

function freqToPitchClass(freqHz: number): number | null {
  if (freqHz <= 0 || !Number.isFinite(freqHz)) return null;
  const midi = Math.round(69 + 12 * Math.log2(freqHz / 440));
  return ((midi % 12) + 12) % 12;
}

export function LiveScaleTrainer() {
  const { locale, t } = useLanguage();
  const [micManager] = useState<LiveMicManager>(() => new LiveMicManager());

  // Practice mode
  const [mode, setMode] = useState<"scale" | "note">("scale");
  const [rootPc, setRootPc] = useState<number>(9); // A
  const [scaleId, setScaleId] = useState<string>("minor_pentatonic");

  // Mic & detection state
  const [isMicActive, setIsMicActive] = useState<boolean>(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [detectedLabel, setDetectedLabel] = useState<string>("--");
  const [detectedFreq, setDetectedFreq] = useState<number>(0);

  // Scale run progress
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [isCompleted, setIsCompleted] = useState<boolean>(false);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [startTimeMs, setStartTimeMs] = useState<number | null>(null);

  // Random note finder progress
  const [targetNotePc, setTargetNotePc] = useState<number>(7); // G
  const [noteScore, setNoteScore] = useState<number>(0);
  const [noteStreak, setNoteStreak] = useState<number>(0);
  const [justMatched, setJustMatched] = useState<boolean>(false);

  // DSP smoothing refs
  const rafRef = useRef<number | null>(null);
  const matchStreakRef = useRef<number>(0);
  const cooldownUntilRef = useRef<number>(0);
  const flashTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeScale = useMemo(() => findScale(scaleId), [scaleId]);

  const scaleSequence = useMemo(() => {
    const notes = getScaleNotes(rootPc, activeScale, true);
    // Append octave root at the end for a satisfying complete run
    return [
      ...notes,
      {
        ...notes[0],
        isOctave: true,
      },
    ];
  }, [rootPc, activeScale]);

  const currentTargetPc =
    mode === "scale"
      ? scaleSequence[Math.min(stepIndex, scaleSequence.length - 1)].pitchClass
      : targetNotePc;

  const currentTargetName = CHROMATIC_SHARP[currentTargetPc];

  const handleAdvanceMatch = useCallback(() => {
    setJustMatched(true);
    if (flashTimeoutRef.current !== null) clearTimeout(flashTimeoutRef.current);
    flashTimeoutRef.current = setTimeout(() => setJustMatched(false), 450);

    if (mode === "scale") {
      const now = performance.now();
      if (stepIndex === 0 && startTimeMs === null) {
        setStartTimeMs(now);
      }
      if (stepIndex + 1 >= scaleSequence.length) {
        const finalStart = startTimeMs ?? now;
        setElapsedSec(Math.round(((now - finalStart) / 1000) * 10) / 10);
        setIsCompleted(true);
        setStepIndex(scaleSequence.length);
      } else {
        setStepIndex((prev) => prev + 1);
      }
    } else {
      setNoteScore((s) => s + 1);
      setNoteStreak((st) => st + 1);
      setTargetNotePc((prev) => {
        let next = Math.floor(Math.random() * 12);
        if (next === prev) next = (prev + 5) % 12;
        return next;
      });
    }
  }, [mode, stepIndex, scaleSequence.length, startTimeMs]);

  const handleResetScale = useCallback(() => {
    setStepIndex(0);
    setIsCompleted(false);
    setElapsedSec(0);
    setStartTimeMs(null);
    matchStreakRef.current = 0;
  }, []);

  const handlePlayHint = useCallback(() => {
    const midi = 52 + ((currentTargetPc - 4 + 12) % 12); // E3..D#4 range
    guitarSynth.playTabNote({ string: 4, fret: 0, midi, duration: 1.0 });
  }, [currentTargetPc]);

  const handleToggleMic = async () => {
    if (isMicActive) {
      micManager.stop();
      setIsMicActive(false);
      setMicError(null);
      setDetectedLabel("--");
      setDetectedFreq(0);
      return;
    }

    setMicError(null);
    const res = await micManager.start();
    if (res.success) {
      setIsMicActive(true);
    } else {
      setIsMicActive(false);
      setMicError(res.error || t.tuner.micFallback);
    }
  };

  // Cleanup mic & timers on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current);
      micManager.stop();
    };
  }, [micManager]);

  // Real-time pitch detection loop
  useEffect(() => {
    if (!isMicActive) {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const loop = () => {
      const now = performance.now();
      const buffer = micManager.getTimeDomainData();
      const sr = micManager.getSampleRate();

      if (buffer && sr > 0) {
        const { frequency, confidence } = detectPitchAutocorrelation(buffer, sr, {
          minFreqHz: 55,
          maxFreqHz: 660,
          clarityThreshold: 0.8,
          rmsThreshold: 0.009,
        });

        if (frequency > 0 && confidence >= 0.8) {
          const noteName = frequencyToNoteName(frequency);
          const pc = freqToPitchClass(frequency);
          setDetectedLabel(noteName);
          setDetectedFreq(Math.round(frequency * 10) / 10);

          const ready = now >= cooldownUntilRef.current && !(mode === "scale" && isCompleted);
          if (ready && pc !== null && pc === currentTargetPc) {
            matchStreakRef.current += 1;
            if (matchStreakRef.current >= CONFIRM_FRAMES) {
              matchStreakRef.current = 0;
              cooldownUntilRef.current = now + COOLDOWN_MS;
              handleAdvanceMatch();
            }
          } else {
            matchStreakRef.current = 0;
          }
        } else {
          matchStreakRef.current = 0;
        }
      }

      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isMicActive, micManager, mode, isCompleted, currentTargetPc, handleAdvanceMatch]);

  const progressPct =
    mode === "scale"
      ? Math.round((Math.min(stepIndex, scaleSequence.length) / scaleSequence.length) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* Header Control Bar */}
      <div className="studio-card rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-base font-semibold tracking-tight text-ink-primary">
              {t.theory.trainer.title}
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-500/30 text-[10px] font-mono text-emerald-700 dark:text-emerald-300">
              Live DSP
            </span>
          </div>
          <p className="text-xs text-ink-secondary max-w-xl">
            {t.theory.trainer.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Practice Mode Toggle */}
          <div className="inline-flex p-0.5 rounded-lg bg-inset border border-border-subtle">
            <button
              type="button"
              onClick={() => {
                setMode("scale");
                handleResetScale();
              }}
              className={`h-8 px-3 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                mode === "scale"
                  ? "bg-surface text-ink-primary font-semibold shadow-xs"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              {t.theory.trainer.modeScale}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("note");
                matchStreakRef.current = 0;
              }}
              className={`h-8 px-3 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                mode === "note"
                  ? "bg-surface text-ink-primary font-semibold shadow-xs"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              {t.theory.trainer.modeNote}
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleMic}
            className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-lg text-xs font-mono font-semibold cursor-pointer active:scale-95 transition-colors ${
              isMicActive
                ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/35"
                : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs"
            }`}
          >
            {isMicActive ? (
              <>
                <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.tuner.muteMic}</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.tuner.enableMic}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Mic Alert Banner */}
      {micError && (
        <div
          role="alert"
          className="flex items-center gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200"
        >
          <AlertCircle className="w-4 h-4 flex-shrink-0 text-amber-500" aria-hidden="true" />
          <span>{micError}</span>
        </div>
      )}

      {/* Scale Picker (only in Scale Run mode) */}
      {mode === "scale" && (
        <div className="studio-card rounded-xl p-3.5 sm:p-4 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3">
          <label className="space-y-1">
            <span className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
              {t.theory.rootLabel}
            </span>
            <select
              value={rootPc}
              onChange={(e) => {
                setRootPc(Number(e.target.value));
                handleResetScale();
              }}
              className="w-full h-9 px-3 rounded-lg bg-inset border border-border-subtle text-xs font-mono text-ink-primary cursor-pointer"
            >
              {CHROMATIC_SHARP.map((n, i) => (
                <option key={n} value={i} className="bg-surface">
                  {n}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
              {t.theory.scaleLabel}
            </span>
            <select
              value={scaleId}
              onChange={(e) => {
                setScaleId(e.target.value);
                handleResetScale();
              }}
              className="w-full h-9 px-3 rounded-lg bg-inset border border-border-subtle text-xs font-mono text-ink-primary cursor-pointer"
            >
              {SCALE_DEFINITIONS.map((s) => (
                <option key={s.id} value={s.id} className="bg-surface">
                  {locale === "id" ? s.nameId : s.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* Live Target Stage */}
      <div className="studio-card rounded-2xl p-5 sm:p-7 text-center space-y-5 relative overflow-hidden">
        <div
          className={`absolute inset-x-0 top-0 h-1 transition-colors duration-200 ${
            justMatched || isCompleted
              ? "bg-emerald-500"
              : isMicActive
              ? "bg-sky-500/60"
              : "bg-transparent"
          }`}
        />

        {mode === "scale" && isCompleted ? (
          <div className="space-y-3 py-3">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-500">
              <Trophy className="w-6 h-6" aria-hidden="true" />
            </div>
            <h4 className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {t.theory.trainer.completedTitle}
            </h4>
            <p className="text-xs font-mono text-ink-secondary">
              {CHROMATIC_SHARP[rootPc]}{" "}
              {locale === "id" ? activeScale.nameId : activeScale.name} ·{" "}
              {elapsedSec.toFixed(1)}s
            </p>
            <button
              type="button"
              onClick={handleResetScale}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-semibold cursor-pointer active:scale-95"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.theory.trainer.tryAgain}</span>
            </button>
          </div>
        ) : (
          <>
            <div className="text-xs font-mono uppercase tracking-wider text-ink-muted">
              {mode === "scale"
                ? `${t.theory.trainer.playNextNote} (${stepIndex + 1}/${scaleSequence.length})`
                : t.theory.trainer.findNotePrompt}
            </div>

            <div
              className={`text-6xl sm:text-7xl font-bold font-mono tracking-tight transition-all duration-150 ${
                justMatched
                  ? "text-emerald-500 scale-110"
                  : "text-ink-primary"
              }`}
            >
              {currentTargetName}
            </div>

            {/* Live Detected Pitch Pill */}
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-inset border border-border-subtle text-xs font-mono text-ink-secondary">
              <span
                className={`w-2 h-2 rounded-full ${
                  isMicActive ? "bg-emerald-500 animate-pulse" : "bg-zinc-500"
                }`}
              />
              <span>
                {t.theory.trainer.detectedLabel}:{" "}
                <strong className="text-ink-primary">{detectedLabel}</strong>
                {detectedFreq > 0 ? ` (${detectedFreq.toFixed(1)} Hz)` : ""}
              </span>
            </div>

            {/* Helper Action Buttons */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={handlePlayHint}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-elevated hover:bg-inset border border-border-subtle text-xs font-mono font-medium text-ink-primary cursor-pointer active:scale-95"
              >
                <Volume2 className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                <span>{t.theory.trainer.hearHint}</span>
              </button>

              <button
                type="button"
                onClick={handleAdvanceMatch}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-inset hover:bg-elevated border border-border-subtle text-xs font-mono text-ink-secondary hover:text-ink-primary cursor-pointer active:scale-95"
              >
                <Play className="w-3 h-3" aria-hidden="true" />
                <span>{t.theory.trainer.simulatePluck}</span>
              </button>

              {mode === "scale" && stepIndex > 0 && (
                <button
                  type="button"
                  onClick={handleResetScale}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-inset hover:bg-elevated border border-border-subtle text-xs font-mono text-ink-muted hover:text-ink-primary cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t.tuner.reset}</span>
                </button>
              )}
            </div>
          </>
        )}

        {/* Scale Sequence Strip (Scale Run Mode) */}
        {mode === "scale" && (
          <div className="pt-3 space-y-2.5 border-t border-border-subtle">
            <div className="h-1.5 w-full rounded-full bg-inset overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-[width] duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              {scaleSequence.map((n, idx) => {
                const done = idx < stepIndex;
                const active = idx === stepIndex && !isCompleted;
                return (
                  <div
                    key={`${n.noteName}-${idx}`}
                    className={`min-w-[46px] px-2.5 py-2 rounded-xl border font-mono text-center transition-all ${
                      done
                        ? "bg-emerald-500 text-white border-emerald-500"
                        : active
                        ? "bg-emerald-500/18 border-emerald-500 text-emerald-700 dark:text-emerald-300 ring-2 ring-emerald-500/40 scale-105"
                        : "bg-inset border-border-subtle text-ink-muted"
                    }`}
                  >
                    <div className="text-sm font-bold flex items-center justify-center gap-1">
                      {done && <CheckCircle2 className="w-3 h-3" aria-hidden="true" />}
                      <span>{n.noteName}</span>
                    </div>
                    <div className="text-[10px] opacity-80">{n.interval}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Note Finder Score Strip */}
        {mode === "note" && (
          <div className="pt-3 border-t border-border-subtle flex items-center justify-center gap-6 font-mono text-xs">
            <span className="inline-flex items-center gap-1.5 text-ink-secondary">
              <Sparkles className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              {t.theory.ear.scoreLabel}:{" "}
              <strong className="text-ink-primary">{noteScore}</strong>
            </span>
            <span className="text-ink-secondary">
              {t.theory.ear.streakLabel}:{" "}
              <strong className="text-amber-600 dark:text-amber-400">
                {noteStreak}
              </strong>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
