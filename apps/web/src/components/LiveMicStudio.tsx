"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { LiveMicManager } from "../lib/live-mic";
import { GuitarTuner } from "./GuitarTuner";
import { LiveChordDetector } from "./LiveChordDetector";
import { LiveMicSimulator } from "./LiveMicSimulator";
import { CANONICAL_TUNING_PRESETS } from "../lib/tuner-dsp";
import { api } from "../lib/api";
import type { TuningPreset, TuningPresetId } from "../types";
import { Mic, MicOff, Crosshair, Music2, AlertCircle } from "lucide-react";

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
            "Could not access microphone. Try the Demo Simulator below!"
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
    <div className="w-full space-y-5 animate-in fade-in duration-300">
      {/* Workspace Header: Sub-Tab Switcher & Microphone Status */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:p-4 rounded-xl bg-zinc-900/75 border border-white/[0.08] backdrop-blur-md">
        {/* 2-Tab Segmented Switcher */}
        <div className="grid grid-cols-2 sm:inline-flex p-1 rounded-lg bg-zinc-950/90 border border-white/[0.08] w-full sm:w-auto gap-1">
          <button
            type="button"
            onClick={() => setActiveSubTab("tuner")}
            className={`flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 rounded-md text-xs font-mono font-semibold transition-all duration-100 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 ${
              activeSubTab === "tuner"
                ? "bg-amber-400 text-zinc-950 shadow-sm"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <Crosshair className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="truncate">Tuner</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab("chord")}
            className={`flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 rounded-md text-xs font-mono font-semibold transition-all duration-100 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 ${
              activeSubTab === "chord"
                ? "bg-zinc-100 text-zinc-950 shadow-sm"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <Music2 className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="truncate">Chord Jam</span>
          </button>
        </div>

        {/* Global Live Mic Controls & Indicator */}
        <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto">
          <div className="flex items-center gap-2 text-xs font-mono text-zinc-400">
            {isMicActive ? (
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
            ) : (
              <span className="inline-flex h-2 w-2 rounded-full bg-zinc-600" />
            )}
            <span className="text-[11px] sm:text-xs tabular-nums">
              {isMicActive
                ? `Mic Active • ${(micSampleRate / 1000).toFixed(1)}kHz`
                : "Mic Paused"}
            </span>
          </div>

          <button
            type="button"
            onClick={handleToggleMic}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-mono font-semibold transition-all duration-100 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 ${
              isMicActive
                ? "bg-rose-500/15 text-rose-300 border border-rose-500/35 hover:bg-rose-500/20"
                : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400 shadow-sm"
            }`}
          >
            {isMicActive ? (
              <>
                <MicOff className="w-3.5 h-3.5" />
                <span>Mute</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5" />
                <span>Turn On Mic</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Mic Permission / Hardware Alert Banner if blocked */}
      {micError && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-mono text-amber-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-400 flex-shrink-0" />
            <span>
              <strong>Microphone Notice:</strong> {micError}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMicError(null)}
            className="text-amber-400/80 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Built-in Demo Simulator Bar */}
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
