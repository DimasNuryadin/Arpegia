"use client";

import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import {
  CHROMATIC_SHARP,
  SCALE_DEFINITIONS,
  buildScaleFretboard,
  buildScalePlaybackSequence,
  computeScaleBoxes,
  findScale,
  getDiatonicChords,
  getScaleNotes,
  getStepFormula,
  parseSongKeyToScale,
  type FretboardCell,
  type PlaybackDirection,
  type ScaleCategory,
} from "../lib/music-theory";
import {
  DEFAULT_CATALOG_ITEM,
  TUNING_CATALOG,
  formatTuningNotes,
  midiToNoteName,
} from "../lib/tuner-presets";
import { guitarSynth } from "../lib/synth";
import { useLanguage } from "../context/LanguageContext";
import { useStudio } from "../context/StudioContext";
import { ScaleFretboard } from "./ScaleFretboard";
import { CircleOfFifths } from "./CircleOfFifths";
import { ChordProgressionLab } from "./ChordProgressionLab";
import {
  GraduationCap,
  Play,
  Square,
  Volume2,
  Sparkles,
  Lightbulb,
  ChevronDown,
  ChevronUp,
  Compass,
  ListMusic,
  Music,
} from "lucide-react";

const CATEGORY_ORDER: Array<ScaleCategory | "all"> = [
  "all",
  "pentatonic",
  "modes",
  "minor",
  "exotic",
];

