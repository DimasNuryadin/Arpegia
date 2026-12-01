"use client";

import React, { useMemo, useRef, useState } from "react";
import { GUITAR_CHORD_VOICINGS } from "../lib/mock-data";
import { Guitar, Volume2, Sparkles } from "lucide-react";
import { guitarSynth } from "../lib/synth";

export interface ActiveFretNote {
  string: number; // 1 (High e) to 6 (Low E)
  fret: number; // 0 (open string) to 24
  midi?: number;
  note_name?: string;
  technique?: string;
  voice?: string;
}

interface GuitarFretboardProps {
  chordName?: string;
  activeNotes?: ActiveFretNote[];
  tuning?: string[]; // 6 elements from Low E to High e, e.g. ["E2", "A2", "D3", "G3", "B3", "E4"]
  capo?: number;
  fretCount?: number;
  interactive?: boolean;
}

// Standard Guitar String Configuration (String 1 = High e, String 6 = Low E)
const STRINGS_DEF = [
  { stringNum: 1, name: "e", baseMidi: 64, thicknessPx: 1.25 },
  { stringNum: 2, name: "B", baseMidi: 59, thicknessPx: 1.5 },
  { stringNum: 3, name: "G", baseMidi: 55, thicknessPx: 1.75 },
  { stringNum: 4, name: "D", baseMidi: 50, thicknessPx: 2.1 },
  { stringNum: 5, name: "A", baseMidi: 45, thicknessPx: 2.5 },
  { stringNum: 6, name: "E", baseMidi: 40, thicknessPx: 2.9 },
];

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

const SINGLE_DOT_FRETS = [3, 5, 7, 9, 15, 17, 19, 21];
const DOUBLE_DOT_FRETS = [12, 24];

function getPitchInfo(stringNum: number, fret: number) {
  const strDef = STRINGS_DEF.find((s) => s.stringNum === stringNum) || STRINGS_DEF[0];
  const midi = strDef.baseMidi + fret;
  const noteName = NOTE_NAMES[midi % 12];
  const octave = Math.floor(midi / 12) - 1;
  return {
    midi,
    noteName,
    fullPitch: `${noteName}${octave}`,
  };
}

