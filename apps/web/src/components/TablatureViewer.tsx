"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  DEFAULT_GUITAR_TUNING,
  ExportFormat,
  TabDifficulty,
  TabNote,
  TabNoteEdit,
  TablatureData,
  TablatureUpdateRequest,
  VoiceFilterMode,
  VoiceRole,
} from "../types";
import { getTechniqueSymbol, resolveNoteVoice } from "../lib/tab-utils";
import {
  guitarSynth,
  GUITAR_INSTRUMENTS,
  GuitarInstrumentType,
  DEFAULT_GUITAR_VOLUME,
  MAX_GUITAR_VOLUME,
  clampGuitarVolume,
} from "../lib/synth";
import { InteractiveTabEditor } from "./InteractiveTabEditor";
import { ExportHubBar } from "./ExportHubBar";
import {
  FileText,
  Play,
  Square,
  Edit3,
  Copy,
  Download,
  Check,
  Music2,
  X,
  Gauge,
  Filter,
  Volume2,
} from "lucide-react";

interface TablatureViewerProps {
  jobId: string;
  filename: string;
  activeTitle?: string;
  activeArrangementId?: string | null;
  tablature: TablatureData;
  currentTime: number;
  isMainPlayerPlaying: boolean;
  onSeekMainPlayer?: (time: number) => void;
  onPauseMainPlayer?: () => void;
  onUpdateTablature: (payload: TablatureUpdateRequest) => Promise<void>;
  onExportFormat?: (format: ExportFormat) => Promise<void>;
}

const STRING_NUMBERS = [1, 2, 3, 4, 5, 6];
const DEFAULT_TOP_DOWN_LABELS = ["E4", "B3", "G3", "D3", "A2", "E2"];

