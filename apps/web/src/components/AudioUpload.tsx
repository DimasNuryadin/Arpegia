"use client";

import React, { useState, useRef, DragEvent, ChangeEvent } from "react";
import {
  UploadCloud,
  FileAudio,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Play,
  Music2,
} from "lucide-react";
import { UploadProgressState } from "../types";
import { PipelineProgressTracker } from "./PipelineProgressTracker";

interface AudioUploadProps {
  onFileSelected: (file: File) => void;
  uploadState: UploadProgressState;
  currentFileName?: string;
  onReset: () => void;
  onLoadDemoTrack: () => void;
  onSimulatePipeline?: () => void;
}

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".mp3", ".wav", ".flac", ".m4a", ".ogg"];
const ALLOWED_MIME_TYPES = [
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/flac",
  "audio/x-flac",
  "audio/mp4",
  "audio/x-m4a",
  "audio/m4a",
  "audio/aac",
  "audio/ogg",
  "application/ogg",
];

export function AudioUpload({
  onFileSelected,
  uploadState,
  currentFileName,
  onReset,
  onLoadDemoTrack,
  onSimulatePipeline,
}: AudioUploadProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // When pipeline is running, replace generic loader with studio-grade 5-stage progress tracker
  if (uploadState?.isUploading) {
    return (
      <div className="w-full">
        <PipelineProgressTracker
          progressEvent={uploadState.currentEvent}
          overallPercent={uploadState.progress}
          currentMessage={uploadState.errorMessage}
          transport={uploadState.transport}
          fileName={currentFileName}
          isCompleted={uploadState.stage === "completed"}
          isError={uploadState.stage === "error"}
          errorMessage={
            uploadState.stage === "error" ? uploadState.errorMessage : undefined
          }
          onCancel={onReset}
        />
      </div>
    );
  }

  const validateFile = (file: File): boolean => {
    setValidationError(null);
    const nameLower = file.name.toLowerCase();
    const hasValidExt = ALLOWED_EXTENSIONS.some((ext) =>
      nameLower.endsWith(ext)
    );
    const hasValidMime =
      !file.type || ALLOWED_MIME_TYPES.includes(file.type.toLowerCase());

    if (!hasValidExt && !hasValidMime) {
      setValidationError(
        `Format tidak didukung: "${file.name}". Unggah file .mp3, .wav, .flac, .m4a, atau .ogg.`
      );
      return false;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      setValidationError(
        `File exceeds limit (${sizeMb} MB). Maximum size is 50 MB.`
      );
      return false;
    }

    return true;
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (uploadState.isUploading) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      if (validateFile(file)) {
        onFileSelected(file);
      }
    }
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      if (validateFile(file)) {
        onFileSelected(file);
      }
    }
  };

  const openFileDialog = () => {
    if (!uploadState.isUploading && fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  return (
    <div className="w-full">
      <input
        ref={fileInputRef}
        type="file"
        accept=".mp3,.wav,.flac,.m4a,.ogg,audio/mpeg,audio/wav,audio/flac,audio/mp4,audio/x-m4a,audio/ogg"
        onChange={handleFileInput}
        className="hidden"
      />

      <div
        role="button"
        tabIndex={0}
        aria-label="Upload guitar audio file (.mp3, .wav, .flac, .m4a, or .ogg)"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={openFileDialog}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            openFileDialog();
          }
        }}
        className={`relative group cursor-pointer rounded-xl border-2 border-dashed p-5 sm:p-7 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
          isDragOver
            ? "border-emerald-500 bg-emerald-500/8"
            : currentFileName
            ? "border-border-strong bg-surface hover:border-emerald-500/50"
            : "border-border-strong bg-surface hover:border-emerald-500/50 hover:bg-elevated/40"
        }`}
      >
        <div className="flex flex-col items-center justify-center text-center">
          <div className="mb-3.5">
            {uploadState.isUploading ? (
              <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-elevated border border-border-subtle text-emerald-600 dark:text-emerald-400">
                <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
              </div>
            ) : currentFileName ? (
              <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-emerald-500/12 border border-emerald-600/25 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
              </div>
            ) : (
              <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-elevated border border-border-subtle text-ink-secondary group-hover:text-ink-primary transition-colors">
                <UploadCloud className="w-6 h-6" aria-hidden="true" />
              </div>
            )}
          </div>

          {currentFileName ? (
            <div className="space-y-2">
              <div className="flex items-center justify-center gap-2">
                <FileAudio
                  className="w-4 h-4 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-ink-primary font-mono">
                  {currentFileName}
                </span>
              </div>
              <p className="text-xs text-ink-secondary">
                Track loaded. Click or drop a new file to replace it.
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openFileDialog();
                  }}
                  className="min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg bg-elevated hover:bg-inset text-ink-primary border border-border-subtle transition-colors cursor-pointer"
                >
                  Replace File
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onReset();
                  }}
                  className="min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/25 transition-colors cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold tracking-tight text-ink-primary">
                Drop a guitar audio file here, or browse
              </h3>
              <p className="text-xs text-ink-secondary max-w-md">
                Supports{" "}
                <span className="font-mono font-medium text-ink-primary">
                  .mp3
                </span>
                ,{" "}
                <span className="font-mono font-medium text-ink-primary">
                  .wav
                </span>
                ,{" "}
                <span className="font-mono font-medium text-ink-primary">
                  .flac
                </span>
                ,{" "}
                <span className="font-mono font-medium text-ink-primary">
                  .m4a
                </span>
                , and{" "}
                <span className="font-mono font-medium text-ink-primary">
                  .ogg
                </span>{" "}
                up to 50&nbsp;MB. Fast Chord AI mode runs in seconds.
              </p>
              <div className="pt-2.5 flex flex-wrap items-center justify-center gap-2">
                <span className="inline-flex items-center min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-ink-primary text-canvas">
                  Browse Files
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onLoadDemoTrack();
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg bg-elevated hover:bg-inset text-ink-primary border border-border-subtle transition-colors cursor-pointer"
                >
                  <Music2 className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                  <span>Load Sample Track</span>
                </button>
                {onSimulatePipeline && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSimulatePipeline();
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-600/25 dark:border-emerald-500/30 hover:bg-emerald-500/20 transition-colors cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span>Simulate Pipeline</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {validationError && (
            <div
              role="alert"
              className="mt-4 flex items-center gap-2 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
              <span>{validationError}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
