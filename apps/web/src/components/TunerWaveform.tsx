"use client";

import React, { useEffect, useRef, useState } from "react";
import type { LiveMicManager } from "../lib/live-mic";
import { useLanguage } from "../context/LanguageContext";
import { Activity, Radio } from "lucide-react";

interface TunerWaveformProps {
  micManager: LiveMicManager;
  isMicActive: boolean;
  chromaticMode: boolean;
  onToggleChromatic: () => void;
  sampleRate: number;
  tuningStatus: "flat" | "in_tune" | "sharp" | null;
  isSilent: boolean;
}

export function TunerWaveform({
  micManager,
  isMicActive,
  chromaticMode,
  onToggleChromatic,
  sampleRate,
  tuningStatus,
  isSilent,
}: TunerWaveformProps) {
  const { t } = useLanguage();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [signalLevel, setSignalLevel] = useState<"idle" | "low" | "good" | "strong">("idle");
  const signalLevelRef = useRef<"idle" | "low" | "good" | "strong">("idle");
  const lastUiUpdateRef = useRef<number>(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;

    const strokeColor = isSilent
      ? "#10b981"
      : tuningStatus === "in_tune"
      ? "#10b981"
      : tuningStatus === "flat"
      ? "#f59e0b"
      : "#f43f5e";

    const renderFrame = (nowMs: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = canvas.clientWidth || 600;
      const height = canvas.clientHeight || 68;
      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const midY = height / 2;

      // Subtle center guide & vertical tick
      ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.moveTo(width / 2, 8);
      ctx.lineTo(width / 2, height - 8);
      ctx.stroke();

      const data = isMicActive ? micManager.getTimeDomainData() : null;

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = isMicActive ? 1.8 : 1.25;
      ctx.globalAlpha = isMicActive ? 0.92 : 0.45;
      ctx.beginPath();

      if (data && data.length > 0) {
        // Compute RMS from first 1024 samples for live strength indicator
        let sumSq = 0;
        const step = Math.max(1, Math.floor(data.length / 260));
        const renderCount = Math.min(data.length, 2048);
        for (let i = 0; i < renderCount; i += 4) {
          const v = data[i];
          if (Number.isFinite(v)) sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / Math.max(1, renderCount / 4));

        if (nowMs - lastUiUpdateRef.current > 180) {
          lastUiUpdateRef.current = nowMs;
          const next =
            rms >= 0.08 ? "strong" : rms >= 0.015 ? "good" : rms >= 0.004 ? "low" : "idle";
          if (signalLevelRef.current !== next) {
            signalLevelRef.current = next;
            setSignalLevel(next);
          }
        }

        const sampleSlice = Math.min(data.length, 2048);
        const sliceStep = Math.max(1, Math.floor(sampleSlice / width));
        const gain = 2.6;
        let x = 0;
        for (let i = 0; i < sampleSlice; i += step) {
          const s = Number.isFinite(data[i]) ? data[i] : 0;
          const y = midY - Math.max(-0.92, Math.min(0.92, s * gain)) * (midY - 6);
          if (x === 0) {
            ctx.moveTo(0, y);
          } else {
            ctx.lineTo((i / sampleSlice) * width, y);
          }
          x += sliceStep;
        }
        ctx.lineTo(width, midY);
      } else {
        // Calm idle baseline
        ctx.moveTo(0, midY);
        ctx.lineTo(width, midY);
        if (signalLevelRef.current !== "idle") {
          lastUiUpdateRef.current = nowMs;
          signalLevelRef.current = "idle";
          setSignalLevel("idle");
        }
      }

      ctx.stroke();
      ctx.globalAlpha = 1;

      if (isMicActive) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [micManager, isMicActive, tuningStatus, isSilent]);

  const signalLabel = !isMicActive
    ? t.tuner.signalStandby
    : signalLevel === "strong"
    ? t.tuner.signalStrong
    : signalLevel === "good"
    ? t.tuner.signalGood
    : signalLevel === "low"
    ? t.tuner.signalLow
    : t.tuner.signalQuiet;

  const signalColorClass =
    signalLevel === "strong" || signalLevel === "good"
      ? "text-emerald-600 dark:text-emerald-400"
      : signalLevel === "low"
      ? "text-amber-600 dark:text-amber-400"
      : "text-ink-muted";

  return (
    <div className="space-y-2.5">
      {/* Live Waveform Oscilloscope Strip */}
      <div className="studio-card rounded-xl px-3 py-2 overflow-hidden">
        <canvas
          ref={canvasRef}
          className="w-full h-[64px] block"
          aria-label="Live microphone waveform oscilloscope"
        />
      </div>

      {/* Status Footer Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs font-mono">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ink-secondary">
          <span className="inline-flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span>{t.tuner.signal}</span>
            <strong className={signalColorClass}>{signalLabel}</strong>
          </span>

          <span className="inline-flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <span className="tabular-nums">
              {(sampleRate / 1000).toFixed(1)} kHz
            </span>
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleChromatic}
          aria-pressed={chromaticMode}
          className={`inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1 rounded-lg border text-xs font-mono transition-colors cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
            chromaticMode
              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-600/35 dark:border-emerald-500/40 font-semibold"
              : "bg-inset text-ink-secondary hover:text-ink-primary border-border-subtle hover:border-border-strong"
          }`}
        >
          <span>{chromaticMode ? t.tuner.chromaticOn : t.tuner.chromaticMode}</span>
        </button>
      </div>
    </div>
  );
}
