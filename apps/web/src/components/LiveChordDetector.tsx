"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  LiveChordDetectionResult,
  TuningPresetId,
} from "../types";
import {
  extractChromaFromFft,
  calculateRms,
  PITCH_CLASSES,
  STANDARD_CHORD_VOICINGS,
} from "../lib/chord-dsp";
import { LiveMicManager } from "../lib/live-mic";
import { LiveChordClient, LiveChordTransport } from "../lib/live-chord-client";
import { ChordVoicingDiagram } from "./ChordVoicingDiagram";
import { guitarSynth } from "../lib/synth";
import {
  Music,
  Radio,
  Mic,
  MicOff,
  Trash2,
  Volume2,
  Layers,
  ArrowRight,
  Activity,
} from "lucide-react";

interface LiveChordDetectorProps {
  micManager: LiveMicManager;
  isMicActive: boolean;
  onToggleMic: () => void;
  mockMode: boolean;
  tuningPreset?: TuningPresetId;
  simulatedChord?: { chord: string; seq: number } | null;
}

interface ProgressionItem {
  id: string;
  chord: string;
  quality: string;
  time: string;
}

export function LiveChordDetector({
  micManager,
  isMicActive,
  onToggleMic,
  mockMode,
  tuningPreset = "standard",
  simulatedChord,
}: LiveChordDetectorProps) {
  const [activeResult, setActiveResult] =
    useState<LiveChordDetectionResult | null>(null);
  const [transport, setTransport] = useState<LiveChordTransport>(
    mockMode ? "client-mock" : "websocket"
  );
  const [isRoomSilent, setIsRoomSilent] = useState<boolean>(true);
  const [liveChroma, setLiveChroma] = useState<number[]>(new Array(12).fill(0));
  const [rollingProgression, setRollingProgression] = useState<
    ProgressionItem[]
  >([
    { id: "init-1", chord: "G", quality: "Major Triad", time: "Ready" },
    { id: "init-2", chord: "Em7", quality: "Minor 7th", time: "Ready" },
    { id: "init-3", chord: "Cmaj7", quality: "Major 7th", time: "Ready" },
  ]);
  const [selectedChordForDiagram, setSelectedChordForDiagram] =
    useState<string>("G");

  const clientRef = useRef<LiveChordClient | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastChordRef = useRef<string>("Cmaj7");

  useEffect(() => {
    const client = new LiveChordClient({
      mockMode,
      tuningPreset,
      onResult: (result, currentTransport) => {
        setTransport(currentTransport);

        if (!result || result.chord === "N") {
          setIsRoomSilent(true);
          return;
        }

        setIsRoomSilent(false);
        setActiveResult(result);
        setSelectedChordForDiagram(result.chord);

        if (
          result.chord &&
          result.chord !== lastChordRef.current &&
          result.confidence >= 0.55
        ) {
          lastChordRef.current = result.chord;
          const newItem: ProgressionItem = {
            id: `${result.chord}-${Date.now()}`,
            chord: result.chord,
            quality: result.quality || "Chord",
            time: new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            }),
          };

          setRollingProgression((prev) => {
            const next = [...prev, newItem];
            return next.length > 8 ? next.slice(next.length - 8) : next;
          });
        }
      },
      onTransportChange: (newTransport) => {
        setTransport(newTransport);
      },
    });

    clientRef.current = client;
    client.start();

    return () => {
      client.stop();
      clientRef.current = null;
    };
  }, [mockMode, tuningPreset]);

  useEffect(() => {
    if (!simulatedChord || !simulatedChord.chord) return;

    const chord = simulatedChord.chord;
    const voicing = STANDARD_CHORD_VOICINGS[chord] || null;
    const synthResult: LiveChordDetectionResult = {
      chord,
      root: chord.replace(/[^A-G#b]/g, ""),
      quality: chord.includes("maj7")
        ? "Major 7th"
        : chord.includes("m7")
        ? "Minor 7th"
        : chord.includes("m")
        ? "Minor Triad"
        : chord.includes("7")
        ? "Dominant 7th"
        : "Major Triad",
      confidence: 0.96,
      voicing,
      notes_detected: [chord.charAt(0), "E", "G", "B"],
      timestamp_ms: Date.now(),
    };

    const frameId = requestAnimationFrame(() => {
      setActiveResult(synthResult);
      setIsRoomSilent(false);
      setSelectedChordForDiagram(chord);

      const mockChroma = new Array(12).fill(0.05);
      const rootIdx = PITCH_CLASSES.indexOf(synthResult.root);
      if (rootIdx >= 0) {
        mockChroma[rootIdx] = 0.95;
        mockChroma[(rootIdx + 4) % 12] = 0.82;
        mockChroma[(rootIdx + 7) % 12] = 0.88;
      }
      setLiveChroma(mockChroma);

      if (chord !== lastChordRef.current) {
        lastChordRef.current = chord;
        const newItem: ProgressionItem = {
          id: `${chord}-${Date.now()}`,
          chord,
          quality: synthResult.quality,
          time: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }),
        };
        setRollingProgression((prev) => {
          const next = [...prev, newItem];
          return next.length > 8 ? next.slice(next.length - 8) : next;
        });
      }
    });

    return () => cancelAnimationFrame(frameId);
  }, [simulatedChord]);

  useEffect(() => {
    if (!isMicActive) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    const frameIntervalMs = 190;
    intervalRef.current = setInterval(() => {
      const freqDb = micManager.getFrequencyDbData();
      const timeData = micManager.getTimeDomainData();
      const sampleRate = micManager.getSampleRate();
      const fftSize = micManager.getFftSize();

      if (freqDb && timeData && sampleRate > 0) {
        const rms = calculateRms(timeData);
        const chroma = extractChromaFromFft(freqDb, sampleRate, fftSize);
        setLiveChroma(chroma);

        setIsRoomSilent(rms < 0.015);

        if (clientRef.current) {
          clientRef.current.processFrame(chroma, rms, null, sampleRate);
        }
      }
    }, frameIntervalMs);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [isMicActive, micManager]);

  const handleClearHistory = useCallback(() => {
    setRollingProgression([]);
  }, []);

  const handleStrumCurrentChord = useCallback(() => {
    const chord = activeResult?.chord || selectedChordForDiagram || "G";
    guitarSynth.playChord(chord, 2.0);
  }, [activeResult, selectedChordForDiagram]);

  const displayChord = isRoomSilent
    ? selectedChordForDiagram || "G"
    : activeResult?.chord || selectedChordForDiagram || "G";
  const displayQuality = isRoomSilent
    ? "Standby"
    : activeResult?.quality || "Harmonic Chord";
  const displayConfidence = isRoomSilent
    ? 0
    : Math.round((activeResult?.confidence || 0) * 100);
  const displayNotes = isRoomSilent
    ? ["G", "B", "D"]
    : activeResult?.notes_detected || [];

  return (
    <div className="w-full space-y-4">
      {/* Top Header Bar: Status & Transport Mode */}
      <div className="studio-card rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-lg bg-elevated border border-border-subtle text-emerald-600 dark:text-emerald-400 flex-shrink-0">
            <Music className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-tight text-ink-primary">
              Live Chord Recognition
            </h2>
            <p className="text-xs text-ink-secondary truncate">
              12-bin pitch class profile with real-time voicing diagram
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2.5 w-full sm:w-auto flex-shrink-0">
          <div className="flex items-center gap-1.5 px-2.5 h-9 rounded-lg bg-inset border border-border-subtle text-xs font-mono text-ink-secondary">
            <Radio
              className={`w-3.5 h-3.5 ${
                transport === "websocket"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : transport === "http"
                  ? "text-sky-600 dark:text-sky-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
              aria-hidden="true"
            />
            <span>
              {transport === "websocket"
                ? "WebSocket"
                : transport === "http"
                ? "HTTP Polling"
                : "Local DSP"}
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleMic}
            className={`inline-flex items-center gap-2 min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer active:scale-[0.98] ${
              isMicActive
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-600/30 dark:border-emerald-500/35 hover:bg-emerald-500/20"
                : "bg-ink-primary text-canvas hover:opacity-90"
            }`}
          >
            {isMicActive ? (
              <>
                <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Listening…</span>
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

      {/* Main Two-Column Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Column: Active Chord & 12-bin Chromagram */}
        <div className="lg:col-span-7 min-w-0 studio-card rounded-xl p-4 sm:p-5 flex flex-col justify-between space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full ${
                  isRoomSilent ? "bg-amber-500" : "bg-emerald-500"
                }`}
              />
              <span className="text-xs font-mono text-ink-secondary">
                {isRoomSilent
                  ? isMicActive
                    ? "Listening · Strum a chord"
                    : "Standby · Strum or use test generator"
                  : "Chord Detected"}
              </span>
            </div>

            <button
              type="button"
              onClick={handleStrumCurrentChord}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 text-xs font-medium rounded-lg bg-elevated hover:bg-inset text-ink-primary border border-border-subtle transition-colors cursor-pointer active:scale-[0.98]"
            >
              <Volume2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Audition</span>
            </button>
          </div>

          {/* Hero Detected Chord Display */}
          <div className="py-1">
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="text-5xl sm:text-6xl font-bold font-mono tracking-tight text-ink-primary tabular-nums">
                {displayChord}
              </span>
              <span className="px-2.5 py-1 rounded-lg text-xs font-mono font-medium bg-elevated text-ink-secondary border border-border-subtle">
                {displayQuality}
              </span>
            </div>

            {/* Confidence Bar */}
            <div className="mt-4 max-w-sm">
              <div className="flex items-center justify-between text-xs font-mono tabular-nums text-ink-secondary mb-1.5">
                <span>Confidence</span>
                <span className="text-ink-primary font-semibold">
                  {displayConfidence}%
                </span>
              </div>
              <div className="h-1.5 w-full bg-elevated rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-[width] duration-150"
                  style={{ width: `${displayConfidence}%` }}
                />
              </div>
            </div>
          </div>

          {/* Detected Pitch Classes Pills */}
          <div>
            <span className="text-xs font-medium text-ink-secondary block mb-2">
              Detected Pitch Classes
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {displayNotes.length > 0 ? (
                displayNotes.map((note) => (
                  <span
                    key={note}
                    className="px-2.5 py-1 rounded-lg text-xs font-mono font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-600/25 dark:border-emerald-500/30"
                  >
                    {note}
                  </span>
                ))
              ) : (
                <span className="text-xs font-mono text-ink-muted">
                  Waiting for guitar strum…
                </span>
              )}
            </div>
          </div>

          {/* 12-bin Chromagram Energy Vector Visualizer */}
          <div className="pt-4 border-t border-border-subtle">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-ink-secondary flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Chroma Energy</span>
              </span>
              <span className="text-[11px] font-mono text-ink-muted">
                C–B Pitch Classes
              </span>
            </div>

            <div className="grid grid-cols-12 gap-1 sm:gap-1.5 h-20 items-end bg-inset p-2 sm:p-2.5 rounded-xl border border-border-subtle">
              {PITCH_CLASSES.map((pitch, idx) => {
                const energy = liveChroma[idx] || 0;
                const isDetected = displayNotes.includes(pitch);
                const heightPercent = Math.max(8, Math.round(energy * 100));

                return (
                  <div
                    key={pitch}
                    className="flex flex-col items-center justify-end h-full min-w-0"
                  >
                    <div
                      className={`w-full rounded-t transition-[height] duration-150 ${
                        isDetected
                          ? "bg-emerald-500"
                          : energy > 0.3
                          ? "bg-amber-500/80"
                          : "bg-zinc-300 dark:bg-zinc-700"
                      }`}
                      style={{ height: `${heightPercent}%` }}
                    />
                    <span
                      className={`text-[9px] sm:text-[10px] font-mono mt-1 leading-none ${
                        isDetected
                          ? "text-emerald-700 dark:text-emerald-300 font-bold"
                          : "text-ink-muted"
                      }`}
                    >
                      {pitch}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Interactive SVG Chord Voicing Diagram */}
        <div className="lg:col-span-5 flex flex-col justify-center">
          <ChordVoicingDiagram
            selectedChordName={displayChord}
            activeChordName={displayChord}
            chordDiagrams={
              activeResult?.voicing
                ? [activeResult.voicing]
                : Object.values(STANDARD_CHORD_VOICINGS)
            }
            onSelectChord={(chord) => setSelectedChordForDiagram(chord)}
          />
        </div>
      </div>

      {/* Rolling Chord Progression Strip */}
      <div className="studio-card rounded-xl p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-ink-muted" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-ink-primary">
              Recent Progression
            </h3>
          </div>

          {rollingProgression.length > 0 && (
            <button
              type="button"
              onClick={handleClearHistory}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-ink-muted hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar touch-pan-x">
          {rollingProgression.length === 0 ? (
            <p className="text-xs text-ink-muted py-2">
              No chords recorded yet. Strum a chord or trigger one from the test generator above.
            </p>
          ) : (
            rollingProgression.map((item, idx) => (
              <React.Fragment key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedChordForDiagram(item.chord);
                    guitarSynth.playChord(item.chord, 1.8);
                  }}
                  className={`flex flex-col items-center justify-center min-w-[74px] min-h-[52px] px-3 py-2 rounded-lg border transition-colors cursor-pointer active:scale-[0.98] ${
                    selectedChordForDiagram === item.chord
                      ? "bg-emerald-500/12 border-emerald-600/40 dark:border-emerald-500/45 text-emerald-700 dark:text-emerald-300"
                      : "bg-inset border-border-subtle text-ink-primary hover:bg-elevated"
                  }`}
                >
                  <span className="text-sm font-bold font-mono">
                    {item.chord}
                  </span>
                  <span className="text-[10px] font-mono text-ink-muted truncate max-w-[64px]">
                    {item.quality.split(" ")[0]}
                  </span>
                </button>

                {idx < rollingProgression.length - 1 && (
                  <ArrowRight
                    className="w-3.5 h-3.5 text-ink-muted flex-shrink-0"
                    aria-hidden="true"
                  />
                )}
              </React.Fragment>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