export function GuitarFretboard({
  chordName,
  activeNotes = [],
  tuning,
  capo = 0,
  fretCount = 17,
  interactive = true,
}: GuitarFretboardProps) {
  const fretScrollRef = useRef<HTMLDivElement>(null);
  const [displayMode, setDisplayMode] = useState<"fret" | "pitch" | "both">("both");
  const [clickedFeedback, setClickedFeedback] = useState<{
    string: number;
    fret: number;
    pitch: string;
  } | null>(null);

  // Fallback to static chord voicing if no active live notes from playback
  const staticVoicingNotes = useMemo(() => {
    if (!chordName || (activeNotes && activeNotes.length > 0)) return null;

    let v = GUITAR_CHORD_VOICINGS[chordName];
    if (!v) {
      const base = chordName.split("/")[0].trim();
      v = GUITAR_CHORD_VOICINGS[base];
    }
    if (!v) return null;

    // v.frets is [6th, 5th, 4th, 3rd, 2nd, 1st]
    const notes: ActiveFretNote[] = [];
    v.frets.forEach((fretVal, idx) => {
      const strNum = 6 - idx; // 0 -> 6, 5 -> 1
      if (typeof fretVal === "number" && fretVal >= 0) {
        notes.push({
          string: strNum,
          fret: fretVal,
          voice: strNum > 4 ? "bass" : "melody",
        });
      }
    });
    return { voicing: v, notes };
  }, [chordName, activeNotes]);

  // Combined notes to display (priority: active live playback notes -> static chord notes)
  const currentNotes = useMemo(() => {
    if (activeNotes && activeNotes.length > 0) {
      return activeNotes;
    }
    if (staticVoicingNotes) {
      return staticVoicingNotes.notes;
    }
    return [];
  }, [activeNotes, staticVoicingNotes]);

  // Map of active notes by string
  const notesByString = useMemo(() => {
    const map = new Map<number, ActiveFretNote[]>();
    for (const n of currentNotes) {
      const list = map.get(n.string) || [];
      list.push(n);
      map.set(n.string, list);
    }
    return map;
  }, [currentNotes]);

  // Handle clicking a fret cell to trigger immediate note playback
  const handleFretClick = (stringNum: number, fret: number) => {
    if (!interactive) return;

    const pitch = getPitchInfo(stringNum, fret);
    setClickedFeedback({ string: stringNum, fret, pitch: pitch.fullPitch });

    try {
      guitarSynth.playTabNote(
        {
          string: stringNum,
          fret,
          midi: pitch.midi,
          duration: 0.9,
          technique: "normal",
        },
        tuning,
        capo
      );
    } catch (err) {
      console.warn("Fretboard audio notice:", err);
    }

    setTimeout(() => {
      setClickedFeedback((prev) =>
        prev?.string === stringNum && prev?.fret === fret ? null : prev
      );
    }, 600);
  };

  const scrollToFretZone = (pixels: number) => {
    fretScrollRef.current?.scrollTo({ left: pixels, behavior: "smooth" });
  };

  return (
    <div className="studio-card w-full rounded-xl p-4 sm:p-5 space-y-4">
      {/* Header: Title, Live Status & Display Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/12 border border-emerald-600/25 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
            <Guitar className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold text-ink-primary">
                Interactive Guitar Fretboard
              </h3>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-elevated text-ink-secondary border border-border-subtle">
                {fretCount} Frets
              </span>
            </div>
            <p className="text-[11px] text-ink-secondary">
              Synced to live tab playback · click any fret to audition
            </p>
          </div>
        </div>

        {/* Action Controls: Display Mode & Live Status */}
        <div className="flex items-center gap-2 flex-wrap">
          {clickedFeedback ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/12 border border-emerald-600/25 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-mono font-semibold">
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                S{clickedFeedback.string} Fret {clickedFeedback.fret} ({clickedFeedback.pitch})
              </span>
            </div>
          ) : currentNotes.length > 0 ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-elevated border border-border-subtle text-ink-primary text-xs font-mono font-medium">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>
                {currentNotes.length} Note{currentNotes.length > 1 ? "s" : ""} Active
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1 text-[11px] font-mono text-ink-muted px-2 py-0.5">
              <span>Ready</span>
            </div>
          )}

          {/* Toggle Display Label (Fret / Pitch / Both) */}
          <div className="flex items-center rounded-lg border border-border-subtle bg-inset p-0.5 text-[11px] font-mono">
            <button
              type="button"
              onClick={() => setDisplayMode("fret")}
              className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                displayMode === "fret"
                  ? "bg-surface text-ink-primary font-semibold shadow-xs"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
              title="Show fret numbers"
            >
              Fret #
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode("pitch")}
              className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                displayMode === "pitch"
                  ? "bg-surface text-ink-primary font-semibold shadow-xs"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
              title="Show pitch names"
            >
              Pitch
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode("both")}
              className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                displayMode === "both"
                  ? "bg-surface text-ink-primary font-semibold shadow-xs"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
              title="Show both fret and pitch"
            >
              Both
            </button>
          </div>
        </div>
      </div>

      {/* Sub-header: Quick Navigation Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono text-ink-muted">Zone:</span>
          <div className="flex items-center gap-1 text-[11px] font-mono">
            <button
              type="button"
              onClick={() => scrollToFretZone(0)}
              className="px-2 py-0.5 rounded-md bg-elevated hover:bg-inset text-ink-secondary hover:text-ink-primary border border-border-subtle cursor-pointer active:scale-95 transition-colors"
            >
              0–4
            </button>
            <button
              type="button"
              onClick={() => scrollToFretZone(280)}
              className="px-2 py-0.5 rounded-md bg-elevated hover:bg-inset text-ink-secondary hover:text-ink-primary border border-border-subtle cursor-pointer active:scale-95 transition-colors"
            >
              5–8
            </button>
            <button
              type="button"
              onClick={() => scrollToFretZone(560)}
              className="px-2 py-0.5 rounded-md bg-elevated hover:bg-inset text-ink-secondary hover:text-ink-primary border border-border-subtle cursor-pointer active:scale-95 transition-colors"
            >
              9–12
            </button>
            <button
              type="button"
              onClick={() => scrollToFretZone(840)}
              className="px-2 py-0.5 rounded-md bg-elevated hover:bg-inset text-ink-secondary hover:text-ink-primary border border-border-subtle cursor-pointer active:scale-95 transition-colors"
            >
              13–{fretCount}
            </button>
          </div>
        </div>

        <div className="text-[11px] font-mono text-ink-muted hidden sm:flex items-center gap-3">
          <span>
            <span className="text-amber-500 font-bold">●</span> Bass
          </span>
          <span>
            <span className="text-sky-500 font-bold">●</span> Melody
          </span>
          <span>
            <span className="text-emerald-500 font-bold">○</span> Open
          </span>
        </div>
      </div>

      {/* Horizontal Scrollable Guitar Neck */}
      <div
        ref={fretScrollRef}
        className="w-full max-w-full overflow-x-auto py-1 scroll-smooth select-none touch-pan-x no-scrollbar"
      >
        <div
          className="min-w-[920px] border border-border-subtle rounded-xl p-4 relative"
          style={{ backgroundColor: "var(--fret-wood)" }}
        >
          {/* Bone Nut (Fret 0 Boundary) */}
          <div
            className="absolute top-4 bottom-7 left-[86px] w-1.5 rounded-[2px] z-20 pointer-events-none"
            style={{ backgroundColor: "var(--fret-nut)" }}
          />

          {/* 6 Guitar Strings & Fret Cells */}
          <div className="relative pl-[78px]">
            {/* The 6 Strings (High e on top -> Low E on bottom) */}
            <div className="space-y-4 py-2 relative">
              {STRINGS_DEF.map((strDef) => {
                const strNum = strDef.stringNum;
                const activeOnString = notesByString.get(strNum) || [];
                const isOpenStringActive = activeOnString.some((n) => n.fret === 0);
                const openPitch = getPitchInfo(strNum, 0);

                return (
                  <div
                    key={strNum}
                    className="relative flex items-center h-5 group/string"
                  >
                    {/* String Label & Nut Indicator on the Left */}
                    <div className="absolute -left-[76px] flex items-center gap-1.5 w-[70px] z-30 font-mono">
                      <span className="text-xs font-bold text-ink-primary w-3 text-right">
                        {strDef.name}
                      </span>
                      <span className="text-[10px] text-ink-muted w-2.5">
                        {strNum}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleFretClick(strNum, 0)}
                        title={`Nut (Fret 0): Open ${strDef.name}-string (${openPitch.fullPitch})`}
                        className={`flex items-center justify-center h-5 w-5 rounded-md border text-[10px] font-bold cursor-pointer transition-colors active:scale-95 ${
                          isOpenStringActive
                            ? "bg-emerald-500 text-white border-emerald-400 ring-2 ring-emerald-500/35"
                            : "border-border-strong bg-surface text-ink-secondary hover:text-ink-primary hover:bg-elevated"
                        }`}
                      >
                        {isOpenStringActive ? (
                          "○"
                        ) : (
                          <span className="text-[9px]">{openPitch.noteName}</span>
                        )}
                      </button>
                    </div>

                    {/* Physical String Line */}
                    <div
                      className="w-full pointer-events-none"
                      style={{
                        height: `${strDef.thicknessPx}px`,
                        backgroundColor: "var(--fret-string)",
                      }}
                    />

                    {/* Interactive Fret Cells along this string */}
                    <div className="absolute inset-0 flex">
                      {Array.from({ length: fretCount }).map((_, fIdx) => {
                        const fret = fIdx + 1;
                        const noteActive = activeOnString.find((n) => n.fret === fret);
                        const isClicked =
                          clickedFeedback?.string === strNum &&
                          clickedFeedback?.fret === fret;
                        const pitch = getPitchInfo(strNum, fret);

                        return (
                          <button
                            key={fret}
                            type="button"
                            onClick={() => handleFretClick(strNum, fret)}
                            title={`String ${strNum} (${strDef.name}), Fret ${fret}: ${pitch.fullPitch} - Click to play`}
                            className={`flex-1 h-full flex items-center justify-center relative cursor-pointer group/fret hover:bg-emerald-500/8 transition-colors ${
                              isClicked ? "bg-emerald-500/15" : ""
                            }`}
                          >
                            {!noteActive && !isClicked && interactive && (
                              <div className="pointer-events-none opacity-0 group-hover/fret:opacity-100 transition-opacity duration-75 relative z-10 flex items-center justify-center rounded-full px-1.5 h-5 min-w-[26px] text-[10px] font-mono font-bold bg-surface text-ink-primary border border-border-strong shadow-xs">
                                {displayMode === "fret" && fret}
                                {displayMode === "pitch" && pitch.noteName}
                                {displayMode === "both" && `${fret}:${pitch.noteName}`}
                              </div>
                            )}

                            {(noteActive || isClicked) && (
                              <div
                                className={`relative z-20 flex items-center justify-center rounded-full font-mono font-bold shadow-xs transition-transform ${
                                  displayMode === "both"
                                    ? "px-1.5 h-5 min-w-[26px] text-[10px]"
                                    : "h-5 w-5 text-[10px]"
                                } ${
                                  strNum >= 5
                                    ? "bg-amber-500 text-zinc-950 ring-2 ring-amber-400/40"
                                    : strNum <= 2
                                    ? "bg-sky-500 text-zinc-950 ring-2 ring-sky-400/40"
                                    : "bg-emerald-500 text-white ring-2 ring-emerald-400/40"
                                }`}
                              >
                                {displayMode === "fret" && fret}
                                {displayMode === "pitch" && pitch.noteName}
                                {displayMode === "both" && `${fret}:${pitch.noteName}`}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Fret Wires, Inlays & Fret Numbers */}
            <div className="absolute top-0 bottom-0 right-0 left-[78px] flex pointer-events-none">
              {Array.from({ length: fretCount }).map((_, fIdx) => {
                const fretNum = fIdx + 1;
                const isSingleDot = SINGLE_DOT_FRETS.includes(fretNum);
                const isDoubleDot = DOUBLE_DOT_FRETS.includes(fretNum);

                return (
                  <div
                    key={fretNum}
                    className="flex-1 relative flex flex-col justify-end items-center pb-0"
                    style={{ borderRight: "1px solid var(--fret-wire)" }}
                  >
                    {isSingleDot && (
                      <div
                        className="absolute top-[50%] -translate-y-1/2 w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: "var(--fret-inlay)" }}
                      />
                    )}

                    {isDoubleDot && (
                      <div className="absolute top-[50%] -translate-y-1/2 flex gap-2">
                        <div
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: "var(--fret-inlay)" }}
                        />
                        <div
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: "var(--fret-inlay)" }}
                        />
                      </div>
                    )}

                    <span
                      className={`text-[10px] font-mono mt-3 ${
                        isDoubleDot
                          ? "text-emerald-600 dark:text-emerald-400 font-bold"
                          : isSingleDot
                          ? "text-ink-secondary font-medium"
                          : "text-ink-muted"
                      }`}
                    >
                      {fretNum}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
