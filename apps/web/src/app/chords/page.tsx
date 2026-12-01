"use client";

import React from "react";
import { useStudio } from "../../context/StudioContext";
import { ChordVoicingDiagram } from "../../components/ChordVoicingDiagram";
import { GuitarFretboard } from "../../components/GuitarFretboard";
import { ImprovisationPanel } from "../../components/ImprovisationPanel";
import { BookOpen } from "lucide-react";

export default function ChordsPage() {
  const {
    analysisData,
    activeChord,
    selectedVoicingChord,
    setSelectedVoicingChord,
    activeTablature,
  } = useStudio();

  // Extract unique chord names from analysis
  const uniqueChords = Array.from(
    new Set((analysisData.chords || []).map((c) => c.chord))
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Overview Card */}
      <div className="studio-card rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 font-mono">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/12 border border-emerald-600/25 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 className="text-base sm:text-lg font-semibold tracking-tight text-ink-primary font-mono">
              Chord &amp; Fretboard Intelligence
            </h2>
            <span className="rounded-md bg-elevated border border-border-subtle px-2 py-0.5 text-[10px] font-mono font-medium text-ink-secondary">
              Harmonic Engine
            </span>
          </div>
          <p className="text-xs text-ink-secondary max-w-2xl">
            Explore alternate chord voicings, scale suggestions, and interactive fretboard mapping for{" "}
            <strong className="text-ink-primary">
              &ldquo;{analysisData.metadata.filename}&rdquo;
            </strong>{" "}
            (Key: {analysisData.metadata.key || "G Major"}).
          </p>
        </div>

        {/* Quick Chord Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 self-start md:self-auto">
          <span className="text-[10px] text-ink-muted font-mono mr-1">Chords:</span>
          {uniqueChords.slice(0, 8).map((chord) => (
            <button
              key={chord}
              type="button"
              onClick={() => setSelectedVoicingChord(chord)}
              className={`px-2.5 py-1 rounded-lg text-xs font-mono font-medium transition-colors active:scale-95 cursor-pointer border ${
                selectedVoicingChord === chord
                  ? "bg-emerald-600 text-white border-emerald-600 font-bold shadow-xs"
                  : "bg-elevated text-ink-secondary hover:text-ink-primary hover:bg-inset border-border-subtle"
              }`}
            >
              {chord}
            </button>
          ))}
        </div>
      </div>

      {/* 1. Interactive Guitar Neck */}
      <section aria-label="Interactive Guitar Neck Visualization">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-2 font-mono text-xs">
          <span className="font-semibold text-ink-primary flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            Active Fretboard Map: {selectedVoicingChord}
          </span>
          <span className="text-[11px] text-ink-muted">
            Tuning: {activeTablature?.tuning?.join(" ") || "E2 A2 D3 G3 B3 E4"}
          </span>
        </div>
        <GuitarFretboard
          chordName={selectedVoicingChord}
          tuning={activeTablature?.tuning}
          capo={activeTablature?.capo || 0}
        />
      </section>

      {/* 2. Interactive Chord Voicing Diagrams & AI Improvisation Panel */}
      <section
        aria-label="Chord Diagrams and Improvisation"
        className="grid grid-cols-1 lg:grid-cols-2 gap-5"
      >
        <ChordVoicingDiagram
          selectedChordName={selectedVoicingChord}
          activeChordName={activeChord?.chord ?? null}
          chordDiagrams={analysisData.chord_diagrams || []}
          tuning={activeTablature?.tuning}
          capo={activeTablature?.capo || 0}
          onSelectChord={(chordName) => setSelectedVoicingChord(chordName)}
        />
        <ImprovisationPanel
          improvisations={analysisData.improvisations || []}
          activeChord={activeChord}
          onSelectVoicingForDiagram={(chordName) =>
            setSelectedVoicingChord(chordName)
          }
        />
      </section>
    </div>
  );
}
