"use client";

import React, {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import {
  Play,
  Pause,
  Square,
  Upload,
  Gauge,
  Music2,
  FileCode,
  Layers,
  Sparkles,
  Eye,
  Filter,
  FileText,
  Volume2,
  ChevronDown,
  ChevronUp,
  Minimize2,
  Maximize2,
  LayoutGrid,
  Columns,
  Compass,
  ArrowLeft,
  Globe,
} from "lucide-react";
import {
  DEFAULT_GUITAR_TUNING,
  TabMeasure,
  TabNote,
  TabTechnique,
  TablatureData,
  VoiceFilterMode,
} from "../types";
import { parseAsciiTab, ParsedTabResult } from "../lib/ascii-tab-parser";
import { GUITAR_TAB_PRESETS, TabPreset } from "../lib/tab-presets";
import {
  guitarSynth,
  GUITAR_INSTRUMENTS,
  GuitarInstrumentType,
} from "../lib/synth";
import { GuitarFretboard } from "./GuitarFretboard";
import { useStudio } from "../context/StudioContext";
import { OnlineTabExplorer } from "./OnlineTabExplorer";
import { OnlineTabItem } from "../lib/online-tabs";
import type { ThemeMode } from "../lib/theme";

export type NotationDisplayMode = "alphatab" | "arpegia_staff";

const subscribeClient = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

function setAlphaTabProp(api: unknown, prop: string, value: unknown): void {
  if (!api || typeof api !== "object") return;
  try {
    (api as Record<string, unknown>)[prop] = value;
  } catch {}
}

interface TabReaderStudioProps {
  theme?: ThemeMode;
  onSendToArrangement?: (tab: TablatureData, title: string) => void;
}

/**
 * Sanitizes tempo automations on loaded scores:
 * 1. Rounds all fractional tempo values to clean integer BPMs (e.g. 65.9176 -> 66).
 * 2. Hides redundant tempo markings that repeat the current effective tempo without descriptive text.
 * 3. Resolves collisions where multiple tempo markings appear within ~20% of the same bar,
 *    preventing overlapping number glyphs (such as GP ritardando ramps colliding with tempo resets).
 */
function sanitizeScoreTempoAutomations(score: unknown): void {
  if (!score || typeof score !== "object") return;

  const s = score as {
    tempo?: number;
    masterBars?: Array<{
      index?: number;
      tempoAutomations?: Array<{
        type?: number;
        value: number;
        isLinear?: boolean;
        ratioPosition?: number;
        text?: string;
        isVisible?: boolean;
      }>;
    }>;
  };

  if (!Array.isArray(s.masterBars)) return;

  const firstMbTempo = s.masterBars[0]?.tempoAutomations?.[0]?.value;
  let lastEffectiveTempo =
    typeof firstMbTempo === "number" && firstMbTempo > 0
      ? Math.round(firstMbTempo)
      : 120;

  for (let mbIdx = 0; mbIdx < s.masterBars.length; mbIdx++) {
    const mb = s.masterBars[mbIdx];
    if (!Array.isArray(mb.tempoAutomations) || mb.tempoAutomations.length === 0) continue;

    const visibleInBar: Array<{
      type?: number;
      value: number;
      isLinear?: boolean;
      ratioPosition?: number;
      text?: string;
      isVisible?: boolean;
    }> = [];

    for (let aIdx = 0; aIdx < mb.tempoAutomations.length; aIdx++) {
      const auto = mb.tempoAutomations[aIdx];
      // Only process tempo automations (type === 0 or undefined)
      if (typeof auto.type === "number" && auto.type !== 0) continue;

      if (typeof auto.value === "number") {
        auto.value = Math.round(auto.value);
      }

      if (auto.isVisible === false) continue;

      // 1. Redundant tempo check:
      // If not the very first bar (mbIdx > 0), and tempo matches the active tempo, and there's no label text:
      if (mbIdx > 0 && auto.value === lastEffectiveTempo && (!auto.text || auto.text.trim() === "")) {
        auto.isVisible = false;
        continue;
      }

      // 2. Proximity collision check within same bar:
      const ratio = typeof auto.ratioPosition === "number" ? auto.ratioPosition : 0;
      const colliding = visibleInBar.find(
        (existing) => Math.abs((existing.ratioPosition ?? 0) - ratio) < 0.20
      );

      if (colliding) {
        // If one is a linear ramp transition point (rit./accel.) and one is steady, hide the ramp point
        if (auto.isLinear && !colliding.isLinear) {
          auto.isVisible = false;
          continue;
        } else if (!auto.isLinear && colliding.isLinear) {
          colliding.isVisible = false;
          const idx = visibleInBar.indexOf(colliding);
          if (idx !== -1) visibleInBar.splice(idx, 1);
        } else if (auto.text && (!colliding.text || colliding.text.trim() === "")) {
          colliding.isVisible = false;
          const idx = visibleInBar.indexOf(colliding);
          if (idx !== -1) visibleInBar.splice(idx, 1);
        } else {
          // If both are same, keep the later / target tempo marking
          colliding.isVisible = false;
          const idx = visibleInBar.indexOf(colliding);
          if (idx !== -1) visibleInBar.splice(idx, 1);
        }
      }

      visibleInBar.push(auto);
      lastEffectiveTempo = auto.value;
    }
  }
}

/**
 * Converts an AlphaTab Score object (from Guitar Pro .gp/.gp5/.gpx or MusicXML)
 * into Arpegia TablatureData for playback on guitarSynth and the Interactive Staff.
 */
function convertAlphaTabScoreToTablature(score: unknown): TablatureData | null {
  if (!score || typeof score !== "object") return null;

  try {
    const s = score as {
      title?: string;
      tempo?: number;
      masterBars?: Array<{
        start: number;
        tempoAutomations?: Array<{ value: number }>;
      }>;
      tracks?: Array<{
        name?: string;
        staves?: Array<{
          bars?: Array<{
            index: number;
            voices?: Array<{
              beats?: Array<{
                absolutePlaybackStart?: number;
                playbackDuration?: number;
                notes?: Array<{
                  id?: number;
                  string: number;
                  fret: number;
                  realValue?: number;
                  isDead?: boolean;
                  isGhost?: boolean;
                  harmonicType?: number;
                  bendType?: number;
                }>;
              }>;
            }>;
          }>;
        }>;
      }>;
    };

    if (!s.tracks || s.tracks.length === 0) return null;

    const track =
      s.tracks.find((t) => t.staves && t.staves.length > 0) || s.tracks[0];
    if (!track.staves || track.staves.length === 0) return null;
    const staff = track.staves[0];
    if (!staff.bars || staff.bars.length === 0) return null;

    const bpm = Math.round(
      s.tempo || s.masterBars?.[0]?.tempoAutomations?.[0]?.value || 100
    );
    const tickToSec = (ticks: number) => (ticks / 960) * (60 / bpm);

    const measures: TabMeasure[] = [];
    const numBars = staff.bars.length;

    for (let barIdx = 0; barIdx < numBars; barIdx++) {
      const bar = staff.bars[barIdx];
      const mb = s.masterBars?.[barIdx];
      const nextMb = s.masterBars?.[barIdx + 1];

      const barStartTicks = mb ? mb.start : barIdx * 3840;
      const barEndTicks = nextMb ? nextMb.start : barStartTicks + 3840;

      const barStartTime = Math.round(tickToSec(barStartTicks) * 100) / 100;
      const barEndTime = Math.max(
        barStartTime + 0.5,
        Math.round(tickToSec(barEndTicks) * 100) / 100
      );

      const notes: TabNote[] = [];

      if (bar.voices) {
        bar.voices.forEach((voice) => {
          if (!voice.beats) return;
          voice.beats.forEach((beat) => {
            if (!beat.notes || beat.notes.length === 0) return;

            const beatStartTicks = beat.absolutePlaybackStart ?? barStartTicks;
            const beatDurTicks = beat.playbackDuration ?? 960;

            const noteStartTime =
              Math.round(tickToSec(beatStartTicks) * 100) / 100;
            const noteDur = Math.max(
              0.08,
              Math.round(tickToSec(beatDurTicks) * 100) / 100
            );

            beat.notes.forEach((n, nIdx) => {
              // AlphaTab note.string: 1 = Low E (6th string), 6 = High E (1st string)
              // Arpegia string: 1 = High E, 6 = Low E
              const arpegiaString = Math.max(
                1,
                Math.min(6, 7 - (n.string || 1))
              );
              const midi = n.realValue ?? 40 + n.fret;
              const noteId = `score_n_${barIdx}_${beatStartTicks}_${
                n.id ?? nIdx
              }`;

              let tech: TabTechnique = "normal";
              if (n.bendType && n.bendType > 0) tech = "bend";

              notes.push({
                id: noteId,
                string: arpegiaString,
                fret: Math.max(0, n.fret),
                midi,
                note_name: "",
                confidence: 1.0,
                technique: tech,
                start_time: noteStartTime,
                duration: noteDur,
                voice: n.isDead
                  ? "percussive"
                  : arpegiaString > 4
                  ? "bass"
                  : "melody",
              });
            });
          });
        });
      }

      measures.push({
        measure_number: barIdx + 1,
        start_time: barStartTime,
        end_time: barEndTime,
        notes,
      });
    }

    return {
      tuning: ["E2", "A2", "D3", "G3", "B3", "E4"],
      capo: 0,
      difficulty: "Intermediate",
      measures,
      ascii_tab: "",
    };
  } catch (err) {
    console.warn("Failed to convert AlphaTab Score to TablatureData:", err);
    return null;
  }
}

export function TabReaderStudio({
  theme: themeProp,
  onSendToArrangement,
}: TabReaderStudioProps) {
  const { tabScoreSession, setTabScoreSession, theme: studioTheme } = useStudio();
  const effectiveTheme = themeProp ?? studioTheme;

  // Score Loading State (Initialized from global StudioContext so it survives page navigation!)
  const [hasLoadedScore, setHasLoadedScore] = useState<boolean>(
    tabScoreSession.hasLoadedScore
  );
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    tabScoreSession.presetId || ""
  );
  const [currentTitle, setCurrentTitle] = useState<string>(
    tabScoreSession.title || ""
  );
  const currentTitleRef = useRef<string>(tabScoreSession.title || "");
  const [currentGenre, setCurrentGenre] = useState<string>(
    tabScoreSession.genre || ""
  );
  const [rawAsciiText, setRawAsciiText] = useState<string>(
    tabScoreSession.asciiText || ""
  );
  const [isRawEditorOpen, setIsRawEditorOpen] = useState<boolean>(false);
  const [isOnlineSearchOpen, setIsOnlineSearchOpen] = useState<boolean>(false);

  // Uploaded Score Buffer & Converted Tablature State
  const [isBinaryUpload, setIsBinaryUpload] = useState<boolean>(
    Boolean(tabScoreSession.binaryBuffer)
  );
  const isBinaryUploadRef = useRef<boolean>(
    Boolean(tabScoreSession.binaryBuffer)
  );
  const binaryBufferRef = useRef<ArrayBuffer | null>(
    tabScoreSession.binaryBuffer || null
  );
  const [customTablature, setCustomTablature] = useState<TablatureData | null>(
    tabScoreSession.tablature || null
  );

  // Guard flags to prevent AlphaTab's default startup blank score from hijacking the view
  const hasLoadedScoreRef = useRef<boolean>(tabScoreSession.hasLoadedScore);
  const isUserLoadInProgressRef = useRef<boolean>(false);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const [voiceFilter, setVoiceFilter] = useState<VoiceFilterMode>("all");
  const [activeNotes, setActiveNotes] = useState<TabNote[]>([]);

  // View Display Mode & Staff Layout
  const [displayMode, setDisplayMode] =
    useState<NotationDisplayMode>("alphatab");
  const [staffLayout, setStaffLayout] = useState<"grid" | "strip">("grid");
  const [autoScroll, setAutoScroll] = useState<boolean>(true);
  const autoScrollRef = useRef<boolean>(true);
  const isMounted = useSyncExternalStore(
    subscribeClient,
    getClientSnapshot,
    getServerSnapshot
  );
  const [isFloatingBarMinimized, setIsFloatingBarMinimized] =
    useState<boolean>(false);
  const [showFretboard, setShowFretboard] = useState<boolean>(true);

  useEffect(() => {
    autoScrollRef.current = autoScroll;
    const api = alphaTabApiRef.current as {
      settings?: {
        player?: {
          scrollMode?: number;
          scrollElement?: string;
        };
      };
    } | null;
    if (api && api.settings && api.settings.player) {
      // Keep alphaTab's internal scroll at 0 so it doesn't fight our smooth viewport auto-scroll
      setAlphaTabProp(api.settings.player, "scrollMode", 0);
    }
  }, [autoScroll]);

  // Guitar Tone / Soundfont State
  const [activeInstrument, setActiveInstrument] =
    useState<GuitarInstrumentType>(guitarSynth.getInstrument());
  const [isSampleLoaded, setIsSampleLoaded] = useState<boolean>(
    guitarSynth.isSampleLoaded()
  );

  // DOM Refs
  const alphaTabContainerRef = useRef<HTMLDivElement | null>(null);
  const alphaTabApiRef = useRef<unknown>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const measureRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const parsedResult: ParsedTabResult = useMemo(() => {
    const presetBpm =
      GUITAR_TAB_PRESETS.find((p) => p.id === selectedPresetId)?.bpm || 100;
    if (!rawAsciiText || rawAsciiText.trim().length === 0) {
      return {
        tablature: {
          tuning: DEFAULT_GUITAR_TUNING,
          capo: 0,
          difficulty: "Intermediate",
          measures: [],
          ascii_tab: "",
        },
        alphaTex: "",
        bpm: presetBpm,
        timeSignature: "4/4",
        totalNotes: 0,
        totalMeasures: 0,
      };
    }
    return parseAsciiTab(rawAsciiText, {
      bpm: presetBpm,
      title:
        GUITAR_TAB_PRESETS.find((p) => p.id === selectedPresetId)?.title ||
        currentTitle ||
        "",
    });
  }, [rawAsciiText, selectedPresetId, currentTitle]);

  // activeTablature uses customTablature (if uploaded via GP/MusicXML) or parsedResult.tablature (if ASCII preset)
  const activeTablature = useMemo(() => {
    return customTablature || parsedResult.tablature;
  }, [customTablature, parsedResult.tablature]);

  const totalMeasures = activeTablature.measures.length;
  const totalDuration = useMemo(() => {
    if (activeTablature.measures.length === 0) return 4;
    const lastMeasure =
      activeTablature.measures[activeTablature.measures.length - 1];
    return lastMeasure.end_time || 4;
  }, [activeTablature.measures]);

  // Determine continuous active measure without gaps (prevents playhead blinking)
  const activeMeasureIndex = useMemo(() => {
    if (!isPlaying || activeTablature.measures.length === 0) return -1;
    const measures = activeTablature.measures;
    const lastMeasure = measures[measures.length - 1];

    if (currentTime < measures[0].start_time) return 0;
    if (currentTime >= lastMeasure.end_time) return -1;

    for (let i = 0; i < measures.length; i++) {
      const nextM = measures[i + 1];
      if (!nextM || currentTime < nextM.start_time) {
        return i;
      }
    }
    return measures.length - 1;
  }, [isPlaying, currentTime, activeTablature.measures]);

  // Auto-scroll to keep active measure in center of view (both Mode A & B)
  useEffect(() => {
    if (!isPlaying || !autoScroll || activeMeasureIndex < 0) return;
    if (displayMode === "arpegia_staff") {
      const activeEl = measureRefs.current[activeMeasureIndex + 1];
      const mainEl = document.querySelector("main");
      if (activeEl && mainEl) {
        const elRect = activeEl.getBoundingClientRect();
        if (elRect.height > 10 && elRect.top > 0) {
          const mainRect = mainEl.getBoundingClientRect();
          const relTop = elRect.top - mainRect.top;
          if (relTop < 70 || relTop > mainRect.height - 240) {
            mainEl.scrollTo({
              top: mainEl.scrollTop + relTop - 130,
              behavior: "smooth",
            });
          }
        }
      }
    }
  }, [isPlaying, autoScroll, activeMeasureIndex, displayMode]);

  // Sync Instrument Soundfont status
  useEffect(() => {
    const unsub = guitarSynth.onInstrumentStateChange((inst, ready) => {
      setActiveInstrument(inst);
      setIsSampleLoaded(ready);
    });
    return unsub;
  }, []);

  // Initialize AlphaTab engine once on mount with theme-aware resources
  useEffect(() => {
    if (typeof window === "undefined") return;

    let isSubscribed = true;
    let apiInstance: unknown = null;
    const isDark = effectiveTheme === "dark";

    const initAlphaTab = async () => {
      try {
        const { AlphaTabApi } = await import("@coderline/alphatab");
        if (!isSubscribed || !alphaTabContainerRef.current) return;

        if (alphaTabApiRef.current) {
          try {
            (alphaTabApiRef.current as { destroy: () => void }).destroy();
          } catch {}
        }

        const api = new AlphaTabApi(alphaTabContainerRef.current, {
          core: {
            engine: "svg",
            fontDirectory: "/alphatab/font/",
            useWorkers: false,
          },
          display: {
            layoutMode: 0,
            staveProfile: 3,
            resources: {
              mainGlyphColor: isDark ? "#f4f4f5" : "#0f172a",
              secondaryGlyphColor: isDark
                ? "rgba(244, 244, 245, 0.65)"
                : "rgba(15, 23, 42, 0.65)",
              scoreInfoColor: isDark ? "#fafafa" : "#0f172a",
              staffLineColor: isDark ? "#3f3f46" : "#cbd5e1",
              barSeparatorColor: isDark ? "#52525b" : "#94a3b8",
              barNumberColor: isDark ? "#10b981" : "#059669",
            },
          },
          player: {
            enablePlayer: true,
            outputMode: 1,
            soundFont: "/alphatab/soundfont/sonivox.sf2",
            enableCursor: true,
            enableAnimatedBeatCursor: true,
            enableElementHighlighting: true,
            scrollMode: 0, // Disabled: our custom viewport handler takes care of smooth scrolling!
          },
        });

        apiInstance = api;
        alphaTabApiRef.current = api;

        // Plug in DAW-Grade Custom Cursor Handler (1:1 scale, zero 100x scale-down, zero flicker!)
        let customCursorEl: HTMLDivElement | null = null;
        (api as unknown as { customCursorHandler?: unknown }).customCursorHandler = {
          onAttach(cursors: { cursorWrapper: { element: HTMLElement } }) {
            if (!customCursorEl) {
              customCursorEl = document.createElement("div");
              customCursorEl.className = "arpegia-beat-cursor";

              const needle = document.createElement("div");
              needle.className = "arpegia-cursor-needle";
              customCursorEl.appendChild(needle);

              const pin = document.createElement("div");
              pin.className = "arpegia-cursor-pin";
              customCursorEl.appendChild(pin);
            }
            cursors.cursorWrapper.element.appendChild(customCursorEl);
          },
          onDetach() {
            if (customCursorEl) {
              customCursorEl.remove();
              customCursorEl = null;
            }
          },
          placeBarCursor(
            barCursor: {
              setBounds: (x: number, y: number, w: number, h: number) => void;
            },
            beatBounds: {
              barBounds: {
                masterBarBounds: {
                  visualBounds: { x: number; y: number; w: number; h: number };
                };
              };
            }
          ) {
            const barBounds = beatBounds.barBounds.masterBarBounds.visualBounds;
            barCursor.setBounds(
              barBounds.x,
              barBounds.y,
              barBounds.w,
              barBounds.h
            );
          },
          placeBeatCursor(
            _beatCursor: unknown,
            beatBounds: {
              barBounds: {
                masterBarBounds: {
                  visualBounds: { x: number; y: number; w: number; h: number };
                };
              };
            },
            startBeatX: number
          ) {
            const barBounds = beatBounds.barBounds.masterBarBounds.visualBounds;
            if (customCursorEl) {
              customCursorEl.style.transition = "left 0s linear";
              customCursorEl.style.left = `${startBeatX}px`;
              customCursorEl.style.top = `${barBounds.y}px`;
              customCursorEl.style.height = `${barBounds.h}px`;
            }
          },
          transitionBeatCursor(
            _beatCursor: unknown,
            _beatBounds: unknown,
            startBeatX: number,
            nextBeatX: number,
            duration: number,
            cursorMode: number
          ) {
            if (customCursorEl) {
              const factor = cursorMode === 1 ? 2 : 1;
              const targetX = startBeatX + (nextBeatX - startBeatX) * factor;
              const dur = duration * factor;
              customCursorEl.style.transition = `left ${dur}ms linear`;
              customCursorEl.style.left = `${targetX}px`;
            }
          },
        };

        // When a score is loaded into AlphaTab (from tex or GP binary), convert into TablatureData!
        api.scoreLoaded.on((score: unknown) => {
          if (!isSubscribed || !score) return;
          try {
            // Sanitize tempo automations (round fractional BPMs, eliminate visual digit collisions)
            sanitizeScoreTempoAutomations(score);

            const converted = convertAlphaTabScoreToTablature(score);

            // CRITICAL FIX: If user has not loaded a score and no user load is in progress,
            // ignore AlphaTab's initial empty startup score (1 bar 4/4 rest with 0 notes)!
            if (!hasLoadedScoreRef.current && !isUserLoadInProgressRef.current) {
              return;
            }

            if (converted && converted.measures.length > 0) {
              setCustomTablature(converted);
            }
            const s = score as {
              title?: string;
              tracks?: Array<{ name?: string }>;
            };
            const resolvedTitle =
              s.title && s.title.trim().length > 0
                ? s.title.trim()
                : currentTitleRef.current || s.tracks?.[0]?.name?.trim() || "Guitar Tab";
            currentTitleRef.current = resolvedTitle;
            setCurrentTitle(resolvedTitle);
            setHasLoadedScore(true);
            hasLoadedScoreRef.current = true;
            isUserLoadInProgressRef.current = false;

            // Persist into StudioContext session so it survives page navigation!
            setTabScoreSession((prev) => ({
              ...prev,
              hasLoadedScore: true,
              title: resolvedTitle,
              genre: prev.genre || (isBinaryUploadRef.current ? "Guitar Pro Score" : "ASCII Tab"),
              tablature: converted,
              binaryBuffer: binaryBufferRef.current || prev.binaryBuffer,
            }));
          } catch (convErr) {
            console.warn("AlphaTab score conversion notice:", convErr);
          }
        });

        // Ensure max volume when player or soundfont is ready
        api.playerReady.on(() => {
          if (!isSubscribed) return;
          try {
            api.masterVolume = 1.0;
          } catch {}
        });

        api.soundFontLoaded.on(() => {
          if (!isSubscribed) return;
          try {
            api.masterVolume = 1.0;
          } catch {}
        });

        // Restore score on mount if session has one loaded (e.g. user navigated to another page & came back)
        if (hasLoadedScoreRef.current) {
          isUserLoadInProgressRef.current = true;
          if (binaryBufferRef.current && api.load) {
            try {
              const at = await import("@coderline/alphatab");
              const score = at.importer.ScoreLoader.loadScoreFromBytes(
                new Uint8Array(binaryBufferRef.current),
                (api as { settings?: unknown }).settings as import("@coderline/alphatab").Settings
              );
              sanitizeScoreTempoAutomations(score);
              api.load(score as unknown as ArrayBuffer);
            } catch (err) {
              console.warn("Restoring binary score notice:", err);
              api.load(binaryBufferRef.current);
            }
          } else if (rawAsciiText && api.tex) {
            try {
              const parsed = parseAsciiTab(rawAsciiText, {
                bpm:
                  GUITAR_TAB_PRESETS.find((p) => p.id === selectedPresetId)?.bpm || 100,
                title:
                  GUITAR_TAB_PRESETS.find((p) => p.id === selectedPresetId)?.title ||
                  currentTitleRef.current ||
                  "",
              });
              if (parsed.alphaTex) {
                api.tex(parsed.alphaTex);
              }
            } catch (texErr) {
              console.warn("AlphaTex render notice:", texErr);
            }
          }
        }

        api.playerPositionChanged.on((args: { currentTime: number }) => {
          if (!isSubscribed) return;
          setCurrentTime(args.currentTime / 1000);
        });

        api.playerStateChanged.on((args: { state: number }) => {
          if (!isSubscribed) return;
          setIsPlaying(args.state === 1);
          if (args.state === 0 || args.state === 2) {
            setActiveNotes([]);
          }
        });

        // Highlight active notes on fretboard & auto-scroll view as beats play in AlphaTab
        api.playedBeatChanged.on((beat: unknown) => {
          if (!isSubscribed || !beat) return;
          try {
            // Auto-scroll viewport (<main>) to keep active beat / line in center of view
            if (autoScrollRef.current) {
              const cursor = (alphaTabContainerRef.current?.querySelector(
                ".arpegia-beat-cursor"
              ) ||
                alphaTabContainerRef.current?.querySelector(
                  ".at-cursor-bar"
                )) as HTMLElement | null;
              const mainEl = document.querySelector("main");
              if (cursor && mainEl) {
                const cRect = cursor.getBoundingClientRect();
                if (cRect.height > 10 && cRect.top > 0) {
                  const mRect = mainEl.getBoundingClientRect();
                  const relTop = cRect.top - mRect.top;
                  if (relTop < 70 || relTop > mRect.height - 240) {
                    mainEl.scrollTo({
                      top: mainEl.scrollTop + relTop - 130,
                      behavior: "smooth",
                    });
                  }
                }
              }
            }
            const b = beat as {
              notes?: Array<{
                string: number;
                fret: number;
                realValue?: number;
                id?: number;
              }>;
              absolutePlaybackStart?: number;
              playbackDuration?: number;
            };
            const beatNotes: TabNote[] = [];
            if (b.notes && b.notes.length > 0) {
              for (const n of b.notes) {
                // AlphaTab note.string: 1 is Low E (6th string), 6 is High E (1st string)
                // Arpegia/Guitar standard string: 1 is High E, 6 is Low E
                const arpegiaString = Math.max(
                  1,
                  Math.min(6, 7 - (n.string || 1))
                );
                beatNotes.push({
                  id: `at_note_${n.id ?? `${arpegiaString}_${n.fret}`}`,
                  string: arpegiaString,
                  fret: n.fret,
                  midi: n.realValue ?? 0,
                  note_name: "",
                  confidence: 1.0,
                  technique: "normal",
                  start_time: (b.absolutePlaybackStart || 0) / 1000,
                  duration: (b.playbackDuration || 500) / 1000,
                  voice: arpegiaString > 4 ? "bass" : "melody",
                });
              }
              setActiveNotes(beatNotes);
            } else {
              setActiveNotes([]);
            }
          } catch {}
        });
      } catch (err) {
        console.warn("AlphaTab dynamic import notice:", err);
      }
    };

    initAlphaTab();

    return () => {
      isSubscribed = false;
      guitarSynth.stopTabPlayback();
      if (apiInstance) {
        try {
          (apiInstance as { destroy: () => void }).destroy();
        } catch {}
      }
    };
    // Intentional mount-only AlphaTab initialization; theme updates run in a separate effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dynamically update AlphaTab score colors when Dark/Light theme changes without reloading the score
  useEffect(() => {
    const api = alphaTabApiRef.current as {
      settings?: {
        display?: {
          resources?: Record<string, unknown>;
        };
      };
      updateSettings?: () => void;
      render?: () => void;
    } | null;
    if (!api?.settings?.display?.resources) return;
    const isDark = effectiveTheme === "dark";
    try {
      Object.assign(api.settings.display.resources, {
        mainGlyphColor: isDark ? "#f4f4f5" : "#0f172a",
        secondaryGlyphColor: isDark
          ? "rgba(244, 244, 245, 0.65)"
          : "rgba(15, 23, 42, 0.65)",
        scoreInfoColor: isDark ? "#fafafa" : "#0f172a",
        staffLineColor: isDark ? "#3f3f46" : "#cbd5e1",
        barSeparatorColor: isDark ? "#52525b" : "#94a3b8",
        barNumberColor: isDark ? "#10b981" : "#059669",
      });
      api.updateSettings?.();
      if (hasLoadedScoreRef.current) {
        api.render?.();
      }
    } catch {}
  }, [effectiveTheme]);

  // Sync AlphaTex when preset or ASCII tab text changes (only if NOT in binary upload mode)
  useEffect(() => {
    if (isBinaryUploadRef.current) return;
    const api = alphaTabApiRef.current as {
      tex?: (tex: string) => void;
    } | null;
    if (api && parsedResult.alphaTex) {
      try {
        api.tex?.(parsedResult.alphaTex);
      } catch (err) {
        console.warn("AlphaTex update notice:", err);
      }
    }
  }, [parsedResult.alphaTex]);

  // Handle Play / Pause (Resume from exact paused timestamp without resetting!)
  const handleTogglePlayback = useCallback(() => {
    const api = alphaTabApiRef.current as {
      play?: () => boolean | void;
      pause?: () => void;
      stop?: () => void;
      timePosition?: number;
      masterVolume?: number;
    } | null;

    if (isPlaying) {
      // PAUSE: Stop audio synth but retain currentTime!
      guitarSynth.stopTabPlayback();
      if (api) {
        try {
          api.pause?.(); // Calling pause() retains AlphaTab's timePosition!
        } catch {}
      }
      setIsPlaying(false);
      setActiveNotes([]);
    } else {
      // RESUME / PLAY from currentTime
      setIsPlaying(true);

      if (displayMode === "alphatab" && api) {
        try {
          if (api.masterVolume !== undefined) {
            setAlphaTabProp(api, "masterVolume", 1.0);
          }
          // Sync AlphaTab to current paused time if needed
          if (
            api.timePosition !== undefined &&
            Math.abs(api.timePosition - currentTime * 1000) > 150
          ) {
            setAlphaTabProp(api, "timePosition", currentTime * 1000);
          }

          const playResult = api.play?.();
          // If AlphaTab returns false (e.g. MIDI not ready or soundfont loading), fallback to guitarSynth
          if (playResult === false) {
            guitarSynth.startTabPlayback(activeTablature.measures, {
              speed: playbackSpeed,
              startTime: currentTime,
              voiceFilter,
              onTimeUpdate: (time) => {
                setCurrentTime(time);
              },
              onNoteTrigger: (note) => {
                setActiveNotes([note]);
                setTimeout(() => setActiveNotes([]), 350);
              },
              onComplete: () => {
                setIsPlaying(false);
                setCurrentTime(0);
                setActiveNotes([]);
              },
            });
          }
        } catch (err) {
          console.warn(
            "AlphaTab play notice, falling back to guitarSynth:",
            err
          );
          guitarSynth.startTabPlayback(activeTablature.measures, {
            speed: playbackSpeed,
            startTime: currentTime,
            voiceFilter,
            onTimeUpdate: (time) => {
              setCurrentTime(time);
            },
            onNoteTrigger: (note) => {
              setActiveNotes([note]);
              setTimeout(() => setActiveNotes([]), 350);
            },
            onComplete: () => {
              setIsPlaying(false);
              setCurrentTime(0);
              setActiveNotes([]);
            },
          });
        }
      } else {
        // Mode B: Interactive staff uses guitarSynth from currentTime
        guitarSynth.startTabPlayback(activeTablature.measures, {
          speed: playbackSpeed,
          startTime: currentTime, // Starts from exact paused time!
          voiceFilter,
          onTimeUpdate: (time) => setCurrentTime(time),
          onNoteTrigger: (note) => {
            setActiveNotes([note]);
            setTimeout(() => setActiveNotes([]), 350);
          },
          onComplete: () => {
            setIsPlaying(false);
            setCurrentTime(0);
            setActiveNotes([]);
          },
        });
      }
    }
  }, [
    isPlaying,
    displayMode,
    activeTablature.measures,
    playbackSpeed,
    currentTime,
    voiceFilter,
    setIsPlaying,
    setCurrentTime,
    setActiveNotes,
  ]);

  // Handle Stop / Reset to Beginning
  const handleResetPlayback = useCallback(() => {
    guitarSynth.stopTabPlayback();
    const api = alphaTabApiRef.current as {
      stop?: () => void;
      timePosition?: number;
    } | null;
    if (api) {
      try {
        api.stop?.();
        setAlphaTabProp(api, "timePosition", 0);
      } catch {}
    }
    setIsPlaying(false);
    setCurrentTime(0);
    setActiveNotes([]);
    if (autoScrollRef.current) {
      document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [setIsPlaying, setCurrentTime, setActiveNotes]);

  // Handle Seek (Scrubber click or Bar jump)
  const handleSeek = useCallback(
    (targetTime: number) => {
      const clamped = Math.max(0, Math.min(totalDuration, targetTime));
      setCurrentTime(clamped);

      const api = alphaTabApiRef.current as { timePosition?: number } | null;
      if (api) {
        setAlphaTabProp(api, "timePosition", clamped * 1000);
      }

      if (isPlaying) {
        if (displayMode === "arpegia_staff") {
          guitarSynth.startTabPlayback(activeTablature.measures, {
            speed: playbackSpeed,
            startTime: clamped,
            voiceFilter,
            onTimeUpdate: (time) => {
              setCurrentTime(time);
            },
            onNoteTrigger: (note) => {
              setActiveNotes([note]);
              setTimeout(() => setActiveNotes([]), 350);
            },
            onComplete: () => {
              setIsPlaying(false);
              setCurrentTime(0);
              setActiveNotes([]);
            },
          });
        }
      }
    },
    [
      totalDuration,
      isPlaying,
      displayMode,
      activeTablature.measures,
      playbackSpeed,
      voiceFilter,
      setCurrentTime,
      setActiveNotes,
      setIsPlaying,
    ]
  );

  // Handle Speed Change
  const handleSpeedChange = (nextSpeed: number) => {
    setPlaybackSpeed(nextSpeed);
    guitarSynth.setTabPlaybackSpeed(nextSpeed);
    if (alphaTabApiRef.current) {
      setAlphaTabProp(alphaTabApiRef.current, "playbackSpeed", nextSpeed);
    }
  };

  const handleSelectPreset = (preset: TabPreset) => {
    handleResetPlayback();
    isBinaryUploadRef.current = false;
    setIsBinaryUpload(false);
    binaryBufferRef.current = null;
    isUserLoadInProgressRef.current = true;
    hasLoadedScoreRef.current = true;
    currentTitleRef.current = preset.title;

    setCustomTablature(null);
    setSelectedPresetId(preset.id);
    setCurrentTitle(preset.title);
    setCurrentGenre(preset.genre);
    setRawAsciiText(preset.asciiTab);
    setHasLoadedScore(true);

    setTabScoreSession({
      hasLoadedScore: true,
      sourceType: "preset",
      presetId: preset.id,
      title: preset.title,
      genre: preset.genre,
      asciiText: preset.asciiTab,
      binaryBuffer: null,
      tablature: null,
    });

    const api = alphaTabApiRef.current as {
      tex?: (tex: string) => void;
    } | null;
    if (api) {
      const parsed = parseAsciiTab(preset.asciiTab, {
        bpm: preset.bpm,
        title: preset.title,
      });
      try {
        api.tex?.(parsed.alphaTex);
      } catch {}
    }
  };

  // 1-Click Load Stevie Wonder - Isn't She Lovely (.gpx Guitar Pro)
  const handleLoadIsntSheLovely = async () => {
    handleResetPlayback();
    isBinaryUploadRef.current = true;
    setIsBinaryUpload(true);
    isUserLoadInProgressRef.current = true;
    hasLoadedScoreRef.current = true;
    currentTitleRef.current = "Isn't She Lovely";
    setSelectedPresetId("isnt_she_lovely");
    setCurrentTitle("Isn't She Lovely");
    setCurrentGenre("Guitar Pro (GPX) • Stevie Wonder");
    setHasLoadedScore(true);

    try {
      const res = await fetch("/isnt_she_lovely.gpx");
      const buffer = await res.arrayBuffer();
      binaryBufferRef.current = buffer;

      // Update StudioContext session with the buffer so it survives page navigation!
      setTabScoreSession({
        hasLoadedScore: true,
        sourceType: "gpx_sample",
        presetId: "isnt_she_lovely",
        title: "Isn't She Lovely",
        genre: "Guitar Pro (GPX) • Stevie Wonder",
        asciiText: "",
        binaryBuffer: buffer,
        tablature: null,
      });

      const api = alphaTabApiRef.current as {
        load?: (data: unknown) => void;
        settings?: unknown;
      } | null;
      if (api && api.load) {
        try {
          const at = await import("@coderline/alphatab");
          const score = at.importer.ScoreLoader.loadScoreFromBytes(
            new Uint8Array(buffer),
            api.settings as import("@coderline/alphatab").Settings
          );
          sanitizeScoreTempoAutomations(score);
          api.load(score);
        } catch {
          api.load(buffer);
        }
      }
    } catch (err) {
      console.error("Failed to load Isn't She Lovely GPX:", err);
    }
  };

  // Handle Online Tab Select (from Explorer)
  const handleSelectOnlineTab = async (item: OnlineTabItem) => {
    handleResetPlayback();
    isUserLoadInProgressRef.current = true;
    hasLoadedScoreRef.current = true;
    currentTitleRef.current = item.title;
    setSelectedPresetId(item.id);
    setCurrentTitle(item.title);
    setCurrentGenre(item.genre);
    setHasLoadedScore(true);

    const api = alphaTabApiRef.current as {
      load?: (data: unknown) => void;
      tex?: (tex: string) => void;
      settings?: unknown;
    } | null;

    if (item.gpxUrl) {
      isBinaryUploadRef.current = true;
      setIsBinaryUpload(true);
      setCustomTablature(null);
      setRawAsciiText("");

      try {
        const res = await fetch(item.gpxUrl);
        const buffer = await res.arrayBuffer();
        binaryBufferRef.current = buffer;

        setTabScoreSession({
          hasLoadedScore: true,
          sourceType: "gpx_sample",
          presetId: item.id,
          title: item.title,
          genre: item.genre,
          asciiText: "",
          binaryBuffer: buffer,
          tablature: null,
        });

        if (api && api.load) {
          try {
            const at = await import("@coderline/alphatab");
            const score = at.importer.ScoreLoader.loadScoreFromBytes(
              new Uint8Array(buffer),
              api.settings as import("@coderline/alphatab").Settings
            );
            sanitizeScoreTempoAutomations(score);
            api.load(score);
          } catch {
            api.load(buffer);
          }
        }
      } catch (err) {
        console.error("Failed to load online GPX score:", err);
      }
    }
  };

  // Handle Load from Custom Online URL
  const handleLoadCustomUrl = async (url: string) => {
    handleResetPlayback();
    isUserLoadInProgressRef.current = true;
    hasLoadedScoreRef.current = true;

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Gagal mengunduh tab (HTTP ${res.status}): ${res.statusText}`);
    }

    const contentType = res.headers.get("content-type") || "";
    const isBinary =
      url.endsWith(".gp") ||
      url.endsWith(".gpx") ||
      url.endsWith(".gp5") ||
      url.endsWith(".gp4") ||
      url.endsWith(".gp3") ||
      contentType.includes("octet-stream");

    const filename = url.split("/").pop()?.split("?")[0] || "Online Tab";
    const baseTitle = filename.replace(/\.[^/.]+$/, "");
    currentTitleRef.current = baseTitle;
    setCurrentTitle(baseTitle);
    setSelectedPresetId("custom_url");
    setHasLoadedScore(true);

    const api = alphaTabApiRef.current as {
      load?: (data: unknown) => void;
      tex?: (tex: string) => void;
      settings?: unknown;
    } | null;

    if (isBinary) {
      isBinaryUploadRef.current = true;
      setIsBinaryUpload(true);
      setCurrentGenre("Guitar Pro (Online)");
      const buffer = await res.arrayBuffer();
      binaryBufferRef.current = buffer;

      setTabScoreSession({
        hasLoadedScore: true,
        sourceType: "file_upload",
        presetId: "custom_url",
        title: baseTitle,
        genre: "Guitar Pro (Online)",
        asciiText: "",
        binaryBuffer: buffer,
        tablature: null,
      });

      if (api && api.load) {
        try {
          const at = await import("@coderline/alphatab");
          const score = at.importer.ScoreLoader.loadScoreFromBytes(
            new Uint8Array(buffer),
            api.settings as import("@coderline/alphatab").Settings
          );
          sanitizeScoreTempoAutomations(score);
          const resolvedTitle =
            score.title && score.title.trim().length > 0
              ? score.title.trim()
              : baseTitle;
          currentTitleRef.current = resolvedTitle;
          setCurrentTitle(resolvedTitle);
          api.load(score);
        } catch {
          api.load(buffer);
        }
      }
    } else {
      isBinaryUploadRef.current = false;
      setIsBinaryUpload(false);
      binaryBufferRef.current = null;
      setCurrentGenre("Web Tab (Online)");
      const text = await res.text();
      setRawAsciiText(text);

      setTabScoreSession({
        hasLoadedScore: true,
        sourceType: "file_upload",
        presetId: "custom_url",
        title: baseTitle,
        genre: "Web Tab (Online)",
        asciiText: text,
        binaryBuffer: null,
        tablature: null,
      });

      if (api) {
        const parsed = parseAsciiTab(text, { bpm: 100, title: baseTitle });
        try {
          api.tex?.(parsed.alphaTex);
        } catch {}
      }
    }
  };

  // Close / Reset Loaded Score back to Empty State
  const handleCloseScore = useCallback(() => {
    isUserLoadInProgressRef.current = false;
    hasLoadedScoreRef.current = false;
    isBinaryUploadRef.current = false;
    setIsBinaryUpload(false);
    binaryBufferRef.current = null;
    currentTitleRef.current = "";

    handleResetPlayback();
    setHasLoadedScore(false);
    setSelectedPresetId("");
    setCurrentTitle("");
    setCurrentGenre("");
    setRawAsciiText("");
    setCustomTablature(null);
    setActiveNotes([]);

    // Update global StudioContext session
    setTabScoreSession({
      hasLoadedScore: false,
      sourceType: null,
      presetId: "",
      title: "",
      genre: "",
      asciiText: "",
      binaryBuffer: null,
      tablature: null,
    });
  }, [handleResetPlayback, setTabScoreSession]);

  // Process uploaded score file (.gp, .gp5, .gpx, .musicxml, .txt, .tab)
  const processUploadedFile = async (file: File) => {
    handleResetPlayback();
    isUserLoadInProgressRef.current = true;
    hasLoadedScoreRef.current = true;

    const api = alphaTabApiRef.current as {
      load?: (data: unknown) => void;
      tex?: (tex: string) => void;
      stop?: () => void;
      settings?: unknown;
    } | null;

    const ext = file.name.split(".").pop()?.toLowerCase();
    const baseTitle = file.name.replace(/\.[^/.]+$/, "");
    currentTitleRef.current = baseTitle;
    setCurrentTitle(baseTitle);

    if (ext === "txt" || ext === "tab") {
      // Plain text ASCII tab
      isBinaryUploadRef.current = false;
      setIsBinaryUpload(false);
      binaryBufferRef.current = null;
      setCustomTablature(null);
      setCurrentGenre("Imported Tab");
      const text = await file.text();
      setRawAsciiText(text);
      setSelectedPresetId("custom_upload");
      setHasLoadedScore(true);

      setTabScoreSession({
        hasLoadedScore: true,
        sourceType: "file_upload",
        presetId: "custom_upload",
        title: baseTitle,
        genre: "Imported Tab",
        asciiText: text,
        binaryBuffer: null,
        tablature: null,
      });

      if (api) {
        const parsed = parseAsciiTab(text, { bpm: 100, title: baseTitle });
        try {
          api.tex?.(parsed.alphaTex);
        } catch {}
      }
    } else if (
      ext === "gp" ||
      ext === "gp3" ||
      ext === "gp4" ||
      ext === "gp5" ||
      ext === "gpx" ||
      ext === "xml" ||
      ext === "musicxml"
    ) {
      // Binary Guitar Pro / MusicXML file loaded directly into AlphaTab
      isBinaryUploadRef.current = true;
      setIsBinaryUpload(true);
      const genre = ext.startsWith("gp") ? "Guitar Pro Score" : "MusicXML Score";
      setCurrentGenre(genre);
      setSelectedPresetId("custom_upload");
      setHasLoadedScore(true);

      const buffer = await file.arrayBuffer();
      binaryBufferRef.current = buffer;
      currentTitleRef.current = baseTitle;

      setTabScoreSession({
        hasLoadedScore: true,
        sourceType: "file_upload",
        presetId: "custom_upload",
        title: baseTitle,
        genre,
        asciiText: "",
        binaryBuffer: buffer,
        tablature: null,
      });

      if (api && api.load) {
        try {
          const at = await import("@coderline/alphatab");
          const score = at.importer.ScoreLoader.loadScoreFromBytes(
            new Uint8Array(buffer),
            api.settings as import("@coderline/alphatab").Settings
          );
          sanitizeScoreTempoAutomations(score);
          const resolvedTitle =
            score.title && score.title.trim().length > 0
              ? score.title.trim()
              : baseTitle;
          currentTitleRef.current = resolvedTitle;
          setCurrentTitle(resolvedTitle);
          api.load(score);
        } catch (err) {
          console.warn("Pre-sanitizing binary score notice:", err);
          api.load(buffer);
        }
      } else {
        setTimeout(() => {
          const retryApi = alphaTabApiRef.current as {
            load?: (data: ArrayBuffer) => void;
          } | null;
          retryApi?.load?.(buffer);
        }, 300);
      }
    }
  };

  // Handle User File Upload
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processUploadedFile(file);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const formatTime = (seconds: number) => {
    const s = Math.max(0, Math.floor(seconds));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins.toString().padStart(2, "0")}:${secs
      .toString()
      .padStart(2, "0")}`;
  };

  return (
    <div className={`studio-card rounded-xl p-4 sm:p-6 relative ${hasLoadedScore ? "pb-56" : "pb-10"}`}>
      {/* Hidden File Input available in all states */}
      <input
        type="file"
        ref={fileInputRef}
        className="hidden"
        accept=".gp,.gp3,.gp4,.gp5,.gpx,.xml,.musicxml,.txt,.tab"
        onChange={handleFileUpload}
      />

      {!hasLoadedScore ? (
        /* ================= EMPTY STATE ================= */
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Studio Header */}
          <div className="pb-5 border-b border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/12 px-2 py-0.5 text-xs font-mono font-medium text-emerald-700 dark:text-emerald-300 border border-emerald-600/25 dark:border-emerald-500/30">
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  Tab Reader &amp; Playback Engine
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-md bg-elevated px-2 py-0.5 text-xs font-mono font-medium text-ink-secondary border border-border-subtle">
                  AlphaTab Studio Core
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-ink-primary mt-1.5">
                Tab &amp; Score Studio
              </h2>
              <p className="text-xs text-ink-secondary mt-1">
                Open a guitar score (.gp, .gpx, .musicxml, .txt) or explore curated tabs below to start practicing.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={handleLoadIsntSheLovely}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated hover:bg-inset text-ink-primary px-3 py-2 text-xs font-medium transition-colors cursor-pointer"
              >
                <Music2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Sample GPX</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg bg-ink-primary hover:opacity-90 text-canvas font-semibold px-4 py-2 text-xs transition-opacity active:scale-95 cursor-pointer"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>Select Score File</span>
              </button>
            </div>
          </div>

          {/* Drag & Drop Hero Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) processUploadedFile(file);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`rounded-xl border-2 border-dashed p-5 sm:p-12 text-center transition-colors cursor-pointer flex flex-col items-center justify-center space-y-3 ${
              isDragging
                ? "border-emerald-500 bg-emerald-500/8"
                : "border-border-strong bg-inset hover:border-emerald-500/50 hover:bg-elevated/60"
            }`}
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-surface border border-border-subtle text-emerald-600 dark:text-emerald-400">
              <Upload className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-ink-primary">
                Drop a Guitar Tab or Score File Here
              </h3>
              <p className="text-xs text-ink-secondary mt-1">
                Or click anywhere in this area to browse your device
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <span className="px-2 py-0.5 rounded-md bg-surface text-[11px] font-mono text-ink-secondary border border-border-subtle">
                Guitar Pro (.gp, .gpx, .gp3–gp5)
              </span>
              <span className="px-2 py-0.5 rounded-md bg-surface text-[11px] font-mono text-ink-secondary border border-border-subtle">
                MusicXML (.musicxml, .xml)
              </span>
              <span className="px-2 py-0.5 rounded-md bg-surface text-[11px] font-mono text-ink-secondary border border-border-subtle">
                ASCII Tab (.txt, .tab)
              </span>
            </div>
          </div>

          {/* Preset Quick Pills */}
          <div className="flex items-center gap-1.5 py-1 overflow-x-auto no-scrollbar touch-pan-x">
            <span className="text-xs font-mono text-ink-muted flex-shrink-0 flex items-center gap-1 mr-1">
              <Music2 className="w-3.5 h-3.5" aria-hidden="true" /> Presets
            </span>
            {GUITAR_TAB_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset)}
                className="inline-flex items-center gap-1.5 min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-mono transition-colors flex-shrink-0 cursor-pointer active:scale-[0.98] border bg-inset text-ink-secondary border-border-subtle hover:bg-elevated hover:text-ink-primary"
              >
                <span>{preset.title}</span>
                <span className="text-[10px] opacity-70">
                  ({preset.genre.split("/")[0]})
                </span>
              </button>
            ))}
          </div>

          {/* Online Tab Search & Exploration Section */}
          <OnlineTabExplorer
            variant="embedded"
            onSelectTab={handleSelectOnlineTab}
            onLoadCustomUrl={handleLoadCustomUrl}
          />
        </div>
      ) : (
        /* ================= LOADED SCORE VIEW ================= */
        <div className="space-y-5 animate-in fade-in duration-200">
          {/* Loaded Score Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-border-subtle">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCloseScore}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated hover:bg-inset px-2.5 py-1 text-xs font-mono font-medium text-ink-secondary hover:text-ink-primary transition-colors cursor-pointer active:scale-95"
                  title="Close this score and return to library"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Close Score</span>
                </button>
                <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/12 px-2 py-0.5 text-xs font-mono font-medium text-emerald-700 dark:text-emerald-300 border border-emerald-600/25 dark:border-emerald-500/30">
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  Tab Reader &amp; Playback
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-md bg-elevated px-2 py-0.5 text-xs font-mono font-medium text-ink-secondary border border-border-subtle">
                  {isBinaryUpload ? "Guitar Pro Engine" : "AlphaTab Core"}
                </span>
              </div>

              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-ink-primary mt-2 flex items-center gap-2 flex-wrap">
                <span>{currentTitle}</span>
                <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-elevated text-ink-secondary border border-border-subtle font-normal">
                  {currentGenre}
                </span>
              </h2>

              <p className="text-xs text-ink-muted font-mono mt-1 flex items-center gap-2 flex-wrap">
                <span>{totalMeasures} measures</span>
                <span>·</span>
                <span>{formatTime(totalDuration)}</span>
                <span>·</span>
                <span>Tuning: {activeTablature.tuning.join(" ")}</span>
                <span>·</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                  {activeTablature.measures.reduce((sum, m) => sum + m.notes.length, 0)} notes
                </span>
              </p>
            </div>

            {/* Right Actions */}
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setIsOnlineSearchOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/25 dark:border-emerald-500/30 bg-emerald-500/12 hover:bg-emerald-500/20 px-3 py-1.5 text-xs font-mono font-medium text-emerald-700 dark:text-emerald-300 active:scale-95 transition-colors cursor-pointer"
                title="Search online guitar tabs"
              >
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Online Tabs</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated hover:bg-inset px-3 py-1.5 text-xs font-mono font-medium text-ink-primary active:scale-95 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Import File</span>
              </button>

              {!isBinaryUpload && (
                <button
                  type="button"
                  onClick={() => setIsRawEditorOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated hover:bg-inset px-3 py-1.5 text-xs font-mono font-medium text-ink-primary active:scale-95 transition-colors cursor-pointer"
                >
                  <FileCode className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isRawEditorOpen ? "Hide Raw Tab" : "Edit ASCII Tab"}</span>
                </button>
              )}

              {onSendToArrangement && (
                <button
                  type="button"
                  onClick={() =>
                    onSendToArrangement(activeTablature, currentTitle)
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-elevated hover:bg-inset px-3 py-1.5 text-xs font-mono font-medium text-ink-primary active:scale-95 transition-colors cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Send to Workspace</span>
                </button>
              )}
            </div>
          </div>

          {/* Raw Tab Editor Drawer (Collapsible) */}
          {isRawEditorOpen && (
            <div className="p-4 rounded-xl border border-border-subtle bg-inset space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-ink-primary font-semibold flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  Raw ASCII Tablature Text
                </span>
                <span className="text-[11px] font-mono text-ink-muted">
                  Auto-renders directly into AlphaTab &amp; Interactive Staff
                </span>
              </div>
              <textarea
                value={rawAsciiText}
                onChange={(e) => {
                  isBinaryUploadRef.current = false;
                  setIsBinaryUpload(false);
                  setCustomTablature(null);
                  setRawAsciiText(e.target.value);
                  setSelectedPresetId("custom_text");
                }}
                rows={8}
                className="w-full bg-surface border border-border-subtle rounded-lg p-3 font-mono text-xs text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 resize-y leading-tight"
                placeholder="Paste your ASCII tab here (e.g., e|---0---2---3---|)..."
              />
            </div>
          )}
        </div>
      )}

      {/* 3. Display Mode & Layout Selection Toolbar (Only shown when a score is loaded) */}
      {hasLoadedScore && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-semibold text-ink-primary flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              Renderer:
            </span>
            <span className="text-[11px] font-mono text-ink-secondary">
              {displayMode === "alphatab"
                ? "AlphaTab Multi-Bar Engraver (Score & Tab)"
                : "Arpegia 6-String Interactive Fret Staff"}
            </span>
          </div>

          {/* Right Tools: View Mode Switcher, Layout Toggle, and Auto-Scroll Toggle */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Auto-Scroll Toggle */}
            <button
              type="button"
              onClick={() => setAutoScroll((prev) => !prev)}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-mono transition-colors active:scale-95 cursor-pointer ${
                autoScroll
                  ? "bg-emerald-500/12 border-emerald-600/25 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-semibold"
                  : "bg-inset border-border-subtle text-ink-secondary hover:text-ink-primary"
              }`}
              title="Auto-scroll to follow moving playhead bar"
            >
              <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Auto-Scroll: {autoScroll ? "ON" : "OFF"}</span>
            </button>

            {/* Interactive Staff Layout Mode (Grid vs Horizontal Strip) */}
            {displayMode === "arpegia_staff" && (
              <div className="flex items-center gap-1 rounded-lg bg-inset p-0.5 border border-border-subtle">
                <button
                  type="button"
                  onClick={() => setStaffLayout("grid")}
                  className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                    staffLayout === "grid"
                      ? "bg-surface text-ink-primary font-semibold shadow-xs"
                      : "text-ink-muted hover:text-ink-primary"
                  }`}
                  title="Grid layout: 4 measures per row (wrapped downwards)"
                >
                  <LayoutGrid className="w-3 h-3" aria-hidden="true" />
                  <span>Grid</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStaffLayout("strip")}
                  className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                    staffLayout === "strip"
                      ? "bg-surface text-ink-primary font-semibold shadow-xs"
                      : "text-ink-muted hover:text-ink-primary"
                  }`}
                  title="Strip layout: Single continuous horizontal row"
                >
                  <Columns className="w-3 h-3" aria-hidden="true" />
                  <span>Strip</span>
                </button>
              </div>
            )}

            {/* Notation View Switcher */}
            <div className="flex items-center gap-1 rounded-lg bg-inset p-0.5 border border-border-subtle">
              <button
                type="button"
                onClick={() => setDisplayMode("alphatab")}
                className={`px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-colors cursor-pointer ${
                  displayMode === "alphatab"
                    ? "bg-surface text-ink-primary shadow-xs font-semibold"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                Pro Score (AlphaTab)
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode("arpegia_staff")}
                className={`px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-colors cursor-pointer ${
                  displayMode === "arpegia_staff"
                    ? "bg-surface text-ink-primary shadow-xs font-semibold"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                Interactive Staff
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Main Notation Rendering Canvas (AlphaTab container ALWAYS kept mounted in DOM to prevent lifecycle errors) */}
      <div
        className={
          hasLoadedScore
            ? "mt-4 rounded-xl border border-border-subtle bg-inset p-3 sm:p-6 min-h-[320px] max-w-full overflow-hidden"
            : "hidden"
        }
      >
        {/* Pro Score View (AlphaTab Engine - Kept mounted with CSS visibility to prevent DOM removeChild error) */}
        <div
          className={
            displayMode === "alphatab" ? "relative block" : "hidden"
          }
        >
          <div
            ref={alphaTabContainerRef}
            className="w-full overflow-x-auto text-ink-primary rounded-lg min-h-[280px]"
          />
        </div>

        {/* Mode B: Arpegia Interactive 6-String Staff View with Smooth Thick Playhead */}
        <div
          className={
            displayMode === "arpegia_staff" ? "space-y-4 block" : "hidden"
          }
        >
          <div className="overflow-x-auto no-scrollbar pb-2">
            <div
              className={
                staffLayout === "grid"
                  ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4"
                  : "flex gap-4 min-w-[700px]"
              }
            >
              {activeTablature.measures.map((measure, measureIdx) => {
                // Continuous zero-gap active measure detection
                const isCurrentMeasure = measureIdx === activeMeasureIndex;
                const measureStart = measure.start_time;
                const nextMeasure = activeTablature.measures[measureIdx + 1];
                const measureEnd = nextMeasure
                  ? nextMeasure.start_time
                  : measure.end_time;
                const measureDur = Math.max(0.1, measureEnd - measureStart);
                const measureProgress = Math.max(
                  0,
                  Math.min(1, (currentTime - measureStart) / measureDur)
                );

                return (
                  <div
                    key={measure.measure_number}
                    ref={(el) => {
                      measureRefs.current[measure.measure_number] = el;
                    }}
                    onClick={() => handleSeek(measure.start_time)}
                    className={`relative rounded-xl border p-3.5 transition-colors cursor-pointer group ${
                      isCurrentMeasure
                        ? "border-emerald-500 bg-surface shadow-xs ring-1 ring-emerald-500/40"
                        : "border-border-subtle bg-surface hover:border-border-strong"
                    }`}
                    title={`Measure #${measure.measure_number} (${formatTime(
                      measure.start_time
                    )} - ${formatTime(measure.end_time)}) - Click to jump here`}
                  >
                    {/* High-Visibility DAW-Grade Moving Playhead Line */}
                    {isCurrentMeasure && (
                      <div
                        className="absolute top-0 bottom-0 w-[2px] bg-emerald-500 z-10 pointer-events-none will-change-[left]"
                        style={{
                          left: `calc(24px + ${measureProgress * 76}%)`,
                        }}
                      >
                        <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-2.5 h-2.5 bg-emerald-400 rounded-[2px] rotate-45" />
                        <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-2 h-2 bg-emerald-500 rounded-full" />
                      </div>
                    )}

                    {/* Bar Header */}
                    <div className="flex items-center justify-between text-xs font-mono text-ink-muted border-b border-border-subtle pb-1.5 mb-2">
                      <span
                        className={`font-semibold flex items-center gap-1.5 ${
                          isCurrentMeasure
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-ink-primary"
                        }`}
                      >
                        <span>Bar #{measure.measure_number}</span>
                        {isCurrentMeasure && (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-ping" />
                        )}
                      </span>
                      <span className="text-[11px] text-ink-muted">
                        {formatTime(measure.start_time)}
                      </span>
                    </div>

                    {/* 6-String Staff Visualizer */}
                    <div className="relative py-2 space-y-3 font-mono text-xs">
                      {[1, 2, 3, 4, 5, 6].map((strNum) => {
                        const noteOnString = measure.notes.find(
                          (n) => n.string === strNum
                        );
                        return (
                          <div
                            key={strNum}
                            className="relative flex items-center h-4 border-b border-border-subtle group/string"
                          >
                            <span className="text-[10px] text-ink-muted w-4 font-mono select-none">
                              {["e", "B", "G", "D", "A", "E"][strNum - 1]}
                            </span>
                            {noteOnString && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  guitarSynth.playTabNote(
                                    noteOnString,
                                    activeTablature.tuning,
                                    activeTablature.capo
                                  );
                                }}
                                className={`ml-6 relative z-30 flex items-center justify-center h-5 w-5 rounded-full text-[11px] font-bold shadow-xs cursor-pointer transition-transform active:scale-95 ring-2 ring-surface ${
                                  noteOnString.voice === "bass"
                                    ? "bg-amber-500 text-zinc-950"
                                    : noteOnString.voice === "melody"
                                    ? "bg-sky-500 text-zinc-950"
                                    : "bg-emerald-500 text-white"
                                }`}
                                title={`Click note to preview: String ${strNum}, Fret ${noteOnString.fret} (${noteOnString.voice})`}
                              >
                                {noteOnString.fret}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 4. Live Synchronized 17-Fret Guitar Neck */}
      <div className="mt-6 mb-4 rounded-xl border border-border-subtle bg-inset p-3.5 sm:p-4">
        <div className="flex items-center justify-between font-mono">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-xs font-semibold text-ink-primary">
              Interactive Fretboard Visualizer (17 Frets)
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowFretboard((prev) => !prev)}
            className="flex items-center gap-1 text-[11px] font-mono text-ink-secondary hover:text-ink-primary px-2.5 py-1 rounded-lg border border-border-subtle bg-surface transition-colors cursor-pointer active:scale-95"
            title="Toggle Fretboard visibility"
          >
            {showFretboard ? (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{showFretboard ? "Hide Neck" : "Show Neck"}</span>
          </button>
        </div>

        {showFretboard && (
          <div className="mt-3 space-y-3">
            <p className="text-[11px] text-ink-secondary font-mono flex items-center gap-1.5 flex-wrap">
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/12 border border-emerald-600/25 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-medium">
                Guide
              </span>
              <span>
                Real-time finger &amp; string positions synchronized with playback. Click any fret to audition.
              </span>
            </p>
            <GuitarFretboard
              activeNotes={activeNotes}
              chordName={currentTitle}
              tuning={activeTablature?.tuning}
              capo={activeTablature?.capo || 0}
              fretCount={17}
            />
          </div>
        )}
      </div>

      {/* 5. DYNAMIC FLOATING TRANSPORT BAR (Portaled directly into #studio-shell-body) */}
      {isMounted &&
        hasLoadedScore &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="absolute bottom-4 left-0 right-0 z-50 pointer-events-none flex justify-center px-4 sm:px-6 pb-safe transition-all">
            {isFloatingBarMinimized ? (
              /* Minimized Floating Pill */
              <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-border-strong bg-surface/95 px-3 py-1.5 shadow-xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150">
                <button
                  type="button"
                  onClick={handleTogglePlayback}
                  className="flex h-8 w-8 items-center justify-center rounded-full font-bold transition bg-emerald-600 hover:bg-emerald-500 text-white active:scale-95 cursor-pointer"
                  title={isPlaying ? "Pause Playback" : "Play / Resume Tab"}
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleResetPlayback}
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-border-subtle bg-elevated text-ink-secondary hover:text-ink-primary active:scale-95 transition cursor-pointer"
                  title="Stop & Rewind to Beginning"
                >
                  <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                </button>

                <div className="flex items-center gap-1 text-xs font-mono tabular-nums text-ink-primary px-1">
                  <span className="font-bold">{formatTime(currentTime)}</span>
                  <span className="text-ink-muted">/</span>
                  <span className="text-ink-secondary">{formatTime(totalDuration)}</span>
                </div>

                <div className="h-4 w-px bg-border-subtle mx-0.5" />

                <button
                  type="button"
                  onClick={() => setIsFloatingBarMinimized(false)}
                  className="flex items-center gap-1 text-[11px] font-mono font-medium text-emerald-700 dark:text-emerald-400 px-2.5 py-1 rounded-full hover:bg-elevated transition cursor-pointer"
                  title="Expand full player controls"
                >
                  <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Controls</span>
                </button>
              </div>
            ) : (
              /* Expanded Full Player Bar */
              <div className="w-full max-w-4xl pointer-events-auto rounded-2xl border border-border-strong bg-surface/95 p-3 sm:p-4 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150">
                {/* Header Row: Scrubber + Minimize / Hide Button */}
                <div className="flex items-center gap-2.5 mb-2.5">
                  <div className="flex-1 px-1">
                    <div
                      onClick={(e) => {
                        if (totalDuration <= 0) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = Math.max(
                          0,
                          Math.min(1, (e.clientX - rect.left) / rect.width)
                        );
                        handleSeek(ratio * totalDuration);
                      }}
                      className="relative h-2 w-full rounded-full bg-elevated overflow-hidden cursor-pointer group"
                      title="Click or drag to seek"
                    >
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-none relative"
                        style={{
                          width: `${Math.min(
                            100,
                            (currentTime / (totalDuration || 1)) * 100
                          )}%`,
                        }}
                      >
                        <span className="absolute right-0 top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white shadow-md opacity-0 group-hover:opacity-100 transition-opacity" />
                      </div>
                    </div>
                  </div>

                  {/* Minimize / Hide Button */}
                  <button
                    type="button"
                    onClick={() => setIsFloatingBarMinimized(true)}
                    className="flex items-center gap-1 text-[10px] font-mono text-ink-secondary hover:text-ink-primary px-2 py-1 rounded-md border border-border-subtle bg-elevated hover:bg-inset active:scale-95 transition cursor-pointer flex-shrink-0"
                    title="Minimize player bar to maximize tab viewing area"
                  >
                    <Minimize2 className="w-3 h-3" aria-hidden="true" />
                    <span>Hide</span>
                  </button>
                </div>

                {/* Primary Controls Row */}
                <div className="flex flex-wrap items-center justify-between gap-3 font-mono">
                  {/* Left: Play/Pause, Stop & Time HUD */}
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleTogglePlayback}
                      className="flex h-11 w-11 items-center justify-center rounded-xl font-bold transition shadow-sm bg-emerald-600 hover:bg-emerald-500 text-white active:scale-95 cursor-pointer"
                      title={isPlaying ? "Pause Playback" : "Play / Resume Tab"}
                    >
                      {isPlaying ? (
                        <Pause className="w-5 h-5 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="w-5 h-5 fill-current ml-0.5" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleResetPlayback}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-elevated text-ink-secondary hover:text-ink-primary hover:bg-inset active:scale-95 transition cursor-pointer"
                      title="Stop & Rewind to Beginning"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    </button>

                    {/* Time Display & Active Bar Counter */}
                    <div className="flex flex-col">
                      <div className="flex items-baseline gap-1 text-xs tabular-nums">
                        <span className="font-bold text-ink-primary">
                          {formatTime(currentTime)}
                        </span>
                        <span className="text-ink-muted">/</span>
                        <span className="text-ink-secondary">
                          {formatTime(totalDuration)}
                        </span>
                      </div>
                      <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
                        {activeMeasureIndex >= 0
                          ? `Bar #${activeMeasureIndex + 1} of ${totalMeasures}`
                          : `Total: ${totalMeasures} bars`}
                      </span>
                    </div>
                  </div>

                  {/* Center: Tone, Speed & Voice Filtering */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {/* Tone Selector */}
                    <div className="flex items-center rounded-lg border border-border-subtle bg-inset p-1 text-xs">
                      <span className="px-1.5 text-emerald-600 dark:text-emerald-400 text-[11px] flex items-center gap-1">
                        <Music2 className="w-3 h-3" aria-hidden="true" />
                      </span>
                      <select
                        value={activeInstrument}
                        onChange={(e) => {
                          const inst = e.target.value as GuitarInstrumentType;
                          guitarSynth.setInstrument(inst);
                          setActiveInstrument(inst);
                        }}
                        className="bg-transparent text-ink-primary text-xs font-medium focus:outline-none cursor-pointer pr-1 max-w-[160px] sm:max-w-none truncate"
                        aria-label="Guitar Tone Selector"
                        title="Select guitar tone preset"
                      >
                        {GUITAR_INSTRUMENTS.map((inst) => (
                          <option key={inst.id} value={inst.id}>
                            {inst.icon} {inst.name}
                          </option>
                        ))}
                      </select>
                      <span
                        className={`h-2 w-2 rounded-full mr-1.5 ${
                          isSampleLoaded
                            ? "bg-emerald-500"
                            : "bg-amber-500 animate-pulse"
                        }`}
                        title={
                          isSampleLoaded
                            ? "Studio Soundfont Ready"
                            : "Loading Studio Samples..."
                        }
                      />
                    </div>

                    {/* Speed Presets */}
                    <div className="flex items-center rounded-lg border border-border-subtle bg-inset p-1 text-xs">
                      <span className="px-1.5 text-sky-600 dark:text-sky-400 text-[11px] flex items-center gap-1">
                        <Gauge className="w-3 h-3" aria-hidden="true" />
                      </span>
                      {[0.5, 0.75, 1.0, 1.25].map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => handleSpeedChange(spd)}
                          className={`px-1.5 py-0.5 rounded text-[11px] transition cursor-pointer ${
                            playbackSpeed === spd
                              ? "bg-surface text-ink-primary font-bold shadow-xs"
                              : "text-ink-muted hover:text-ink-primary"
                          }`}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>

                    {/* Voice Filter */}
                    <div className="hidden sm:flex items-center rounded-lg border border-border-subtle bg-inset p-1 text-xs">
                      <span className="px-1.5 text-emerald-600 dark:text-emerald-400 text-[11px] flex items-center gap-1">
                        <Filter className="w-3 h-3" aria-hidden="true" />
                      </span>
                      {(["all", "melody", "bass"] as VoiceFilterMode[]).map((vf) => (
                        <button
                          key={vf}
                          type="button"
                          onClick={() => setVoiceFilter(vf)}
                          className={`px-1.5 py-0.5 rounded text-[11px] capitalize transition cursor-pointer ${
                            voiceFilter === vf
                              ? "bg-surface text-ink-primary font-bold shadow-xs"
                              : "text-ink-muted hover:text-ink-primary"
                          }`}
                        >
                          {vf}
                        </button>
                      ))}
                    </div>

                    {/* Auto-Scroll / Follow View Toggle */}
                    <button
                      type="button"
                      onClick={() => setAutoScroll((prev) => !prev)}
                      className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-xs font-mono transition cursor-pointer active:scale-95 ${
                        autoScroll
                          ? "bg-emerald-500/12 border-emerald-600/25 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-semibold"
                          : "border-border-subtle bg-inset text-ink-secondary hover:text-ink-primary"
                      }`}
                      title="Toggle auto-scroll to follow cursor and active measures"
                    >
                      <Compass
                        className={`w-3.5 h-3.5 ${
                          autoScroll ? "text-emerald-600 dark:text-emerald-400 animate-spin" : ""
                        }`}
                        style={{ animationDuration: "6s" }}
                        aria-hidden="true"
                      />
                      <span className="hidden sm:inline">Follow:</span>
                      <span>{autoScroll ? "ON" : "OFF"}</span>
                    </button>
                  </div>

                  {/* Right: Master Volume Indicator */}
                  <div className="hidden lg:flex items-center gap-2 text-xs text-ink-secondary">
                    <Volume2 className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                    <span className="text-[11px]">Vol:</span>
                    <span className="text-ink-primary font-medium tabular-nums">
                      {Math.round(guitarSynth.getGuitarVolume() * 100)}%
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>,
          document.getElementById("studio-shell-body") || document.body
        )}

      {/* Online Tab Search Slide-over / Modal Dialog */}
      {isOnlineSearchOpen && (
        <OnlineTabExplorer
          variant="modal"
          isOpen={isOnlineSearchOpen}
          onClose={() => setIsOnlineSearchOpen(false)}
          onSelectTab={handleSelectOnlineTab}
          onLoadCustomUrl={handleLoadCustomUrl}
        />
      )}
    </div>
  );
}
