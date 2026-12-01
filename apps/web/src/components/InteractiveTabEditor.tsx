"use client";

import React, { useState, useMemo } from "react";
import {
  DEFAULT_GUITAR_TUNING,
  TabDifficulty,
  TabNote,
  TabNoteEdit,
  TabTechnique,
  VoiceRole,
} from "../types";
import {
  computeMidiAndNoteName,
  getTechniqueLabel,
  getTechniqueSymbol,
  getVoiceLabel,
  resolveNoteVoice,
} from "../lib/tab-utils";
import { guitarSynth } from "../lib/synth";
import {
  Sliders,
  Volume2,
  Check,
  X,
  ArrowUpDown,
  Loader2,
} from "lucide-react";

export interface InteractiveTabEditorProps {
  selectedNote: TabNote | null;
  measureNumber?: number;
  tuning?: string[];
  capo: number;
  difficulty: TabDifficulty;
  isSaving?: boolean;
  onSaveNoteEdit: (
    edit: TabNoteEdit,
    meta?: { capo?: number; difficulty?: TabDifficulty }
  ) => Promise<void> | void;
  onClose: () => void;
}

const TECHNIQUES: TabTechnique[] = [
  "normal",
  "hammer-on",
  "pull-off",
  "slide",
  "bend",
];

const VOICE_ROLES: VoiceRole[] = ["bass", "melody", "harmony", "percussive"];

const STRING_DESCRIPTIONS: Record<number, string> = {
  1: "1st (High E4)",
  2: "2nd (B3)",
  3: "3rd (G3)",
  4: "4th (D3)",
  5: "5th (A2)",
  6: "6th (Low E2)",
};

