"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  Play,
  Square,
  Upload,
  Gauge,
  Music2,
  Copy,
  Check,
  FileCode,
  Layers,
  Guitar,
} from "lucide-react";
import { TabNote, TablatureData, VoiceFilterMode } from "../types";
import { parseAsciiTab, ParsedTabResult } from "../lib/ascii-tab-parser";
import { GUITAR_TAB_PRESETS, TabPreset } from "../lib/tab-presets";
import {
  guitarSynth,
  GUITAR_INSTRUMENTS,
  GuitarInstrumentType,
} from "../lib/synth";
import { GuitarFretboard } from "./GuitarFretboard";
import type { ThemeMode } from "../lib/theme";

export type NotationDisplayMode = "alphatab" | "arpegia_staff";

interface TabReaderStudioProps {
  theme?: ThemeMode;
  onSendToArrangement?: (tab: TablatureData, title: string) => void;
}

export function TabReaderStudio({
  theme = "dark",
  onSendToArrangement,
}: TabReaderStudioProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    GUITAR_TAB_PRESETS[0].id
  );
  const [currentTitle, setCurrentTitle] = useState<string>(
    GUITAR_TAB_PRESETS[0].title
  );
  const [currentGenre, setCurrentGenre] = useState<string>(
    GUITAR_TAB_PRESETS[0].genre
  );
  const [rawAsciiText, setRawAsciiText] = useState<string>(
    GUITAR_TAB_PRESETS[0].asciiTab
  );
  const [isRawEditorOpen, setIsRawEditorOpen] = useState<boolean>(false);
  const [copiedStatus, setCopiedStatus] = useState<boolean>(false);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const [voiceFilter] = useState<VoiceFilterMode>("all");
  const [activeNotes, setActiveNotes] = useState<TabNote[]>([]);

  const [activeInstrument, setActiveInstrument] =
    useState<GuitarInstrumentType>(guitarSynth.getInstrument());
  const [isSampleLoaded, setIsSampleLoaded] = useState<boolean>(
    guitarSynth.isSampleLoaded()
  );

  const [displayMode, setDisplayMode] =
    useState<NotationDisplayMode>("alphatab");

  const alphaTabContainerRef = useRef<HTMLDivElement | null>(null);
  const alphaTabApiRef = useRef<unknown>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsedResult: ParsedTabResult = useMemo(() => {
    return parseAsciiTab(rawAsciiText, {
      bpm:
        GUITAR_TAB_PRESETS.find((p) => p.id === selectedPresetId)?.bpm || 100,
    });
  }, [rawAsciiText, selectedPresetId]);

  const activeTablature = parsedResult.tablature;
  const totalMeasures = activeTablature.measures.length;
  const totalDuration = useMemo(() => {
    if (activeTablature.measures.length === 0) return 4;
    const lastMeasure =
      activeTablature.measures[activeTablature.measures.length - 1];
    return lastMeasure.end_time || 4;
  }, [activeTablature.measures]);

  useEffect(() => {
    const unsub = guitarSynth.onInstrumentStateChange((inst, ready) => {
      setActiveInstrument(inst);
      setIsSampleLoaded(ready);
    });
    return unsub;
  }, []);

  // Initialize and sync AlphaTab engine with Dark & Light theme resources
  useEffect(() => {
    if (typeof window === "undefined" || displayMode !== "alphatab") return;

    let isSubscribed = true;
    let apiInstance: unknown = null;
    const isDark = theme === "dark";

    const initAlphaTab = async () => {
      try {
        const { AlphaTabApi } = await import("@coderline/alphatab");
        if (!isSubscribed || !alphaTabContainerRef.current) return;

        if (alphaTabApiRef.current) {
          try {
            (alphaTabApiRef.current as { destroy: () => void }).destroy();
          } catch {
            // ignore
          }
        }

        const api = new AlphaTabApi(alphaTabContainerRef.current, {
          core: {
            engine: "svg",
            fontDirectory: "/alphatab/font/",
          },
          display: {
            layoutMode: 0,
            staveProfile: 3,
            resources: {
              mainGlyphColor: isDark ? "#f4f4f5" : "#0f172a",
              secondaryGlyphColor: isDark
                ? "rgba(244, 244, 245, 0.65)"
                : "rgba(15, 23, 42, 0.65)",
              scoreInfoColor: isDark ? "#fafafa" : "#0f172a",
              staffLineColor: isDark ? "#3f3f46" : "#cbd5e1",
              barSeparatorColor: isDark ? "#52525b" : "#94a3b8",
              barNumberColor: isDark ? "#10b981" : "#059669",
            },
          },
          player: {
            enablePlayer: true,
            outputMode: 1,
            soundFont: "/alphatab/soundfont/sonivox.sf2",
            enableCursor: true,
            enableAnimatedBeatCursor: true,
            enableElementHighlighting: true,
          },
        });

        apiInstance = api;
        alphaTabApiRef.current = api;

        api.playerReady.on(() => {
          if (!isSubscribed) return;
          try {
            api.masterVolume = 1.0;
          } catch {
            // ignore
          }
        });

        api.soundFontLoaded.on(() => {
          if (!isSubscribed) return;
          try {
            api.masterVolume = 1.0;
          } catch {
            // ignore
          }
        });

        if (parsedResult.alphaTex) {
          try {
            api.tex(parsedResult.alphaTex);
          } catch (texErr) {
            console.warn("AlphaTex render notice:", texErr);
          }
        }

        api.playerPositionChanged.on((args: { currentTime: number }) => {
          if (!isSubscribed) return;
          setCurrentTime(args.currentTime / 1000);
        });

        api.playerStateChanged.on((args: { state: number }) => {
          if (!isSubscribed) return;
          setIsPlaying(args.state === 1);
        });

        api.playedBeatChanged.on((beat: unknown) => {
          if (!isSubscribed || !beat) return;
          try {
            const b = beat as {
              notes?: Array<{
                string: number;
                fret: number;
                midiVal?: number;
                id?: number;
              }>;
              absolutePlaybackStart?: number;
              playbackDuration?: number;
            };
            const beatNotes: TabNote[] = [];
            if (b.notes && b.notes.length > 0) {
              for (const n of b.notes) {
                beatNotes.push({
                  id: `at_note_${n.id || Math.random()}`,
                  string: n.string,
                  fret: n.fret,
                  midi: n.midiVal ?? 0,
                  note_name: "",
                  confidence: 1.0,
                  technique: "normal",
                  start_time: (b.absolutePlaybackStart || 0) / 1000,
                  duration: (b.playbackDuration || 500) / 1000,
                  voice: n.string > 4 ? "bass" : "melody",
                });
              }
            }
            if (beatNotes.length > 0) {
              setActiveNotes(beatNotes);
              setTimeout(() => setActiveNotes([]), 320);
            }
          } catch {
            // ignore
          }
        });
      } catch (err) {
        console.warn("AlphaTab dynamic import notice:", err);
      }
    };

    initAlphaTab();

    return () => {
      isSubscribed = false;
      if (apiInstance) {
        try {
          (apiInstance as { destroy: () => void }).destroy();
        } catch {
          // ignore
        }
      }
    };
  }, [displayMode, parsedResult.alphaTex, theme]);

  const handleTogglePlayback = useCallback(() => {
    const api = alphaTabApiRef.current as {
      play?: () => void;
      stop?: () => void;
      timePosition?: number;
      masterVolume?: number;
    } | null;

    if (isPlaying) {
      guitarSynth.stopTabPlayback();
      if (api) {
        try {
          api.stop?.();
        } catch {
          // ignore
        }
      }
      setIsPlaying(false);
      setActiveNotes([]);
    } else {
      setIsPlaying(true);

      if (displayMode === "alphatab" && api) {
        try {
          if (api.masterVolume !== undefined) api.masterVolume = 1.0;
          api.play?.();
        } catch (err) {
          console.warn("AlphaTab play fallback:", err);
          guitarSynth.startTabPlayback(activeTablature.measures, {
            speed: playbackSpeed,
            startTime: currentTime,
            voiceFilter,
            onTimeUpdate: (time) => {
              setCurrentTime(time);
              if (api && api.timePosition !== undefined) {
                try {
                  api.timePosition = time * 1000;
                } catch {
                  // ignore
                }
              }
            },
            onNoteTrigger: (note) => {
              setActiveNotes([note]);
              setTimeout(() => setActiveNotes([]), 350);
            },
            onComplete: () => {
              setIsPlaying(false);
              setCurrentTime(0);
              setActiveNotes([]);
            },
          });
        }
      } else {
        guitarSynth.startTabPlayback(activeTablature.measures, {
          speed: playbackSpeed,
          startTime: currentTime,
          voiceFilter,
          onTimeUpdate: (time) => setCurrentTime(time),
          onNoteTrigger: (note) => {
            setActiveNotes([note]);
            setTimeout(() => setActiveNotes([]), 350);
          },
          onComplete: () => {
            setIsPlaying(false);
            setCurrentTime(0);
            setActiveNotes([]);
          },
        });
      }
    }
  }, [
    isPlaying,
    displayMode,
    activeTablature.measures,
    playbackSpeed,
    currentTime,
    voiceFilter,
  ]);

  const handleSpeedChange = (nextSpeed: number) => {
    setPlaybackSpeed(nextSpeed);
    guitarSynth.setTabPlaybackSpeed(nextSpeed);
    if (alphaTabApiRef.current) {
      try {
        (alphaTabApiRef.current as { playbackSpeed: number }).playbackSpeed =
          nextSpeed;
      } catch {
        // ignore
      }
    }
  };

  const handleSelectPreset = (preset: TabPreset) => {
    guitarSynth.stopTabPlayback();
    setIsPlaying(false);
    setCurrentTime(0);
    setSelectedPresetId(preset.id);
    setCurrentTitle(preset.title);
    setCurrentGenre(preset.genre);
    setRawAsciiText(preset.asciiTab);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    guitarSynth.stopTabPlayback();
    setIsPlaying(false);
    setCurrentTime(0);

    const ext = file.name.split(".").pop()?.toLowerCase();
    setCurrentTitle(file.name.replace(/\.[^/.]+$/, ""));
    setCurrentGenre(
      ext === "gp" || ext === "gp5" || ext === "gpx"
        ? "Guitar Pro File"
        : "Imported Tab"
    );

    if (ext === "txt" || ext === "tab") {
      const text = await file.text();
      setRawAsciiText(text);
      setSelectedPresetId("custom_upload");
    } else if (
      (ext === "gp" ||
        ext === "gp5" ||
        ext === "gpx" ||
        ext === "xml" ||
        ext === "musicxml") &&
      alphaTabApiRef.current
    ) {
      const buffer = await file.arrayBuffer();
      try {
        (alphaTabApiRef.current as { load: (data: ArrayBuffer) => void }).load(
          buffer
        );
        setSelectedPresetId("custom_upload");
      } catch (err) {
        console.error("Failed to load binary GP file into AlphaTab:", err);
      }
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const formatTime = (seconds: number) => {
    const s = Math.max(0, Math.floor(seconds));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins.toString().padStart(2, "0")}:${secs
      .toString()
      .padStart(2, "0")}`;
  };

  return (
    <div className="studio-card rounded-xl p-4 sm:p-5 space-y-4">
      {/* Studio Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 pb-4 border-b border-border-subtle">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-md bg-elevated px-2 py-0.5 text-[11px] font-mono font-medium text-ink-secondary border border-border-subtle">
              Tab &amp; Score Reader
            </span>
            <span className="text-xs font-mono text-ink-muted">
              {currentGenre}
            </span>
          </div>
          <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-ink-primary mt-1 truncate">
            {currentTitle}
          </h1>
          <p className="text-xs text-ink-secondary mt-0.5 font-mono">
            {totalMeasures} measures · {parsedResult.totalNotes} notes ·
            Guitar Pro (.gp, .gp5, .gpx) &amp; ASCII (.txt)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".gp,.gp3,.gp4,.gp5,.gpx,.xml,.musicxml,.txt,.tab"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg bg-ink-primary px-3.5 py-1.5 text-xs font-semibold text-canvas hover:opacity-90 transition-opacity active:scale-[0.98] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Import File</span>
          </button>

          <button
            type="button"
            onClick={() => setIsRawEditorOpen(!isRawEditorOpen)}
            className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors active:scale-[0.98] cursor-pointer ${
              isRawEditorOpen
                ? "bg-elevated text-ink-primary border-border-strong font-semibold"
                : "border-border-subtle bg-inset text-ink-secondary hover:text-ink-primary"
            }`}
          >
            <FileCode className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isRawEditorOpen ? "Hide ASCII" : "Paste ASCII"}</span>
          </button>

          {onSendToArrangement && (
            <button
              type="button"
              onClick={() => onSendToArrangement(activeTablature, currentTitle)}
              className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg border border-border-subtle bg-elevated hover:bg-inset px-3 py-1.5 text-xs font-medium text-ink-primary transition-colors active:scale-[0.98] cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Arrange</span>
            </button>
          )}
        </div>
      </div>

      {/* Preset Selector Pill Bar */}
      <div className="flex items-center gap-1.5 py-1 overflow-x-auto no-scrollbar touch-pan-x">
        <span className="text-xs font-mono text-ink-muted flex-shrink-0 flex items-center gap-1 mr-1">
          <Music2 className="w-3.5 h-3.5" aria-hidden="true" /> Presets
        </span>
        {GUITAR_TAB_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => handleSelectPreset(preset)}
            className={`inline-flex items-center gap-1.5 min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-mono transition-colors flex-shrink-0 cursor-pointer active:scale-[0.98] border ${
              selectedPresetId === preset.id
                ? "bg-ink-primary text-canvas border-ink-primary font-semibold"
                : "bg-inset text-ink-secondary border-border-subtle hover:bg-elevated hover:text-ink-primary"
            }`}
          >
            <span>{preset.title}</span>
            <span className="text-[10px] opacity-70">
              ({preset.genre.split("/")[0]})
            </span>
          </button>
        ))}
      </div>

      {/* Collapsible Raw ASCII Editor */}
      {isRawEditorOpen && (
        <div className="p-3.5 rounded-lg border border-border-subtle bg-inset space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink-primary">
              Raw 6-String ASCII Tab
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(rawAsciiText);
                setCopiedStatus(true);
                setTimeout(() => setCopiedStatus(false), 1500);
              }}
              className="inline-flex items-center gap-1 text-xs font-mono text-ink-secondary hover:text-ink-primary cursor-pointer"
            >
              {copiedStatus ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copiedStatus ? "Copied" : "Copy"}</span>
            </button>
          </div>
          <textarea
            value={rawAsciiText}
            onChange={(e) => setRawAsciiText(e.target.value)}
            rows={7}
            spellCheck={false}
            className="w-full rounded-lg border border-border-subtle bg-surface p-3 font-mono text-xs text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
            placeholder="e|---0-2-3---"
          />
        </div>
      )}

      {/* Playback Transport Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-inset p-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleTogglePlayback}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors active:scale-[0.98] cursor-pointer ${
              isPlaying
                ? "bg-rose-600 hover:bg-rose-500 text-white"
                : "bg-emerald-600 hover:bg-emerald-500 text-white"
            }`}
          >
            {isPlaying ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                <span>Stop</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                <span>Play Score</span>
              </>
            )}
          </button>

          <div className="text-xs font-mono tabular-nums text-ink-primary bg-surface px-2.5 py-1.5 rounded-lg border border-border-subtle">
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
              {formatTime(currentTime)}
            </span>
            <span className="text-ink-muted mx-1">/</span>
            <span className="text-ink-muted">{formatTime(totalDuration)}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg bg-surface px-2.5 h-9 border border-border-subtle text-xs font-mono text-ink-muted">
            <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
            <select
              aria-label="Playback Tempo Speed"
              value={playbackSpeed}
              onChange={(e) => handleSpeedChange(parseFloat(e.target.value))}
              className="bg-transparent text-ink-primary font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 rounded cursor-pointer"
            >
              <option value="0.5">0.5x Slow</option>
              <option value="0.75">0.75x Practice</option>
              <option value="1">1.0x Normal</option>
              <option value="1.25">1.25x Fast</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 rounded-lg bg-surface px-2.5 h-9 border border-border-subtle text-xs font-mono text-ink-muted">
            <Guitar className="w-3.5 h-3.5" aria-hidden="true" />
            <select
              aria-label="Guitar Tone Soundfont"
              value={activeInstrument}
              onChange={(e) => {
                const next = e.target.value as GuitarInstrumentType;
                setActiveInstrument(next);
                guitarSynth.setInstrument(next);
              }}
              className="bg-transparent text-ink-primary font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 rounded cursor-pointer max-w-[140px] truncate"
            >
              {GUITAR_INSTRUMENTS.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.name}
                </option>
              ))}
            </select>
            <span
              title={
                isSampleLoaded
                  ? "Multi-sample soundfont loaded"
                  : "Physical modeling synthesis active"
              }
              className={`inline-flex rounded-full h-2 w-2 flex-shrink-0 ${
                isSampleLoaded ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
          </div>
        </div>

        {/* Display Mode Switcher */}
        <div className="flex items-center gap-1 rounded-lg bg-surface p-1 border border-border-subtle">
          <button
            type="button"
            onClick={() => setDisplayMode("alphatab")}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              displayMode === "alphatab"
                ? "bg-elevated text-ink-primary font-semibold"
                : "text-ink-muted hover:text-ink-primary"
            }`}
          >
            AlphaTab Score
          </button>
          <button
            type="button"
            onClick={() => setDisplayMode("arpegia_staff")}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              displayMode === "arpegia_staff"
                ? "bg-elevated text-ink-primary font-semibold"
                : "text-ink-muted hover:text-ink-primary"
            }`}
          >
            Interactive Staff
          </button>
        </div>
      </div>

      {/* Main Score Canvas */}
      <div className="rounded-xl border border-border-subtle bg-inset p-4 sm:p-5 min-h-[280px]">
        {displayMode === "alphatab" ? (
          <div className="relative">
            <div
              ref={alphaTabContainerRef}
              className="w-full overflow-x-auto text-ink-primary rounded-lg"
            />
          </div>
        ) : (
          <div className="overflow-x-auto no-scrollbar pb-2">
            <div className="flex gap-3 min-w-[680px]">
              {activeTablature.measures.map((measure) => {
                const isCurrentMeasure =
                  isPlaying &&
                  currentTime >= measure.start_time &&
                  currentTime < measure.end_time;
                const measureDur = Math.max(
                  0.1,
                  measure.end_time - measure.start_time
                );
                const measureProgress = Math.max(
                  0,
                  Math.min(1, (currentTime - measure.start_time) / measureDur)
                );

                return (
                  <div
                    key={measure.measure_number}
                    className={`relative flex-1 rounded-lg border p-3 transition-colors ${
                      isCurrentMeasure
                        ? "border-emerald-500 bg-surface"
                        : "border-border-subtle bg-surface"
                    }`}
                  >
                    {isCurrentMeasure && (
                      <div
                        className="absolute inset-y-0 w-0.5 bg-emerald-500 z-20 pointer-events-none"
                        style={{ left: `calc(20px + ${measureProgress * 75}%)` }}
                      />
                    )}

                    <div className="flex items-center justify-between text-xs font-mono text-ink-muted border-b border-border-subtle pb-1.5 mb-2">
                      <span className="font-semibold text-ink-primary">
                        Bar {measure.measure_number}
                      </span>
                      <span>{parsedResult.timeSignature}</span>
                    </div>

                    <div className="relative py-2 space-y-3 font-mono text-xs">
                      {[1, 2, 3, 4, 5, 6].map((strNum) => {
                        const noteOnString = measure.notes.find(
                          (n) => n.string === strNum
                        );
                        return (
                          <div
                            key={strNum}
                            className="relative flex items-center h-4 border-b border-border-subtle"
                          >
                            <span className="text-[10px] text-ink-muted w-4">
                              {["e", "B", "G", "D", "A", "E"][strNum - 1]}
                            </span>
                            {noteOnString && (
                              <button
                                type="button"
                                onClick={() =>
                                  guitarSynth.playTabNote(
                                    noteOnString,
                                    activeTablature.tuning,
                                    activeTablature.capo
                                  )
                                }
                                className="ml-6 flex items-center justify-center h-5 w-5 rounded-full text-[11px] font-bold bg-emerald-600 text-white cursor-pointer active:scale-95"
                                title={`String ${strNum}, Fret ${noteOnString.fret}`}
                              >
                                {noteOnString.fret}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Synchronized Fretboard */}
      <GuitarFretboard
        chordName={
          activeNotes.length > 0
            ? `Note: ${activeNotes[0].fret}f S${activeNotes[0].string}`
            : currentTitle
        }
      />
    </div>
  );
}
