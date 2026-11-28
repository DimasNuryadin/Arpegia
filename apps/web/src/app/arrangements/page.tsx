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
  } = useStudio();

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Overview Card */}
      <div className="rounded-xl border border-white/[0.08] bg-zinc-900/60 p-4 sm:p-5 backdrop-blur-md flex flex-col md:flex-row md:items-center justify-between gap-4 font-mono">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400">
              <Layers className="h-4 w-4" />
            </div>
            <h2 className="text-base sm:text-lg font-semibold tracking-tight text-zinc-100 font-mono">
              Fingerstyle Arrangement Studio
            </h2>
            <span className="rounded-md bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[10px] font-mono font-medium text-amber-300">
              AI Polyphonic Generator
            </span>
          </div>
          <p className="text-xs text-zinc-400 max-w-2xl">
            Buat variasi solo fingerstyle untuk lagu{" "}
            <strong className="text-zinc-200">
              &ldquo;{analysisData.metadata.filename}&rdquo;
            </strong>{" "}
            dengan berbagai tingkat kesulitan (Pemula, Menengah, Mahir), percussive slap, dan alternate tuning.
          </p>
        </div>

        <Link
          href="/transcribe"
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:text-white hover:bg-zinc-800 transition active:scale-95 self-start md:self-auto cursor-pointer"
        >
          <span>Buka di Player Audio</span>
          <ArrowRight className="w-3.5 h-3.5" />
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
          onUpdateTablature={handleUpdateTablature}
          onExportFormat={handleExportFormat}
        />
      </section>
    </div>
  );
}
