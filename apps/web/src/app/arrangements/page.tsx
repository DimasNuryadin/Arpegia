"use client";

import React from "react";
import { useStudio } from "../../context/StudioContext";
import { ArrangementStudioPanel } from "../../components/ArrangementStudioPanel";
import { TablatureViewer } from "../../components/TablatureViewer";
import { Layers, ArrowRight } from "lucide-react";
import Link from "next/link";

export default function ArrangementsPage() {
  const {
    analysisData,
    activeArrangementId,
    setActiveArrangementId,
    setSelectedVoicingChord,
    activeTablature,
    activeTabTitle,
    currentTime,
    isPlaying,
    handleGenerateArrangement,
    handleExportFormat,
    handleUpdateTablature,
    handleSeekFromTab,
    handlePauseMainPlayer,
  } = useStudio();

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Overview Card */}
      <div className="studio-card rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 font-mono">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/12 border border-emerald-600/25 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
              <Layers className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 className="text-base sm:text-lg font-semibold tracking-tight text-ink-primary font-mono">
              Fingerstyle Arrangement Studio
            </h2>
            <span className="rounded-md bg-elevated border border-border-subtle px-2 py-0.5 text-[10px] font-mono font-medium text-ink-secondary">
              AI Polyphonic Generator
            </span>
          </div>
          <p className="text-xs text-ink-secondary max-w-2xl">
            Create solo fingerstyle variations for{" "}
            <strong className="text-ink-primary">
              &ldquo;{analysisData.metadata.filename}&rdquo;
            </strong>{" "}
            across difficulty tiers, percussive slap, and alternate tunings.
          </p>
        </div>

        <Link
          href="/transcribe"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated px-3 py-1.5 text-xs text-ink-primary hover:bg-inset transition-colors active:scale-95 self-start md:self-auto cursor-pointer"
        >
          <span>Open in Audio Player</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>

      {/* 1. Fingerstyle Arrangement Generator & Difficulty Variations */}
      <section aria-label="Fingerstyle Arrangement Controls">
        <ArrangementStudioPanel
          jobId={analysisData.job_id}
          originalTablature={analysisData.tablature}
          arrangements={analysisData.arrangements || []}
          activeArrangementId={activeArrangementId}
          onSelectArrangement={(id) => setActiveArrangementId(id)}
          onGenerateArrangement={handleGenerateArrangement}
          onSelectChordForDiagram={(chordName) =>
            setSelectedVoicingChord(chordName)
          }
        />
      </section>

      {/* 2. Interactive Tablature Viewer for the Active Arrangement Variation */}
      <section aria-label="Arrangement Tablature Viewer">
        <TablatureViewer
          jobId={analysisData.job_id}
          filename={analysisData.metadata.filename}
          activeTitle={activeTabTitle}
          activeArrangementId={activeArrangementId}
          tablature={activeTablature}
          currentTime={currentTime}
          isMainPlayerPlaying={isPlaying}
          onSeekMainPlayer={handleSeekFromTab}
          onPauseMainPlayer={handlePauseMainPlayer}
          onUpdateTablature={handleUpdateTablature}
          onExportFormat={handleExportFormat}
        />
      </section>
    </div>
  );
}
