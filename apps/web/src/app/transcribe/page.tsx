"use client";

import React from "react";
import { useStudio } from "../../context/StudioContext";
import { AudioUpload } from "../../components/AudioUpload";
import { MetadataCard } from "../../components/MetadataCard";
import { AudioPlayerTimeline } from "../../components/AudioPlayerTimeline";
import { TablatureViewer } from "../../components/TablatureViewer";
import { PipelineProgressTracker } from "../../components/PipelineProgressTracker";
import { Layers, Sliders, Music2 } from "lucide-react";
import Link from "next/link";

export default function TranscribePage() {
  const {
    analysisData,
    uploadedFile,
    activeChord,
    activeArrangementId,
    activeTablature,
    activeTabTitle,
    averageConfidence,
    currentTime,
    isPlaying,
    seekRequest,
    uploadState,
    showUploadZone,
    setShowUploadZone,
    handleFileSelected,
    handleSimulatePipeline,
    handleUpdateTablature,
    handleExportFormat,
    handleReset,
    handleActiveChordChange,
    handlePlaybackTimeChange,
    handleSeekFromTab,
  } = useStudio();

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
          {/* 2. Optional Collapsible Audio Upload Zone */}
          {showUploadZone && (
            <section
              aria-label="Audio Upload Zone"
              className="animate-in fade-in duration-200"
            >
              <div className="flex items-center justify-between pb-2 font-mono">
                <span className="text-xs font-medium text-zinc-400">
                  Upload Audio File (.MP3, .WAV, .FLAC)
                </span>
                <button
                  type="button"
                  onClick={() => setShowUploadZone(false)}
                  className="text-xs text-zinc-500 hover:text-zinc-300 cursor-pointer"
                >
                  Close Upload [✕]
                </button>
              </div>
              <AudioUpload
                onFileSelected={handleFileSelected}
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
              metadata={analysisData.metadata}
              chordsCount={analysisData.chords.length}
              averageConfidence={averageConfidence}
              isPlaying={isPlaying}
            />
          </section>

          {/* 4. Multi-Track Audio Player Timeline with Dual Volume Mixer */}
          <section aria-label="Audio Player with Dual Mixer & Chord Timeline">
            <AudioPlayerTimeline
              chords={analysisData.chords}
              totalDuration={analysisData.metadata.duration}
              audioFile={uploadedFile}
              onActiveChordChange={handleActiveChordChange}
              selectedChordForVoicing={activeChord}
              onSelectChordForVoicing={(chord) =>
                handleActiveChordChange(chord)
              }
              onPlaybackTimeChange={handlePlaybackTimeChange}
              seekRequest={seekRequest}
            />
          </section>

          {/* 5. Interactive Tablature Viewer & Sequencer */}
          <section aria-label="Interactive Tablature Viewer">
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

          {/* 6. Quick Navigation Footer to Sister Modules */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
            <Link
              href="/splitter"
              className="flex items-center justify-between p-3.5 rounded-xl border border-white/[0.08] bg-zinc-900/50 hover:bg-zinc-900/80 hover:border-sky-500/30 transition group cursor-pointer"
            >
              <div className="space-y-0.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-sky-400 font-semibold block">
                  Stem Separation
                </span>
                <span className="text-xs font-mono font-medium text-zinc-200 group-hover:text-white block">
                  Separate Guitar &amp; Vocals
                </span>
              </div>
              <Sliders className="w-4 h-4 text-sky-400 group-hover:translate-x-0.5 transition-transform" />
            </Link>

            <Link
              href="/tab-score"
              className="flex items-center justify-between p-3.5 rounded-xl border border-white/[0.08] bg-zinc-900/50 hover:bg-zinc-900/80 hover:border-emerald-500/30 transition group cursor-pointer"
            >
              <div className="space-y-0.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-400 font-semibold block">
                  AlphaTab Studio
                </span>
                <span className="text-xs font-mono font-medium text-zinc-200 group-hover:text-white block">
                  View Multi-Bar Sheet Score
                </span>
              </div>
              <Music2 className="w-4 h-4 text-emerald-400 group-hover:translate-x-0.5 transition-transform" />
            </Link>

            <Link
              href="/arrangements"
              className="flex items-center justify-between p-3.5 rounded-xl border border-white/[0.08] bg-zinc-900/50 hover:bg-zinc-900/80 hover:border-amber-500/30 transition group cursor-pointer"
            >
              <div className="space-y-0.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-amber-400 font-semibold block">
                  Fingerstyle Variations
                </span>
                <span className="text-xs font-mono font-medium text-zinc-200 group-hover:text-white block">
                  Create Solo Arrangements
                </span>
              </div>
              <Layers className="w-4 h-4 text-amber-400 group-hover:translate-x-0.5 transition-transform" />
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
