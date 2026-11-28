"use client";

import React, { useEffect, useState, useMemo } from "react";
import {
  CheckCircle2,
  Clock,
  Loader2,
  Layers,
  Activity,
  Music,
  FileText,
  Wand2,
  AlertCircle,
  Timer,
  Wifi,
  ArrowRight,
  RefreshCw,
  Cpu,
} from "lucide-react";
import {
  JobProgressEvent,
  PipelineStage,
  PipelineStepInfo,
  StageStatus,
  TransportType,
  CANONICAL_PIPELINE_STAGES,
} from "../types";

export interface PipelineProgressTrackerProps {
  progressEvent?: JobProgressEvent | null;
  overallPercent?: number;
  currentMessage?: string;
  transport?: TransportType;
  fileName?: string;
  isCompleted?: boolean;
  isError?: boolean;
  errorMessage?: string;
  onCancel?: () => void;
  className?: string;
}

export function PipelineProgressTracker({
  progressEvent,
  overallPercent = 0,
  currentMessage,
  transport = "mock",
  fileName,
  isCompleted = false,
  isError = false,
  errorMessage,
  onCancel,
  className = "",
}: PipelineProgressTrackerProps) {
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [startTime] = useState<number>(() => Date.now());

  useEffect(() => {
    if (isCompleted || isError) return;
    const interval = setInterval(() => {
      setElapsedMs(Date.now() - startTime);
    }, 100);
    return () => clearInterval(interval);
  }, [isCompleted, isError, startTime]);

  const formattedTimer = useMemo(() => {
    const totalSeconds = elapsedMs / 1000;
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = (totalSeconds % 60).toFixed(1);
    const padSec = Number(seconds) < 10 ? `0${seconds}` : seconds;
    return `${minutes > 0 ? `${minutes}:` : ""}${padSec}s`;
  }, [elapsedMs]);

  const percent = isCompleted
    ? 100
    : typeof progressEvent?.overall_percent === "number"
    ? Math.min(100, Math.max(0, progressEvent.overall_percent))
    : Math.min(100, Math.max(0, overallPercent));

  const displaySteps = useMemo<PipelineStepInfo[]>(() => {
    const eventStepsMap = new Map<string, PipelineStepInfo>();
    if (progressEvent?.steps && Array.isArray(progressEvent.steps)) {
      for (const step of progressEvent.steps) {
        eventStepsMap.set(step.stage, step);
      }
    }

    return CANONICAL_PIPELINE_STAGES.map((canonical, idx) => {
      const match = eventStepsMap.get(canonical.stage);
      if (match) return match;

      let status: StageStatus = "pending";
      let stepProgress = 0;
      let detail: string | null = null;

      if (isCompleted || percent >= canonical.milestonePercent) {
        status = "completed";
        stepProgress = 100;
        detail = canonical.description;
      } else {
        const prevMilestone =
          idx > 0 ? CANONICAL_PIPELINE_STAGES[idx - 1].milestonePercent : 0;
        if (percent >= prevMilestone && percent < canonical.milestonePercent) {
          status = "in_progress";
          stepProgress = Math.round(
            ((percent - prevMilestone) /
              (canonical.milestonePercent - prevMilestone)) *
              100
          );
          detail = `Running ${canonical.shortLabel}…`;
        }
      }

      return {
        stage: canonical.stage,
        label: canonical.label,
        status,
        progress_percent: stepProgress,
        detail,
      };
    });
  }, [progressEvent, percent, isCompleted]);

  const getStageIcon = (stage: PipelineStage) => {
    switch (stage) {
      case "separating_stems":
        return <Layers className="w-4 h-4" aria-hidden="true" />;
      case "detecting_key_tempo":
        return <Activity className="w-4 h-4" aria-hidden="true" />;
      case "detecting_chords":
        return <Music className="w-4 h-4" aria-hidden="true" />;
      case "transcribing_tablature":
        return <FileText className="w-4 h-4" aria-hidden="true" />;
      case "generating_arrangement":
        return <Wand2 className="w-4 h-4" aria-hidden="true" />;
      default:
        return <Cpu className="w-4 h-4" aria-hidden="true" />;
    }
  };

  const renderStatusBadge = (status: StageStatus) => {
    switch (status) {
      case "completed":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold font-mono bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-600/25">
            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
            Done
          </span>
        );
      case "in_progress":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold font-mono bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-600/30">
            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            Running
          </span>
        );
      case "failed":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold font-mono bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-600/30">
            <AlertCircle className="w-3 h-3" aria-hidden="true" />
            Failed
          </span>
        );
      case "skipped":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono bg-elevated text-ink-muted border border-border-subtle">
            Skipped
          </span>
        );
      case "pending":
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono bg-elevated text-ink-muted border border-border-subtle">
            <Clock className="w-2.5 h-2.5" aria-hidden="true" />
            Pending
          </span>
        );
    }
  };

  const headlineMessage =
    errorMessage ||
    currentMessage ||
    progressEvent?.message ||
    (isCompleted
      ? "Audio analysis and tablature synthesis complete."
      : "Processing audio through 5-stage transcription pipeline…");

  return (
    <div className={`studio-card w-full rounded-xl overflow-hidden ${className}`}>
      {/* Header Bar */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-border-subtle flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-elevated border border-border-subtle flex-shrink-0">
            {isCompleted ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : isError ? (
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            ) : (
              <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-ink-primary">
                Audio Analysis Pipeline
              </h2>
              {fileName && (
                <span className="text-xs font-mono text-ink-muted max-w-[220px] truncate">
                  {fileName}
                </span>
              )}
            </div>
            <p className="text-xs text-ink-secondary font-mono truncate mt-0.5">
              {headlineMessage}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-inset border border-border-subtle text-xs font-mono text-ink-secondary">
            {transport === "websocket" ? (
              <>
                <Wifi className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>WebSocket</span>
              </>
            ) : transport === "polling" ? (
              <>
                <RefreshCw className="w-3 h-3 text-amber-600 dark:text-amber-400 animate-spin" aria-hidden="true" />
                <span>HTTP Polling</span>
              </>
            ) : (
              <>
                <Cpu className="w-3 h-3 text-ink-muted" aria-hidden="true" />
                <span>Simulation</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-inset border border-border-subtle text-xs font-mono tabular-nums text-ink-primary">
            <Timer className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>{formattedTimer}</span>
          </div>

          {onCancel && !isCompleted && !isError && (
            <button
              type="button"
              onClick={onCancel}
              className="px-2.5 py-1 text-xs font-medium rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/25 transition-colors cursor-pointer"
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* Overall Progress Bar */}
      <div className="px-4 sm:px-5 pt-4 pb-2">
        <div className="flex items-center justify-between text-xs font-mono mb-2">
          <span className="text-ink-secondary">
            {percent === 100
              ? "5 of 5 stages complete"
              : `${displaySteps.filter((s) => s.status === "completed").length} of 5 stages complete`}
          </span>
          <span className="text-sm font-bold tabular-nums text-ink-primary">
            {percent}%
          </span>
        </div>

        <div className="w-full h-2 bg-elevated rounded-full overflow-hidden">
          <div
            className="h-full bg-emerald-500 rounded-full transition-[width] duration-300 ease-out"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      {/* 5-Stage Stepper Grid */}
      <div className="p-4 sm:p-5">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {displaySteps.map((step, index) => {
            const canonical = CANONICAL_PIPELINE_STAGES[index];
            const isActive = step.status === "in_progress";
            const isDone = step.status === "completed";

            return (
              <div
                key={step.stage}
                className={`rounded-lg p-3 border transition-colors ${
                  isActive
                    ? "bg-amber-500/8 border-amber-600/35 dark:border-amber-500/40"
                    : isDone
                    ? "bg-emerald-500/8 border-emerald-600/25 dark:border-emerald-500/30"
                    : "bg-inset border-border-subtle"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`flex items-center justify-center w-5 h-5 rounded text-[11px] font-mono font-bold ${
                        isActive
                          ? "bg-amber-500 text-white"
                          : isDone
                          ? "bg-emerald-600 text-white"
                          : "bg-elevated text-ink-muted"
                      }`}
                    >
                      {isDone ? "✓" : index + 1}
                    </span>
                    <span className="text-ink-muted">
                      {getStageIcon(step.stage)}
                    </span>
                  </div>
                  {renderStatusBadge(step.status)}
                </div>

                <h3 className="text-xs font-semibold text-ink-primary leading-snug line-clamp-2 min-h-[32px]">
                  {canonical?.label || step.label}
                </h3>

                {isActive && (
                  <div className="mt-2 w-full h-1 bg-elevated rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500 rounded-full transition-[width] duration-300"
                      style={{
                        width: `${Math.max(15, step.progress_percent)}%`,
                      }}
                    />
                  </div>
                )}

                <p className="mt-2 text-[11px] font-mono text-ink-muted leading-tight">
                  {step.detail || canonical?.description || "Queued…"}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Footer Strip */}
      <div className="px-4 sm:px-5 py-2.5 bg-inset border-t border-border-subtle flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-ink-muted">
        <div className="flex items-center gap-1.5">
          <ArrowRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <span>
            Active:{" "}
            <strong className="text-ink-primary">
              {displaySteps.find((s) => s.status === "in_progress")?.label ||
                (isCompleted ? "Complete" : "Initializing…")}
            </strong>
          </span>
        </div>
        <span>HTDemucs · Basic Pitch · Viterbi Fretboard</span>
      </div>
    </div>
  );
}
