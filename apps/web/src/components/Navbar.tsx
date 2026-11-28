"use client";

import React, { useState } from "react";
import {
  Music2,
  Cpu,
  Sun,
  Moon,
  Mic,
  FileAudio,
  Sliders,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { ThemeMode } from "../lib/theme";

export type TopLevelStudioMode =
  | "tab_reader"
  | "upload_analysis"
  | "stem_splitter"
  | "live_mic";

interface NavbarProps {
  currentMode: TopLevelStudioMode;
  onSelectMode: (mode: TopLevelStudioMode) => void;
  mockMode: boolean;
  onToggleMockMode: (val: boolean) => void;
  onLoadPreset: (presetKey: string) => void;
  isProcessing: boolean;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

const NAV_ITEMS: {
  id: TopLevelStudioMode;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}[] = [
  {
    id: "upload_analysis",
    label: "Transcribe",
    mobileLabel: "Transcribe",
    icon: FileAudio,
  },
  {
    id: "tab_reader",
    label: "Tab & Score",
    mobileLabel: "Tabs",
    icon: Music2,
  },
  {
    id: "stem_splitter",
    label: "Stem Splitter",
    mobileLabel: "Stems",
    icon: Sliders,
    badge: "6s",
  },
  {
    id: "live_mic",
    label: "Live Tuner & Jam",
    mobileLabel: "Tuner",
    icon: Mic,
  },
];

export function Navbar({
  currentMode,
  onSelectMode,
  mockMode,
  onToggleMockMode,
  onLoadPreset,
  isProcessing,
  theme = "dark",
  onToggleTheme,
}: NavbarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <>
      <header className="sticky top-0 z-50 w-full border-b border-border-subtle bg-surface/90 backdrop-blur-md pt-safe transition-colors">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="h-14 flex items-center justify-between gap-2 sm:gap-4">
            {/* Brand Identity */}
            <div className="flex items-center gap-2.5 flex-shrink-0">
              <div
                className="relative flex items-center justify-center w-8 h-8 rounded-lg bg-elevated border border-border-strong flex-shrink-0"
                aria-hidden="true"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="w-4 h-4"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M5 19L12 5L19 19"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="text-ink-primary"
                  />
                  <line
                    x1="8.2"
                    y1="14.2"
                    x2="15.8"
                    y2="14.2"
                    stroke="#10B981"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                </svg>
                <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-surface" />
              </div>

              <div className="flex items-center gap-1.5">
                <span
                  translate="no"
                  className="text-[15px] font-semibold tracking-tight text-ink-primary whitespace-nowrap"
                >
                  Arpegia
                </span>
                <span className="hidden lg:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-medium rounded-md bg-elevated text-ink-secondary border border-border-subtle whitespace-nowrap">
                  Studio
                </span>
              </div>
            </div>

            {/* Desktop Primary Navigation */}
            <nav
              aria-label="Primary studio modes"
              className="hidden md:flex items-center bg-inset border border-border-subtle rounded-lg p-0.5 gap-0.5 flex-shrink-0"
            >
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = currentMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectMode(item.id)}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap flex-shrink-0 transition-colors duration-100 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
                      active
                        ? "bg-surface text-ink-primary border border-border-strong shadow-xs font-semibold"
                        : "text-ink-secondary hover:text-ink-primary border border-transparent"
                    }`}
                  >
                    <Icon
                      className={`w-3.5 h-3.5 flex-shrink-0 ${
                        active ? "text-emerald-600 dark:text-emerald-400" : "text-ink-muted"
                      }`}
                    />
                    <span className="lg:hidden">{item.mobileLabel}</span>
                    <span className="hidden lg:inline">{item.label}</span>
                    {item.badge && (
                      <span
                        className={`rounded px-1 py-px text-[10px] font-mono ${
                          active
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-elevated text-ink-muted"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Right Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
              {/* Quick Presets (Desktop XL in Transcribe mode) */}
              {currentMode === "upload_analysis" && (
                <div className="hidden xl:flex items-center gap-0.5 bg-inset border border-border-subtle rounded-lg p-0.5">
                  <span className="text-[11px] font-mono text-ink-muted px-2">
                    Presets
                  </span>
                  <button
                    type="button"
                    onClick={() => onLoadPreset("neo-soul-g")}
                    disabled={isProcessing}
                    className="px-2 py-1 text-xs font-medium rounded-md text-ink-secondary hover:text-ink-primary hover:bg-elevated transition-colors disabled:opacity-50 cursor-pointer active:scale-[0.98]"
                  >
                    Neo Soul
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoadPreset("acoustic-c")}
                    disabled={isProcessing}
                    className="px-2 py-1 text-xs font-medium rounded-md text-ink-secondary hover:text-ink-primary hover:bg-elevated transition-colors disabled:opacity-50 cursor-pointer active:scale-[0.98]"
                  >
                    Acoustic
                  </button>
                </div>
              )}

              {/* Engine Mode Toggle (Desktop) */}
              <div className="hidden sm:flex items-center gap-2 bg-inset border border-border-subtle rounded-lg px-2.5 h-8">
                <Cpu
                  className={`w-3.5 h-3.5 ${
                    mockMode
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                  aria-hidden="true"
                />
                <span className="text-xs font-mono font-medium text-ink-secondary whitespace-nowrap">
                  {mockMode ? "Mock" : "Live API"}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={mockMode}
                  aria-label="Toggle Mock Engine Mode"
                  onClick={() => onToggleMockMode(!mockMode)}
                  className={`relative inline-flex h-4 w-7 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
                    mockMode ? "bg-amber-500" : "bg-zinc-400 dark:bg-zinc-700"
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform duration-150 ${
                      mockMode ? "translate-x-3" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              {/* Theme Switcher Button (Dark / Light) */}
              {onToggleTheme && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
                  title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
                  data-testid="theme-toggle"
                  className="inline-flex items-center justify-center gap-1.5 h-9 min-w-[36px] sm:h-8 sm:px-2.5 px-2 rounded-lg bg-elevated hover:bg-surface border border-border-subtle hover:border-border-strong text-xs font-medium text-ink-primary transition-colors active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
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
              )}

              {/* Mobile Settings Drawer Toggle */}
              <button
                type="button"
                onClick={() => setSettingsOpen((prev) => !prev)}
                className="md:hidden flex items-center justify-center w-9 h-9 rounded-lg bg-elevated border border-border-subtle text-ink-secondary hover:text-ink-primary transition-colors active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                aria-label="Studio settings and presets"
                aria-expanded={settingsOpen}
              >
                {settingsOpen ? (
                  <X className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Mobile Quick Settings Drawer (Engine Mode + Sample Presets) */}
          {settingsOpen && (
            <div className="md:hidden pb-3 pt-2.5 border-t border-border-subtle space-y-2.5">
              <div className="flex items-center justify-between p-3 rounded-lg bg-inset border border-border-subtle text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Cpu
                    className={`w-4 h-4 flex-shrink-0 ${
                      mockMode
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <span className="font-medium text-ink-primary block">
                      {mockMode ? "Mock Engine" : "Live FastAPI Backend"}
                    </span>
                    <span className="text-[11px] font-mono text-ink-muted block truncate">
                      {mockMode
                        ? "Local high-fidelity simulation"
                        : "Connected to localhost:8000"}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={mockMode}
                  aria-label="Toggle Mock Engine Mode"
                  onClick={() => onToggleMockMode(!mockMode)}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ${
                    mockMode ? "bg-amber-500" : "bg-zinc-400 dark:bg-zinc-700"
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform duration-150 ${
                      mockMode ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              <div className="p-3 rounded-lg bg-inset border border-border-subtle space-y-2">
                <span className="text-xs font-medium text-ink-secondary block">
                  Load Demo Track
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onLoadPreset("neo-soul-g");
                      setSettingsOpen(false);
                    }}
                    disabled={isProcessing}
                    className="min-h-[40px] py-2 px-3 rounded-lg text-xs font-medium bg-surface hover:bg-elevated text-ink-primary border border-border-subtle transition-colors cursor-pointer active:scale-[0.98]"
                  >
                    Neo Soul (G)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onLoadPreset("acoustic-c");
                      setSettingsOpen(false);
                    }}
                    disabled={isProcessing}
                    className="min-h-[40px] py-2 px-3 rounded-lg text-xs font-medium bg-surface hover:bg-elevated text-ink-primary border border-border-subtle transition-colors cursor-pointer active:scale-[0.98]"
                  >
                    Acoustic (C)
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Mobile PWA Bottom Navigation Bar (Thumb-Ergonomic >= 44px hit targets) */}
      <nav
        aria-label="Mobile studio navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-50 border-t border-border-subtle bg-surface/95 backdrop-blur-md pb-safe px-safe"
      >
        <div className="grid grid-cols-4 gap-1 px-2 py-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = currentMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectMode(item.id);
                  setSettingsOpen(false);
                }}
                aria-current={active ? "page" : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-lg px-1 py-1 text-[11px] font-medium transition-colors active:scale-[0.96] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
                  active
                    ? "bg-elevated text-ink-primary font-semibold"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                <Icon
                  className={`w-4 h-4 ${
                    active ? "text-emerald-600 dark:text-emerald-400" : ""
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate max-w-full leading-tight">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