export function TheoryStudio() {
  const { locale, t } = useLanguage();
  const { analysisData } = useStudio();

  // Workspace tab: 'scales' | 'circle' | 'lab'
  const [activeTab, setActiveTab] = useState<"scales" | "circle" | "lab">("scales");

  // Default: A Minor Pentatonic (most iconic guitar scale!)
  const [rootPc, setRootPc] = useState<number>(9);
  const [scaleId, setScaleId] = useState<string>("minor_pentatonic");
  const [category, setCategory] = useState<ScaleCategory | "all">("all");
  const [tuningId, setTuningId] = useState<string>(DEFAULT_CATALOG_ITEM.id);
  const [selectedBoxId, setSelectedBoxId] = useState<number | null>(1); // default Box 1
  const [labelMode, setLabelMode] = useState<"note" | "interval">("note");
  const [direction, setDirection] = useState<PlaybackDirection>("up_down");
  const [bpm, setBpm] = useState<number>(100);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playingPos, setPlayingPos] = useState<{
    string: number;
    fret: number;
  } | null>(null);
  const [tipOpen, setTipOpen] = useState<boolean>(false);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopPlayback = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setIsPlaying(false);
    setPlayingPos(null);
  }, []);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

  const activeScale = useMemo(() => findScale(scaleId), [scaleId]);
  const activeTuning = useMemo(
    () =>
      TUNING_CATALOG.find((item) => item.id === tuningId) ||
      DEFAULT_CATALOG_ITEM,
    [tuningId]
  );

  const tuningLabels = useMemo(
    () => activeTuning.midis.map((m) => midiToNoteName(m, true)),
    [activeTuning]
  );

  const boxes = useMemo(
    () => computeScaleBoxes(rootPc, activeScale, activeTuning.midis[0], 17),
    [rootPc, activeScale, activeTuning]
  );

  const activeBox = useMemo(
    () =>
      selectedBoxId === null
        ? null
        : boxes.find((b) => b.id === selectedBoxId) || null,
    [selectedBoxId, boxes]
  );

  const fretboardRows = useMemo(
    () =>
      buildScaleFretboard({
        rootPc,
        scale: activeScale,
        tuningMidis: activeTuning.midis,
        maxFret: 15,
        activeBox,
        useSharps: true,
      }),
    [rootPc, activeScale, activeTuning, activeBox]
  );

  const scaleNotes = useMemo(
    () => getScaleNotes(rootPc, activeScale, true),
    [rootPc, activeScale]
  );

  const stepFormula = useMemo(
    () => getStepFormula(activeScale.intervals),
    [activeScale]
  );

  const diatonicChords = useMemo(
    () => getDiatonicChords(rootPc, activeScale, true),
    [rootPc, activeScale]
  );

  const filteredScales = useMemo(
    () =>
      SCALE_DEFINITIONS.filter(
        (s) => category === "all" || s.category === category
      ),
    [category]
  );

  const songKeySuggestion = useMemo(
    () => parseSongKeyToScale(analysisData?.metadata?.key),
    [analysisData?.metadata?.key]
  );

  const handlePlayCell = useCallback(
    (cell: FretboardCell) => {
      guitarSynth.playTabNote(
        {
          string: cell.string,
          fret: cell.fret,
          midi: cell.midi,
          duration: 0.75,
        },
        tuningLabels,
        0
      );
      setPlayingPos({ string: cell.string, fret: cell.fret });
      setTimeout(() => {
        setPlayingPos((prev) =>
          prev && prev.string === cell.string && prev.fret === cell.fret
            ? null
            : prev
        );
      }, 360);
    },
    [tuningLabels]
  );

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      stopPlayback();
      return;
    }

    const seq = buildScalePlaybackSequence({
      fretboardRows,
      activeBox,
      direction,
    });
    if (seq.length === 0) return;

    setIsPlaying(true);
    const intervalMs = Math.max(220, Math.round((60 / bpm) * 500)); // eighth-note feel
    let idx = 0;

    const tick = () => {
      const note = seq[idx];
      if (!note) {
        stopPlayback();
        return;
      }

      setPlayingPos({ string: note.string, fret: note.fret });
      guitarSynth.playTabNote(
        {
          string: note.string,
          fret: note.fret,
          midi: note.midi,
          duration: Math.max(0.4, intervalMs / 800),
        },
        tuningLabels,
        0
      );

      idx += 1;
      if (idx < seq.length) {
        timerRef.current = setTimeout(tick, intervalMs);
      } else {
        timerRef.current = setTimeout(() => {
          stopPlayback();
        }, intervalMs + 150);
      }
    };

    tick();
  }, [isPlaying, stopPlayback, fretboardRows, activeBox, direction, bpm, tuningLabels]);

  const handleChangeSetting = (fn: () => void) => {
    stopPlayback();
    fn();
  };

  const handleOpenScaleFromTool = useCallback(
    (nextRootPc: number, nextScaleId: string) => {
      stopPlayback();
      setRootPc(nextRootPc);
      setScaleId(nextScaleId);
      setCategory("all");
      setSelectedBoxId(1);
      setActiveTab("scales");
    },
    [stopPlayback]
  );

  const rootName = CHROMATIC_SHARP[rootPc];
  const scaleDisplayName = locale === "id" ? activeScale.nameId : activeScale.name;
  const moodText = locale === "id" ? activeScale.moodId : activeScale.moodEn;
  const summaryText =
    locale === "id" ? activeScale.summaryId : activeScale.summaryEn;

  return (
    <div className="w-full space-y-4 sm:space-y-5 animate-in fade-in duration-200">
      {/* Segmented Workspace Tab Bar (Mobile-Friendly 3 Tabs) */}
      <div className="studio-card rounded-xl p-2 flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Music theory modules"
          className="grid grid-cols-3 sm:inline-flex p-1 rounded-lg bg-inset border border-border-subtle w-full sm:w-auto gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "scales"}
            onClick={() => {
              stopPlayback();
              setActiveTab("scales");
            }}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2 sm:px-3.5 py-1.5 rounded-md text-[11px] sm:text-xs font-medium transition-colors cursor-pointer min-w-0 ${
              activeTab === "scales"
                ? "bg-surface text-ink-primary border border-border-strong shadow-xs font-semibold"
                : "text-ink-secondary hover:text-ink-primary border border-transparent"
            }`}
          >
            <Music
              className={`w-3.5 h-3.5 flex-shrink-0 ${
                activeTab === "scales" ? "text-emerald-500" : "text-ink-muted"
              }`}
              aria-hidden="true"
            />
            <span className="truncate">{t.theory.tabScales}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "circle"}
            onClick={() => {
              stopPlayback();
              setActiveTab("circle");
            }}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2 sm:px-3.5 py-1.5 rounded-md text-[11px] sm:text-xs font-medium transition-colors cursor-pointer min-w-0 ${
              activeTab === "circle"
                ? "bg-surface text-ink-primary border border-border-strong shadow-xs font-semibold"
                : "text-ink-secondary hover:text-ink-primary border border-transparent"
            }`}
          >
            <Compass
              className={`w-3.5 h-3.5 flex-shrink-0 ${
                activeTab === "circle" ? "text-emerald-500" : "text-ink-muted"
              }`}
              aria-hidden="true"
            />
            <span className="truncate">{t.theory.tabCircle}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "lab"}
            onClick={() => {
              stopPlayback();
              setActiveTab("lab");
            }}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2 sm:px-3.5 py-1.5 rounded-md text-[11px] sm:text-xs font-medium transition-colors cursor-pointer min-w-0 ${
              activeTab === "lab"
                ? "bg-surface text-ink-primary border border-border-strong shadow-xs font-semibold"
                : "text-ink-secondary hover:text-ink-primary border border-transparent"
            }`}
          >
            <ListMusic
              className={`w-3.5 h-3.5 flex-shrink-0 ${
                activeTab === "lab" ? "text-emerald-500" : "text-ink-muted"
              }`}
              aria-hidden="true"
            />
            <span className="truncate">{t.theory.tabLab}</span>
          </button>
        </div>

        <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-md bg-elevated border border-border-subtle text-[10px] font-mono text-ink-secondary">
          {t.theory.badge}
        </span>
      </div>

      {/* Tab 2: Circle of Fifths */}
      {activeTab === "circle" && (
        <CircleOfFifths onOpenScale={handleOpenScaleFromTool} />
      )}

      {/* Tab 3: Chord Formula & Progression Lab */}
      {activeTab === "lab" && (
        <ChordProgressionLab onOpenScale={handleOpenScaleFromTool} />
      )}

      {/* Tab 1: Scale & Mode Explorer */}
      {activeTab === "scales" && (
        <>
      {/* Header Intro Card */}
      <div className="studio-card rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/12 border border-emerald-600/25 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
              <GraduationCap className="w-4 h-4" aria-hidden="true" />
            </div>
            <h2 className="text-base sm:text-lg font-semibold tracking-tight text-ink-primary">
              {rootName} {scaleDisplayName}
            </h2>
            <span className="rounded-md bg-elevated border border-border-subtle px-2 py-0.5 text-[10px] font-mono text-ink-secondary">
              {t.theory.badge}
            </span>
          </div>
          <p className="text-xs text-ink-secondary max-w-2xl">
            {t.theory.subtitle}
          </p>
        </div>

        {/* Shortcut to sync scale from currently analyzed track */}
        {songKeySuggestion && analysisData?.metadata?.key && (
          <button
            type="button"
            onClick={() =>
              handleChangeSetting(() => {
                setRootPc(songKeySuggestion.rootPc);
                setScaleId(songKeySuggestion.scaleId);
                setSelectedBoxId(1);
              })
            }
            className="inline-flex items-center gap-1.5 self-start md:self-auto min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-600/30 dark:border-emerald-500/35 text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer active:scale-95 transition-colors flex-shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {t.theory.syncSong} {analysisData.metadata.key}
            </span>
          </button>
        )}
      </div>

      {/* Root & Scale Selector Panel (Mobile-First Grid) */}
      <div className="studio-card rounded-xl p-3.5 sm:p-4 space-y-3.5">
        {/* 12 Root Notes: 6 cols on mobile (2 neat rows), 12 cols on desktop */}
        <div>
          <span className="block text-[10px] font-mono uppercase tracking-wider text-ink-muted mb-2">
            {t.theory.rootLabel}
          </span>
          <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
            {CHROMATIC_SHARP.map((note, idx) => {
              const active = rootPc === idx;
              return (
                <button
                  key={note}
                  type="button"
                  onClick={() => handleChangeSetting(() => setRootPc(idx))}
                  className={`h-9 rounded-lg text-xs font-mono font-semibold transition-colors cursor-pointer active:scale-95 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
                    active
                      ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                      : "bg-inset text-ink-secondary hover:text-ink-primary hover:bg-elevated border-border-subtle"
                  }`}
                >
                  {note}
                </button>
              );
            })}
          </div>
        </div>

        {/* Category Filter + Scale & Tuning Selects */}
        <div className="grid grid-cols-1 md:grid-cols-[1fr_240px] gap-3 pt-1">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-1">
              {CATEGORY_ORDER.map((cat) => {
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-ink-primary text-canvas font-semibold"
                        : "bg-inset text-ink-secondary hover:text-ink-primary hover:bg-elevated"
                    }`}
                  >
                    {t.theory.categories[cat]}
                  </button>
                );
              })}
            </div>

            <label className="block">
              <span className="sr-only">{t.theory.scaleLabel}</span>
              <select
                value={scaleId}
                onChange={(e) =>
                  handleChangeSetting(() => setScaleId(e.target.value))
                }
                className="w-full h-10 px-3 rounded-lg bg-inset border border-border-subtle hover:border-border-strong text-xs sm:text-sm font-medium text-ink-primary focus:outline-none focus:ring-2 focus:ring-emerald-500/60 cursor-pointer"
              >
                {filteredScales.map((s) => (
                  <option key={s.id} value={s.id} className="bg-surface text-ink-primary">
                    {locale === "id" ? s.nameId : s.name} ({s.intervals.length}{" "}
                    {t.theory.degreesCount})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex flex-col justify-end gap-1">
            <span className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
              {t.theory.tuningLabel}
            </span>
            <select
              value={tuningId}
              onChange={(e) =>
                handleChangeSetting(() => setTuningId(e.target.value))
              }
              className="w-full h-10 px-3 rounded-lg bg-inset border border-border-subtle hover:border-border-strong text-xs font-mono text-ink-primary focus:outline-none focus:ring-2 focus:ring-emerald-500/60 cursor-pointer"
            >
              {TUNING_CATALOG.map((item) => (
                <option
                  key={item.id}
                  value={item.id}
                  className="bg-surface text-ink-primary"
                >
                  {item.shortName} ({formatTuningNotes(item.midis, true, " ")})
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Fretboard Workspace Card */}
      <div className="studio-card rounded-2xl p-3.5 sm:p-5 space-y-4">
        {/* Controls Toolbar: Box Positions | Label Mode | Playback */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Box Position Pills (wrap cleanly on mobile) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-ink-muted mr-1">
              {t.theory.positionLabel}:
            </span>
            <button
              type="button"
              onClick={() => handleChangeSetting(() => setSelectedBoxId(null))}
              className={`h-8 px-2.5 rounded-lg text-xs font-mono transition-colors cursor-pointer border ${
                selectedBoxId === null
                  ? "bg-ink-primary text-canvas border-ink-primary font-semibold"
                  : "bg-inset text-ink-secondary hover:text-ink-primary border-border-subtle"
              }`}
            >
              {t.theory.fullNeck}
            </button>
            {boxes.map((box) => {
              const active = selectedBoxId === box.id;
              return (
                <button
                  key={box.id}
                  type="button"
                  onClick={() =>
                    handleChangeSetting(() => setSelectedBoxId(box.id))
                  }
                  className={`h-8 px-2.5 rounded-lg text-xs font-mono transition-colors cursor-pointer border ${
                    active
                      ? "bg-emerald-600 text-white border-emerald-600 font-semibold shadow-xs"
                      : "bg-inset text-ink-secondary hover:text-ink-primary border-border-subtle"
                  }`}
                >
                  {box.label}
                  <span className="hidden sm:inline opacity-75 ml-1 text-[10px]">
                    ({box.startFret}-{box.endFret})
                  </span>
                </button>
              );
            })}
          </div>

          {/* Right: Notes/Intervals Toggle + Playback Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Label Mode */}
            <div className="inline-flex p-0.5 rounded-lg bg-inset border border-border-subtle">
              <button
                type="button"
                onClick={() => setLabelMode("note")}
                className={`h-7 px-2.5 rounded-md text-xs font-mono transition-colors cursor-pointer ${
                  labelMode === "note"
                    ? "bg-surface text-ink-primary font-semibold shadow-xs"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                {t.theory.showNotes}
              </button>
              <button
                type="button"
                onClick={() => setLabelMode("interval")}
                className={`h-7 px-2.5 rounded-md text-xs font-mono transition-colors cursor-pointer ${
                  labelMode === "interval"
                    ? "bg-surface text-ink-primary font-semibold shadow-xs"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                {t.theory.showIntervals}
              </button>
            </div>

            {/* Direction */}
            <select
              value={direction}
              onChange={(e) =>
                handleChangeSetting(() =>
                  setDirection(e.target.value as PlaybackDirection)
                )
              }
              aria-label="Scale playback direction"
              className="h-8 px-2 rounded-lg bg-inset border border-border-subtle text-xs font-mono text-ink-primary cursor-pointer"
            >
              <option value="up" className="bg-surface">
                {t.theory.dirUp}
              </option>
              <option value="down" className="bg-surface">
                {t.theory.dirDown}
              </option>
              <option value="up_down" className="bg-surface">
                {t.theory.dirUpDown}
              </option>
            </select>

            {/* Tempo */}
            <div className="inline-flex items-center gap-1.5 h-8 px-2 rounded-lg bg-inset border border-border-subtle text-xs font-mono">
              <input
                type="range"
                min={60}
                max={180}
                step={5}
                value={bpm}
                onChange={(e) => setBpm(Number(e.target.value))}
                aria-label="Scale tempo BPM"
                className="w-16 sm:w-20 accent-emerald-500 cursor-pointer"
              />
              <span className="tabular-nums text-ink-primary font-semibold w-12 text-right">
                {bpm}
              </span>
            </div>

            {/* Play / Stop Button */}
            <button
              type="button"
              onClick={handleTogglePlay}
              className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-mono font-semibold transition-colors cursor-pointer active:scale-95 ${
                isPlaying
                  ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/35 hover:bg-rose-500/25"
                  : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs"
              }`}
            >
              {isPlaying ? (
                <>
                  <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                  <span>{t.theory.stop}</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                  <span>{t.theory.play}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Interactive Guitar Neck */}
        <ScaleFretboard
          rows={fretboardRows}
          labelMode={labelMode}
          activeBox={activeBox}
          playingPos={playingPos}
          onPlayCell={handlePlayCell}
        />
      </div>

      {/* Theory Details Grid (2 columns desktop, stacked mobile) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Card 1: Notes, Formula & Explanation */}
        <div className="studio-card rounded-xl p-4 sm:p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold tracking-tight text-ink-primary">
              {t.theory.notesInScale}
            </h3>
            <p className="text-xs text-ink-secondary mt-1 leading-relaxed">
              {summaryText}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {scaleNotes.map((n) => (
              <div
                key={n.pitchClass}
                className={`flex flex-col items-center min-w-[46px] px-2.5 py-2 rounded-xl border font-mono ${
                  n.isRoot
                    ? "bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300"
                    : n.isBlueNote
                    ? "bg-amber-500/15 border-amber-500/50 text-amber-700 dark:text-amber-300"
                    : n.isChordTone
                    ? "bg-sky-500/10 border-sky-500/40 text-sky-700 dark:text-sky-300"
                    : "bg-inset border-border-subtle text-ink-primary"
                }`}
              >
                <span className="text-sm font-bold">{n.noteName}</span>
                <span className="text-[10px] opacity-80">{n.interval}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-border-subtle text-xs">
            <div className="p-2.5 rounded-lg bg-inset border border-border-subtle">
              <div className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                {t.theory.formulaLabel}
              </div>
              <div className="font-mono font-semibold text-ink-primary mt-0.5 tabular-nums">
                {stepFormula}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-inset border border-border-subtle">
              <div className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                {t.theory.moodLabel}
              </div>
              <div className="font-medium text-ink-primary mt-0.5">
                {moodText}
              </div>
            </div>
          </div>

          <div className="text-[11px] font-mono text-ink-muted">
            <strong className="text-ink-secondary">{t.theory.genresLabel}:</strong>{" "}
            {activeScale.genres}
          </div>
        </div>

        {/* Card 2: Playable Diatonic Chords */}
        <div className="studio-card rounded-xl p-4 sm:p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold tracking-tight text-ink-primary">
              {t.theory.chordsTitle}
            </h3>
            <p className="text-xs text-ink-secondary mt-0.5">
              {t.theory.chordsSubtitle}
            </p>
          </div>

          {diatonicChords.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {diatonicChords.map((c) => (
                <button
                  key={`${c.degree}-${c.chord}`}
                  type="button"
                  onClick={() => guitarSynth.playChord(c.chord, 1.8)}
                  className="flex flex-col items-start p-2.5 rounded-xl bg-inset hover:bg-elevated border border-border-subtle hover:border-emerald-500/45 transition-colors cursor-pointer active:scale-95 text-left group"
                >
                  <div className="w-full flex items-center justify-between text-[10px] font-mono text-ink-muted">
                    <span>{c.degree}</span>
                    <Volume2
                      className="w-3 h-3 opacity-50 group-hover:opacity-100 group-hover:text-emerald-500 transition-opacity"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="text-base font-bold font-mono text-ink-primary mt-0.5">
                    {c.chord}
                  </div>
                  <div className="text-[10px] text-ink-muted truncate max-w-full">
                    {locale === "id" ? c.roleId : c.roleEn}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-inset border border-border-subtle text-xs text-ink-secondary leading-relaxed">
              {t.theory.noChordsHint}
            </div>
          )}

          {/* Collapsible Beginner Practice Tip */}
          <div className="rounded-xl border border-border-subtle bg-inset/60 overflow-hidden">
            <button
              type="button"
              onClick={() => setTipOpen((v) => !v)}
              aria-expanded={tipOpen}
              className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-medium text-ink-primary hover:bg-elevated/60 cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Lightbulb
                  className="w-3.5 h-3.5 text-amber-500 flex-shrink-0"
                  aria-hidden="true"
                />
                <span>{t.theory.tipTitle}</span>
              </span>
              {tipOpen ? (
                <ChevronUp className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
              )}
            </button>
            {tipOpen && (
              <div className="px-3.5 pb-3 text-xs text-ink-secondary leading-relaxed border-t border-border-subtle/60 pt-2.5">
                {t.theory.tipBody}
              </div>
            )}
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
