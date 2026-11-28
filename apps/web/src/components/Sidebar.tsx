"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  FileAudio,
  Sliders,
  Music2,
  Mic,
  Layers,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Radio,
  Cpu,
  Settings,
  HelpCircle,
  PlusCircle,
  BookOpen,
  Volume2,
  CheckCircle2,
  FolderOpen,
  Disc3,
  FileText,
} from "lucide-react";
import { useStudio } from "../context/StudioContext";

export interface NavItem {
  id: string;
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  badgeColor?: string;
  description: string;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

export const NAVIGATION_SECTIONS: NavSection[] = [
  {
    title: "STUDIO ENGINES",
    items: [
      {
        id: "transcribe",
        name: "AI Transcribe",
        href: "/transcribe",
        icon: FileAudio,
        badge: "AI 2.0",
        badgeColor: "bg-amber-500/15 border-amber-500/30 text-amber-300",
        description: "Chord recognition & tab generation",
      },
      {
        id: "splitter",
        name: "Stem Splitter",
        href: "/splitter",
        icon: Sliders,
        badge: "HTDemucs 6s",
        badgeColor: "bg-sky-500/15 border-sky-500/30 text-sky-300",
        description: "6-Track neural source separation",
      },
      {
        id: "tab-score",
        name: "Tab & Score",
        href: "/tab-score",
        icon: Music2,
        badge: "AlphaTab",
        badgeColor: "bg-emerald-500/15 border-emerald-500/30 text-emerald-300",
        description: "Pro score engraving & GPX playback",
      },
      {
        id: "tuner",
        name: "Live Tuner & Mic",
        href: "/tuner",
        icon: Mic,
        badge: "Realtime",
        badgeColor: "bg-rose-500/15 border-rose-500/30 text-rose-300",
        description: "Chromatic guitar tuner & pitch",
      },
    ],
  },
  {
    title: "ARRANGE & LEARN",
    items: [
      {
        id: "arrangements",
        name: "Fingerstyle Arranger",
        href: "/arrangements",
        icon: Layers,
        description: "Solo fingerstyle variations & difficulty",
      },
      {
        id: "chords",
        name: "Chord & Fretboard",
        href: "/chords",
        icon: BookOpen,
        description: "Interactive voicings & scale diagrams",
      },
      {
        id: "lyrics-chords",
        name: "Lirik & Chord Gitar",
        href: "/lyrics-chords",
        icon: FileText,
        badge: "Transpose",
        badgeColor: "bg-emerald-500/15 border-emerald-500/30 text-emerald-300",
        description: "Search lyrics, transpose & translate",
      },
      {
        id: "converter",
        name: "Audio Converter & Tag",
        href: "/converter",
        icon: Disc3,
        badge: "320k / FLAC",
        badgeColor: "bg-amber-500/15 border-amber-500/30 text-amber-300",
        description: "Convert MP3/FLAC & embed cover art",
      },
    ],
  },
];

interface SidebarProps {
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function Sidebar({ isMobileOpen = false, onCloseMobile }: SidebarProps) {
  const pathname = usePathname();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const { mockMode, setMockMode, analysisData, handleLoadPreset } = useStudio();

  // Helper to determine active state
  const isItemActive = (href: string) => {
    if (href === "/transcribe") {
      return pathname === "/" || pathname === "/transcribe" || pathname.startsWith("/transcribe/");
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isMobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden animate-in fade-in duration-200"
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 flex flex-col border-r border-white/[0.08] bg-[#0c0e12] text-zinc-300 transition-all duration-200 ease-out md:static ${
          isMobileOpen ? "translate-x-0 w-64 shadow-2xl" : "-translate-x-full md:translate-x-0"
        } ${isCollapsed ? "md:w-18" : "md:w-64"}`}
      >
        {/* Top Brand Header */}
        <div className="h-16 flex items-center justify-between px-3.5 border-b border-white/[0.08]">
          <Link
            href="/transcribe"
            onClick={onCloseMobile}
            className="flex items-center gap-2.5 overflow-hidden group cursor-pointer"
          >
            <div className="relative flex items-center justify-center w-9 h-9 rounded-xl bg-zinc-900 border border-white/[0.12] shadow-sm flex-shrink-0 transition-transform group-hover:scale-105 active:scale-95">
              <Music2 className="w-4 h-4 text-amber-400" />
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#0c0e12] animate-pulse" />
            </div>

            {!isCollapsed && (
              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-base font-bold tracking-tight text-zinc-100 font-mono">
                    ARPEGIA
                  </span>
                  <span className="px-1.5 py-0.2 text-[9px] font-mono font-medium uppercase tracking-wider rounded bg-zinc-800 text-zinc-400 border border-white/[0.08]">
                    Studio
                  </span>
                </div>
                <span className="text-[10px] text-zinc-500 font-mono truncate">
                  AI Guitar Platform
                </span>
              </div>
            )}
          </Link>

          {/* Desktop Collapse / Expand Toggle Button */}
          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            className="hidden md:flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.06] bg-zinc-900/60 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition active:scale-90 cursor-pointer"
            title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5" />
            ) : (
              <ChevronLeft className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {/* Active Song Banner (if song loaded and not collapsed) */}
        {!isCollapsed && analysisData?.metadata?.filename && (
          <div className="mx-3 mt-3 p-2.5 rounded-xl border border-white/[0.06] bg-zinc-900/40 font-mono">
            <div className="flex items-center justify-between text-[10px] text-zinc-500 mb-1">
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                ACTIVE TRACK
              </span>
              <span className="text-amber-400/90 font-medium">
                {analysisData.metadata.bpm || 120} BPM
              </span>
            </div>
            <div className="text-xs font-semibold text-zinc-200 truncate" title={analysisData.metadata.filename}>
              {analysisData.metadata.filename}
            </div>
          </div>
        )}

        {/* Navigation Sections */}
        <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5 no-scrollbar">
          {NAVIGATION_SECTIONS.map((section) => (
            <div key={section.title} className="space-y-1">
              {!isCollapsed && (
                <div className="px-2 text-[10px] font-mono font-semibold uppercase tracking-wider text-zinc-500">
                  {section.title}
                </div>
              )}

              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const active = isItemActive(item.href);
                  const Icon = item.icon;

                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      onClick={onCloseMobile}
                      className={`group relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-xs font-mono font-medium transition-all active:scale-[0.98] cursor-pointer ${
                        active
                          ? "bg-zinc-800/90 text-zinc-100 shadow-sm border border-white/[0.08]"
                          : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60"
                      }`}
                      title={isCollapsed ? `${item.name}: ${item.description}` : undefined}
                    >
                      {/* Active indicator bar */}
                      {active && (
                        <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.6)]" />
                      )}

                      <Icon
                        className={`w-4 h-4 flex-shrink-0 transition-colors ${
                          active
                            ? "text-amber-400"
                            : "text-zinc-400 group-hover:text-zinc-200"
                        }`}
                      />

                      {!isCollapsed && (
                        <div className="flex-1 min-w-0 flex items-center justify-between gap-1.5">
                          <span className="truncate">{item.name}</span>
                          {item.badge && (
                            <span
                              className={`rounded border px-1.5 py-0.2 text-[9px] font-mono uppercase font-semibold flex-shrink-0 ${
                                item.badgeColor || "bg-zinc-800 text-zinc-400 border-white/[0.08]"
                              }`}
                            >
                              {item.badge}
                            </span>
                          )}
                        </div>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Bottom Engine Configuration & System Footer */}
        <div className="p-3 border-t border-white/[0.08] bg-zinc-950/60 space-y-2">
          {/* Mock vs Live FastAPI Toggle */}
          {!isCollapsed ? (
            <div className="flex items-center justify-between p-2 rounded-lg bg-zinc-900/60 border border-white/[0.06] text-xs font-mono">
              <div className="flex items-center gap-2">
                <Cpu
                  className={`w-3.5 h-3.5 ${
                    mockMode ? "text-amber-400" : "text-emerald-400"
                  }`}
                />
                <div className="flex flex-col">
                  <span className="text-[11px] font-semibold text-zinc-200">
                    {mockMode ? "Mock Engine" : "FastAPI Live"}
                  </span>
                  <span className="text-[9px] text-zinc-500">
                    {mockMode ? "Simulation" : "localhost:8000"}
                  </span>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={mockMode}
                onClick={() => setMockMode(!mockMode)}
                className={`relative inline-flex h-4 w-7 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  mockMode ? "bg-amber-500" : "bg-emerald-500"
                }`}
                title={mockMode ? "Switch to Live FastAPI Backend" : "Switch to Mock Simulation"}
              >
                <span
                  className={`pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                    mockMode ? "translate-x-3" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setMockMode(!mockMode)}
              className="w-full flex items-center justify-center p-2 rounded-lg bg-zinc-900/60 hover:bg-zinc-800 border border-white/[0.06] text-zinc-400 hover:text-zinc-200 transition"
              title={mockMode ? "Engine: Mock Simulation" : "Engine: Live FastAPI"}
            >
              <Cpu
                className={`w-4 h-4 ${
                  mockMode ? "text-amber-400" : "text-emerald-400"
                }`}
              />
            </button>
          )}

          {/* Quick Preset Selector */}
          {!isCollapsed && (
            <div className="flex items-center gap-1.5 pt-1 font-mono text-[11px]">
              <span className="text-zinc-500 text-[10px]">DEMO:</span>
              <button
                type="button"
                onClick={() => handleLoadPreset("neo-soul-g")}
                className="flex-1 px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-white/[0.06] text-center text-[10px] transition cursor-pointer active:scale-95 truncate"
                title="Load Neo Soul Demo"
              >
                Neo Soul (G)
              </button>
              <button
                type="button"
                onClick={() => handleLoadPreset("acoustic-c")}
                className="flex-1 px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-white/[0.06] text-center text-[10px] transition cursor-pointer active:scale-95 truncate"
                title="Load Acoustic Demo"
              >
                Acoustic (C)
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
