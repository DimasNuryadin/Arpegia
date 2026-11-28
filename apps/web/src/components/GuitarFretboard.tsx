"use client";

import React, { useMemo, useRef } from "react";
import { GUITAR_CHORD_VOICINGS } from "../lib/mock-data";
import { Guitar, Volume2 } from "lucide-react";
import { guitarSynth } from "../lib/synth";

interface GuitarFretboardProps {
  chordName: string;
}

const STRINGS = ["E", "A", "D", "G", "B", "e"];
const FRET_COUNT = 12;
const SINGLE_DOT_FRETS = [3, 5, 7, 9];
const DOUBLE_DOT_FRETS = [12];

export function GuitarFretboard({ chordName }: GuitarFretboardProps) {
  const fretScrollRef = useRef<HTMLDivElement>(null);
  const voicing = useMemo(() => {
    if (GUITAR_CHORD_VOICINGS[chordName]) {
      return GUITAR_CHORD_VOICINGS[chordName];
    }
    const base = chordName.split("/")[0].trim();
    if (GUITAR_CHORD_VOICINGS[base]) {
      return GUITAR_CHORD_VOICINGS[base];
    }
    return {
      chord: chordName,
      frets: [3, 2, 0, 0, 0, 3] as (number | "x")[],
      description: `Voicing diagram for ${chordName}`,
    };
  }, [chordName]);

  const frets = voicing.frets;

  const handlePlayVoicing = () => {
    guitarSynth.playChord(chordName, 2.0);
  };

  const scrollToFretZone = (pixels: number) => {
    fretScrollRef.current?.scrollTo({ left: pixels, behavior: "smooth" });
  };

  return (
    <div className="studio-card w-full rounded-xl p-4 sm:p-5 space-y-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
        <div className="flex items-center gap-2">
          <Guitar className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <h3 className="text-xs font-semibold text-ink-primary">
            12-Fret Neck Visualizer
          </h3>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-sm font-bold font-mono text-ink-primary">
            {voicing.chord}
          </span>
          <button
            type="button"
            onClick={handlePlayVoicing}
            title="Strum this voicing"
            className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg bg-elevated hover:bg-inset text-ink-primary border border-border-subtle transition-colors cursor-pointer active:scale-[0.98]"
          >
            <Volume2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Strum</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
        <p className="truncate max-w-md font-mono text-[11px]">
          {voicing.description || `Fretboard placement for ${voicing.chord}`}
        </p>

        <div className="flex items-center gap-1.5 text-[11px] font-mono">
          <span className="text-ink-muted hidden sm:inline">Zone:</span>
          <button
            type="button"
            onClick={() => scrollToFretZone(0)}
            className="px-2 py-1 rounded-md bg-elevated hover:bg-inset text-ink-secondary hover:text-ink-primary border border-border-subtle cursor-pointer"
          >
            0–4
          </button>
          <button
            type="button"
            onClick={() => scrollToFretZone(220)}
            className="px-2 py-1 rounded-md bg-elevated hover:bg-inset text-ink-secondary hover:text-ink-primary border border-border-subtle cursor-pointer"
          >
            5–8
          </button>
          <button
            type="button"
            onClick={() => scrollToFretZone(440)}
            className="px-2 py-1 rounded-md bg-elevated hover:bg-inset text-ink-secondary hover:text-ink-primary border border-border-subtle cursor-pointer"
          >
            9–12
          </button>
        </div>
      </div>

      {/* Horizontal Fretboard Container */}
      <div
        ref={fretScrollRef}
        className="overflow-x-auto py-1 touch-pan-x"
      >
        <div
          className="min-w-[620px] rounded-lg border border-border-subtle p-4 relative select-none"
          style={{ backgroundColor: "var(--fret-wood)" }}
        >
          {/* Nut line */}
          <div
            className="absolute top-10 bottom-6 left-12 w-1.5 rounded-xs"
            style={{ backgroundColor: "var(--fret-nut)" }}
          />

          {/* Fretboard Grid */}
          <div className="relative pl-14">
            <div className="space-y-4 py-2">
              {[5, 4, 3, 2, 1, 0].map((stringIdx) => {
                const fretVal = frets[stringIdx];
                const stringName = STRINGS[stringIdx];

                return (
                  <div
                    key={stringIdx}
                    className="relative flex items-center h-4"
                  >
                    <div className="absolute -left-12 flex items-center gap-1.5 w-10 text-[11px] font-mono font-semibold">
                      <span className="text-ink-secondary w-3">{stringName}</span>
                      <span
                        className={`text-xs ${
                          fretVal === "x"
                            ? "text-rose-600 dark:text-rose-400 font-bold"
                            : fretVal === 0
                            ? "text-emerald-600 dark:text-emerald-400 font-bold"
                            : "text-ink-muted"
                        }`}
                      >
                        {fretVal === "x" ? "×" : fretVal === 0 ? "○" : "•"}
                      </span>
                    </div>

                    {/* String Wire */}
                    <div
                      className="w-full"
                      style={{
                        height: stringIdx >= 3 ? "2px" : "1.25px",
                        backgroundColor: "var(--fret-string)",
                      }}
                    />

                    {/* Fret Finger Dot */}
                    {typeof fretVal === "number" && fretVal > 0 && (
                      <div
                        className="absolute flex items-center justify-center w-5 h-5 rounded-full bg-emerald-600 dark:bg-emerald-500 text-white font-bold font-mono text-[10px] shadow-xs -translate-x-1/2 z-10"
                        style={{
                          left: `${((fretVal - 0.5) / FRET_COUNT) * 100}%`,
                        }}
                      >
                        {fretVal}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Vertical Frets & Inlays */}
            <div className="absolute inset-0 flex pointer-events-none">
              {Array.from({ length: FRET_COUNT }).map((_, i) => {
                const fretNum = i + 1;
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
                        className="absolute top-[48%] -translate-y-1/2 w-2 h-2 rounded-full"
                        style={{ backgroundColor: "var(--fret-inlay)" }}
                      />
                    )}
                    {isDoubleDot && (
                      <div className="absolute top-[48%] -translate-y-1/2 flex gap-1">
                        <div
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: "var(--fret-inlay)" }}
                        />
                        <div
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: "var(--fret-inlay)" }}
                        />
                      </div>
                    )}

                    <span className="text-[10px] font-mono text-ink-muted mt-2">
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
