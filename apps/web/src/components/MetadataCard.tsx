"use client";

import React from "react";
import {
  KeyRound,
  Activity,
  Clock,
  Music,
  CheckCircle2,
  Layers,
} from "lucide-react";
import { SongMetadata } from "../types";

interface MetadataCardProps {
  metadata: SongMetadata;
  chordsCount: number;
  averageConfidence: number;
  isPlaying: boolean;
}

export const MetadataCard = React.memo(function MetadataCard({
  metadata,
  chordsCount,
  averageConfidence,
  isPlaying,
}: MetadataCardProps) {
  const beatIntervalMs =
    metadata.bpm > 0 ? Math.max(180, Math.round((60 / metadata.bpm) * 1000)) : 600;

  const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const tenths = Math.floor((seconds % 1) * 10);
    return `${mins.toString().padStart(2, "0")}:${secs
      .toString()
      .padStart(2, "0")}.${tenths}`;
  };

  return (
    <div className="studio-card w-full rounded-xl p-4 sm:p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3.5 border-b border-border-subtle mb-4">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0" />
          <h2 className="text-sm font-semibold tracking-tight text-ink-primary">
            Song Metadata &amp; Telemetry
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono text-ink-secondary">
          <span className="truncate max-w-[160px] sm:max-w-xs text-ink-primary font-medium">
            {metadata.filename}
          </span>
          <span className="inline-flex items-center gap-1">
            <Layers className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>{chordsCount} chords</span>
          </span>
          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {chordsCount > 0
                ? `${(averageConfidence * 100).toFixed(0)}% conf`
                : "—"}
            </span>
          </span>
        </div>
      </div>

      {/* 4 Primary Metadata Tiles */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-inset border border-border-subtle rounded-lg p-3.5 min-w-0">
          <div className="flex items-center justify-between text-ink-secondary mb-1.5">
            <span className="text-xs font-medium truncate">Key</span>
            <KeyRound className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 flex-shrink-0" aria-hidden="true" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-ink-primary font-mono tracking-tight truncate">
            {metadata.key || "Unknown"}
          </div>
          <span className="inline-block mt-1.5 text-[11px] font-mono text-ink-muted">
            {!metadata.key || metadata.key === "Unknown"
              ? "Not detected"
              : "Harmonic center"}
          </span>
        </div>

        <div className="bg-inset border border-border-subtle rounded-lg p-3.5 min-w-0">
          <div className="flex items-center justify-between text-ink-secondary mb-1.5">
            <span className="text-xs font-medium truncate">Tempo</span>
            <Activity
              className={`w-3.5 h-3.5 flex-shrink-0 transition-colors ${
                isPlaying
                  ? "text-emerald-500 animate-bpm-pulse"
                  : "text-ink-muted"
              }`}
              style={
                isPlaying
                  ? { animationDuration: `${beatIntervalMs}ms` }
                  : undefined
              }
              aria-hidden="true"
            />
          </div>
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span className="text-xl sm:text-2xl font-bold text-ink-primary font-mono tabular-nums tracking-tight truncate">
              {metadata.bpm > 0 ? metadata.bpm : "—"}
            </span>
            {metadata.bpm > 0 && (
              <span className="text-xs font-mono text-ink-muted">BPM</span>
            )}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-mono text-ink-muted">
            <span
              className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                metadata.bpm <= 0
                  ? "bg-zinc-400 dark:bg-zinc-600"
                  : isPlaying
                    ? "bg-emerald-500 animate-bpm-pulse"
                    : "bg-zinc-400 dark:bg-zinc-600"
              }`}
              style={
                isPlaying && metadata.bpm > 0
                  ? { animationDuration: `${beatIntervalMs}ms` }
                  : undefined
              }
            />
            <span className="truncate">
              {metadata.bpm <= 0
                ? "Not detected"
                : isPlaying
                  ? "Pulse active"
                  : "Metronome ready"}
            </span>
          </div>
        </div>

        <div className="bg-inset border border-border-subtle rounded-lg p-3.5 min-w-0">
          <div className="flex items-center justify-between text-ink-secondary mb-1.5">
            <span className="text-xs font-medium truncate">Time Signature</span>
            <Music className="w-3.5 h-3.5 text-ink-muted flex-shrink-0" aria-hidden="true" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-ink-primary font-mono tabular-nums tracking-tight truncate">
            {metadata.time_signature}
          </div>
          <span className="inline-block mt-1.5 text-[11px] font-mono text-ink-muted">
            Detected meter
          </span>
        </div>

        <div className="bg-inset border border-border-subtle rounded-lg p-3.5 min-w-0">
          <div className="flex items-center justify-between text-ink-secondary mb-1.5">
            <span className="text-xs font-medium truncate">Duration</span>
            <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" aria-hidden="true" />
          </div>
          <div className="text-xl sm:text-2xl font-bold text-ink-primary font-mono tabular-nums tracking-tight truncate">
            {formatDuration(metadata.duration)}
          </div>
          <span className="inline-block mt-1.5 text-[11px] font-mono tabular-nums text-ink-muted">
            {metadata.duration.toFixed(1)}s total
          </span>
        </div>
      </div>
    </div>
  );
});
