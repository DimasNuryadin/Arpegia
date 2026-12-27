"use client";

import React, { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  FileAudio,
  Sliders,
  Music2,
  Mic,
  Layers,
  ChevronLeft,
  ChevronRight,
  Cpu,
  BookOpen,
  GraduationCap,
  Disc3,
  FileText,
} from "lucide-react";
import { useStudio } from "../context/StudioContext";
import { useLanguage } from "../context/LanguageContext";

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
        id: "theory",
        name: "Music Theory",
        href: "/theory",
        icon: GraduationCap,
        badge: "Scales",
        badgeColor: "bg-emerald-500/15 border-emerald-500/30 text-emerald-300",
        description: "Interactive scales, modes & boxes",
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
  const { mockMode, setMockMode, backendStatus, analysisData, handleLoadPreset } = useStudio();
  const { t } = useLanguage();
  const collapsed = isCollapsed && !isMobileOpen;

  const localizedSections = NAVIGATION_SECTIONS.map((section, idx) => ({
    ...section,
    title: idx === 0 ? t.sidebar.studioEngineSection : t.sidebar.arrangeSection,
    items: section.items.map((item) => {
      const key = item.id as keyof typeof t.sidebar.nav;
      const tr = t.sidebar.nav[key];
      return tr
        ? { ...item, name: tr.name, description: tr.desc }
        : item;
    }),
  }));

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
        aria-label="Sidebar"
        className={`fixed top-0 bottom-0 left-0 z-50 flex flex-shrink-0 flex-col overflow-hidden border-r border-border-subtle bg-surface text-ink-secondary transition-[width,transform] duration-200 ease-out md:static w-64 max-w-[85vw] ${
          isMobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full md:translate-x-0"
        } ${collapsed ? "md:w-18" : "md:w-64"}`}
      >
        {/* Top Brand Header — aligned to AppShell header height (h-14 sm:h-16) */}
        <div
          className={`h-14 sm:h-16 flex-shrink-0 flex items-center border-b border-border-subtle ${
            collapsed ? "justify-center px-2" : "justify-between gap-2 px-3.5"
          }`}
        >
          <Link
            href="/transcribe"
            onClick={onCloseMobile}
            aria-label={collapsed ? "Arpegia Studio — Home" : undefined}
            title={collapsed ? "Arpegia Studio" : undefined}
            className={`group flex items-center cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
              collapsed ? "justify-center w-10 h-10" : "gap-2.5 min-w-0"
            }`}
          >
            <div className="relative flex items-center justify-center w-8 h-8 rounded-lg bg-elevated border border-border-strong flex-shrink-0 transition-transform duration-150 group-hover:scale-105 group-active:scale-95">
              <Image
                src="/brand/arpegia-mark.png"
                alt={collapsed ? "" : "Arpegia logo"}
                width={300}
                height={124}
                unoptimized
                priority
                aria-hidden={collapsed ? true : undefined}
                className="w-[26px] h-auto object-contain dark:invert select-none pointer-events-none"
              />
              <span
                className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-surface"
                aria-hidden="true"
              />
            </div>

            {!collapsed && (
              <div className="flex flex-col min-w-0 overflow-hidden">
                <div className="flex items-center gap-1.5 whitespace-nowrap">
                  <span translate="no" className="text-[15px] font-semibold tracking-tight text-ink-primary">
                    Arpegia
                  </span>
                  <span className="px-1.5 py-0.5 text-[9px] font-mono font-medium uppercase tracking-wider rounded bg-elevated text-ink-secondary border border-border-subtle">
                    Studio
                  </span>
                </div>
                <span className="text-[10px] text-ink-muted font-mono truncate whitespace-nowrap">
                  {t.sidebar.tagline}
                </span>
              </div>
            )}
          </Link>

          {/* Desktop Collapse Button (Expanded State) */}
          {!collapsed && (
            <button
              type="button"
              onClick={() => setIsCollapsed(true)}
              className="hidden md:flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-elevated text-ink-secondary hover:text-ink-primary hover:border-border-strong transition-colors active:scale-90 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
              title={t.sidebar.collapse}
              aria-label={t.sidebar.collapse}
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Desktop Expand Button Row (Collapsed Rail State — clean centered slot below header) */}
        {collapsed && (
          <div className="hidden md:flex flex-col items-center pt-2.5 pb-1 flex-shrink-0">
            <button
              type="button"
              onClick={() => setIsCollapsed(false)}
              className="flex h-8 w-10 items-center justify-center rounded-lg border border-border-subtle bg-elevated/80 text-ink-secondary hover:bg-elevated hover:text-ink-primary hover:border-border-strong transition-colors active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
              title={t.sidebar.expand}
              aria-label={t.sidebar.expand}
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <div className="w-6 h-px bg-border-subtle mt-2.5" aria-hidden="true" />
          </div>
        )}

        {/* Active Song Banner (if song loaded and not collapsed) */}
        {!collapsed && analysisData?.metadata?.filename && (
          <div className="mx-3 mt-3 p-2.5 rounded-xl border border-border-subtle bg-inset font-mono flex-shrink-0">
            <div className="flex items-center justify-between gap-2 text-[10px] text-ink-muted mb-1 whitespace-nowrap">
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 flex-shrink-0" aria-hidden="true" />
                {t.sidebar.activeTrack}
              </span>
              <span className="text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">
                {analysisData.metadata.bpm || 120} BPM
              </span>
            </div>
            <div className="text-xs font-semibold text-ink-primary truncate" title={analysisData.metadata.filename}>
              {analysisData.metadata.filename}
            </div>
          </div>
        )}

        {/* Navigation Sections */}
        <nav
          aria-label="Studio navigation"
          className={`flex-1 overflow-y-auto overflow-x-hidden no-scrollbar ${
            collapsed ? "px-2 py-2 space-y-1.5" : "px-2.5 py-3 space-y-5"
          }`}
        >
          {localizedSections.map((section, sectionIndex) => (
            <div key={section.title} className={collapsed ? "space-y-1" : "space-y-1"}>
              {collapsed ? (
                sectionIndex > 0 && (
                  <div className="w-6 h-px bg-border-subtle mx-auto my-2" aria-hidden="true" />
                )
              ) : (
                <div className="px-2 text-[10px] font-mono font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                  {section.title}
                </div>
              )}

              <div className={collapsed ? "flex flex-col items-center space-y-1" : "space-y-0.5"}>
                {section.items.map((item) => {
                  const active = isItemActive(item.href);
                  const Icon = item.icon;

                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      onClick={onCloseMobile}
                      aria-current={active ? "page" : undefined}
                      aria-label={collapsed ? item.name : undefined}
                      title={collapsed ? `${item.name}: ${item.description}` : undefined}
                      className={`group relative flex items-center rounded-lg text-xs font-medium transition-[background-color,color,border-color,transform] duration-150 active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
                        collapsed
                          ? "w-10 h-10 justify-center p-0 mx-auto"
                          : "w-full gap-3 px-2.5 py-2"
                      } ${
                        active
                          ? "bg-elevated text-ink-primary font-semibold border border-border-strong"
                          : "text-ink-secondary hover:text-ink-primary hover:bg-inset border border-transparent"
                      }`}
                    >
                      {active && (
                        <span
                          className={`absolute left-0 w-[3px] rounded-r bg-emerald-500 pointer-events-none ${
                            collapsed ? "top-2.5 bottom-2.5" : "top-1.5 bottom-1.5"
                          }`}
                          aria-hidden="true"
                        />
                      )}

                      <Icon
                        aria-hidden="true"
                        className={`w-4 h-4 flex-shrink-0 transition-colors ${
                          active
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-ink-muted group-hover:text-ink-primary"
                        }`}
                      />

                      {!collapsed && (
                        <div className="flex-1 min-w-0 flex items-center justify-between gap-1.5">
                          <span className="truncate">{item.name}</span>
                          {item.badge && (
                            <span className="rounded border px-1.5 py-px text-[9px] font-mono uppercase font-semibold flex-shrink-0 bg-inset text-ink-muted border-border-subtle">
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
        </nav>

        {/* Bottom Engine Configuration & System Footer */}
        <div className="flex-shrink-0 border-t border-border-subtle bg-inset/70 pb-safe">
          <div
            className={`space-y-2 ${
              collapsed ? "px-2 py-2.5 flex flex-col items-center" : "p-3"
            }`}
          >
          {/* Mock vs Live FastAPI Toggle */}
          {!collapsed ? (
            <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-surface border border-border-subtle text-xs font-mono">
              <div className="flex items-center gap-2 min-w-0">
                <Cpu
                  aria-hidden="true"
                  className={`w-3.5 h-3.5 flex-shrink-0 ${
                    mockMode || backendStatus === "mock"
                      ? "text-amber-600 dark:text-amber-400"
                      : backendStatus === "online"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : backendStatus === "connecting"
                          ? "text-sky-600 dark:text-sky-400"
                          : "text-rose-600 dark:text-rose-400"
                  }`}
                />
                <div className="flex flex-col min-w-0 whitespace-nowrap">
                  <span className="text-[11px] font-semibold text-ink-primary truncate">
                    {mockMode || backendStatus === "mock"
                      ? t.sidebar.mockEngine
                      : backendStatus === "online"
                        ? t.header.apiOnline
                        : backendStatus === "connecting"
                          ? t.header.connecting
                          : t.header.apiOffline}
                  </span>
                  <span className="text-[9px] text-ink-muted truncate">
                    {mockMode || backendStatus === "mock"
                      ? t.sidebar.simulation
                      : backendStatus === "online"
                        ? t.sidebar.backendReachable
                        : backendStatus === "connecting"
                          ? t.sidebar.checkingHealth
                          : t.sidebar.backendUnreachable}
                  </span>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={mockMode}
                aria-label="Toggle Mock Engine Mode"
                onClick={() => setMockMode(!mockMode)}
                className={`relative inline-flex h-4 w-7 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                  mockMode ? "bg-amber-500" : "bg-emerald-500"
                }`}
                title={mockMode ? t.sidebar.switchToLive : t.sidebar.switchToMock}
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
              aria-label={
                mockMode
                  ? "Engine: Mock Simulation. Switch to Live FastAPI"
                  : "Engine: Live FastAPI. Switch to Mock Simulation"
              }
              title={mockMode ? "Engine: Mock Simulation" : "Engine: Live FastAPI"}
              className="w-10 h-10 mx-auto flex items-center justify-center rounded-lg bg-surface hover:bg-elevated border border-border-subtle hover:border-border-strong text-ink-secondary hover:text-ink-primary transition-colors active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
            >
              <Cpu
                aria-hidden="true"
                className={`w-4 h-4 ${
                  mockMode ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"
                }`}
              />
            </button>
          )}

          {/* Quick Preset Selector */}
          {!collapsed && (
            <div className="flex items-center gap-1.5 pt-1 font-mono text-[11px] whitespace-nowrap">
              <span className="text-ink-muted text-[10px]">{t.sidebar.demoLabel}</span>
              <button
                type="button"
                onClick={() => handleLoadPreset("neo-soul-g")}
                className="flex-1 px-1.5 py-1 rounded bg-surface hover:bg-elevated text-ink-primary border border-border-subtle text-center text-[10px] transition cursor-pointer active:scale-95 truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                title={t.sidebar.loadNeoSoul}
              >
                Neo Soul (G)
              </button>
              <button
                type="button"
                onClick={() => handleLoadPreset("acoustic-c")}
                className="flex-1 px-1.5 py-1 rounded bg-surface hover:bg-elevated text-ink-primary border border-border-subtle text-center text-[10px] transition cursor-pointer active:scale-95 truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                title={t.sidebar.loadAcoustic}
              >
                Acoustic (C)
              </button>
            </div>
          )}
          </div>
        </div>
      </aside>
    </>
  );
}
