"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import type {
  TuningPreset,
  TunerPitchResult,
  TuningStringTarget,
} from "../types";
import {
  detectPitchAutocorrelation,
  evaluatePitch,
  playReferenceTone,
} from "../lib/tuner-dsp";
import {
  DEFAULT_CATALOG_ITEM,
  REFERENCE_A4_OPTIONS,
  buildTuningPreset,
  evaluateChromaticPitch,
  formatOrdinalString,
  getPresetFrequencyBounds,
  type TunerCatalogItem,
} from "../lib/tuner-presets";
import { LiveMicManager } from "../lib/live-mic";
import { useLanguage } from "../context/LanguageContext";
import { TuningPicker } from "./TuningPicker";
import { TunerHeadstock } from "./TunerHeadstock";
import { TunerWaveform } from "./TunerWaveform";
import {
  Volume2,
  Mic,
  MicOff,
  CheckCircle2,
  Lock,
  ArrowLeft,
  ArrowRight,
  RotateCcw,
} from "lucide-react";

interface GuitarTunerProps {
  micManager: LiveMicManager;
  isMicActive: boolean;
  micSampleRate?: number;
  onToggleMic: () => void;
  simulatedPitch?: { freq: number; label: string; seq: number } | null;
  selectedCatalogItem?: TunerCatalogItem;
  onSelectCatalogItem?: (item: TunerCatalogItem) => void;
  semitoneOffset?: number;
  onChangeSemitoneOffset?: (offset: number) => void;
  referenceA4Hz?: number;
  onChangeReferenceA4Hz?: (hz: number) => void;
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

// Precision Dual-Ring Gauge geometry matching studio reference:
// -50..+50 cents mapped across a wide 224° sweep (-112° to +112°, 0° = straight UP)
const GAUGE_CX = 240;
const GAUGE_CY = 186;
const GAUGE_R_OUTER = 148;
const GAUGE_R_INNER = 96;
const GAUGE_LABEL_R = 171;
const GAUGE_MAX_DEG = 112;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number
): string {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = Math.abs(endDeg - startDeg) <= 180 ? "0" : "1";
  const sweep = endDeg >= startDeg ? "1" : "0";
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweep} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function describeAnnularSector(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number
): string {
  const outerStart = polarToCartesian(cx, cy, rOuter, startDeg);
  const outerEnd = polarToCartesian(cx, cy, rOuter, endDeg);
  const innerEnd = polarToCartesian(cx, cy, rInner, endDeg);
  const innerStart = polarToCartesian(cx, cy, rInner, startDeg);
  const largeArc = Math.abs(endDeg - startDeg) <= 180 ? "0" : "1";
  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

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
  micSampleRate = 44100,
  onToggleMic,
  simulatedPitch,
  selectedCatalogItem: controlledItem,
  onSelectCatalogItem,
  semitoneOffset: controlledOffset,
  onChangeSemitoneOffset,
  referenceA4Hz: controlledA4,
  onChangeReferenceA4Hz,
  activePreset: controlledActivePreset,
  onSelectPreset,
}: GuitarTunerProps) {
  // Uncontrolled fallbacks if rendered standalone
  const { t } = useLanguage();
  const [internalItem, setInternalItem] =
    useState<TunerCatalogItem>(DEFAULT_CATALOG_ITEM);
  const [internalOffset, setInternalOffset] = useState<number>(0);
  const [internalA4, setInternalA4] = useState<number>(440);

  const selectedItem = controlledItem ?? internalItem;
  const semitoneOffset = controlledOffset ?? internalOffset;
  const referenceA4Hz = controlledA4 ?? internalA4;

  const activePreset = useMemo(() => {
    if (controlledActivePreset) return controlledActivePreset;
    return buildTuningPreset(selectedItem, {
      semitoneOffset,
      referenceA4Hz,
    });
  }, [controlledActivePreset, selectedItem, semitoneOffset, referenceA4Hz]);

  const [autoDetectString, setAutoDetectString] = useState<boolean>(true);
  const [lockedStringNumber, setLockedStringNumber] = useState<number | null>(
    null
  );
  const [chromaticMode, setChromaticMode] = useState<boolean>(false);

  // Unified Pitch Evaluation Result
  const [pitchResult, setPitchResult] = useState<TunerPitchResult | null>(null);
  const [isSilent, setIsSilent] = useState<boolean>(true);
  const [activePluckingString, setActivePluckingString] = useState<
    number | null
  >(null);

  // Real-time DSP Stabilization Refs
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

  const resetTrackingState = useCallback(() => {
    medianWindowRef.current = [];
    smoothedFreqRef.current = null;
    lastFrameTimeMsRef.current = 0;
    octaveJumpRef.current = { dir: null, count: 0 };
    activeAutoStringRef.current = null;
    stringSwitchRef.current = { stringNumber: null, count: 0, freqs: [] };
    blankUntilMsRef.current = 0;
  }, []);

  // Reset tracker when tuning, transpose, A4, or chromatic mode changes
  useEffect(() => {
    resetTrackingState();
  }, [activePreset.name, chromaticMode, resetTrackingState]);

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
    hasSimulatedPitchRef.current = Boolean(
      simulatedPitch && simulatedPitch.freq > 0
    );
    if (!simulatedPitch || simulatedPitch.freq <= 0) return;

    const frameId = requestAnimationFrame(() => {
      const targetStr =
        !chromaticMode && !autoDetectString ? lockedStringNumber : null;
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
    chromaticMode,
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
      !chromaticMode && !autoDetectString && lockedStringNumber !== null
        ? activePreset.strings.find((s) => s.string === lockedStringNumber) ||
          null
        : null;

    const { minFreqHz, maxFreqHz } = getPresetFrequencyBounds(
      activePreset,
      chromaticMode
    );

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
            minFreqHz,
            maxFreqHz,
            targetFreqHz: lockedStringTarget?.frequency_hz,
            clarityThreshold: 0.8,
            rmsThreshold: hasActivePitch ? 0.004 : 0.008,
          }
        );

        // 1. Attack-Transient Blanking (45 ms)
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

        // 2. Validate pitch clarity & Auto-mode ±650 cents boundary (disabled in chromatic mode)
        let isValidFrame = frequency > 0 && confidence >= 0.8;
        let closestMatch: {
          target: TuningStringTarget;
          absCents: number;
        } | null = null;

        if (isValidFrame && autoDetectString && !chromaticMode) {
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

        if (autoDetectString && !chromaticMode && closestMatch) {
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
    chromaticMode,
    resetTrackingState,
  ]);

  const handleSelectItem = useCallback(
    (item: TunerCatalogItem) => {
      setInternalItem(item);
      setAutoDetectString(true);
      setLockedStringNumber(null);
      setChromaticMode(false);
      resetTrackingState();
      onSelectCatalogItem?.(item);
      const built = buildTuningPreset(item, {
        semitoneOffset,
        referenceA4Hz,
      });
      onSelectPreset?.(built);
    },
    [
      onSelectCatalogItem,
      onSelectPreset,
      semitoneOffset,
      referenceA4Hz,
      resetTrackingState,
    ]
  );

  const handleChangeOffset = useCallback(
    (offset: number) => {
      setInternalOffset(offset);
      resetTrackingState();
      onChangeSemitoneOffset?.(offset);
    },
    [onChangeSemitoneOffset, resetTrackingState]
  );

  const handleChangeA4 = useCallback(
    (hz: number) => {
      setInternalA4(hz);
      resetTrackingState();
      onChangeReferenceA4Hz?.(hz);
    },
    [onChangeReferenceA4Hz, resetTrackingState]
  );

  const handleSelectString = useCallback(
    (str: TuningStringTarget) => {
      setChromaticMode(false);
      setLockedStringNumber(str.string);
      setAutoDetectString(false);
      setActivePluckingString(str.string);
      resetTrackingState();

      playReferenceTone(str.frequency_hz, 2.2);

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

  // Unified readout (switches cleanly between Preset String mode and Chromatic mode)
  const activeResult = isSilent ? null : pitchResult;
  const chromaticEval = useMemo(() => {
    if (!chromaticMode || !activeResult) return null;
    return evaluateChromaticPitch(
      activeResult.detected_frequency_hz,
      referenceA4Hz,
      selectedItem.useSharps ?? true
    );
  }, [chromaticMode, activeResult, referenceA4Hz, selectedItem.useSharps]);

  const displayNote = chromaticMode
    ? chromaticEval?.note ?? "--"
    : activeResult
    ? activeResult.target_note
    : currentTargetString.note;

  const displayFreq = chromaticMode
    ? activeResult?.detected_frequency_hz ?? null
    : activeResult
    ? activeResult.detected_frequency_hz
    : currentTargetString.frequency_hz;

  const cents = chromaticMode
    ? chromaticEval?.cents ?? 0
    : activeResult
    ? activeResult.cents_deviation
    : 0;

  const status = chromaticMode
    ? chromaticEval?.status ?? null
    : activeResult?.tuning_status ?? null;

  const isInTune = status === "in_tune";
  const isFlat = status === "flat";
  const isSharp = status === "sharp";
  const isLocked = !chromaticMode && !autoDetectString;

  // Gauge geometry: wide 224° dual-ring sweep (-50..+50 cents)
  const needleRotation = Math.max(
    -GAUGE_MAX_DEG,
    Math.min(GAUGE_MAX_DEG, (cents / 50) * GAUGE_MAX_DEG)
  );
  const accentColor = isInTune
    ? "#10b981"
    : isFlat
    ? "#f59e0b"
    : isSharp
    ? "#f43f5e"
    : "#10b981";
  const accentLightColor = isInTune
    ? "#34d399"
    : isFlat
    ? "#fbbf24"
    : isSharp
    ? "#fb7185"
    : "#34d399";

  // Glowing sector spanning between inner dome ring and outer tick ring
  const sectorStartDeg =
    activeResult === null
      ? -12
      : isInTune
      ? -Math.min(GAUGE_MAX_DEG, (17 / 50) * GAUGE_MAX_DEG)
      : Math.min(0, needleRotation);
  const sectorEndDeg =
    activeResult === null
      ? 12
      : isInTune
      ? Math.min(GAUGE_MAX_DEG, (17 / 50) * GAUGE_MAX_DEG)
      : Math.max(0, needleRotation);

  const hasWideSector = Math.abs(sectorEndDeg - sectorStartDeg) > 0.5;
  const activeSectorPath = hasWideSector
    ? describeAnnularSector(
        GAUGE_CX,
        GAUGE_CY,
        GAUGE_R_INNER,
        GAUGE_R_OUTER - 2,
        sectorStartDeg,
        sectorEndDeg
      )
    : "";
  const activeInnerArcPath = hasWideSector
    ? describeArc(
        GAUGE_CX,
        GAUGE_CY,
        GAUGE_R_INNER + 1,
        sectorStartDeg,
        sectorEndDeg
      )
    : "";

  const fineSliderPercent = Math.max(
    2,
    Math.min(98, ((cents + 50) / 100) * 100)
  );

  return (
    <div className="w-full space-y-4">
      {/* Top Studio Control Bar */}
      <div className="studio-card rounded-xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <TuningPicker
            selectedItem={selectedItem}
            semitoneOffset={semitoneOffset}
            onSelectItem={handleSelectItem}
            onChangeSemitoneOffset={handleChangeOffset}
          />
          {selectedItem.popularSongs && (
            <span className="hidden xl:inline-block text-[11px] text-ink-muted truncate max-w-[260px]">
              {selectedItem.popularSongs}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between md:justify-end gap-2 flex-shrink-0">
          {/* Reference A4 Pitch Selector */}
          <label className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg bg-inset border border-border-subtle text-xs font-mono text-ink-secondary">
            <span className="text-ink-muted">A4 =</span>
            <select
              value={referenceA4Hz}
              onChange={(e) => handleChangeA4(Number(e.target.value))}
              aria-label="Reference A4 concert pitch"
              className="bg-transparent text-ink-primary font-semibold focus:outline-none cursor-pointer tabular-nums"
            >
              {REFERENCE_A4_OPTIONS.map((hz) => (
                <option key={hz} value={hz} className="bg-surface text-ink-primary">
                  {hz} Hz
                </option>
              ))}
            </select>
          </label>

          {/* Auto / Manual Segmented Toggle */}
          <div className="inline-flex items-center gap-2 h-9 px-2.5 rounded-lg bg-inset border border-border-subtle">
            <span
              className={`text-xs font-mono transition-colors ${
                autoDetectString ? "text-ink-primary font-semibold" : "text-ink-muted"
              }`}
            >
              {t.tuner.auto}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={!autoDetectString}
              aria-label="Toggle Auto or Manual string lock"
              onClick={() => {
                setChromaticMode(false);
                const next = !autoDetectString;
                setAutoDetectString(next);
                if (next) {
                  setLockedStringNumber(null);
                } else {
                  setLockedStringNumber(
                    (prev) => prev ?? pitchResult?.closest_string ?? 6
                  );
                }
                resetTrackingState();
              }}
              className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/80 ${
                !autoDetectString
                  ? "bg-amber-500"
                  : "bg-zinc-400 dark:bg-zinc-700"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform duration-150 ease-out ${
                  !autoDetectString ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </button>
            <span
              className={`text-xs font-mono transition-colors ${
                !autoDetectString ? "text-ink-primary font-semibold" : "text-ink-muted"
              }`}
            >
              {t.tuner.manual}
            </span>
          </div>

          {/* Primary Mic Button */}
          <button
            type="button"
            onClick={onToggleMic}
            className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-lg text-xs font-mono font-semibold transition-colors duration-100 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/80 ${
              isMicActive
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-600/35 dark:border-emerald-500/40 hover:bg-emerald-500/20"
                : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs"
            }`}
          >
            {isMicActive ? (
              <>
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.tuner.micActive}</span>
              </>
            ) : (
              <>
                <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.tuner.enableMic}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main 2-Column Tuner Stage: Gauge + String Deck | 3x3 Headstock */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-4 items-stretch">
        {/* Left/Center Main Tuner Card */}
        <div className="studio-card rounded-2xl p-4 sm:p-6 relative overflow-hidden flex flex-col justify-between">
          {/* Subtle top mode hairline */}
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

          {/* Compact Header Meta Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-ink-muted mb-1">
            <span>
              {chromaticMode
                ? t.tuner.chromaticModeTitle
                : `${selectedItem.shortName}${
                    semitoneOffset !== 0
                      ? ` (${semitoneOffset > 0 ? `+${semitoneOffset}` : semitoneOffset} st)`
                      : ""
                  }`}
            </span>
            {isLocked && (
              <button
                type="button"
                onClick={() => {
                  setAutoDetectString(true);
                  setLockedStringNumber(null);
                  resetTrackingState();
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-elevated hover:bg-inset border border-border-subtle text-ink-primary cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>{t.tuner.resetAuto}</span>
              </button>
            )}
          </div>

          {/* Wide 224° Concentric Dual-Ring Precision Gauge */}
          <div className="relative w-full max-w-[490px] mx-auto">
            <svg
              viewBox="0 0 480 296"
              className="w-full h-auto overflow-visible select-none"
              role="img"
              aria-label={`Tuner gauge at ${cents.toFixed(1)} cents`}
            >
              <defs>
                {/* Glow filter for emerald/amber/rose sector edge & needle */}
                <filter
                  id="tunerArcGlow"
                  x="-30%"
                  y="-30%"
                  width="160%"
                  height="160%"
                >
                  <feGaussianBlur stdDeviation="3.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>

                {/* Radial glow for annular sector (bright at inner ring, fading out to ticks) */}
                <radialGradient
                  id="tunerSectorGrad"
                  gradientUnits="userSpaceOnUse"
                  cx={GAUGE_CX}
                  cy={GAUGE_CY}
                  r={GAUGE_R_OUTER}
                >
                  <stop
                    offset={`${Math.round((GAUGE_R_INNER / GAUGE_R_OUTER) * 100)}%`}
                    stopColor={accentColor}
                    stopOpacity={activeResult ? 0.36 : 0.08}
                  />
                  <stop
                    offset="88%"
                    stopColor={accentColor}
                    stopOpacity={activeResult ? 0.16 : 0.03}
                  />
                  <stop
                    offset="100%"
                    stopColor={accentColor}
                    stopOpacity={activeResult ? 0.05 : 0}
                  />
                </radialGradient>

                {/* Subtle glass-dome inner circle shading fading into bottom */}
                <linearGradient id="innerDomeFill" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={accentColor}
                    stopOpacity={activeResult ? 0.09 : 0.03}
                  />
                  <stop offset="48%" stopColor="var(--bg-elevated)" stopOpacity="0.48" />
                  <stop offset="100%" stopColor="var(--bg-surface)" stopOpacity="0" />
                </linearGradient>

                <linearGradient id="innerDomeStroke" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--ink-secondary)" stopOpacity="0.38" />
                  <stop offset="72%" stopColor="var(--ink-muted)" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="var(--ink-muted)" stopOpacity="0" />
                </linearGradient>

                <linearGradient id="outerRimStroke" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--ink-secondary)" stopOpacity="0.48" />
                  <stop offset="75%" stopColor="var(--ink-muted)" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="var(--ink-muted)" stopOpacity="0.18" />
                </linearGradient>
              </defs>

              {/* Soft outer ambient halo behind active arc */}
              {activeResult && hasWideSector && (
                <path
                  d={activeSectorPath}
                  fill="url(#tunerSectorGrad)"
                />
              )}
              {!activeResult && hasWideSector && (
                <path
                  d={activeSectorPath}
                  fill="url(#tunerSectorGrad)"
                />
              )}

              {/* Subtle radial guide ring between inner dome and outer rim */}
              <path
                d={describeArc(
                  GAUGE_CX,
                  GAUGE_CY,
                  GAUGE_R_OUTER,
                  -GAUGE_MAX_DEG,
                  GAUGE_MAX_DEG
                )}
                fill="none"
                stroke="url(#outerRimStroke)"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              {/* Thin inner bezel line under outer tick rim */}
              <path
                d={describeArc(
                  GAUGE_CX,
                  GAUGE_CY,
                  GAUGE_R_OUTER - 5,
                  -GAUGE_MAX_DEG,
                  GAUGE_MAX_DEG
                )}
                fill="none"
                stroke="var(--border-strong)"
                strokeOpacity="0.45"
                strokeWidth="1"
              />

              {/* 101 Precision Tick Marks (-50..+50, every 1 cent) */}
              {Array.from({ length: 101 }, (_, i) => -50 + i).map((tick) => {
                const isMajor = tick % 10 === 0;
                const isMid = tick % 5 === 0 && !isMajor;
                const angle = (tick / 50) * GAUGE_MAX_DEG;
                const innerR = isMajor
                  ? GAUGE_R_OUTER - 26
                  : isMid
                  ? GAUGE_R_OUTER - 16
                  : GAUGE_R_OUTER - 11;
                const outerR = GAUGE_R_OUTER - 2;
                const p1 = polarToCartesian(GAUGE_CX, GAUGE_CY, innerR, angle);
                const p2 = polarToCartesian(GAUGE_CX, GAUGE_CY, outerR, angle);
                const isZero = tick === 0;
                return (
                  <line
                    key={tick}
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={isZero ? accentLightColor : "var(--ink-secondary)"}
                    strokeOpacity={isZero ? 0.95 : isMajor ? 0.72 : isMid ? 0.45 : 0.25}
                    strokeWidth={isZero ? 2.2 : isMajor ? 1.8 : isMid ? 1.2 : 0.9}
                  />
                );
              })}

              {/* All 11 Major Numeric Labels (-50, -40, -30, -20, -10, 0, +10, +20, +30, +40, +50) */}
              {[-50, -40, -30, -20, -10, 0, 10, 20, 30, 40, 50].map((tick) => {
                const angle = (tick / 50) * GAUGE_MAX_DEG;
                const pos = polarToCartesian(
                  GAUGE_CX,
                  GAUGE_CY,
                  GAUGE_LABEL_R,
                  angle
                );
                const text = tick > 0 ? `+${tick}` : `${tick}`;
                return (
                  <text
                    key={`lbl-${tick}`}
                    x={pos.x}
                    y={pos.y + 4}
                    textAnchor="middle"
                    fontSize="12"
                    fontFamily="monospace"
                    fontWeight={tick === 0 ? "600" : "500"}
                    fill={
                      tick === 0 ? "var(--ink-primary)" : "var(--ink-secondary)"
                    }
                    fillOpacity={tick === 0 ? 0.95 : 0.8}
                  >
                    {text}
                  </text>
                );
              })}

              {/* Inner Circular Glass Dome Ring */}
              <circle
                cx={GAUGE_CX}
                cy={GAUGE_CY}
                r={GAUGE_R_INNER}
                fill="url(#innerDomeFill)"
                stroke="url(#innerDomeStroke)"
                strokeWidth="1.5"
              />

              {/* Glowing Active Arc along top edge of Inner Dome */}
              {hasWideSector && (
                <path
                  d={activeInnerArcPath}
                  fill="none"
                  stroke={accentLightColor}
                  strokeOpacity={activeResult ? 0.98 : 0.42}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  filter={activeResult ? "url(#tunerArcGlow)" : undefined}
                />
              )}

              {/* Razor-Sharp Tapered Needle strictly spanning inner ring -> outer rim */}
              <g
                transform={`rotate(${needleRotation}, ${GAUGE_CX}, ${GAUGE_CY})`}
                className="transition-transform duration-75 ease-out"
              >
                <polygon
                  points={`${GAUGE_CX - 4.2},${GAUGE_CY - (GAUGE_R_INNER - 2)} ${GAUGE_CX - 0.6},${GAUGE_CY - (GAUGE_R_OUTER - 2)} ${GAUGE_CX + 0.6},${GAUGE_CY - (GAUGE_R_OUTER - 2)} ${GAUGE_CX + 4.2},${GAUGE_CY - (GAUGE_R_INNER - 2)}`}
                  fill={activeResult ? accentLightColor : "var(--ink-muted)"}
                  fillOpacity={activeResult ? 1 : 0.55}
                  filter={activeResult ? "url(#tunerArcGlow)" : undefined}
                />
              </g>
            </svg>

            {/* Centered Note, Frequency & Solid Status Pill inside the inner dome */}
            <div className="pointer-events-none absolute inset-x-0 top-[35%] bottom-[6%] flex flex-col items-center justify-center text-center">
              <div className="text-6xl sm:text-[68px] font-bold font-mono tracking-tight tabular-nums leading-none text-ink-primary">
                {displayNote}
              </div>

              <div className="text-base sm:text-lg font-mono tabular-nums text-ink-secondary mt-1.5">
                {displayFreq !== null ? `${displayFreq.toFixed(1)} Hz` : "— Hz"}
              </div>

              <div className="mt-3 min-h-[32px] flex items-center justify-center">
                {isInTune ? (
                  <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-emerald-500 text-white text-xs sm:text-sm font-mono font-bold tracking-wider shadow-[0_0_20px_rgba(16,185,129,0.45)]">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>{t.tuner.inTune}</span>
                    {isLocked && (
                      <Lock className="w-3.5 h-3.5 opacity-95" aria-hidden="true" />
                    )}
                  </div>
                ) : isFlat ? (
                  <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-500 text-zinc-950 text-xs sm:text-sm font-mono font-bold tracking-wide shadow-[0_0_18px_rgba(245,158,11,0.38)]">
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    <span>{t.tuner.flatTighten}</span>
                  </div>
                ) : isSharp ? (
                  <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-500 text-white text-xs sm:text-sm font-mono font-bold tracking-wide shadow-[0_0_18px_rgba(244,63,94,0.38)]">
                    <span>{t.tuner.sharpLoosen}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </div>
                ) : (
                  <span className="text-[11px] sm:text-xs font-mono text-ink-muted px-4 max-w-[200px] leading-snug">
                    {isMicActive
                      ? t.tuner.pluckPrompt
                      : t.tuner.idlePrompt}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Horizontal Fine Cents Bar with Vertical Tick Marker */}
          <div className="w-full max-w-[260px] mx-auto -mt-1 mb-5">
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-mono text-ink-muted leading-none">−</span>
              <div className="relative flex-1 h-1.5 rounded-full bg-elevated">
                <div
                  className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[3.5px] h-4 rounded-full transition-[left] duration-75 ${
                    isInTune
                      ? "bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.7)]"
                      : isFlat
                      ? "bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.7)]"
                      : isSharp
                      ? "bg-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.7)]"
                      : "bg-ink-muted/70"
                  }`}
                  style={{ left: `${activeResult ? fineSliderPercent : 50}%` }}
                />
              </div>
              <span className="text-sm font-mono text-ink-muted leading-none">+</span>
            </div>
            <div className="text-center text-xs font-mono tabular-nums text-ink-secondary mt-2">
              {activeResult
                ? `${cents === 0 ? "0" : `${cents > 0 ? "+" : ""}${cents.toFixed(1)}`} ${t.tuner.centsLabel} (${
                    isInTune ? t.tuner.inTuneWord : isFlat ? t.tuner.flat : t.tuner.sharp
                  })`
                : `0 ${t.tuner.centsLabel} (${t.tuner.ready})`}
            </div>
          </div>

          {/* 6 Interactive Guitar String Buttons (Frequency cleanly below each card) */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
            {activePreset.strings.map((str) => {
              const isTargeted =
                !chromaticMode && currentTargetString.string === str.string;
              const isStrLocked =
                !chromaticMode &&
                !autoDetectString &&
                lockedStringNumber === str.string;
              const isPlucking = activePluckingString === str.string;
              const pitchLetter = str.note.replace(/\d+$/, "");
              const displayLetter =
                str.string === 1 ? pitchLetter.toLowerCase() : pitchLetter;
              const subLabel =
                str.string === 6
                  ? `Low ${pitchLetter} / 6th`
                  : str.string === 1
                  ? `High ${pitchLetter} / 1st`
                  : formatOrdinalString(str.string);

              return (
                <div key={str.string} className="flex flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSelectString(str)}
                    className={`relative w-full flex flex-col items-center justify-center rounded-xl border py-3 px-1.5 transition-all duration-100 cursor-pointer group active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
                      isTargeted
                        ? isFlat
                          ? "bg-amber-500/15 border-amber-400/70 shadow-[0_0_16px_rgba(245,158,11,0.22)]"
                          : isSharp
                          ? "bg-rose-500/15 border-rose-400/70 shadow-[0_0_16px_rgba(244,63,94,0.22)]"
                          : "bg-emerald-500/16 border-emerald-400/75 shadow-[0_0_16px_rgba(16,185,129,0.26)]"
                        : "bg-inset/80 border-border-subtle hover:bg-elevated hover:border-border-strong"
                    } ${isPlucking ? "scale-[0.96]" : ""}`}
                  >
                    {isTargeted && (
                      <span
                        className={`absolute top-2 right-2 w-2 h-2 rounded-full ${
                          isFlat
                            ? "bg-amber-400 shadow-[0_0_6px_rgba(245,158,11,0.9)]"
                            : isSharp
                            ? "bg-rose-400 shadow-[0_0_6px_rgba(244,63,94,0.9)]"
                            : "bg-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.9)]"
                        }`}
                      />
                    )}
                    <span className="text-xl font-bold font-mono leading-tight text-ink-primary">
                      {displayLetter}
                    </span>
                    <span
                      className={`text-[10px] font-mono mt-0.5 whitespace-nowrap ${
                        isTargeted ? "text-ink-primary/85" : "text-ink-muted"
                      }`}
                    >
                      {subLabel}
                      {isStrLocked ? " · 🔒" : ""}
                    </span>
                    <Volume2
                      className="w-3 h-3 text-ink-muted absolute bottom-1.5 right-1.5 opacity-0 group-hover:opacity-75 transition-opacity hidden sm:block"
                      aria-hidden="true"
                    />
                  </button>

                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      isTargeted
                        ? isFlat
                          ? "text-amber-600 dark:text-amber-400 font-semibold"
                          : isSharp
                          ? "text-rose-600 dark:text-rose-400 font-semibold"
                          : "text-emerald-600 dark:text-emerald-400 font-semibold"
                        : "text-ink-muted"
                    }`}
                  >
                    {str.frequency_hz.toFixed(1)} Hz
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Panel: Interactive 3x3 Guitar Headstock */}
        <TunerHeadstock
          preset={activePreset}
          targetString={currentTargetString}
          isLocked={isLocked}
          tuningStatus={status}
          cents={cents}
          isSilent={isSilent}
          onSelectString={handleSelectString}
        />
      </div>

      {/* Bottom Live Waveform Oscilloscope & Chromatic Toggle */}
      <TunerWaveform
        micManager={micManager}
        isMicActive={isMicActive}
        chromaticMode={chromaticMode}
        onToggleChromatic={() => {
          setChromaticMode((v) => !v);
          resetTrackingState();
        }}
        sampleRate={micSampleRate}
        tuningStatus={status}
        isSilent={isSilent}
      />
    </div>
  );
}