export function TablatureViewer({
  jobId,
  filename,
  activeTitle,
  activeArrangementId = null,
  tablature,
  currentTime,
  isMainPlayerPlaying,
  onSeekMainPlayer,
  onPauseMainPlayer,
  onUpdateTablature,
  onExportFormat,
}: TablatureViewerProps) {
  const [editMode, setEditMode] = useState<boolean>(true);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState<boolean>(false);

  const [isSynthPlaying, setIsSynthPlaying] = useState<boolean>(false);
  const [synthTime, setSynthTime] = useState<number>(0);
  const [synthSpeed, setSynthSpeed] = useState<number>(1.0);
  const [voiceFilter, setVoiceFilter] = useState<VoiceFilterMode>("all");
  const [tabSynthVolume, setTabSynthVolume] = useState<number>(() => {
    const current =
      typeof guitarSynth?.getGuitarVolume === "function"
        ? guitarSynth.getGuitarVolume()
        : DEFAULT_GUITAR_VOLUME;
    return clampGuitarVolume(current);
  });

  const [activeInstrument, setActiveInstrument] =
    useState<GuitarInstrumentType>(guitarSynth.getInstrument());
  const [isSampleLoaded, setIsSampleLoaded] = useState<boolean>(
    guitarSynth.isSampleLoaded()
  );

  useEffect(() => {
    const unsubscribe = guitarSynth.onInstrumentStateChange((inst, ready) => {
      setActiveInstrument(inst);
      setIsSampleLoaded(ready);
    });
    return unsubscribe;
  }, []);

  const [showAsciiModal, setShowAsciiModal] = useState<boolean>(false);
  const [showInlineAscii, setShowInlineAscii] = useState<boolean>(false);
  const [copiedAscii, setCopiedAscii] = useState<boolean>(false);

  const staffScrollRef = useRef<HTMLDivElement | null>(null);

  const effectiveSynthPlaying = isSynthPlaying && !isMainPlayerPlaying;
  const activeTime = effectiveSynthPlaying ? synthTime : currentTime;

  useEffect(() => {
    if (isMainPlayerPlaying) {
      guitarSynth.stopTabPlayback();
    }
  }, [isMainPlayerPlaying]);

  useEffect(() => {
    return () => {
      guitarSynth.stopTabPlayback();
    };
  }, []);

  useEffect(() => {
    if (!showAsciiModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowAsciiModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showAsciiModal]);

  let selectedNoteInfo: { note: TabNote; measureNumber: number } | null = null;
  if (selectedNoteId) {
    for (const measure of tablature.measures) {
      const found = measure.notes.find((n) => n.id === selectedNoteId);
      if (found) {
        selectedNoteInfo = {
          note: found,
          measureNumber: measure.measure_number,
        };
        break;
      }
    }
  }

  const tuningList =
    tablature.tuning && tablature.tuning.length === 6
      ? tablature.tuning
      : DEFAULT_GUITAR_TUNING;
  const stringLabelsTopDown = STRING_NUMBERS.map(
    (sNum, idx) => tuningList[6 - sNum] || DEFAULT_TOP_DOWN_LABELS[idx]
  );

  const totalNotesCount = tablature.measures.reduce(
    (sum, m) => sum + m.notes.length,
    0
  );

  const handleToggleTabSynth = () => {
    if (effectiveSynthPlaying) {
      guitarSynth.stopTabPlayback();
      setIsSynthPlaying(false);
      return;
    }

    // Auto-pause main audio player so main backing track + chord synth + tab synth never collide
    if (isMainPlayerPlaying) {
      onPauseMainPlayer?.();
    }

    if (tabSynthVolume > 0 && guitarSynth.getGuitarVolume() === 0) {
      guitarSynth.setGuitarVolume(tabSynthVolume);
    }

    setIsSynthPlaying(true);
    setSynthTime(0);
    guitarSynth.startTabPlayback(tablature.measures, {
      speed: synthSpeed,
      startTime: 0,
      tuning: tablature.tuning,
      capo: tablature.capo,
      voiceFilter,
      onTimeUpdate: (t) => setSynthTime(t),
      onComplete: () => {
        setIsSynthPlaying(false);
        setSynthTime(0);
      },
    });
  };

  const handleSpeedChange = (nextSpeed: number) => {
    setSynthSpeed(nextSpeed);
    guitarSynth.setTabPlaybackSpeed(nextSpeed);
  };

  const handleVoiceFilterChange = (nextFilter: VoiceFilterMode) => {
    setVoiceFilter(nextFilter);
    guitarSynth.setVoiceFilter(nextFilter);
  };

  const handleNoteClick = (note: TabNote, e: React.MouseEvent) => {
    e.stopPropagation();
    guitarSynth.playTabNote(note, tablature.tuning, tablature.capo);
    setSelectedNoteId(note.id);
    if (!editMode) setEditMode(true);
  };

  const handleSaveNoteEdit = async (
    edit: TabNoteEdit,
    meta?: { capo?: number; difficulty?: TabDifficulty }
  ) => {
    setIsSavingEdit(true);
    try {
      await onUpdateTablature({
        tuning: tablature.tuning,
        capo: meta?.capo ?? tablature.capo,
        difficulty: meta?.difficulty ?? tablature.difficulty,
        notes: [edit],
      });
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleCopyAscii = async () => {
    try {
      await navigator.clipboard.writeText(tablature.ascii_tab);
      setCopiedAscii(true);
      setTimeout(() => setCopiedAscii(false), 2000);
    } catch {
      const el = document.createElement("textarea");
      el.value = tablature.ascii_tab;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopiedAscii(true);
      setTimeout(() => setCopiedAscii(false), 2000);
    }
  };

  const handleDownloadAsciiTxt = () => {
    const cleanBase = (filename || "arpegia_song")
      .replace(/\.[^/.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_");
    const header = [
      `# Arpegia Guitar Tablature Export`,
      `# Track: ${filename}`,
      `# Tuning (6->1): ${(tablature.tuning || DEFAULT_GUITAR_TUNING).join(" ")}`,
      `# Capo: ${tablature.capo} | Difficulty: ${tablature.difficulty}`,
      `# Legend: h = hammer-on, p = pull-off, / = slide, b = bend`,
      ``,
      tablature.ascii_tab,
      ``,
    ].join("\n");

    const blob = new Blob([header], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${cleanBase}_tablature.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const getTechniqueBadgeStyle = (technique: string) => {
    switch (technique) {
      case "hammer-on":
        return "bg-emerald-600 text-white border-emerald-500";
      case "pull-off":
        return "bg-sky-600 text-white border-sky-500";
      case "slide":
        return "bg-amber-600 text-white border-amber-500";
      case "bend":
        return "bg-rose-600 text-white border-rose-500";
      default:
        return "";
    }
  };

  const getVoiceNoteCardStyle = (
    voice: VoiceRole,
    isNoteActive: boolean,
    isNoteSelected: boolean,
    isMutedByFilter: boolean
  ) => {
    if (isNoteActive) {
      return "bg-emerald-600 text-white border-emerald-400 scale-110 shadow-sm";
    }
    if (isNoteSelected) {
      return "bg-ink-primary text-canvas border-ink-primary scale-105 shadow-xs";
    }
    const dimClass = isMutedByFilter ? "opacity-30" : "";
    switch (voice) {
      case "bass":
        return `bg-amber-500/14 hover:bg-amber-500/22 text-amber-800 dark:text-amber-300 border-amber-600/35 dark:border-amber-500/45 ${dimClass}`;
      case "melody":
        return `bg-sky-500/14 hover:bg-sky-500/22 text-sky-800 dark:text-sky-300 border-sky-600/35 dark:border-sky-500/45 ${dimClass}`;
      case "harmony":
        return `bg-emerald-500/14 hover:bg-emerald-500/22 text-emerald-800 dark:text-emerald-300 border-emerald-600/35 dark:border-emerald-500/45 ${dimClass}`;
      case "percussive":
        return `bg-rose-500/14 hover:bg-rose-500/22 text-rose-800 dark:text-rose-300 border-rose-600/35 dark:border-rose-500/45 ${dimClass}`;
    }
  };

  const getVoiceRoleShortTag = (voice: VoiceRole) => {
    switch (voice) {
      case "bass":
        return {
          tag: "B",
          color:
            "text-amber-800 dark:text-amber-300 border-amber-600/30 dark:border-amber-500/40 bg-surface",
        };
      case "melody":
        return {
          tag: "M",
          color:
            "text-sky-800 dark:text-sky-300 border-sky-600/30 dark:border-sky-500/40 bg-surface",
        };
      case "harmony":
        return {
          tag: "H",
          color:
            "text-emerald-800 dark:text-emerald-300 border-emerald-600/30 dark:border-emerald-500/40 bg-surface",
        };
      case "percussive":
        return {
          tag: "P",
          color:
            "text-rose-800 dark:text-rose-300 border-rose-600/30 dark:border-rose-500/40 bg-surface",
        };
    }
  };

  return (
    <div className="studio-card w-full rounded-xl p-4 sm:p-5 space-y-4">
      {/* Header & Studio Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 pb-4 border-b border-border-subtle">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Music2
              className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold tracking-tight text-ink-primary">
              Interactive 6-String Tablature
            </h2>
            <span className="px-2 py-0.5 text-[11px] font-mono rounded-md bg-elevated text-ink-secondary border border-border-subtle">
              {tablature.difficulty}
            </span>
            <span className="px-2 py-0.5 text-[11px] font-mono rounded-md bg-inset text-ink-secondary border border-border-subtle">
              Capo {tablature.capo || 0}
            </span>
          </div>
          <p className="text-xs text-ink-secondary mt-1">
            {tablature.measures.length} measures · {totalNotesCount} notes ·
            Click any note on the staff to audition or edit
          </p>
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-2 max-w-full">
          <div className="flex flex-wrap items-center gap-1.5 bg-inset border border-border-subtle rounded-lg p-1 max-w-full">
            <button
              type="button"
              onClick={handleToggleTabSynth}
              className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer active:scale-[0.98] ${
                effectiveSynthPlaying
                  ? "bg-rose-600 hover:bg-rose-500 text-white"
                  : "bg-emerald-600 hover:bg-emerald-500 text-white"
              }`}
            >
              {effectiveSynthPlaying ? (
                <>
                  <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                  <span>Stop Synth</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                  <span>Play Tab</span>
                </>
              )}
            </button>

            <div className="flex items-center gap-1 px-2 text-xs font-mono text-ink-muted border-r border-border-subtle">
              <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
              <select
                aria-label="Tab synth tempo speed"
                value={synthSpeed}
                onChange={(e) => handleSpeedChange(parseFloat(e.target.value))}
                className="bg-transparent text-ink-primary font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 rounded cursor-pointer py-1"
              >
                <option value="0.5">0.5x</option>
                <option value="0.75">0.75x</option>
                <option value="1">1.0x</option>
                <option value="1.25">1.25x</option>
              </select>
            </div>

            <div className="flex items-center gap-1 px-2 text-xs font-mono text-ink-muted border-r border-border-subtle">
              <Filter className="w-3.5 h-3.5" aria-hidden="true" />
              <select
                aria-label="Tab synth voice filter"
                value={voiceFilter}
                onChange={(e) =>
                  handleVoiceFilterChange(e.target.value as VoiceFilterMode)
                }
                className="bg-transparent text-ink-primary font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 rounded cursor-pointer py-1"
              >
                <option value="all">All Voices</option>
                <option value="bass">Bass Only</option>
                <option value="melody">Melody Only</option>
                <option value="harmony">Harmony Only</option>
                <option value="percussive">Percussive Only</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 px-2 text-xs font-mono text-ink-muted">
              <select
                aria-label="Guitar tone instrument"
                value={activeInstrument}
                onChange={(e) => {
                  const next = e.target.value as GuitarInstrumentType;
                  setActiveInstrument(next);
                  guitarSynth.setInstrument(next);
                }}
                className="bg-transparent text-ink-primary font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 rounded cursor-pointer max-w-[130px] truncate py-1"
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
                    ? "Multi-sample soundfont active"
                    : "Physical modeling synthesis active"
                }
                className="relative flex h-2 w-2 flex-shrink-0"
              >
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    isSampleLoaded ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
              </span>
            </div>

            {/* Guitar Tone Volume Slider (0–100% clean headroom) */}
            <div className="flex items-center gap-1.5 px-2 sm:border-l border-border-subtle text-xs font-mono text-ink-muted">
              <Volume2 className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
              <input
                type="range"
                min="0"
                max={MAX_GUITAR_VOLUME}
                step="0.05"
                value={tabSynthVolume}
                aria-label="Tab guitar synth volume"
                onChange={(e) => {
                  const val = clampGuitarVolume(parseFloat(e.target.value));
                  setTabSynthVolume(val);
                  guitarSynth?.setGuitarVolume?.(val);
                }}
                className="w-14 sm:w-16 h-1 bg-slate-700 accent-amber-400 rounded-lg cursor-pointer"
                title={`Volume Gitar: ${Math.round(tabSynthVolume * 100)}%`}
              />
              <span className="text-[10px] text-amber-400 min-w-[28px] font-bold">
                {Math.round(tabSynthVolume * 100)}%
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setEditMode(!editMode)}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              editMode
                ? "bg-elevated text-ink-primary border-border-strong font-semibold"
                : "bg-inset text-ink-muted border-border-subtle hover:text-ink-primary"
            }`}
          >
            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{editMode ? "Edit: On" : "Edit: Off"}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAsciiModal(true)}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium bg-elevated hover:bg-inset text-ink-primary border border-border-subtle transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-ink-secondary" aria-hidden="true" />
            <span>ASCII Tab</span>
          </button>
        </div>
      </div>

      {/* Polyphonic Voice Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs font-mono text-ink-secondary bg-inset border border-border-subtle rounded-lg px-3 py-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x w-full sm:w-auto">
          <span className="text-ink-muted whitespace-nowrap hidden sm:inline">
            Voices:
          </span>
          {(
            [
              {
                mode: "all" as VoiceFilterMode,
                label: "All",
                activeClass: "bg-ink-primary text-canvas border-ink-primary",
                idleClass: "bg-surface text-ink-secondary border-border-subtle",
              },
              {
                mode: "bass" as VoiceFilterMode,
                label: "Bass (S4–6)",
                activeClass:
                  "bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-600/45",
                idleClass:
                  "bg-amber-500/8 text-amber-700 dark:text-amber-400 border-amber-600/20",
              },
              {
                mode: "melody" as VoiceFilterMode,
                label: "Melody (S1–3)",
                activeClass:
                  "bg-sky-500/20 text-sky-800 dark:text-sky-300 border-sky-600/45",
                idleClass:
                  "bg-sky-500/8 text-sky-700 dark:text-sky-400 border-sky-600/20",
              },
              {
                mode: "harmony" as VoiceFilterMode,
                label: "Harmony",
                activeClass:
                  "bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-600/45",
                idleClass:
                  "bg-emerald-500/8 text-emerald-700 dark:text-emerald-400 border-emerald-600/20",
              },
              {
                mode: "percussive" as VoiceFilterMode,
                label: "Percussive",
                activeClass:
                  "bg-rose-500/20 text-rose-800 dark:text-rose-300 border-rose-600/45",
                idleClass:
                  "bg-rose-500/8 text-rose-700 dark:text-rose-400 border-rose-600/20",
              },
            ] as const
          ).map((v) => {
            const active = voiceFilter === v.mode;
            return (
              <button
                key={v.mode}
                type="button"
                onClick={() => handleVoiceFilterChange(v.mode)}
                className={`px-2.5 py-1 rounded-md border whitespace-nowrap transition-colors cursor-pointer flex-shrink-0 text-[11px] ${
                  active ? `${v.activeClass} font-semibold` : v.idleClass
                }`}
              >
                {v.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto text-[11px]">
          <span className="text-ink-muted tabular-nums">
            Playhead{" "}
            <strong className="text-ink-primary">
              {activeTime.toFixed(2)}s
            </strong>
          </span>
          <button
            type="button"
            onClick={() => setShowInlineAscii(!showInlineAscii)}
            className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
          >
            {showInlineAscii ? "Hide ASCII" : "Inline ASCII"}
          </button>
        </div>
      </div>

      {/* Horizontal Measure-Based 6-String Tablature Staff */}
      <div
        ref={staffScrollRef}
        className="w-full overflow-x-auto rounded-lg border border-border-subtle bg-inset p-3 sm:p-4 select-none touch-pan-x"
      >
        <div className="inline-flex min-w-full">
          {/* Sticky Left Column: 6-String Tuning Labels */}
          <div className="sticky left-0 z-30 flex flex-col justify-between bg-inset/95 backdrop-blur-xs pr-3 border-r-2 border-border-strong pt-7 pb-3">
            {STRING_NUMBERS.map((stringNum, idx) => (
              <div
                key={stringNum}
                className="h-9 flex items-center justify-end gap-1.5 font-mono text-xs"
              >
                <span className="text-[10px] text-ink-muted">S{stringNum}</span>
                <span className="font-bold text-ink-primary w-6 text-right">
                  {stringLabelsTopDown[idx]}
                </span>
              </div>
            ))}
          </div>

          {/* Measures Track */}
          <div className="flex items-stretch">
            {tablature.measures.map((measure) => {
              const measureDuration = Math.max(
                0.5,
                measure.end_time - measure.start_time
              );
              const isMeasureActive =
                activeTime >= measure.start_time &&
                activeTime < measure.end_time;
              const measureProgress = isMeasureActive
                ? Math.max(
                    0,
                    Math.min(
                      1,
                      (activeTime - measure.start_time) / measureDuration
                    )
                  )
                : 0;

              return (
                <div
                  key={measure.measure_number}
                  onClick={() => onSeekMainPlayer?.(measure.start_time)}
                  className={`relative min-w-[270px] sm:min-w-[310px] border-r border-border-strong pt-7 pb-3 px-2 transition-colors ${
                    isMeasureActive
                      ? "bg-emerald-500/[0.06]"
                      : "hover:bg-elevated/40"
                  }`}
                >
                  {/* Measure Header Bar */}
                  <div className="absolute top-1 left-2 right-2 flex items-center justify-between text-[10px] font-mono">
                    <span
                      className={`px-1.5 py-0.5 rounded font-semibold ${
                        isMeasureActive
                          ? "bg-emerald-600 text-white"
                          : "bg-surface text-ink-secondary border border-border-subtle"
                      }`}
                    >
                      Bar {measure.measure_number}
                    </span>
                    <span className="text-ink-muted tabular-nums">
                      {measure.start_time.toFixed(1)}s –{" "}
                      {measure.end_time.toFixed(1)}s
                    </span>
                  </div>

                  {/* Synchronized Measure Playhead Line */}
                  {isMeasureActive && (
                    <div
                      className="absolute top-6 bottom-2 w-0.5 bg-emerald-500 z-20 pointer-events-none"
                      style={{ left: `${8 + measureProgress * 88}%` }}
                    >
                      <div className="w-2 h-2 -ml-[3px] -mt-1 rounded-full bg-emerald-500" />
                    </div>
                  )}

                  {/* 6 Horizontal Guitar String Lines */}
                  <div className="relative flex flex-col justify-between">
                    {STRING_NUMBERS.map((stringNum) => {
                      const notesOnString = measure.notes.filter(
                        (n) => n.string === stringNum
                      );

                      return (
                        <div
                          key={stringNum}
                          className="relative h-9 flex items-center"
                        >
                          <div
                            className="w-full"
                            style={{
                              height: stringNum >= 4 ? "1.75px" : "1px",
                              backgroundColor: "var(--fret-wire)",
                            }}
                          />

                          {notesOnString.map((note) => {
                            const relPos = Math.max(
                              0.08,
                              Math.min(
                                0.9,
                                (note.start_time -
                                  measure.start_time +
                                  note.duration * 0.25) /
                                  measureDuration
                              )
                            );
                            const isNoteActive =
                              activeTime >= note.start_time &&
                              activeTime <
                                note.start_time +
                                  Math.max(0.25, note.duration);
                            const isNoteSelected = selectedNoteId === note.id;
                            const techSym = getTechniqueSymbol(note.technique);
                            const voiceRole = resolveNoteVoice(note);
                            const isMutedByFilter =
                              voiceFilter !== "all" &&
                              voiceRole !== voiceFilter;
                            const voiceBadge = getVoiceRoleShortTag(voiceRole);

                            return (
                              <button
                                key={note.id}
                                type="button"
                                onClick={(e) => handleNoteClick(note, e)}
                                title={`${note.note_name} (MIDI ${note.midi}) · ${voiceRole} · S${note.string} Fret ${note.fret}`}
                                style={{ left: `${relPos * 100}%` }}
                                className={`group absolute -translate-x-1/2 z-20 flex items-center justify-center min-w-[30px] h-7 px-1.5 rounded-md font-mono text-xs font-bold transition-transform cursor-pointer border ${getVoiceNoteCardStyle(
                                  voiceRole,
                                  isNoteActive,
                                  isNoteSelected,
                                  isMutedByFilter
                                )}`}
                              >
                                <span>{note.fret}</span>

                                {techSym && (
                                  <span
                                    className={`ml-0.5 px-1 py-0 text-[9px] rounded font-bold border ${getTechniqueBadgeStyle(
                                      note.technique
                                    )}`}
                                  >
                                    {techSym}
                                  </span>
                                )}

                                <span
                                  className={`-top-2 -right-1.5 absolute text-[8px] leading-none px-1 py-0.5 rounded border font-mono font-bold pointer-events-none ${voiceBadge.color}`}
                                >
                                  {voiceBadge.tag}
                                </span>

                                <span
                                  className={`absolute -bottom-4 left-1/2 -translate-x-1/2 text-[9px] font-mono px-1 rounded pointer-events-none whitespace-nowrap bg-surface border border-border-subtle text-ink-primary ${
                                    isNoteSelected || isNoteActive
                                      ? "opacity-100"
                                      : "opacity-0 group-hover:opacity-100"
                                  }`}
                                >
                                  {note.note_name}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Interactive Note Editor Drawer */}
      {editMode && selectedNoteInfo ? (
        <InteractiveTabEditor
          key={`${selectedNoteInfo.note.id}-${selectedNoteInfo.note.string}-${selectedNoteInfo.note.fret}-${selectedNoteInfo.note.technique}-${tablature.capo}-${tablature.difficulty}`}
          selectedNote={selectedNoteInfo.note}
          measureNumber={selectedNoteInfo.measureNumber}
          tuning={tablature.tuning}
          capo={tablature.capo}
          difficulty={tablature.difficulty}
          isSaving={isSavingEdit}
          onSaveNoteEdit={handleSaveNoteEdit}
          onClose={() => setSelectedNoteId(null)}
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-inset border border-border-subtle text-xs text-ink-secondary">
          <span>
            Click any fret marker on the staff above to edit its{" "}
            <strong className="text-ink-primary font-medium">fret (0–24)</strong>,{" "}
            <strong className="text-ink-primary font-medium">string (1–6)</strong>, or{" "}
            <strong className="text-ink-primary font-medium">technique</strong>.
          </span>
          {tablature.measures[0]?.notes[0] && (
            <button
              type="button"
              onClick={() => {
                setEditMode(true);
                setSelectedNoteId(tablature.measures[0].notes[0].id);
              }}
              className="text-emerald-700 dark:text-emerald-400 hover:underline font-mono font-semibold cursor-pointer"
            >
              Edit First Note
            </button>
          )}
        </div>
      )}

      {/* Multi-Format Export Hub */}
      {onExportFormat && (
        <ExportHubBar
          jobId={jobId}
          activeArrangementId={activeArrangementId}
          activeTitle={activeTitle || filename}
          onExportFormat={onExportFormat}
        />
      )}

      {/* Optional Inline ASCII Tab Drawer */}
      {showInlineAscii && (
        <div className="rounded-xl bg-inset border border-border-subtle p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink-primary">
              6-Line ASCII Tablature
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyAscii}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-surface hover:bg-elevated text-ink-primary border border-border-subtle cursor-pointer"
              >
                {copiedAscii ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedAscii ? "Copied" : "Copy"}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadAsciiTxt}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-ink-primary text-canvas hover:opacity-90 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download .txt</span>
              </button>
            </div>
          </div>
          <pre className="overflow-x-auto p-3 rounded-lg bg-surface border border-border-subtle text-xs font-mono text-ink-primary leading-relaxed">
            {tablature.ascii_tab}
          </pre>
        </div>
      )}

      {/* ASCII Tab Preview & Download Modal */}
      {showAsciiModal && (
        <div
          onClick={() => setShowAsciiModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="ASCII Tablature Preview and Export"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl rounded-2xl bg-surface border border-border-strong shadow-xl overflow-hidden overscroll-contain"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border-subtle bg-inset">
              <div className="flex items-center gap-2.5">
                <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-semibold text-ink-primary">
                    ASCII Tablature Export
                  </h3>
                  <p className="text-xs font-mono text-ink-muted">
                    {filename} · Tuning{" "}
                    {(tablature.tuning || DEFAULT_GUITAR_TUNING).join(" ")} ·
                    Capo {tablature.capo}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAsciiModal(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg bg-elevated text-ink-secondary hover:text-ink-primary cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <pre className="w-full max-h-80 overflow-auto p-4 rounded-xl bg-inset border border-border-subtle text-xs sm:text-sm font-mono text-ink-primary leading-relaxed select-all">
                {tablature.ascii_tab}
              </pre>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-ink-muted">
                  Updates automatically when notes are edited.
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyAscii}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-lg text-xs font-medium bg-elevated hover:bg-inset text-ink-primary border border-border-subtle cursor-pointer"
                  >
                    {copiedAscii ? (
                      <Check className="w-4 h-4 text-emerald-500" aria-hidden="true" />
                    ) : (
                      <Copy className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>{copiedAscii ? "Copied" : "Copy ASCII"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadAsciiTxt}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-2 rounded-lg text-xs font-semibold bg-ink-primary text-canvas hover:opacity-90 cursor-pointer"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    <span>Download .txt</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
