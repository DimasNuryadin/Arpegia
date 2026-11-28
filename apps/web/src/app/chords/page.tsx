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
      <div className="rounded-xl border border-white/[0.08] bg-zinc-900/60 p-4 sm:p-5 backdrop-blur-md flex flex-col md:flex-row md:items-center justify-between gap-4 font-mono">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
              <BookOpen className="h-4 w-4" />
            </div>
            <h2 className="text-base sm:text-lg font-semibold tracking-tight text-zinc-100 font-mono">
              Chord &amp; Fretboard Intelligence
            </h2>
            <span className="rounded-md bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-mono font-medium text-emerald-300">
              Harmonic Engine
            </span>
          </div>
          <p className="text-xs text-zinc-400 max-w-2xl">
            Jelajahi bentuk voicing akord alternatif, skala tangga nada, dan visualisasi fretboard 24-fret untuk lagu{" "}
            <strong className="text-zinc-200">
              &ldquo;{analysisData.metadata.filename}&rdquo;
            </strong>{" "}
            (Key: {analysisData.metadata.key || "G Major"}).
          </p>
        </div>

        {/* Quick Chord Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 self-start md:self-auto">
          <span className="text-[10px] text-zinc-500 font-mono mr-1">Akord:</span>
          {uniqueChords.slice(0, 8).map((chord) => (
            <button
              key={chord}
              type="button"
              onClick={() => setSelectedVoicingChord(chord)}
              className={`px-2.5 py-1 rounded-lg text-xs font-mono font-medium transition active:scale-95 cursor-pointer ${
                selectedVoicingChord === chord
                  ? "bg-emerald-500 text-zinc-950 font-bold shadow-md shadow-emerald-500/25"
                  : "bg-zinc-800/80 text-zinc-300 hover:text-white hover:bg-zinc-700 border border-white/[0.06]"
              }`}
            >
              {chord}
            </button>
          ))}
        </div>
      </div>

      {/* 1. Interactive 24-Fret Guitar Neck */}
      <section aria-label="Interactive 24-Fret Neck Visualization">
        <div className="flex items-center justify-between mb-2 font-mono text-xs">
          <span className="font-semibold text-zinc-300 flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            Active Fretboard Map: {selectedVoicingChord}
          </span>
          <span className="text-[11px] text-zinc-500">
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
