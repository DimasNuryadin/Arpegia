"use client";

import React, { useState } from "react";
import { ExportFormat } from "../types";
import { getExportFormatSpec } from "../lib/export-utils";
import {
  Download,
  FileAudio,
  FileCode2,
  FileText,
  Printer,
  Check,
  Loader2,
} from "lucide-react";

export interface ExportHubBarProps {
  jobId: string;
  activeArrangementId: string | null;
  activeTitle: string;
  onExportFormat: (format: ExportFormat) => Promise<void>;
}

const EXPORT_FORMATS: {
  format: ExportFormat;
  badge: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { format: "midi", badge: ".mid", icon: FileAudio },
  { format: "musicxml", badge: ".musicxml", icon: FileCode2 },
  { format: "pdf", badge: ".pdf", icon: Printer },
  { format: "ascii", badge: ".txt", icon: FileText },
];

export function ExportHubBar({
  jobId,
  activeArrangementId,
  activeTitle,
  onExportFormat,
}: ExportHubBarProps) {
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>("midi");
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(
    null
  );
  const [recentExport, setRecentExport] = useState<ExportFormat | null>(null);

  const handleTriggerExport = async (fmt: ExportFormat) => {
    setSelectedFormat(fmt);
    setExportingFormat(fmt);
    try {
      await onExportFormat(fmt);
      setRecentExport(fmt);
      setTimeout(() => {
        setRecentExport((curr) => (curr === fmt ? null : curr));
      }, 2500);
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div
      className="w-full rounded-xl bg-inset border border-border-subtle p-3.5 space-y-3"
      aria-label="Multi-Format Export Hub"
      data-job-id={jobId}
      data-arrangement-id={activeArrangementId || "original"}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-primary">
            <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Export Hub
          </span>
          <span className="px-2 py-0.5 text-[11px] font-mono rounded-md bg-surface text-ink-secondary border border-border-subtle truncate max-w-[240px]">
            {activeTitle}
          </span>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <select
            aria-label="Select Export Format"
            value={selectedFormat}
            onChange={(e) => setSelectedFormat(e.target.value as ExportFormat)}
            className="flex-1 sm:flex-initial min-h-[34px] bg-surface border border-border-subtle rounded-lg px-2.5 py-1 text-xs font-mono text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 cursor-pointer"
          >
            <option value="midi">MIDI (.mid)</option>
            <option value="musicxml">MusicXML (.musicxml)</option>
            <option value="pdf">Printable Score (.pdf)</option>
            <option value="ascii">ASCII Tab (.txt)</option>
          </select>

          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => handleTriggerExport(selectedFormat)}
            className="inline-flex items-center justify-center gap-1.5 min-h-[34px] px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-ink-primary text-canvas hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 whitespace-nowrap active:scale-[0.98]"
          >
            {exportingFormat === selectedFormat ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Export</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {EXPORT_FORMATS.map(({ format, badge, icon: Icon }) => {
          const spec = getExportFormatSpec(format);
          const isBusy = exportingFormat === format;
          const isDone = recentExport === format;

          return (
            <button
              key={format}
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => handleTriggerExport(format)}
              className="group flex flex-col justify-between p-2.5 rounded-lg bg-surface border border-border-subtle hover:border-border-strong hover:bg-elevated transition-colors text-left cursor-pointer active:scale-[0.98]"
            >
              <div className="flex items-center justify-between w-full gap-1 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500 flex-shrink-0" aria-hidden="true" />
                  ) : isDone ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" aria-hidden="true" />
                  ) : (
                    <Icon className="w-3.5 h-3.5 text-ink-secondary group-hover:text-ink-primary flex-shrink-0" aria-hidden="true" />
                  )}
                  <span className="text-xs font-mono font-semibold text-ink-primary truncate">
                    {format.toUpperCase()}
                  </span>
                </div>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-inset text-ink-muted border border-border-subtle flex-shrink-0">
                  {badge}
                </span>
              </div>
              <p className="text-[11px] text-ink-muted mt-1 line-clamp-1">
                {isDone ? (
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                    Downloaded
                  </span>
                ) : (
                  spec.shortDesc
                )}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
