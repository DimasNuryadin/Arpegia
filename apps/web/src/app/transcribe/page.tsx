"use client";

import React, { useMemo, useState, useCallback } from "react";
import { useStudio } from "../../context/StudioContext";
import { AudioUpload } from "../../components/AudioUpload";
import { MetadataCard } from "../../components/MetadataCard";
import { AudioPlayerTimeline } from "../../components/AudioPlayerTimeline";
import { ChordVoicingDiagram } from "../../components/ChordVoicingDiagram";
import { TablatureViewer } from "../../components/TablatureViewer";
import { PipelineProgressTracker } from "../../components/PipelineProgressTracker";
import {
  resolveDynamicChordDiagram,
  simplifyChordToTriad,
  suggestBestCapo,
  transposeChord,
  transposeNoteName,
} from "../../lib/chord-transposer";
import {
  consolidateChordsByStability,
  type ChordStabilityMode,
} from "../../lib/chord-stability";
import { resolveChordDiagram } from "../../lib/mock-data";
import {
  Layers,
  Sliders,
  Music2,
  AlertCircle,
  RefreshCw,
  Play,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
  FileAudio,
  Zap,
} from "lucide-react";
import Link from "next/link";
import type { ChordData } from "../../types";

function formatKeySignature(keySig: string, semitones: number): string {
  if (!keySig || semitones === 0) return keySig;
  const match = keySig.trim().match(/^([A-G][#b]?)(.*)$/);
  if (!match) return keySig;
  const shiftedRoot = transposeNoteName(match[1], semitones, false);
  return `${shiftedRoot}${match[2]}`;
}

function transformChordForUi(
  chordName: string,
  transposeSemitones: number,
  capoFret: number,
  simplifyChords: boolean
): string {
  if (!chordName || chordName.trim().toUpperCase() === "N") return "N";
  const netShift = transposeSemitones - capoFret;
  const shifted = netShift !== 0 ? transposeChord(chordName, netShift) : chordName;
  return simplifyChords ? simplifyChordToTriad(shifted) : shifted;
}

export default function TranscribePage() {
  const {
    analysisData,
    uploadedFile,
    activeChord,
    selectedVoicingChord,
    setSelectedVoicingChord,
    activeArrangementId,
    activeTablature,
    activeTabTitle,
    averageConfidence,
    currentTime,
    isPlaying,
    seekRequest,
    pauseRequest,
    uploadState,
    showUploadZone,
    setShowUploadZone,
    handleFileSelected,
    handleRetryAnalysis,
    handleExtractFullTab,
    handleOpenDemoMode,
    handleSimulatePipeline,
    handleUpdateTablature,
    handleExportFormat,
    handleReset,
    handleActiveChordChange,
    handlePlaybackTimeChange,
    handleSeekFromTab,
    handlePauseMainPlayer,
  } = useStudio();

  // Chord AI interactive musician controls (scoped to analysisData.job_id so new tracks reset cleanly)
  const [musicianSettings, setMusicianSettings] = useState<{
    jobId: string;
    transpose: number;
    capo: number;
  }>({ jobId: analysisData.job_id, transpose: 0, capo: 0 });
  const [simplifyChords, setSimplifyChords] = useState<boolean>(false);
  const [stabilityMode, setStabilityMode] =
    useState<ChordStabilityMode>("balanced");

  // Consolidate chord segments according to selected stability mode (Detail / Normal / 1 Bar)
  const stabilizedChords = useMemo(() => {
    return consolidateChordsByStability(
      analysisData.chords || [],
      stabilityMode,
      {
        downbeats: analysisData.downbeats,
        bpm: analysisData.metadata.bpm,
        timeSignature: analysisData.metadata.time_signature,
        totalDuration: analysisData.metadata.duration,
      }
    );
  }, [
    analysisData.chords,
    analysisData.downbeats,
    analysisData.metadata.bpm,
    analysisData.metadata.time_signature,
    analysisData.metadata.duration,
    stabilityMode,
  ]);

  const transposeSemitones =
    musicianSettings.jobId === analysisData.job_id
      ? musicianSettings.transpose
      : 0;
  const capoFret =
    musicianSettings.jobId === analysisData.job_id ? musicianSettings.capo : 0;

  const setTransposeSemitones = useCallback(
    (next: number | ((prev: number) => number)) => {
      setMusicianSettings((prev) => {
        const curT = prev.jobId === analysisData.job_id ? prev.transpose : 0;
        const curC = prev.jobId === analysisData.job_id ? prev.capo : 0;
        const resolved = typeof next === "function" ? next(curT) : next;
        return { jobId: analysisData.job_id, transpose: resolved, capo: curC };
      });
    },
    [analysisData.job_id]
  );

  const setCapoFret = useCallback(
    (next: number | ((prev: number) => number)) => {
      setMusicianSettings((prev) => {
        const curT = prev.jobId === analysisData.job_id ? prev.transpose : 0;
        const curC = prev.jobId === analysisData.job_id ? prev.capo : 0;
        const resolved = typeof next === "function" ? next(curC) : next;
        return { jobId: analysisData.job_id, transpose: curT, capo: resolved };
      });
    },
    [analysisData.job_id]
  );

  // Transposed chords (sounding pitch before capo) for automatic Capo suggestion
  const transposedSoundingChords = useMemo(() => {
    return stabilizedChords
      .map((c) =>
        transposeSemitones !== 0
          ? transposeChord(c.chord, transposeSemitones)
          : c.chord
      )
      .filter((c) => c && c.toUpperCase() !== "N");
  }, [stabilizedChords, transposeSemitones]);

  const transposedKeySignature = useMemo(() => {
    return formatKeySignature(analysisData.metadata.key, transposeSemitones);
  }, [analysisData.metadata.key, transposeSemitones]);

  const metadataWithTransposedKey = useMemo(
    () => ({
      ...analysisData.metadata,
      key: transposedKeySignature,
    }),
    [analysisData.metadata, transposedKeySignature]
  );

  const handleSelectChordForVoicing = useCallback(
    (chord: ChordData) => {
      handleActiveChordChange(chord);
    },
    [handleActiveChordChange]
  );

  // Automatic Capo suggestion based on current transposed chords & key
  const capoSuggestion = useMemo(() => {
    return suggestBestCapo(transposedSoundingChords, transposedKeySignature);
  }, [transposedSoundingChords, transposedKeySignature]);

  // Compute displayed chord diagrams synchronized with Transpose, Capo, Stability, and Simple/Full toggle
  const displayChordDiagrams = useMemo(() => {
    const seen = new Set<string>();
    const list = [];
    for (const item of stabilizedChords) {
      const label = transformChordForUi(
        item.chord,
        transposeSemitones,
        capoFret,
        simplifyChords
      );
      if (label === "N" || seen.has(label)) continue;
      seen.add(label);
      if (transposeSemitones === 0 && capoFret === 0 && !simplifyChords) {
        list.push(resolveChordDiagram(label, analysisData.chord_diagrams));
      } else {
        list.push(resolveDynamicChordDiagram(label));
      }
    }
    return list;
  }, [
    stabilizedChords,
    analysisData.chord_diagrams,
    transposeSemitones,
    capoFret,
    simplifyChords,
  ]);

  const activeDisplayChordName = useMemo(() => {
    if (!activeChord) return null;
    return transformChordForUi(
      activeChord.chord,
      transposeSemitones,
      capoFret,
      simplifyChords
    );
  }, [activeChord, transposeSemitones, capoFret, simplifyChords]);

  const selectedDisplayVoicingChord = useMemo(() => {
    const raw = selectedVoicingChord || activeChord?.chord || "G";
    return transformChordForUi(raw, transposeSemitones, capoFret, simplifyChords);
  }, [
    selectedVoicingChord,
    activeChord?.chord,
    transposeSemitones,
    capoFret,
    simplifyChords,
  ]);

  const effectiveAnalysisMode = analysisData.analysis_mode ?? "fast_chords";
  const isSuggestedCapoApplied =
    capoSuggestion.capo > 0 && capoFret === capoSuggestion.capo;

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* 1. Pipeline Processing Stepper (Visible during active inference) */}
      {uploadState.isUploading ? (
        <section
          aria-label="Real-Time AI Pipeline Progress Stepper"
          className="animate-in fade-in duration-200 space-y-4"
        >
          <PipelineProgressTracker
            progressEvent={uploadState.currentEvent}
            overallPercent={uploadState.progress}
            currentMessage={uploadState.errorMessage}
            transport={uploadState.transport}
            fileName={uploadedFile?.name || analysisData.metadata.filename}
            isCompleted={uploadState.stage === "completed"}
            isError={uploadState.stage === "error"}
            errorMessage={
              uploadState.stage === "error"
                ? uploadState.errorMessage
                : undefined
            }
            onCancel={handleReset}
          />
        </section>
      ) : (
        <>
          {/* 1b. Explicit Backend Error Recovery Card (No silent mock fallback) */}
          {uploadState.stage === "error" && (
            <section
              role="alert"
              aria-label="Audio Analysis Error"
              className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 sm:p-5 space-y-3 animate-in fade-in duration-200"
            >
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-400">
                  <AlertCircle className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <h2 className="text-sm font-semibold tracking-tight text-rose-800 dark:text-rose-200">
                    Gagal Menganalisis Audio
                  </h2>
                  <p className="text-xs font-mono text-rose-700 dark:text-rose-300 break-words">
                    {uploadState.errorMessage ||
                      "Terjadi kesalahan saat memproses file audio di server backend."}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleRetryAnalysis}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-lg bg-ink-primary text-canvas text-xs font-semibold hover:opacity-90 active:scale-[0.97] transition-all cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Coba Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenDemoMode}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold active:scale-[0.97] transition-all cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>Buka Demo Mode</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowUploadZone(true)}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-surface hover:bg-elevated text-ink-primary border border-border-subtle text-xs font-medium active:scale-[0.97] transition-all cursor-pointer"
                >
                  <FileAudio className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Pilih File Lain</span>
                </button>
              </div>
            </section>
          )}

          {/* 2. Direct Audio Upload Zone (Shown directly on initial load when uploadedFile is not set) */}
          {showUploadZone && (
            <section
              aria-label="Audio Upload Zone"
              className="animate-in fade-in duration-200"
            >
              <div className="flex items-center justify-between gap-2 pb-2 font-mono">
                <span className="text-xs font-medium text-ink-secondary truncate">
                  Upload Audio File (.MP3, .WAV, .FLAC, .M4A, .OGG)
                </span>
                {showUploadZone && (
                  <button
                    type="button"
                    onClick={() => setShowUploadZone(false)}
                    className="text-xs text-ink-muted hover:text-ink-primary cursor-pointer flex-shrink-0"
                  >
                    Hide Upload [✕]
                  </button>
                )}
              </div>
              <AudioUpload
                onFileSelected={(file) => handleFileSelected(file, "fast_chords")}
                uploadState={uploadState}
                currentFileName={uploadedFile?.name}
                onReset={handleReset}
                onLoadDemoTrack={handleSimulatePipeline}
                onSimulatePipeline={handleSimulatePipeline}
              />
            </section>
          )}

          {/* 3. Audio Metadata Overview */}
          <section aria-label="Audio Metadata Overview">
            <MetadataCard
              metadata={metadataWithTransposedKey}
              chordsCount={
                stabilizedChords.filter(
                  (c) => c.chord && c.chord.toUpperCase() !== "N" && c.chord !== "—"
                ).length
              }
              averageConfidence={averageConfidence}
              isPlaying={isPlaying}
            />
          </section>

          {/* 4. Chord AI Musician Controls Bar: Transpose, Auto Capo, Complexity, Full Mode */}
          <section
            aria-label="Chord AI Controls"
            className="studio-card rounded-xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              {/* Transpose (-1 / +1 semitone) */}
              <div className="flex items-center gap-1.5 bg-inset border border-border-subtle rounded-lg px-2 py-1 font-mono text-xs">
                <span className="text-[11px] text-ink-muted mr-0.5">
                  Transpose
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setTransposeSemitones((s) => Math.max(-11, s - 1))
                  }
                  aria-label="Transpose down 1 semitone"
                  title="Transpose -1 semitone"
                  className="flex items-center justify-center w-7 h-7 rounded-md bg-surface hover:bg-elevated border border-border-subtle text-ink-primary active:scale-95 cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <span
                  data-testid="transpose-value"
                  className={`min-w-[34px] text-center font-bold tabular-nums ${
                    transposeSemitones !== 0
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-ink-primary"
                  }`}
                >
                  {transposeSemitones > 0
                    ? `+${transposeSemitones}`
                    : transposeSemitones}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setTransposeSemitones((s) => Math.min(11, s + 1))
                  }
                  aria-label="Transpose up 1 semitone"
                  title="Transpose +1 semitone"
                  className="flex items-center justify-center w-7 h-7 rounded-md bg-surface hover:bg-elevated border border-border-subtle text-ink-primary active:scale-95 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                {transposeSemitones !== 0 && (
                  <button
                    type="button"
                    onClick={() => setTransposeSemitones(0)}
                    aria-label="Reset transpose"
                    title="Reset transpose"
                    className="flex items-center justify-center w-7 h-7 rounded-md text-ink-muted hover:text-ink-primary hover:bg-elevated cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Automatic Capo Recommendation + Active Capo Control */}
              <div className="flex flex-wrap items-center gap-1.5 bg-inset border border-border-subtle rounded-lg px-2 py-1 font-mono text-xs">
                <span className="text-[11px] text-ink-muted">Active Capo</span>
                <button
                  type="button"
                  onClick={() => setCapoFret((c) => Math.max(0, c - 1))}
                  aria-label="Decrease capo fret"
                  className="flex items-center justify-center w-7 h-7 rounded-md bg-surface hover:bg-elevated border border-border-subtle text-ink-primary active:scale-95 cursor-pointer"
                >
                  <Minus className="w-3 h-3" aria-hidden="true" />
                </button>
                <span
                  data-testid="capo-value"
                  className={`min-w-[20px] text-center font-bold tabular-nums ${
                    capoFret > 0
                      ? "text-amber-700 dark:text-amber-300"
                      : "text-ink-primary"
                  }`}
                >
                  {capoFret}
                </span>
                <button
                  type="button"
                  onClick={() => setCapoFret((c) => Math.min(7, c + 1))}
                  aria-label="Increase capo fret"
                  className="flex items-center justify-center w-7 h-7 rounded-md bg-surface hover:bg-elevated border border-border-subtle text-ink-primary active:scale-95 cursor-pointer"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setCapoFret(
                      isSuggestedCapoApplied ? 0 : capoSuggestion.capo
                    )
                  }
                  data-testid="capo-suggestion-btn"
                  title="Terapkan saran Capo otomatis untuk bentuk chord paling nyaman"
                  className={`inline-flex items-center gap-1.5 min-h-[28px] px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors active:scale-[0.97] cursor-pointer ${
                    isSuggestedCapoApplied
                      ? "bg-amber-500/18 text-amber-800 dark:text-amber-200 border-amber-500/40 font-semibold"
                      : "bg-surface text-ink-secondary hover:text-ink-primary border-border-subtle"
                  }`}
                >
                  <Sparkles className="w-3 h-3 text-amber-500 flex-shrink-0" aria-hidden="true" />
                  <span>
                    {isSuggestedCapoApplied
                      ? `Applied · Recommended Capo ${capoSuggestion.capo}`
                      : `Recommended: ${capoSuggestion.label}`}
                  </span>
                </button>
              </div>

              {/* Simple (Triads) vs Full (7th / Slash) Complexity Toggle */}
              <div
                role="group"
                aria-label="Chord complexity display mode"
                className="inline-flex items-center bg-inset border border-border-subtle rounded-lg p-0.5 font-mono text-xs"
              >
                <button
                  type="button"
                  onClick={() => setSimplifyChords(true)}
                  aria-pressed={simplifyChords}
                  data-testid="complexity-simple-btn"
                  className={`min-h-[30px] px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    simplifyChords
                      ? "bg-ink-primary text-canvas font-semibold"
                      : "text-ink-secondary hover:text-ink-primary"
                  }`}
                >
                  Simple (Triads)
                </button>
                <button
                  type="button"
                  onClick={() => setSimplifyChords(false)}
                  aria-pressed={!simplifyChords}
                  data-testid="complexity-full-btn"
                  className={`min-h-[30px] px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    !simplifyChords
                      ? "bg-ink-primary text-canvas font-semibold"
                      : "text-ink-secondary hover:text-ink-primary"
                  }`}
                >
                  Full (7th / Slash)
                </button>
              </div>

              {/* Chord Stability Toggle: Detail / Normal / 1 Bar */}
              <div
                role="group"
                aria-label="Chord change stability mode"
                title="Atur kestabilan pergantian chord agar tidak terlalu cepat berubah"
                className="inline-flex items-center bg-inset border border-border-subtle rounded-lg p-0.5 font-mono text-xs"
              >
                <span className="hidden sm:inline text-[10px] text-ink-muted px-1.5">
                  Stability
                </span>
                {(
                  [
                    { id: "detail", label: "Detail" },
                    { id: "balanced", label: "Normal" },
                    { id: "bar", label: "1 Bar" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStabilityMode(opt.id)}
                    aria-pressed={stabilityMode === opt.id}
                    data-testid={`stability-${opt.id}-btn`}
                    className={`min-h-[30px] px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                      stabilityMode === opt.id
                        ? "bg-ink-primary text-canvas font-semibold"
                        : "text-ink-secondary hover:text-ink-primary"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Right: Fast Mode Status + Optional Full Mode Tab Extraction Button */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-inset border border-border-subtle text-[11px] font-mono text-ink-secondary">
                <Zap className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                <span>
                  {effectiveAnalysisMode === "full"
                    ? "Full Mode"
                    : "Fast Chords"}
                </span>
              </span>
              <button
                type="button"
                onClick={handleExtractFullTab}
                data-testid="extract-full-tab-btn"
                className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-lg bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-600/25 dark:border-emerald-500/30 text-xs font-medium active:scale-[0.97] transition-all cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Ekstrak Tab Lengkap (Full Mode)</span>
              </button>
            </div>
          </section>

          {/* 5. Chord AI Primary Studio Workspace: Player Timeline + Inline ChordVoicingDiagram */}
          <section
            aria-label="Chord AI Player Timeline and Inline Voicing Diagram"
            className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start"
          >
            <div className="xl:col-span-8 min-w-0">
              <AudioPlayerTimeline
                key={analysisData.job_id}
                chords={stabilizedChords}
                totalDuration={analysisData.metadata.duration}
                audioFile={uploadedFile}
                beats={analysisData.beats}
                downbeats={analysisData.downbeats}
                waveformPeaks={analysisData.waveform_peaks}
                bpm={analysisData.metadata.bpm}
                timeSignature={analysisData.metadata.time_signature}
                transposeSemitones={transposeSemitones}
                capoFret={capoFret}
                simplifyChords={simplifyChords}
                onActiveChordChange={handleActiveChordChange}
                selectedChordForVoicing={activeChord}
                onSelectChordForVoicing={handleSelectChordForVoicing}
                onPlaybackTimeChange={handlePlaybackTimeChange}
                seekRequest={seekRequest}
                pauseRequest={pauseRequest}
              />
            </div>

            <div className="xl:col-span-4 min-w-0">
              <ChordVoicingDiagram
                selectedChordName={selectedDisplayVoicingChord}
                activeChordName={activeDisplayChordName}
                chordDiagrams={displayChordDiagrams}
                tuning={activeTablature?.tuning}
                capo={capoFret}
                compact
                onSelectChord={(chordName) => {
                  // Reverse-map clicked displayed diagram chord back to original space when needed,
                  // or select directly if no shift active
                  if (transposeSemitones === 0 && capoFret === 0 && !simplifyChords) {
                    setSelectedVoicingChord(chordName);
                  } else {
                    const matchedOriginal = stabilizedChords.find(
                      (c) =>
                        transformChordForUi(
                          c.chord,
                          transposeSemitones,
                          capoFret,
                          simplifyChords
                        ).toLowerCase() === chordName.toLowerCase()
                    );
                    setSelectedVoicingChord(
                      matchedOriginal ? matchedOriginal.chord : chordName
                    );
                  }
                }}
              />
            </div>
          </section>

          {/* 6. Interactive Tablature Viewer & Sequencer */}
          <section aria-label="Interactive Tablature Viewer">
            <TablatureViewer
              jobId={analysisData.job_id}
              filename={analysisData.metadata.filename}
              activeTitle={activeTabTitle}
              activeArrangementId={activeArrangementId}
              tablature={
                capoFret !== (activeTablature.capo || 0)
                  ? { ...activeTablature, capo: capoFret }
                  : activeTablature
              }
              currentTime={currentTime}
              isMainPlayerPlaying={isPlaying}
              onSeekMainPlayer={handleSeekFromTab}
              onPauseMainPlayer={handlePauseMainPlayer}
              onUpdateTablature={handleUpdateTablature}
              onExportFormat={(fmt) => handleExportFormat(fmt, capoFret)}
            />
          </section>

          {/* 7. Quick Navigation Footer to Sister Modules */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
            <Link
              href="/splitter"
              className="studio-card flex items-center justify-between gap-3 p-3.5 rounded-xl hover:border-border-strong transition-colors group cursor-pointer min-w-0"
            >
              <div className="space-y-0.5 min-w-0">
                <span className="text-[10px] font-mono uppercase tracking-wider text-sky-600 dark:text-sky-400 font-semibold block">
                  Stem Separation
                </span>
                <span className="text-xs font-mono font-medium text-ink-primary block truncate">
                  Separate Guitar &amp; Vocals
                </span>
              </div>
              <Sliders
                className="w-4 h-4 flex-shrink-0 text-sky-600 dark:text-sky-400 group-hover:translate-x-0.5 transition-transform"
                aria-hidden="true"
              />
            </Link>

            <Link
              href="/tab-score"
              className="studio-card flex items-center justify-between gap-3 p-3.5 rounded-xl hover:border-border-strong transition-colors group cursor-pointer min-w-0"
            >
              <div className="space-y-0.5 min-w-0">
                <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-600 dark:text-emerald-400 font-semibold block">
                  AlphaTab Studio
                </span>
                <span className="text-xs font-mono font-medium text-ink-primary block truncate">
                  View Multi-Bar Sheet Score
                </span>
              </div>
              <Music2
                className="w-4 h-4 flex-shrink-0 text-emerald-600 dark:text-emerald-400 group-hover:translate-x-0.5 transition-transform"
                aria-hidden="true"
              />
            </Link>

            <Link
              href="/arrangements"
              className="studio-card flex items-center justify-between gap-3 p-3.5 rounded-xl hover:border-border-strong transition-colors group cursor-pointer min-w-0"
            >
              <div className="space-y-0.5 min-w-0">
                <span className="text-[10px] font-mono uppercase tracking-wider text-amber-600 dark:text-amber-400 font-semibold block">
                  Fingerstyle Variations
                </span>
                <span className="text-xs font-mono font-medium text-ink-primary block truncate">
                  Create Solo Arrangements
                </span>
              </div>
              <Layers
                className="w-4 h-4 flex-shrink-0 text-amber-600 dark:text-amber-400 group-hover:translate-x-0.5 transition-transform"
                aria-hidden="true"
              />
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
