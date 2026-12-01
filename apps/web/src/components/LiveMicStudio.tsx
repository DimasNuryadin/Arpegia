"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { LiveMicManager } from "../lib/live-mic";
import { GuitarTuner } from "./GuitarTuner";
import { LiveChordDetector } from "./LiveChordDetector";
import { LiveMicSimulator } from "./LiveMicSimulator";
import { CANONICAL_TUNING_PRESETS } from "../lib/tuner-dsp";
import { api } from "../lib/api";
import type { TuningPreset, TuningPresetId } from "../types";
import { Mic, MicOff, Crosshair, Music2, AlertCircle, X } from "lucide-react";

interface LiveMicStudioProps {
  mockMode: boolean;
}

export function LiveMicStudio({ mockMode }: LiveMicStudioProps) {
  // Sub-Tab Switcher State: 'tuner' | 'chord'
  const [activeSubTab, setActiveSubTab] = useState<"tuner" | "chord">("tuner");

  // Web Audio Mic Manager Instance (adaptive fftSize: 8192 @ <=48kHz, 16384 @ >48kHz)
  const [micManager] = useState<LiveMicManager>(() => new LiveMicManager());

  // Microphone lifecycle state
  const [isMicActive, setIsMicActive] = useState<boolean>(false);
  const [micSampleRate, setMicSampleRate] = useState<number>(44100);
  const [micError, setMicError] = useState<string | null>(null);

  // Synchronized Tuning Presets & Active Preset across GuitarTuner, LiveMicSimulator & LiveChordDetector
  const [presets, setPresets] = useState<TuningPreset[]>(
    CANONICAL_TUNING_PRESETS
  );
  const [activePresetId, setActivePresetId] =
    useState<TuningPresetId>("standard");

  const activePreset = useMemo(() => {
    return (
      presets.find((p) => p.id === activePresetId) ||
      presets[0] ||
      CANONICAL_TUNING_PRESETS[0]
    );
  }, [presets, activePresetId]);

  useEffect(() => {
    let isMounted = true;
    api.getTuningPresets(440.0).then((data) => {
      if (isMounted && data && data.length > 0) {
        setPresets(data);
      }
    });
    return () => {
      isMounted = false;
    };
  }, []);

  const handleSelectPreset = useCallback((preset: TuningPreset) => {
    setActivePresetId(preset.id);
  }, []);

  // Simulated events for demo testing without mic
  const [simulatedPitch, setSimulatedPitch] = useState<{
    freq: number;
    label: string;
    seq: number;
  } | null>(null);
  const [simulatedChord, setSimulatedChord] = useState<{
    chord: string;
    seq: number;
  } | null>(null);

  // Cleanup mic on unmount
  useEffect(() => {
    return () => {
      micManager.stop();
    };
  }, [micManager]);

  const handleToggleMic = async () => {
    if (isMicActive) {
      micManager.stop();
      setIsMicActive(false);
      setMicError(null);
    } else {
      setMicError(null);
      const res = await micManager.start();
      if (res.success) {
        setMicSampleRate(micManager.getSampleRate());
        setIsMicActive(true);
      } else {
        setIsMicActive(false);
        setMicError(
          res.error ||
            "Microphone unavailable. Use the test signal bar below to verify tuning."
        );
      }
    }
  };

  const handleSimulatePitch = (freq: number, label: string) => {
    setSimulatedPitch((prev) => ({
      freq,
      label,
      seq: (prev?.seq ?? 0) + 1,
    }));
  };

  const handleSimulateChord = (chord: string) => {
    setSimulatedChord((prev) => ({
      chord,
      seq: (prev?.seq ?? 0) + 1,
    }));
  };

  return (
    <div className="w-full space-y-4">
      {/* Workspace Header: Sub-Tab Switcher & Microphone Status */}
      <div className="studio-card rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* 2-Tab Segmented Switcher */}
        <div
          role="tablist"
          aria-label="Live studio tools"
          className="grid grid-cols-2 sm:inline-flex p-1 rounded-lg bg-inset border border-border-subtle w-full sm:w-auto gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "tuner"}
            onClick={() => setActiveSubTab("tuner")}
            className={`flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 sm:px-4 py-1.5 rounded-md text-xs font-medium transition-colors duration-100 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 min-w-0 ${
              activeSubTab === "tuner"
                ? "bg-surface text-ink-primary border border-border-strong shadow-xs font-semibold"
                : "text-ink-secondary hover:text-ink-primary border border-transparent"
            }`}
          >
            <Crosshair
              className={`w-3.5 h-3.5 flex-shrink-0 ${
                activeSubTab === "tuner"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-ink-muted"
              }`}
              aria-hidden="true"
            />
            <span className="truncate">Chromatic Tuner</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "chord"}
            onClick={() => setActiveSubTab("chord")}
            className={`flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 sm:px-4 py-1.5 rounded-md text-xs font-medium transition-colors duration-100 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 min-w-0 ${
              activeSubTab === "chord"
                ? "bg-surface text-ink-primary border border-border-strong shadow-xs font-semibold"
                : "text-ink-secondary hover:text-ink-primary border border-transparent"
            }`}
          >
            <Music2
              className={`w-3.5 h-3.5 flex-shrink-0 ${
                activeSubTab === "chord"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-ink-muted"
              }`}
              aria-hidden="true"
            />
            <span className="truncate">Live Chord Detector</span>
          </button>
        </div>

        {/* Global Live Mic Controls & Indicator */}
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5 sm:gap-3 w-full sm:w-auto">
          <div className="flex items-center gap-2 text-xs font-mono text-ink-secondary">
            {isMicActive ? (
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
            ) : (
              <span className="inline-flex h-2 w-2 rounded-full bg-zinc-400 dark:bg-zinc-600" />
            )}
            <span className="tabular-nums">
              {isMicActive
                ? `Mic Active · ${(micSampleRate / 1000).toFixed(1)} kHz`
                : "Mic Standby"}
            </span>
          </div>

          <button
            type="button"
            onClick={handleToggleMic}
            className={`inline-flex items-center justify-center gap-2 min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors duration-100 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
              isMicActive
                ? "bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/30 hover:bg-rose-500/20"
                : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs"
            }`}
          >
            {isMicActive ? (
              <>
                <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Mute Mic</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Enable Mic</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Mic Permission / Hardware Alert Banner */}
      {micError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-600/25 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-200"
        >
          <div className="flex items-center gap-2">
            <AlertCircle
              className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0"
              aria-hidden="true"
            />
            <span>
              <strong className="font-semibold">Microphone Notice:</strong>{" "}
              {micError}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMicError(null)}
            aria-label="Dismiss microphone notice"
            className="p-1 rounded-md text-amber-700 dark:text-amber-300 hover:bg-amber-500/15 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Built-in Test Signal Simulator Bar */}
      <LiveMicSimulator
        mode={activeSubTab}
        activePreset={activePreset}
        onSimulatePitch={handleSimulatePitch}
        onSimulateChord={handleSimulateChord}
      />

      {/* Sub-Tab 1: Guitar Tuner */}
      {activeSubTab === "tuner" && (
        <section aria-label="Interactive Guitar Tuner Workspace">
          <GuitarTuner
            micManager={micManager}
            isMicActive={isMicActive}
            onToggleMic={handleToggleMic}
            simulatedPitch={simulatedPitch}
            presets={presets}
            activePreset={activePreset}
            onSelectPreset={handleSelectPreset}
          />
        </section>
      )}

      {/* Sub-Tab 2: Live Chord Detector */}
      {activeSubTab === "chord" && (
        <section aria-label="Real-Time Live Chord Detector Workspace">
          <LiveChordDetector
            micManager={micManager}
            isMicActive={isMicActive}
            onToggleMic={handleToggleMic}
            mockMode={mockMode}
            tuningPreset={activePreset.id}
            simulatedChord={simulatedChord}
          />
        </section>
      )}
    </div>
  );
}
