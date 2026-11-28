"use client";

import React, { useMemo, useRef, useState } from "react";
import { GUITAR_CHORD_VOICINGS } from "../lib/mock-data";
import { Guitar, Volume2, Sparkles, Hash, Music2, Check } from "lucide-react";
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
  { stringNum: 1, name: "e", baseMidi: 64, thickness: "h-[1.5px] bg-stone-300" }, // High E
  { stringNum: 2, name: "B", baseMidi: 59, thickness: "h-[1.8px] bg-stone-300" },
  { stringNum: 3, name: "G", baseMidi: 55, thickness: "h-[2.0px] bg-amber-200/70" },
  { stringNum: 4, name: "D", baseMidi: 50, thickness: "h-[2.3px] bg-amber-300/80" },
  { stringNum: 5, name: "A", baseMidi: 45, thickness: "h-[2.7px] bg-stone-400" },
  { stringNum: 6, name: "E", baseMidi: 40, thickness: "h-[3.2px] bg-stone-400" }, // Low E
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
  fretCount = 17, // 17 frets standard: perfectly covers 0-14 in fingerstyle tabs like Isn't She Lovely!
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

  // Handle clicking a fret cell to trigger immediate acoustic/electric note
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
    <div className="w-full rounded-2xl border border-white/[0.08] bg-zinc-950/90 p-4 sm:p-5 shadow-2xl space-y-4 font-mono">
      {/* Header: Title, Live Status & Display Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-400">
            <Guitar className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                Interactive Guitar Fretboard
              </h3>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-amber-300 border border-white/[0.08]">
                {fretCount} Frets
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">
              Sinkronisasi nada live dari tab &amp; klik fretboard untuk memainkan nada.
            </p>
          </div>
        </div>

        {/* Action Controls: Display Mode & Live Status */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Active Note Feedback HUD */}
          {clickedFeedback ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold animate-pulse">
              <Volume2 className="w-3.5 h-3.5" />
              <span>
                S{clickedFeedback.string} Fret {clickedFeedback.fret} ({clickedFeedback.pitch})
              </span>
            </div>
          ) : currentNotes.length > 0 ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {currentNotes.length} Note{currentNotes.length > 1 ? "s" : ""} Active
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1 text-[11px] text-zinc-500 px-2 py-0.5">
              <span>Siap Dimainkan</span>
            </div>
          )}

          {/* Toggle Display Label (Fret / Pitch / Both) */}
          <div className="flex items-center rounded-lg border border-white/[0.08] bg-zinc-900 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setDisplayMode("fret")}
              className={`px-2 py-0.5 rounded transition cursor-pointer ${
                displayMode === "fret"
                  ? "bg-zinc-800 text-zinc-100 font-semibold shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
              title="Tampilkan Nomor Fret"
            >
              Fret #
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode("pitch")}
              className={`px-2 py-0.5 rounded transition cursor-pointer ${
                displayMode === "pitch"
                  ? "bg-zinc-800 text-zinc-100 font-semibold shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
              title="Tampilkan Nama Not (Pitch)"
            >
              Not (Pitch)
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode("both")}
              className={`px-2 py-0.5 rounded transition cursor-pointer ${
                displayMode === "both"
                  ? "bg-zinc-800 text-zinc-100 font-semibold shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
              title="Tampilkan Keduanya"
            >
              Kedua
            </button>
          </div>
        </div>
      </div>

      {/* Sub-header: Quick Navigation Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-zinc-500">Navigasi Fret:</span>
          <div className="flex items-center gap-1 text-[10px]">
            <button
              type="button"
              onClick={() => scrollToFretZone(0)}
              className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-white/[0.06] cursor-pointer active:scale-95 transition"
            >
              Nut (0–4)
            </button>
            <button
              type="button"
              onClick={() => scrollToFretZone(280)}
              className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-white/[0.06] cursor-pointer active:scale-95 transition"
            >
              Frets 5–8
            </button>
            <button
              type="button"
              onClick={() => scrollToFretZone(560)}
              className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-white/[0.06] cursor-pointer active:scale-95 transition"
            >
              Frets 9–12
            </button>
            <button
              type="button"
              onClick={() => scrollToFretZone(840)}
              className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-white/[0.06] cursor-pointer active:scale-95 transition"
            >
              Frets 13–{fretCount}
            </button>
          </div>
        </div>

        <div className="text-[11px] text-zinc-500 hidden sm:block">
          <span className="text-amber-400 font-bold">●</span> Bass &nbsp;
          <span className="text-sky-400 font-bold">●</span> Melody &nbsp;
          <span className="text-emerald-400 font-bold">○</span> Open Ring
        </div>
      </div>

      {/* Horizontal Scrollable Guitar Neck */}
      <div
        ref={fretScrollRef}
        className="overflow-x-auto py-1 scroll-smooth select-none no-scrollbar"
      >
        <div className="min-w-[920px] bg-[#101216] border border-white/[0.08] rounded-xl p-4 shadow-inner relative">
          {/* Bone Nut (Fret 0 Boundary) */}
          <div className="absolute top-4 bottom-7 left-[86px] w-2 bg-gradient-to-r from-stone-300 via-stone-100 to-stone-300 rounded-[2px] shadow-[0_0_8px_rgba(255,255,255,0.2)] z-20 pointer-events-none" />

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
                    <div className="absolute -left-[76px] flex items-center gap-1.5 w-[70px] z-30">
                      <span className="text-xs font-bold text-zinc-300 w-3 text-right">
                        {strDef.name}
                      </span>
                      <span className="text-[10px] text-zinc-500 w-2.5">
                        {strNum}
                      </span>

                      {/* Nut Open Note Trigger Button */}
                      <button
                        type="button"
                        onClick={() => handleFretClick(strNum, 0)}
                        title={`Nut (Fret 0): Open ${strDef.name}-string (${openPitch.fullPitch})`}
                        className={`flex items-center justify-center h-5 w-5 rounded-md border text-[10px] font-bold cursor-pointer transition active:scale-95 ${
                          isOpenStringActive
                            ? "bg-emerald-400 text-zinc-950 border-emerald-300 shadow-[0_0_10px_rgba(52,211,153,0.8)] ring-2 ring-emerald-400/40 animate-pulse"
                            : "border-white/[0.1] bg-zinc-900/90 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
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
                      className={`w-full ${strDef.thickness} shadow-[0_1px_2px_rgba(0,0,0,0.8)] pointer-events-none`}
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
                            className={`flex-1 h-full flex items-center justify-center relative cursor-pointer group/fret hover:bg-white/[0.04] transition-colors ${
                              isClicked ? "bg-amber-400/20" : ""
                            }`}
                          >
                            {/* Hover Fret Wire Subtle Guide */}
                            <span className="absolute inset-y-0 right-0 w-[1px] bg-transparent group-hover/fret:bg-amber-400/40" />

                            {/* Dynamic Hover Ghost Note Preview (when not already active) */}
                            {!noteActive && !isClicked && interactive && (
                              <div className="pointer-events-none opacity-0 group-hover/fret:opacity-100 transition-opacity duration-75 relative z-10 flex items-center justify-center rounded-full px-1.5 h-5 min-w-[26px] text-[10px] font-bold bg-zinc-800/95 text-amber-300 border border-amber-400/50 shadow-md">
                                {displayMode === "fret" && fret}
                                {displayMode === "pitch" && pitch.noteName}
                                {displayMode === "both" && `${fret}:${pitch.noteName}`}
                              </div>
                            )}

                            {/* Active or Clicked Note Badge */}
                            {(noteActive || isClicked) && (
                              <div
                                className={`relative z-20 flex items-center justify-center rounded-full font-bold shadow-lg transition-transform animate-in zoom-in-75 duration-100 ${
                                  displayMode === "both"
                                    ? "px-1.5 h-5 min-w-[26px] text-[10px]"
                                    : "h-5 w-5 text-[10px]"
                                } ${
                                  strNum >= 5
                                    ? "bg-amber-400 text-zinc-950 shadow-amber-400/50 ring-2 ring-amber-400/40"
                                    : strNum <= 2
                                    ? "bg-sky-400 text-zinc-950 shadow-sky-400/50 ring-2 ring-sky-400/40"
                                    : "bg-emerald-400 text-zinc-950 shadow-emerald-400/50 ring-2 ring-emerald-400/40"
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

            {/* Fret Wires, Inlays & Fret Numbers (aligned to left-[78px] matching string cells) */}
            <div className="absolute top-0 bottom-0 right-0 left-[78px] flex pointer-events-none">
              {Array.from({ length: fretCount }).map((_, fIdx) => {
                const fretNum = fIdx + 1;
                const isSingleDot = SINGLE_DOT_FRETS.includes(fretNum);
                const isDoubleDot = DOUBLE_DOT_FRETS.includes(fretNum);

                return (
                  <div
                    key={fretNum}
                    className="flex-1 border-r border-zinc-700/80 relative flex flex-col justify-end items-center pb-0"
                  >
                    {/* Metallic Nickel Fret Wire */}
                    <div className="absolute right-0 top-0 bottom-0 w-[1px] bg-gradient-to-b from-stone-400 via-stone-200 to-stone-400 shadow-[0_0_2px_rgba(255,255,255,0.3)]" />

                    {/* Single Pearl Dot Inlay in Fretboard Center */}
                    {isSingleDot && (
                      <div className="absolute top-[50%] -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-stone-300/40 shadow-inner" />
                    )}

                    {/* Double Dot 12th / 24th Octave Inlay */}
                    {isDoubleDot && (
                      <div className="absolute top-[50%] -translate-y-1/2 flex gap-2">
                        <div className="w-2 h-2 rounded-full bg-amber-300/50 shadow-inner" />
                        <div className="w-2 h-2 rounded-full bg-amber-300/50 shadow-inner" />
                      </div>
                    )}

                    {/* Fret Number Label Beneath Neck */}
                    <span
                      className={`text-[10px] font-mono mt-3 ${
                        isDoubleDot
                          ? "text-amber-400 font-bold"
                          : isSingleDot
                          ? "text-zinc-300 font-medium"
                          : "text-zinc-600"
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