export function InteractiveTabEditor({
  selectedNote,
  measureNumber,
  tuning = DEFAULT_GUITAR_TUNING,
  capo,
  difficulty,
  isSaving = false,
  onSaveNoteEdit,
  onClose,
}: InteractiveTabEditorProps) {
  const [stringNum, setStringNum] = useState<number>(
    selectedNote?.string ?? 1
  );
  const [fret, setFret] = useState<number>(selectedNote?.fret ?? 0);
  const [technique, setTechnique] = useState<TabTechnique>(
    selectedNote?.technique ?? "normal"
  );
  const [voice, setVoice] = useState<VoiceRole>(
    selectedNote ? resolveNoteVoice(selectedNote) : "melody"
  );
  const [editCapo, setEditCapo] = useState<number>(capo);
  const [editDifficulty, setEditDifficulty] =
    useState<TabDifficulty>(difficulty);

  const computedPitch = useMemo(() => {
    return computeMidiAndNoteName(stringNum, fret, tuning, editCapo);
  }, [stringNum, fret, tuning, editCapo]);

  if (!selectedNote) return null;

  const handleAuditionPreview = (
    nextStr = stringNum,
    nextFret = fret,
    nextTech = technique,
    nextCapo = editCapo,
    nextVoice = voice
  ) => {
    const { midi } = computeMidiAndNoteName(nextStr, nextFret, tuning, nextCapo);
    guitarSynth.playTabNote(
      {
        string: nextStr,
        fret: nextFret,
        midi,
        duration: selectedNote.duration || 0.65,
        technique: nextTech,
        voice: nextVoice,
      },
      tuning,
      nextCapo
    );
  };

  const handleApplySave = async () => {
    await onSaveNoteEdit(
      {
        id: selectedNote.id,
        string: stringNum,
        fret,
        technique,
        voice,
      },
      {
        capo: editCapo,
        difficulty: editDifficulty,
      }
    );
  };

  return (
    <div
      className="w-full rounded-xl bg-inset border border-border-strong p-4 space-y-4"
      aria-label="Interactive Tab Note Editor"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-subtle">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-elevated text-emerald-600 dark:text-emerald-400 border border-border-subtle">
            <Sliders className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-xs font-semibold text-ink-primary">
                Note Editor
              </h4>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-surface text-ink-secondary border border-border-subtle">
                {selectedNote.id}
                {measureNumber ? ` · Bar ${measureNumber}` : ""}
              </span>
            </div>
            <p className="text-[11px] text-ink-muted font-mono tabular-nums mt-0.5">
              Onset {selectedNote.start_time.toFixed(2)}s · Duration{" "}
              {selectedNote.duration.toFixed(2)}s · Pitch{" "}
              <strong className="text-emerald-700 dark:text-emerald-400">
                {computedPitch.note_name} (MIDI {computedPitch.midi})
              </strong>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleAuditionPreview()}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-medium bg-surface hover:bg-elevated text-ink-primary border border-border-subtle transition-colors cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Audition</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close Note Editor"
            aria-label="Close Note Editor"
            className="p-1.5 rounded-lg bg-surface text-ink-muted hover:text-ink-primary border border-border-subtle cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Editor Controls Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {/* 1. String Selection */}
        <div className="space-y-2 bg-surface border border-border-subtle rounded-lg p-3">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-ink-secondary font-medium flex items-center gap-1">
              <ArrowUpDown className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
              String (1–6)
            </span>
            <span className="text-ink-primary font-semibold">
              String {stringNum}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {[1, 2, 3, 4, 5, 6].map((s) => {
              const isSelected = stringNum === s;
              const openName = tuning[6 - s] || DEFAULT_GUITAR_TUNING[6 - s];
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setStringNum(s);
                    handleAuditionPreview(s, fret, technique, editCapo);
                  }}
                  title={STRING_DESCRIPTIONS[s]}
                  className={`min-h-[34px] px-2 py-1 rounded-md text-xs font-mono font-semibold border transition-colors cursor-pointer flex items-center justify-between ${
                    isSelected
                      ? "bg-ink-primary text-canvas border-ink-primary"
                      : "bg-inset text-ink-secondary border-border-subtle hover:border-border-strong hover:text-ink-primary"
                  }`}
                >
                  <span>S{s}</span>
                  <span className="text-[10px] opacity-75">{openName}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Fret Position */}
        <div className="space-y-2 bg-surface border border-border-subtle rounded-lg p-3">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-ink-secondary font-medium">Fret (0–24)</span>
            <span className="px-2 py-0.5 rounded bg-elevated text-ink-primary border border-border-subtle font-semibold tabular-nums">
              Fret {fret} {fret === 0 ? "(Open)" : ""}
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={24}
            step={1}
            value={fret}
            aria-label="Fret Position Slider"
            onChange={(e) => {
              const nextFret = Math.max(
                0,
                Math.min(24, parseInt(e.target.value, 10) || 0)
              );
              setFret(nextFret);
              handleAuditionPreview(stringNum, nextFret, technique, editCapo);
            }}
            className="w-full h-1.5 accent-emerald-500 rounded-lg cursor-pointer"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1">
              {[0, 3, 5, 7, 10, 12].map((quickFret) => (
                <button
                  key={quickFret}
                  type="button"
                  onClick={() => {
                    setFret(quickFret);
                    handleAuditionPreview(
                      stringNum,
                      quickFret,
                      technique,
                      editCapo
                    );
                  }}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer ${
                    fret === quickFret
                      ? "bg-ink-primary text-canvas border-ink-primary font-bold"
                      : "bg-inset text-ink-secondary border-border-subtle hover:text-ink-primary"
                  }`}
                >
                  {quickFret}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const next = Math.max(0, fret - 1);
                  setFret(next);
                  handleAuditionPreview(stringNum, next, technique, editCapo);
                }}
                className="px-2 py-0.5 rounded bg-elevated hover:bg-inset text-ink-primary text-xs font-mono border border-border-subtle cursor-pointer"
              >
                -1
              </button>
              <input
                type="number"
                min={0}
                max={24}
                value={fret}
                aria-label="Fret Number Input"
                onChange={(e) => {
                  const val = Math.max(
                    0,
                    Math.min(24, parseInt(e.target.value, 10) || 0)
                  );
                  setFret(val);
                }}
                className="w-12 text-center bg-inset border border-border-subtle rounded py-0.5 text-xs font-mono text-ink-primary tabular-nums"
              />
              <button
                type="button"
                onClick={() => {
                  const next = Math.min(24, fret + 1);
                  setFret(next);
                  handleAuditionPreview(stringNum, next, technique, editCapo);
                }}
                className="px-2 py-0.5 rounded bg-elevated hover:bg-inset text-ink-primary text-xs font-mono border border-border-subtle cursor-pointer"
              >
                +1
              </button>
            </div>
          </div>
        </div>

        {/* 3. Technique, Voice & Capo */}
        <div className="space-y-2 bg-surface border border-border-subtle rounded-lg p-3">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-ink-secondary font-medium">Technique</span>
            <span className="text-ink-primary font-semibold">
              {getTechniqueLabel(technique)}
            </span>
          </div>

          <div className="flex flex-wrap gap-1">
            {TECHNIQUES.map((tech) => {
              const isSelected = technique === tech;
              const sym = getTechniqueSymbol(tech);
              return (
                <button
                  key={tech}
                  type="button"
                  onClick={() => {
                    setTechnique(tech);
                    handleAuditionPreview(stringNum, fret, tech, editCapo);
                  }}
                  className={`px-2 py-1 rounded-md text-[11px] font-mono border transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-ink-primary text-canvas border-ink-primary font-semibold"
                      : "bg-inset text-ink-secondary border-border-subtle hover:text-ink-primary"
                  }`}
                >
                  {tech}
                  {sym ? ` (${sym})` : ""}
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5 pt-1.5 border-t border-border-subtle">
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="text-ink-muted">Voice</span>
              <span className="text-ink-primary font-semibold">
                {getVoiceLabel(voice)}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
              {VOICE_ROLES.map((r) => {
                const isSelected = voice === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setVoice(r);
                      handleAuditionPreview(
                        stringNum,
                        fret,
                        technique,
                        editCapo,
                        r
                      );
                    }}
                    className={`px-1 py-1 rounded text-[10px] font-mono font-medium border transition-colors cursor-pointer capitalize ${
                      isSelected
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-inset text-ink-secondary border-border-subtle hover:text-ink-primary"
                    }`}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-border-subtle text-[11px] font-mono">
            <label className="flex items-center justify-between gap-1 text-ink-muted">
              <span>Capo</span>
              <select
                value={editCapo}
                onChange={(e) => setEditCapo(parseInt(e.target.value, 10) || 0)}
                className="bg-inset border border-border-subtle rounded px-1.5 py-0.5 text-ink-primary"
              >
                {[0, 1, 2, 3, 4, 5, 6, 7].map((c) => (
                  <option key={c} value={c}>
                    {c === 0 ? "None" : `Fret ${c}`}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center justify-between gap-1 text-ink-muted">
              <span>Tier</span>
              <select
                value={editDifficulty}
                onChange={(e) =>
                  setEditDifficulty(e.target.value as TabDifficulty)
                }
                className="bg-inset border border-border-subtle rounded px-1.5 py-0.5 text-ink-primary"
              >
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Advanced">Advanced</option>
              </select>
            </label>
          </div>
        </div>
      </div>

      {/* Bottom Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border-subtle">
        <span className="text-[11px] font-mono text-ink-muted">
          Optimistic edit with automatic ASCII regeneration
        </span>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium text-ink-secondary bg-surface hover:bg-elevated border border-border-subtle cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleApplySave}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Save Note</span>
          </button>
        </div>
      </div>
    </div>
  );
}
