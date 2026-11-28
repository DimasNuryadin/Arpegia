"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import type {
  TuningPreset,
  TuningPresetId,
  TunerPitchResult,
  TuningStringTarget,
} from "../types";
import {
  CANONICAL_TUNING_PRESETS,
  detectPitchAutocorrelation,
  evaluatePitch,
  playReferenceTone,
} from "../lib/tuner-dsp";
import { LiveMicManager } from "../lib/live-mic";
import { api } from "../lib/api";
import {
  Volume2,
  Mic,
  MicOff,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  Sliders,
} from "lucide-react";

interface GuitarTunerProps {
  micManager: LiveMicManager;
  isMicActive: boolean;
  onToggleMic: () => void;
  simulatedPitch?: { freq: number; label: string; seq: number } | null;
  presets?: TuningPreset[];
  activePreset?: TuningPreset;
  onSelectPreset?: (preset: TuningPreset) => void;
}

const MEDIAN_WINDOW_SIZE = 5;
const OCTAVE_JUMP_CONFIRM_FRAMES = 4;
const STRING_SWITCH_CONFIRM_FRAMES = 4;
const AUTO_MATCH_MAX_CENTS = 650;
const ATTACK_BLANK_MS = 45;
const EMA_TIME_CONSTANT_SEC = 0.08;
const SILENCE_HOLD_MS = 850;

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  if (values.length === 1) return values[0];
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >>> 1;
  return sorted.length % 2 === 1
    ? sorted[mid]
    : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

function findClosestStringTarget(
  freqHz: number,
  preset: TuningPreset
): { target: TuningStringTarget; absCents: number } {
  let best = preset.strings[0];
  let minAbsCents = Infinity;
  for (const str of preset.strings) {
    const absCents = Math.abs(1200 * Math.log2(freqHz / str.frequency_hz));
    if (absCents < minAbsCents) {
      minAbsCents = absCents;
      best = str;
    }
  }
  return { target: best, absCents: minAbsCents };
}

