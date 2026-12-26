"use client";

import React, { useState } from "react";
import { usePathname } from "next/navigation";
import { Sidebar } from "./Sidebar";
import { useStudio } from "../context/StudioContext";
import {
  Menu,
  X,
  Sparkles,
  Upload,
  Radio,
  FileAudio,
  Sliders,
  Music2,
  Mic,
  Layers,
  BookOpen,
  Sun,
  Moon,
  FileText,
  Disc3,
} from "lucide-react";

const ROUTE_META: Record<
  string,
  { title: string; category: string; icon: React.ComponentType<{ className?: string }> }
> = {
  "/": {
    title: "AI Transcribe & Chord Recognition",
    category: "Studio Engine",
    icon: FileAudio,
  },
  "/transcribe": {
    title: "AI Transcribe & Chord Recognition",
    category: "Studio Engine",
    icon: FileAudio,
  },
  "/splitter": {
    title: "AI Stem Splitter (Meta HTDemucs 6s)",
    category: "Studio Engine",
    icon: Sliders,
  },
  "/tab-score": {
    title: "Tab & Score Studio (AlphaTab + GPX)",
    category: "Studio Engine",
    icon: Music2,
  },
  "/tuner": {
    title: "Live Guitar Tuner & Mic Recognition",
    category: "Studio Engine",
    icon: Mic,
  },
  "/arrangements": {
    title: "Fingerstyle Arrangement Studio",
    category: "Arrange & Explore",
    icon: Layers,
  },
  "/chords": {
    title: "Chord Voicings & Fretboard Intelligence",
    category: "Arrange & Explore",
    icon: BookOpen,
  },
  "/lyrics-chords": {
    title: "Lyrics & Guitar Chords",
    category: "Arrange & Explore",
    icon: FileText,
  },
  "/converter": {
    title: "Audio Converter & Tag Editor",
    category: "Arrange & Explore",
    icon: Disc3,
  },
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const pathname = usePathname();
  const {
    statusNotice,
    setStatusNotice,
    mockMode,
    backendStatus,
    backendHealthError,
    checkBackendHealth,
    analysisData,
    setShowUploadZone,
    theme,
    toggleTheme,
  } = useStudio();

  const currentRouteMeta =
    ROUTE_META[pathname] || {
      title: "Arpegia Guitar Platform",
      category: "Studio",
      icon: Sparkles,
    };
  const RouteIcon = currentRouteMeta.icon;

  return (
    <div className="flex h-dvh w-full max-w-full overflow-hidden bg-canvas text-ink-primary font-sans">
      {/* 1. Left Sidebar Navigation */}
      <Sidebar
        isMobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* 2. Main Application Body Area */}
      <div id="studio-shell-body" className="flex-1 flex flex-col min-w-0 max-w-full overflow-hidden relative">
        {/* Top Header Bar */}
        <header className="border-b border-border-subtle bg-surface/90 backdrop-blur-md pt-safe px-safe flex-shrink-0 z-30 transition-colors">
          <div className="h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3 px-4 sm:px-6 lg:px-8">
            {/* Left: Mobile hamburger & Breadcrumb Title */}
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              {/* Mobile Hamburger Button */}
              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                aria-expanded={mobileMenuOpen}
                className="md:hidden flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-elevated text-ink-secondary hover:text-ink-primary active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                aria-label="Toggle navigation menu"
              >
                {mobileMenuOpen ? <X className="w-4 h-4" aria-hidden="true" /> : <Menu className="w-4 h-4" aria-hidden="true" />}
              </button>

              {/* Breadcrumb / Page Title */}
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="hidden sm:flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-elevated border border-border-subtle text-emerald-600 dark:text-emerald-400">
                  <RouteIcon className="w-3.5 h-3.5" aria-hidden="true" />
                </div>
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="text-[10px] font-mono text-ink-muted uppercase tracking-wider hidden sm:block truncate">
                    {currentRouteMeta.category}
                  </span>
                  <h1 className="text-xs sm:text-sm font-semibold tracking-tight text-ink-primary truncate">
                    {currentRouteMeta.title}
                  </h1>
                </div>
              </div>
            </div>

            {/* Right Header Quick Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
              {/* Active Track Pill */}
              {analysisData?.metadata?.filename && (
                <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border-subtle bg-inset text-xs font-mono text-ink-secondary">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-ink-muted text-[11px]">Track:</span>
                  <span className="text-ink-primary font-medium max-w-[140px] truncate" title={analysisData.metadata.filename}>
                    {analysisData.metadata.filename}
                  </span>
                </div>
              )}

              {/* Quick Upload Action if on /transcribe */}
              {(pathname === "/" || pathname === "/transcribe") && (
                <button
                  type="button"
                  onClick={() => setShowUploadZone(true)}
                  aria-label="Upload new audio"
                  title="Upload new audio"
                  className="inline-flex items-center justify-center gap-1.5 h-9 min-w-[36px] sm:h-8 rounded-lg border border-emerald-600/25 dark:border-emerald-500/30 bg-emerald-500/12 hover:bg-emerald-500/20 px-2 sm:px-2.5 text-xs font-mono font-medium text-emerald-700 dark:text-emerald-300 active:scale-95 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                >
                  <Upload className="w-3.5 h-3.5 sm:w-3 sm:h-3" aria-hidden="true" />
                  <span className="hidden sm:inline">New Audio</span>
                </button>
              )}

              {/* Live Backend Connection Indicator */}
              <button
                type="button"
                onClick={() => {
                  if (!mockMode) void checkBackendHealth();
                }}
                data-testid="backend-status-badge"
                data-status={mockMode ? "mock" : backendStatus}
                className={`flex items-center justify-center gap-1.5 h-9 min-w-[36px] sm:h-8 px-2 rounded-lg border text-[11px] font-mono transition-colors ${
                  mockMode || backendStatus === "mock"
                    ? "bg-amber-500/12 border-amber-600/25 dark:border-amber-500/25 text-amber-700 dark:text-amber-300"
                    : backendStatus === "online"
                      ? "bg-emerald-500/12 border-emerald-600/25 dark:border-emerald-500/25 text-emerald-700 dark:text-emerald-300 cursor-pointer"
                      : backendStatus === "connecting"
                        ? "bg-sky-500/12 border-sky-600/25 dark:border-sky-500/25 text-sky-700 dark:text-sky-300 cursor-pointer"
                        : "bg-rose-500/12 border-rose-600/30 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 cursor-pointer"
                }`}
                title={
                  mockMode || backendStatus === "mock"
                    ? "Mock Simulation Engine Active"
                    : backendStatus === "online"
                      ? "Backend API Online (click to re-check health)"
                      : backendStatus === "connecting"
                        ? "Checking backend API health..."
                        : `Backend API Offline${backendHealthError ? `: ${backendHealthError}` : ""} (click to retry)`
                }
              >
                <Radio
                  className={`w-3.5 h-3.5 sm:w-3 sm:h-3 ${
                    backendStatus === "online" || backendStatus === "connecting"
                      ? "animate-pulse"
                      : ""
                  }`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">
                  {mockMode || backendStatus === "mock"
                    ? "Mock Mode"
                    : backendStatus === "online"
                      ? "API Online"
                      : backendStatus === "connecting"
                        ? "Connecting..."
                        : "API Offline"}
                </span>
              </button>

              {/* Theme Switcher Button (Dark / Light) */}
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
                title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
                data-testid="theme-toggle"
                className="inline-flex items-center justify-center gap-1.5 h-9 min-w-[36px] sm:h-8 sm:px-2.5 px-2 rounded-lg bg-elevated hover:bg-inset border border-border-subtle hover:border-border-strong text-xs font-medium text-ink-primary transition-colors active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
              >
                {theme === "dark" ? (
                  <>
                    <Sun className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-amber-400" aria-hidden="true" />
                    <span className="hidden sm:inline text-ink-secondary">Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-slate-700" aria-hidden="true" />
                    <span className="hidden sm:inline text-ink-secondary">Dark</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Global Feedback Banner */}
        {statusNotice && (
          <div className="flex items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 py-2 border-b border-emerald-600/20 dark:border-emerald-500/25 bg-emerald-500/10 text-xs font-mono text-emerald-800 dark:text-emerald-200 animate-in fade-in duration-150 flex-shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" aria-hidden="true" />
              <span className="truncate">{statusNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              aria-label="Dismiss notification"
              className="text-emerald-700 dark:text-emerald-300 hover:text-ink-primary cursor-pointer px-1.5 py-0.5 text-xs font-bold leading-none rounded hover:bg-emerald-500/15 flex-shrink-0"
            >
              ✕
            </button>
          </div>
        )}

        {/* 3. Main Content View Container (Scrollable) */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden pb-safe px-safe overscroll-contain">
          <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