export function GuitarTuner({
  micManager,
  isMicActive,
  onToggleMic,
  simulatedPitch,
  presets: controlledPresets,
  activePreset: controlledActivePreset,
  onSelectPreset,
}: GuitarTunerProps) {
  // Tuning Presets (controlled by LiveMicStudio when provided, else self-managed)
  const [internalPresets, setInternalPresets] = useState<TuningPreset[]>(
    CANONICAL_TUNING_PRESETS
  );
  const [internalPresetId, setInternalPresetId] =
    useState<TuningPresetId>("standard");
  const [autoDetectString, setAutoDetectString] = useState<boolean>(true);
  const [lockedStringNumber, setLockedStringNumber] = useState<number | null>(
    null
  );

  // Unified Pitch Evaluation Result (single source of truth for needle, cents, note, Hz & status)
  const [pitchResult, setPitchResult] = useState<TunerPitchResult | null>(null);
  const [isSilent, setIsSilent] = useState<boolean>(true);
  const [activePluckingString, setActivePluckingString] = useState<
    number | null
  >(null);

  // Real-time DSP Stabilization Refs (zero React re-render overhead inside RAF)
  const rafRef = useRef<number | null>(null);
  const pluckTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasSimulatedPitchRef = useRef<boolean>(false);
  const isSilentRef = useRef<boolean>(true);
  const prevRmsRef = useRef<number>(0);
  const blankUntilMsRef = useRef<number>(0);
  const medianWindowRef = useRef<number[]>([]);
  const smoothedFreqRef = useRef<number | null>(null);
  const lastFrameTimeMsRef = useRef<number>(0);
  const lastValidFrameMsRef = useRef<number>(0);
  const octaveJumpRef = useRef<{ dir: "up" | "down" | null; count: number }>({
    dir: null,
    count: 0,
  });
  const activeAutoStringRef = useRef<number | null>(null);
  const stringSwitchRef = useRef<{
    stringNumber: number | null;
    count: number;
    freqs: number[];
  }>({
    stringNumber: null,
    count: 0,
    freqs: [],
  });

  const presets =
    controlledPresets && controlledPresets.length > 0
      ? controlledPresets
      : internalPresets;

  const activePreset = useMemo(() => {
    if (controlledActivePreset) return controlledActivePreset;
    return (
      presets.find((p) => p.id === internalPresetId) ||
      presets[0] ||
      CANONICAL_TUNING_PRESETS[0]
    );
  }, [controlledActivePreset, presets, internalPresetId]);

  const resetTrackingState = useCallback(() => {
    medianWindowRef.current = [];
    smoothedFreqRef.current = null;
    lastFrameTimeMsRef.current = 0;
    octaveJumpRef.current = { dir: null, count: 0 };
    activeAutoStringRef.current = null;
    stringSwitchRef.current = { stringNumber: null, count: 0, freqs: [] };
    blankUntilMsRef.current = 0;
  }, []);

  // Fetch presets on mount only when uncontrolled
  useEffect(() => {
    if (controlledPresets && controlledPresets.length > 0) return;
    let isMounted = true;
    api.getTuningPresets(440.0).then((data) => {
      if (isMounted && data && data.length > 0) {
        setInternalPresets(data);
      }
    });
    return () => {
      isMounted = false;
    };
  }, [controlledPresets]);

  // Reset tracker immediately if preset changes externally
  useEffect(() => {
    resetTrackingState();
  }, [activePreset.id, resetTrackingState]);

  // Clear any pending string pluck highlight timer on unmount
  useEffect(() => {
    return () => {
      if (pluckTimeoutRef.current !== null) {
        clearTimeout(pluckTimeoutRef.current);
        pluckTimeoutRef.current = null;
      }
    };
  }, []);

  // Handle external simulated pitch (from demo simulator)
  useEffect(() => {
    hasSimulatedPitchRef.current = Boolean(simulatedPitch && simulatedPitch.freq > 0);
    if (!simulatedPitch || simulatedPitch.freq <= 0) return;

    const frameId = requestAnimationFrame(() => {
      const targetStr = autoDetectString ? null : lockedStringNumber;
      const result = evaluatePitch(
        simulatedPitch.freq,
        activePreset,
        targetStr,
        0.98
      );

      resetTrackingState();
      medianWindowRef.current = [simulatedPitch.freq];
      smoothedFreqRef.current = simulatedPitch.freq;
      activeAutoStringRef.current = result.closest_string;
      isSilentRef.current = false;
      lastValidFrameMsRef.current = performance.now();

      setPitchResult(result);
      setIsSilent(false);
    });

    return () => cancelAnimationFrame(frameId);
  }, [
    simulatedPitch,
    activePreset,
    autoDetectString,
    lockedStringNumber,
    resetTrackingState,
  ]);

  // 60fps Web Audio YIN Pitch Detection & Temporal Stabilization Loop
  useEffect(() => {
    if (!isMicActive) {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      prevRmsRef.current = 0;
      if (!hasSimulatedPitchRef.current) {
        resetTrackingState();
      }
      return;
    }

    const lockedStringTarget =
      !autoDetectString && lockedStringNumber !== null
        ? activePreset.strings.find((s) => s.string === lockedStringNumber) ||
          null
        : null;

    const processAudioFrame = () => {
      const nowMs = performance.now();
      const buffer = micManager.getTimeDomainData();
      const sampleRate = micManager.getSampleRate();

      if (buffer && sampleRate > 0) {
        const hasActivePitch = !isSilentRef.current;
        const { frequency, confidence, rms } = detectPitchAutocorrelation(
          buffer,
          sampleRate,
          {
            minFreqHz: 65,
            maxFreqHz: 370,
            targetFreqHz: lockedStringTarget?.frequency_hz,
            clarityThreshold: 0.8,
            rmsThreshold: hasActivePitch ? 0.004 : 0.008,
          }
        );

        // 1. Attack-Transient Blanking (45 ms):
        // Hold pitch updates on abrupt pluck onset while ALWAYS updating prevRms
        // every frame so blanking releases cleanly after 45 ms.
        const prevRms = prevRmsRef.current;
        const isTransientOnset =
          rms >= 0.008 &&
          ((prevRms > 0 && rms > 2.8 * prevRms) ||
            (prevRms === 0 && isSilentRef.current));
        prevRmsRef.current = rms;

        if (isTransientOnset) {
          blankUntilMsRef.current = nowMs + ATTACK_BLANK_MS;
        }

        if (nowMs < blankUntilMsRef.current) {
          rafRef.current = requestAnimationFrame(processAudioFrame);
          return;
        }

        // 2. Validate pitch clarity & Auto-mode ±650 cents boundary
        let isValidFrame = frequency > 0 && confidence >= 0.8;
        let closestMatch: {
          target: TuningStringTarget;
          absCents: number;
        } | null = null;

        if (isValidFrame && autoDetectString) {
          closestMatch = findClosestStringTarget(frequency, activePreset);
          if (closestMatch.absCents > AUTO_MATCH_MAX_CENTS) {
            isValidFrame = false;
          }
        }

        if (!isValidFrame) {
          if (
            !isSilentRef.current &&
            nowMs - lastValidFrameMsRef.current > SILENCE_HOLD_MS
          ) {
            isSilentRef.current = true;
            resetTrackingState();
            setIsSilent(true);
          }
          rafRef.current = requestAnimationFrame(processAudioFrame);
          return;
        }

        lastValidFrameMsRef.current = nowMs;

        // 3. Octave-Jump Rejection against active rolling median
        let acceptedOctaveShift = false;
        if (medianWindowRef.current.length > 0) {
          const activeMedian = computeMedian(medianWindowRef.current);
          const ratio = frequency / activeMedian;
          const jumpDir: "up" | "down" | null =
            ratio >= 1.88 && ratio <= 2.12
              ? "up"
              : ratio >= 0.47 && ratio <= 0.53
              ? "down"
              : null;

          if (jumpDir !== null) {
            if (octaveJumpRef.current.dir === jumpDir) {
              octaveJumpRef.current.count += 1;
            } else {
              octaveJumpRef.current = { dir: jumpDir, count: 1 };
            }

            if (octaveJumpRef.current.count < OCTAVE_JUMP_CONFIRM_FRAMES) {
              rafRef.current = requestAnimationFrame(processAudioFrame);
              return;
            }

            // Persisted >= 4 consecutive frames: accept genuine octave change & reset filter state
            acceptedOctaveShift = true;
            octaveJumpRef.current = { dir: null, count: 0 };
            medianWindowRef.current = [frequency];
            smoothedFreqRef.current = frequency;
            stringSwitchRef.current = {
              stringNumber: null,
              count: 0,
              freqs: [],
            };
          } else {
            octaveJumpRef.current = { dir: null, count: 0 };
          }
        }

        // 4. 4-Frame String-Switch Hysteresis (Auto Mode) & 5-Frame Rolling Median
        let resolvedStringNumber: number | null =
          lockedStringTarget?.string ?? null;

        if (autoDetectString && closestMatch) {
          const candString = closestMatch.target.string;

          if (activeAutoStringRef.current === null || acceptedOctaveShift) {
            activeAutoStringRef.current = candString;
            stringSwitchRef.current = {
              stringNumber: null,
              count: 0,
              freqs: [],
            };
            if (!acceptedOctaveShift) {
              medianWindowRef.current = [frequency];
              smoothedFreqRef.current = frequency;
            }
          } else if (candString === activeAutoStringRef.current) {
            stringSwitchRef.current = {
              stringNumber: null,
              count: 0,
              freqs: [],
            };
            medianWindowRef.current.push(frequency);
            if (medianWindowRef.current.length > MEDIAN_WINDOW_SIZE) {
              medianWindowRef.current.shift();
            }
          } else {
            // Candidate string differs from active string: require 4 consecutive frames
            if (stringSwitchRef.current.stringNumber === candString) {
              stringSwitchRef.current.count += 1;
              stringSwitchRef.current.freqs.push(frequency);
            } else {
              stringSwitchRef.current = {
                stringNumber: candString,
                count: 1,
                freqs: [frequency],
              };
            }

            if (stringSwitchRef.current.count < STRING_SWITCH_CONFIRM_FRAMES) {
              rafRef.current = requestAnimationFrame(processAudioFrame);
              return;
            }

            // Commit string switch and reset median/EMA immediately to avoid cross-string needle drag
            activeAutoStringRef.current = candString;
            const nextWindow = stringSwitchRef.current.freqs.slice(
              -MEDIAN_WINDOW_SIZE
            );
            medianWindowRef.current = nextWindow;
            smoothedFreqRef.current = computeMedian(nextWindow);
            stringSwitchRef.current = {
              stringNumber: null,
              count: 0,
              freqs: [],
            };
          }

          resolvedStringNumber = activeAutoStringRef.current;
        } else if (!acceptedOctaveShift) {
          medianWindowRef.current.push(frequency);
          if (medianWindowRef.current.length > MEDIAN_WINDOW_SIZE) {
            medianWindowRef.current.shift();
          }
        }

        const medianFreq = computeMedian(medianWindowRef.current);

        // 5. Time-Normalized EMA on Unclamped Frequency (Hz)
        const rawDtSec =
          lastFrameTimeMsRef.current > 0
            ? (nowMs - lastFrameTimeMsRef.current) / 1000
            : 1 / 60;
        const dtSec = Math.max(0.001, Math.min(0.25, rawDtSec));
        lastFrameTimeMsRef.current = nowMs;

        const alpha = 1 - Math.exp(-dtSec / EMA_TIME_CONSTANT_SEC);
        if (smoothedFreqRef.current === null) {
          smoothedFreqRef.current = medianFreq;
        } else {
          smoothedFreqRef.current =
            smoothedFreqRef.current +
            alpha * (medianFreq - smoothedFreqRef.current);
        }

        // 6. Single unified evaluation driving needle, cents, note, Hz, and status in lockstep
        const unifiedResult = evaluatePitch(
          smoothedFreqRef.current,
          activePreset,
          resolvedStringNumber,
          confidence
        );

        isSilentRef.current = false;
        setIsSilent(false);
        setPitchResult(unifiedResult);
      }

      rafRef.current = requestAnimationFrame(processAudioFrame);
    };

    rafRef.current = requestAnimationFrame(processAudioFrame);

    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [
    isMicActive,
    micManager,
    activePreset,
    autoDetectString,
    lockedStringNumber,
    resetTrackingState,
  ]);

  const handleSelectPreset = useCallback(
    (preset: TuningPreset) => {
      setInternalPresetId(preset.id);
      setAutoDetectString(true);
      setLockedStringNumber(null);
      resetTrackingState();
      onSelectPreset?.(preset);
    },
    [onSelectPreset, resetTrackingState]
  );

  // String click handler: locks string, resets EMA/median immediately, AND plays plucked reference tone
  const handleSelectString = useCallback(
    (str: TuningStringTarget) => {
      setLockedStringNumber(str.string);
      setAutoDetectString(false);
      setActivePluckingString(str.string);
      resetTrackingState();

      playReferenceTone(str.frequency_hz, 2.2);

      // Re-evaluate active pitch against newly locked target cleanly
      if (pitchResult && !isSilentRef.current) {
        const updated = evaluatePitch(
          pitchResult.detected_frequency_hz,
          activePreset,
          str.string,
          pitchResult.confidence
        );
        medianWindowRef.current = [pitchResult.detected_frequency_hz];
        smoothedFreqRef.current = pitchResult.detected_frequency_hz;
        setPitchResult(updated);
      }

      if (pluckTimeoutRef.current !== null) {
        clearTimeout(pluckTimeoutRef.current);
      }
      pluckTimeoutRef.current = setTimeout(() => {
        pluckTimeoutRef.current = null;
        setActivePluckingString(null);
      }, 600);
    },
    [activePreset, pitchResult, resetTrackingState]
  );

  // Active target string resolution
  const currentTargetString = useMemo(() => {
    if (!autoDetectString && lockedStringNumber !== null) {
      return (
        activePreset.strings.find((s) => s.string === lockedStringNumber) ||
        activePreset.strings[0]
      );
    }
    if (pitchResult) {
      return (
        activePreset.strings.find(
          (s) => s.string === pitchResult.closest_string
        ) || activePreset.strings[0]
      );
    }
    return activePreset.strings[0];
  }, [autoDetectString, lockedStringNumber, pitchResult, activePreset]);

  // Unified gauge state derived from a single TunerPitchResult
  const activeResult = isSilent ? null : pitchResult;
  const cents = activeResult ? activeResult.cents_deviation : 0;
  const isInTune = activeResult?.tuning_status === "in_tune";
  const isFlat = activeResult?.tuning_status === "flat";
  const isSharp = activeResult?.tuning_status === "sharp";

  // Semicircular Gauge SVG Math: -50c to +50c maps from -50 degrees to +50 degrees
  const needleRotation = Math.max(-50, Math.min(50, cents));

  return (
    <div className="w-full space-y-4">
      {/* Top Controls: Preset Selector, Auto-Detect Toggle, Mic Toggle */}
      <div className="studio-card rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Preset Selector with Horizontal Swipe on Mobile */}
        <div className="flex items-center gap-2.5 w-full sm:w-auto min-w-0">
          <span className="text-xs font-medium text-ink-secondary flex items-center gap-1.5 flex-shrink-0">
            <Sliders className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>Tuning</span>
          </span>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 touch-pan-x w-full">
            {presets.map((preset) => {
              const isSelected = activePreset.id === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-mono font-medium whitespace-nowrap transition-colors duration-100 cursor-pointer flex-shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
                    isSelected
                      ? "bg-ink-primary text-canvas font-semibold shadow-xs"
                      : "bg-elevated text-ink-secondary hover:text-ink-primary border border-border-subtle"
                  }`}
                >
                  {preset.name.split(" (")[0]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Auto-Detect String Toggle & Mic Button */}
        <div className="flex items-center justify-between sm:justify-end gap-2.5 w-full sm:w-auto flex-shrink-0">
          {/* Auto-Detect Toggle */}
          <div className="flex items-center gap-2 bg-inset border border-border-subtle rounded-lg px-2.5 h-9">
            <span className="text-xs font-mono text-ink-secondary">
              {autoDetectString ? "Auto" : "Locked"}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={autoDetectString}
              aria-label="Toggle Auto-Detect String"
              onClick={() => {
                const next = !autoDetectString;
                setAutoDetectString(next);
                if (next) {
                  setLockedStringNumber(null);
                } else {
                  setLockedStringNumber((prev) => prev ?? pitchResult?.closest_string ?? 6);
                }
                resetTrackingState();
              }}
              className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/80 ${
                autoDetectString ? "bg-emerald-500" : "bg-zinc-400 dark:bg-zinc-700"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform duration-150 ease-out ${
                  autoDetectString ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </button>
          </div>

          {/* Microphone On/Off Toggle */}
          <button
            type="button"
            onClick={onToggleMic}
            className={`inline-flex items-center gap-2 min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-mono font-semibold transition-colors duration-100 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/80 ${
              isMicActive
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-600/30 dark:border-emerald-500/35 hover:bg-emerald-500/20"
                : "bg-ink-primary text-canvas hover:opacity-90 shadow-xs"
            }`}
          >
            {isMicActive ? (
              <>
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                <Mic className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Mic Active</span>
              </>
            ) : (
              <>
                <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Enable Mic</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Tuner Hero: Precision Cents Gauge */}
      <div className="studio-card rounded-2xl p-5 sm:p-6 relative overflow-hidden text-center">
        {/* Subtle Directional Status Hairline */}
        <div
          className={`absolute inset-x-0 top-0 h-0.5 transition-colors duration-200 ${
            isInTune
              ? "bg-emerald-500"
              : isFlat
              ? "bg-amber-500"
              : isSharp
              ? "bg-rose-500"
              : "bg-transparent"
          }`}
        />

        {/* Tuning Status Indicator */}
        <div className="min-h-[32px] flex items-center justify-center">
          {isInTune ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/12 border border-emerald-600/30 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs font-mono font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>In Tune (±3.5c)</span>
            </div>
          ) : isFlat ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/12 border border-amber-600/30 dark:border-amber-500/35 text-amber-800 dark:text-amber-300 text-xs font-mono font-medium">
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Flat · Tighten string</span>
            </div>
          ) : isSharp ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/12 border border-rose-600/30 dark:border-rose-500/35 text-rose-700 dark:text-rose-300 text-xs font-mono font-medium">
              <span>Sharp · Loosen string</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
          ) : (
            <span className="text-xs font-mono text-ink-muted">
              {isMicActive
                ? "Pluck a string to begin tuning…"
                : "Enable microphone or pluck a test signal above"}
            </span>
          )}
        </div>

        {/* Primary Note & Frequency Readout */}
        <div className="py-2">
          <div className="flex items-center justify-center gap-3">
            <span
              className={`text-6xl sm:text-7xl font-bold font-mono tabular-nums tracking-tight transition-colors duration-150 ${
                isInTune
                  ? "text-emerald-600 dark:text-emerald-400"
                  : isFlat
                  ? "text-amber-600 dark:text-amber-400"
                  : isSharp
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-ink-primary"
              }`}
            >
              {activeResult
                ? activeResult.detected_note
                : currentTargetString.note}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-ink-secondary mt-1.5">
            <span>
              Target{" "}
              <strong className="text-ink-primary">
                {activeResult ? activeResult.target_note : currentTargetString.note}
              </strong>{" "}
              (
              {(activeResult
                ? activeResult.target_frequency_hz
                : currentTargetString.frequency_hz
              ).toFixed(2)}{" "}
              Hz)
            </span>
            <span className="text-border-strong" aria-hidden="true">|</span>
            <span>
              Detected{" "}
              <strong className="text-ink-primary">
                {activeResult
                  ? `${activeResult.detected_frequency_hz.toFixed(2)} Hz`
                  : "—"}
              </strong>
            </span>
          </div>
        </div>

        {/* Precision Semicircular SVG Meter */}
        <div className="relative w-full max-w-md mx-auto my-2">
          <svg
            viewBox="0 0 320 180"
            className="w-full h-auto overflow-visible select-none"
            role="img"
            aria-label={`Tuner gauge at ${cents.toFixed(1)} cents`}
          >
            {/* Background Arc: 180 degree gauge from radius 120 */}
            <path
              d="M 40 150 A 120 120 0 0 1 280 150"
              fill="none"
              stroke="var(--gauge-track)"
              strokeWidth="14"
              strokeLinecap="round"
            />

            {/* Flat Zone (Left): Amber */}
            <path
              d="M 40 150 A 120 120 0 0 1 150 31"
              fill="none"
              stroke="#d97706"
              strokeWidth="5"
              strokeOpacity="0.45"
            />

            {/* Center Deadband (±3.5c): Emerald Target */}
            <path
              d="M 152 30 A 120 120 0 0 1 168 30"
              fill="none"
              stroke="#10b981"
              strokeWidth="11"
              strokeLinecap="round"
            />

            {/* Sharp Zone (Right): Rose */}
            <path
              d="M 170 31 A 120 120 0 0 1 280 150"
              fill="none"
              stroke="#e11d48"
              strokeWidth="5"
              strokeOpacity="0.45"
            />

            {/* Calibration Tick Marks */}
            {[-50, -35, -20, -10, 0, 10, 20, 35, 50].map((tick) => {
              const angleRad = tick * (Math.PI / 180) * 0.9 - Math.PI / 2;
              const innerR = 104;
              const outerR = tick === 0 ? 134 : 124;
              const x1 = 160 + innerR * Math.cos(angleRad);
              const y1 = 150 + innerR * Math.sin(angleRad);
              const x2 = 160 + outerR * Math.cos(angleRad);
              const y2 = 150 + outerR * Math.sin(angleRad);
              const isCenter = tick === 0;

              return (
                <line
                  key={tick}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={
                    isCenter
                      ? "#10b981"
                      : tick < 0
                      ? "#d97706"
                      : "#e11d48"
                  }
                  strokeWidth={isCenter ? 3.5 : 1.75}
                  strokeOpacity={isCenter ? 1.0 : 0.7}
                />
              );
            })}

            {/* Gauge Needle */}
            <g
              transform={`rotate(${needleRotation}, 160, 150)`}
              className="transition-transform duration-75 ease-out"
            >
              <line
                x1="160"
                y1="150"
                x2="160"
                y2="24"
                stroke={
                  isInTune
                    ? "#10b981"
                    : isFlat
                    ? "#d97706"
                    : isSharp
                    ? "#e11d48"
                    : "var(--ink-muted)"
                }
                strokeWidth={isInTune ? "4" : "3"}
                strokeLinecap="round"
              />
              <circle
                cx="160"
                cy="24"
                r={isInTune ? "5.5" : "4"}
                fill={
                  isInTune
                    ? "#10b981"
                    : isFlat
                    ? "#d97706"
                    : isSharp
                    ? "#e11d48"
                    : "var(--ink-muted)"
                }
              />
              <circle
                cx="160"
                cy="150"
                r="9"
                fill="var(--gauge-hub-fill)"
                stroke="var(--gauge-hub-stroke)"
                strokeWidth="2.5"
              />
            </g>

            {/* Scale Labels */}
            <text
              x="34"
              y="172"
              className="fill-amber-700 dark:fill-amber-400"
              fontSize="11"
              fontWeight="600"
              fontFamily="monospace"
              textAnchor="middle"
            >
              -50c
            </text>
            <text
              x="160"
              y="172"
              className="fill-emerald-700 dark:fill-emerald-400"
              fontSize="11"
              fontWeight="700"
              fontFamily="monospace"
              textAnchor="middle"
            >
              0c (In Tune)
            </text>
            <text
              x="286"
              y="172"
              className="fill-rose-700 dark:fill-rose-400"
              fontSize="11"
              fontWeight="600"
              fontFamily="monospace"
              textAnchor="middle"
            >
              +50c
            </text>
          </svg>
        </div>

        {/* Precision Numeric Cents Readout */}
        <div className="flex items-center justify-center gap-2 mt-1">
          <span
            className={`text-2xl font-bold font-mono tabular-nums tracking-tight ${
              isInTune
                ? "text-emerald-600 dark:text-emerald-400"
                : isFlat
                ? "text-amber-600 dark:text-amber-400"
                : isSharp
                ? "text-rose-600 dark:text-rose-400"
                : "text-ink-muted"
            }`}
          >
            {activeResult
              ? `${cents > 0 ? "+" : ""}${cents.toFixed(1)} cents`
              : "0.0 cents"}
          </span>
        </div>

        {/* Pitch Clarity Meter */}
        <div className="max-w-xs mx-auto mt-3">
          <div className="h-1.5 w-full bg-elevated rounded-full overflow-hidden flex">
            <div
              className={`h-full transition-[width] duration-100 ${
                isInTune
                  ? "bg-emerald-500"
                  : isFlat
                  ? "bg-amber-500"
                  : "bg-rose-500"
              }`}
              style={{
                width: activeResult
                  ? `${Math.max(10, activeResult.confidence * 100)}%`
                  : "0%",
              }}
            />
          </div>
          <div className="flex justify-between text-[11px] font-mono tabular-nums text-ink-muted mt-1">
            <span>Pitch Clarity</span>
            <span>
              {activeResult
                ? `${Math.round(activeResult.confidence * 100)}%`
                : "0%"}
            </span>
          </div>
        </div>
      </div>

      {/* 6 Interactive Guitar String Buttons (Manual String Lock & Reference Audio) */}
      <div className="studio-card rounded-xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
          <div>
            <h3 className="text-sm font-semibold tracking-tight text-ink-primary flex items-center gap-1.5">
              <Volume2
                className="w-4 h-4 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              <span>String Lock &amp; Reference Tones</span>
            </h3>
            <p className="text-xs text-ink-secondary mt-0.5">
              Tap a string to narrow DSP filter tracking and hear its reference pitch
            </p>
          </div>

          {!autoDetectString && (
            <button
              type="button"
              onClick={() => {
                setAutoDetectString(true);
                setLockedStringNumber(null);
                resetTrackingState();
              }}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-lg bg-elevated text-ink-primary hover:bg-inset border border-border-subtle text-xs font-mono cursor-pointer transition-colors duration-100 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset to Auto</span>
            </button>
          )}
        </div>

        {/* 6 String Buttons in 6..1 order (Low E on left to High E on right) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
          {activePreset.strings.map((str) => {
            const isTargeted = currentTargetString.string === str.string;
            const isLocked =
              !autoDetectString && lockedStringNumber === str.string;
            const isPlucking = activePluckingString === str.string;

            return (
              <button
                key={str.string}
                type="button"
                onClick={() => handleSelectString(str)}
                className={`relative flex flex-col items-center justify-center min-h-[96px] p-3 rounded-xl border transition-colors duration-100 cursor-pointer group active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
                  isTargeted
                    ? isInTune
                      ? "bg-emerald-500/12 border-emerald-600/40 dark:border-emerald-500/45"
                      : "bg-amber-500/12 border-amber-600/40 dark:border-amber-500/45"
                    : "bg-inset border-border-subtle hover:bg-elevated hover:border-border-strong"
                } ${isPlucking ? "scale-[0.97]" : ""}`}
              >
                {isTargeted && (
                  <span
                    className={`absolute top-2.5 right-2.5 w-2 h-2 rounded-full ${
                      isInTune ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                  />
                )}

                <span className="text-[11px] font-mono font-medium text-ink-secondary mb-0.5">
                  String {str.string}
                  {isLocked ? " · Lock" : ""}
                </span>

                <span
                  className={`text-2xl font-bold font-mono tabular-nums tracking-tight ${
                    isTargeted
                      ? isInTune
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-amber-700 dark:text-amber-300"
                      : "text-ink-primary"
                  }`}
                >
                  {str.note}
                </span>

                <span className="text-[11px] font-mono tabular-nums text-ink-muted mt-0.5">
                  {str.frequency_hz.toFixed(2)} Hz
                </span>

                <span className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-mono text-ink-muted group-hover:text-ink-primary transition-colors">
                  <Volume2 className="w-3 h-3" aria-hidden="true" />
                  <span>Pluck</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
