"use client";

import React, {
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
} from "react";
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  FastForward,
  Rewind,
  Crosshair,
  ZoomIn,
  ZoomOut,
  Music4,
} from "lucide-react";
import { ChordData } from "../types";
import {
  guitarSynth,
  DEFAULT_GUITAR_VOLUME,
  MAX_GUITAR_VOLUME,
  clampGuitarVolume,
} from "../lib/synth";

interface AudioPlayerTimelineProps {
  chords: ChordData[];
  totalDuration: number;
  audioFile: File | null;
  onActiveChordChange?: (chord: ChordData | null) => void;
  selectedChordForVoicing?: ChordData | null;
  onSelectChordForVoicing?: (chord: ChordData) => void;
  onPlaybackTimeChange?: (currentTime: number, isPlaying: boolean) => void;
  seekRequest?: { time: number; seq: number } | null;
  pauseRequest?: { seq: number } | null;
}

export function AudioPlayerTimeline({
  chords,
  totalDuration,
  audioFile,
  onActiveChordChange,
  selectedChordForVoicing,
  onSelectChordForVoicing,
  onPlaybackTimeChange,
  seekRequest,
  pauseRequest,
}: AudioPlayerTimelineProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [volume, setVolume] = useState(0.5); // Default to 50% so background song does not overpower generated chords
  const [isMuted, setIsMuted] = useState(false);
  const [guitarVolume, setGuitarVolume] = useState<number>(() => {
    const current =
      typeof guitarSynth?.getGuitarVolume === "function"
        ? guitarSynth.getGuitarVolume()
        : DEFAULT_GUITAR_VOLUME;
    return clampGuitarVolume(current);
  });
  const [synthAuditionEnabled, setSynthAuditionEnabled] = useState(true);

  // Timeline UI state
  const [followPlayhead, setFollowPlayhead] = useState(true);
  const [pixelsPerSecond, setPixelsPerSecond] = useState(60);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playPromiseRef = useRef<Promise<void> | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const lastSynthChordRef = useRef<string | null>(null);
  const lastHandledSeekSeqRef = useRef<number>(0);
  const lastHandledPauseSeqRef = useRef<number>(0);
  const lastNotifiedTimeRef = useRef<number>(-1);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  // Sync guitar chord synth volume to Web Audio engine
  useEffect(() => {
    guitarSynth?.setGuitarVolume?.(synthAuditionEnabled ? guitarVolume : 0);
  }, [guitarVolume, synthAuditionEnabled]);

  const audioUrl = useMemo(() => {
    if (!audioFile) return null;
    return URL.createObjectURL(audioFile);
  }, [audioFile]);

  useEffect(() => {
    return () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  const activeChord = useMemo(() => {
    if (!chords || chords.length === 0) return null;
    return (
      chords.find(
        (c) => currentTime >= c.start_time && currentTime < c.end_time
      ) ||
      (currentTime >= chords[chords.length - 1].end_time
        ? chords[chords.length - 1]
        : chords[0])
    );
  }, [chords, currentTime]);

  // Pause HTML audio immediately if an external pause request arrives (e.g., TablatureViewer Play Tab)
  useEffect(() => {
    if (pauseRequest && pauseRequest.seq !== lastHandledPauseSeqRef.current) {
      lastSynthChordRef.current = null;
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    }
  }, [pauseRequest]);

  // Reset tracked synth chord whenever playback is paused or stopped
  useEffect(() => {
    if (!isPlaying) {
      lastSynthChordRef.current = null;
    }
  }, [isPlaying]);

  useEffect(() => {
    let lastTimestamp = performance.now();

    const loop = (timestamp: number) => {
      const delta = (timestamp - lastTimestamp) / 1000;
      lastTimestamp = timestamp;

      if (
        pauseRequest &&
        pauseRequest.seq !== lastHandledPauseSeqRef.current
      ) {
        lastHandledPauseSeqRef.current = pauseRequest.seq;
        lastSynthChordRef.current = null;
        if (audioRef.current && !audioRef.current.paused) {
          audioRef.current.pause();
        }
        setIsPlaying(false);
        animFrameRef.current = requestAnimationFrame(loop);
        return;
      }

      if (
        seekRequest &&
        seekRequest.seq !== lastHandledSeekSeqRef.current
      ) {
        lastHandledSeekSeqRef.current = seekRequest.seq;
        const clamped = Math.max(0, Math.min(totalDuration, seekRequest.time));
        setCurrentTime(clamped);
        if (audioRef.current && audioUrl) {
          audioRef.current.currentTime = clamped;
        }
      }

      if (isPlaying) {
        if (audioRef.current && audioUrl) {
          const audioCurrent = audioRef.current.currentTime;
          setCurrentTime((prev) =>
            Math.abs(prev - audioCurrent) > 0.02 ? audioCurrent : prev
          );
          if (audioRef.current.ended) {
            lastSynthChordRef.current = null;
            setIsPlaying(false);
            setCurrentTime(0);
          }
        } else {
          setCurrentTime((prev) => {
            const next = prev + delta * playbackRate;
            if (next >= totalDuration) {
              lastSynthChordRef.current = null;
              setIsPlaying(false);
              return 0;
            }
            return next;
          });
        }
      }

      animFrameRef.current = requestAnimationFrame(loop);
    };

    animFrameRef.current = requestAnimationFrame(loop);

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [isPlaying, audioUrl, playbackRate, totalDuration, seekRequest, pauseRequest]);

  useEffect(() => {
    onActiveChordChange?.(activeChord);

    if (pauseRequest && pauseRequest.seq !== lastHandledPauseSeqRef.current) {
      return;
    }

    if (
      isPlaying &&
      synthAuditionEnabled &&
      activeChord &&
      activeChord.chord !== lastSynthChordRef.current
    ) {
      lastSynthChordRef.current = activeChord.chord;
      guitarSynth.playChord(activeChord.chord, 1.8);
    }
  }, [
    activeChord,
    isPlaying,
    synthAuditionEnabled,
    onActiveChordChange,
    pauseRequest,
  ]);

  useEffect(() => {
    if (!followPlayhead || !timelineScrollRef.current) return;
    const playheadPixel = currentTime * pixelsPerSecond;
    const container = timelineScrollRef.current;
    const containerWidth = container.clientWidth;
    const targetScroll = playheadPixel - containerWidth / 3;

    container.scrollTo({
      left: Math.max(0, targetScroll),
      behavior: "smooth",
    });
  }, [currentTime, followPlayhead, pixelsPerSecond]);

  // Safe playback controls that gracefully handle AbortError when play is interrupted by pause/scrub
  const safePlay = useCallback(async () => {
    if (!audioRef.current || !audioUrl) return;
    try {
      setIsPlaying(true);
      const promise = audioRef.current.play();
      playPromiseRef.current = promise;
      await promise;
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") {
        // Expected when play is interrupted by rapid pause or scrub; ignore silently
        return;
      }
      console.warn("Audio playback error:", err);
      setIsPlaying(false);
    } finally {
      playPromiseRef.current = null;
    }
  }, [audioUrl]);

  const safePause = useCallback(async () => {
    lastSynthChordRef.current = null;
    if (!audioRef.current) {
      setIsPlaying(false);
      return;
    }
    if (playPromiseRef.current) {
      try {
        await playPromiseRef.current;
      } catch {
        // Ignored
      }
    }
    audioRef.current.pause();
    setIsPlaying(false);
  }, []);

  // Play / Pause toggle
  const togglePlay = useCallback(() => {
    if (audioRef.current && audioUrl) {
      if (!audioRef.current.paused) {
        safePause();
      } else {
        guitarSynth.stopTabPlayback();
        safePlay();
      }
    } else {
      setIsPlaying((prev) => {
        const next = !prev;
        if (next) {
          guitarSynth.stopTabPlayback();
        } else {
          lastSynthChordRef.current = null;
        }
        return next;
      });
    }
  }, [audioUrl, safePause, safePlay]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === "Space" &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLSelectElement ||
          e.target instanceof HTMLButtonElement
        )
      ) {
        e.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [togglePlay]);

  useEffect(() => {
    if (pauseRequest && pauseRequest.seq !== lastHandledPauseSeqRef.current) {
      return;
    }
    if (
      Math.abs(currentTime - lastNotifiedTimeRef.current) >= 0.05 ||
      !isPlaying
    ) {
      lastNotifiedTimeRef.current = currentTime;
      onPlaybackTimeChange?.(currentTime, isPlaying);
    }
  }, [currentTime, isPlaying, onPlaybackTimeChange, pauseRequest]);

  const seekTo = useCallback(
    (timestamp: number) => {
      const clampedTime = Math.max(0, Math.min(totalDuration, timestamp));
      setCurrentTime(clampedTime);
      if (audioRef.current && audioUrl) {
        audioRef.current.currentTime = clampedTime;
      }
    },
    [totalDuration, audioUrl]
  );

  const jumpTime = (delta: number) => seekTo(currentTime + delta);

  const handleScrubberClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekTo(ratio * totalDuration);
  };

  const handleScrubberTouch = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(
      0,
      Math.min(1, (touch.clientX - rect.left) / rect.width)
    );
    seekTo(ratio * totalDuration);
  };

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const tenths = Math.floor((seconds % 1) * 10);
    return `${mins.toString().padStart(2, "0")}:${secs
      .toString()
      .padStart(2, "0")}.${tenths}`;
  };

  const timelineTotalWidth = Math.max(720, totalDuration * pixelsPerSecond);

  const rulerMarks = useMemo(() => {
    const marks: { second: number; left: number }[] = [];
    const step = pixelsPerSecond >= 80 ? 2 : 5;
    for (let s = 0; s <= totalDuration; s += step) {
      marks.push({ second: s, left: s * pixelsPerSecond });
    }
    return marks;
  }, [totalDuration, pixelsPerSecond]);

  const progressPct =
    totalDuration > 0 ? Math.min(100, (currentTime / totalDuration) * 100) : 0;

  return (
    <div className="studio-card w-full rounded-xl p-4 sm:p-5 space-y-4">
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
        />
      )}

      {/* Player Top Controls Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3.5 border-b border-border-subtle">
        {/* Left: Transport + Active Chord */}
        <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2.5 sm:gap-3 w-full lg:w-auto">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => jumpTime(-5)}
              title="Rewind 5 seconds"
              aria-label="Rewind 5 seconds"
              className="flex items-center justify-center w-9 h-9 rounded-lg bg-elevated hover:bg-inset text-ink-secondary hover:text-ink-primary border border-border-subtle transition-colors active:scale-[0.96] cursor-pointer"
            >
              <Rewind className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              title={isPlaying ? "Pause (Space)" : "Play (Space)"}
              aria-label={isPlaying ? "Pause playback" : "Start playback"}
              className={`flex items-center justify-center w-10 h-10 rounded-lg transition-colors active:scale-[0.96] cursor-pointer shadow-xs ${
                isPlaying
                  ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                  : "bg-ink-primary hover:opacity-90 text-canvas"
              }`}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => jumpTime(5)}
              title="Forward 5 seconds"
              aria-label="Forward 5 seconds"
              className="flex items-center justify-center w-9 h-9 rounded-lg bg-elevated hover:bg-inset text-ink-secondary hover:text-ink-primary border border-border-subtle transition-colors active:scale-[0.96] cursor-pointer"
            >
              <FastForward className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => {
                lastSynthChordRef.current = null;
                seekTo(0);
              }}
              title="Restart track"
              aria-label="Restart track"
              className="flex items-center justify-center w-9 h-9 rounded-lg bg-inset hover:bg-elevated text-ink-muted hover:text-ink-primary border border-border-subtle transition-colors active:scale-[0.96] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Current Active Chord Live Display */}
          <div className="flex items-center gap-2 bg-inset border border-border-subtle rounded-lg px-2.5 h-10">
            <span className="text-[11px] font-mono text-ink-muted hidden sm:inline">
              Chord
            </span>
            <span className="text-base font-bold font-mono text-ink-primary tabular-nums">
              {activeChord?.chord || "—"}
            </span>
            {activeChord && (
              <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-600/20 dark:border-emerald-500/25">
                {(activeChord.confidence * 100).toFixed(0)}%
              </span>
            )}
          </div>
        </div>

        {/* Right: Secondary Controls (Follow Playhead, Speed, Zoom) */}
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 sm:gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setFollowPlayhead(!followPlayhead)}
            title="Auto-scroll timeline with playhead"
            className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
              followPlayhead
                ? "bg-elevated text-ink-primary border-border-strong font-semibold"
                : "bg-inset text-ink-muted border-border-subtle hover:text-ink-primary"
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Follow</span>
          </button>

          <select
            aria-label="Playback speed"
            value={playbackRate}
            onChange={(e) => {
              const rate = parseFloat(e.target.value);
              setPlaybackRate(rate);
              if (audioRef.current) audioRef.current.playbackRate = rate;
            }}
            className="min-h-[34px] bg-inset border border-border-subtle text-ink-primary text-xs font-mono rounded-lg px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 cursor-pointer"
          >
            <option value="0.5">0.5x</option>
            <option value="0.75">0.75x</option>
            <option value="1">1.0x</option>
            <option value="1.25">1.25x</option>
            <option value="1.5">1.5x</option>
          </select>

          <div className="flex items-center bg-inset rounded-lg p-0.5 border border-border-subtle">
            <button
              type="button"
              onClick={() => setPixelsPerSecond((p) => Math.max(35, p - 15))}
              title="Zoom out timeline"
              aria-label="Zoom out timeline"
              className="p-1.5 text-ink-secondary hover:text-ink-primary hover:bg-elevated rounded transition-colors cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <span className="text-[11px] font-mono tabular-nums px-1.5 text-ink-muted hidden sm:inline">
              {pixelsPerSecond}px/s
            </span>
            <button
              type="button"
              onClick={() => setPixelsPerSecond((p) => Math.min(140, p + 15))}
              title="Zoom in timeline"
              aria-label="Zoom in timeline"
              className="p-1.5 text-ink-secondary hover:text-ink-primary hover:bg-elevated rounded transition-colors cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Audio Balance Mixer: Music Backing Track vs Generated Guitar Chord Synth */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-inset border border-border-subtle rounded-xl px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
          {/* 1. Music Track Volume */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const nextMute = !isMuted;
                setIsMuted(nextMute);
                if (audioRef.current) audioRef.current.muted = nextMute;
              }}
              aria-label={isMuted ? "Unmute music track" : "Mute music track"}
              title={isMuted ? "Unmute music" : "Mute music"}
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                isMuted
                  ? "bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/30"
                  : "bg-surface text-ink-secondary border-border-subtle hover:text-ink-primary"
              }`}
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-3.5 h-3.5 text-rose-500" aria-hidden="true" />
              ) : (
                <Music4 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              )}
            </button>
            <span className="text-ink-secondary font-medium">Music</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={isMuted ? 0 : volume}
              aria-label="Music track volume"
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                setVolume(val);
                setIsMuted(false);
                if (audioRef.current) {
                  audioRef.current.volume = val;
                  audioRef.current.muted = false;
                }
              }}
              className="w-20 sm:w-28 h-1.5 accent-sky-500 rounded-lg cursor-pointer"
              title={`Music volume: ${isMuted ? "0%" : `${Math.round(volume * 100)}%`}`}
            />
            <span className="text-[11px] tabular-nums text-sky-600 dark:text-sky-400 font-semibold min-w-[34px]">
              {isMuted ? "0%" : `${Math.round(volume * 100)}%`}
            </span>
          </div>

          <div className="h-4 w-px bg-border-subtle hidden sm:block" />

          {/* 2. Guitar Chord Synth Volume (0–100% clean headroom) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSynthAuditionEnabled(!synthAuditionEnabled)}
              aria-label={synthAuditionEnabled ? "Mute chord synth" : "Enable chord synth"}
              title={
                synthAuditionEnabled
                  ? "Chord synth active: click to mute"
                  : "Chord synth muted: click to enable"
              }
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                synthAuditionEnabled
                  ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-600/25 dark:border-emerald-500/30"
                  : "bg-surface text-ink-muted border-border-subtle hover:text-ink-primary"
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <span className="text-ink-secondary font-medium">Chord Synth</span>
            <input
              type="range"
              min="0"
              max={MAX_GUITAR_VOLUME}
              step="0.05"
              value={synthAuditionEnabled ? guitarVolume : 0}
              aria-label="Chord synth volume"
              onChange={(e) => {
                const val = clampGuitarVolume(parseFloat(e.target.value));
                setGuitarVolume(val);
                setSynthAuditionEnabled(val > 0);
                guitarSynth?.setGuitarVolume?.(val);
              }}
              className="w-20 sm:w-28 h-1.5 accent-emerald-500 rounded-lg cursor-pointer"
              title={`Chord synth volume: ${!synthAuditionEnabled ? "OFF" : `${Math.round(guitarVolume * 100)}%`}`}
            />
            <span className="text-[11px] tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold min-w-[38px]">
              {!synthAuditionEnabled ? "OFF" : `${Math.round(guitarVolume * 100)}%`}
            </span>
          </div>
        </div>

        {/* Quick Balance Presets */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          <span className="text-ink-muted mr-1 hidden md:inline">Balance:</span>
          <button
            type="button"
            onClick={() => {
              setVolume(0);
              setIsMuted(true);
              setGuitarVolume(0.85);
              setSynthAuditionEnabled(true);
              guitarSynth?.setGuitarVolume?.(0.85);
              if (audioRef.current) audioRef.current.muted = true;
            }}
            className="px-2 py-1 rounded-md bg-surface hover:bg-elevated border border-emerald-600/25 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
            title="Mute backing track, listen to AI guitar chords (85%)"
          >
            Solo Chord
          </button>
          <button
            type="button"
            onClick={() => {
              setVolume(0.25);
              setIsMuted(false);
              setGuitarVolume(0.75);
              setSynthAuditionEnabled(true);
              guitarSynth?.setGuitarVolume?.(0.75);
              if (audioRef.current) {
                audioRef.current.volume = 0.25;
                audioRef.current.muted = false;
              }
            }}
            className="px-2 py-1 rounded-md bg-surface hover:bg-elevated border border-border-subtle text-ink-secondary hover:text-ink-primary transition-colors cursor-pointer"
            title="Soft music (25%), prominent guitar chords (75%)"
          >
            Chord Focus
          </button>
          <button
            type="button"
            onClick={() => {
              setVolume(0.5);
              setIsMuted(false);
              setGuitarVolume(0.65);
              setSynthAuditionEnabled(true);
              guitarSynth?.setGuitarVolume?.(0.65);
              if (audioRef.current) {
                audioRef.current.volume = 0.5;
                audioRef.current.muted = false;
              }
            }}
            className="px-2 py-1 rounded-md bg-surface hover:bg-elevated border border-border-subtle text-ink-secondary hover:text-ink-primary transition-colors cursor-pointer"
            title="Balanced mix (Music 50%, Guitar Chords 65%)"
          >
            Balanced
          </button>
        </div>
      </div>

      {/* Waveform Scrubber Progress Bar */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs font-mono tabular-nums text-ink-muted">
          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
            {formatTime(currentTime)}
          </span>
          <span className="text-[11px] truncate px-2">
            Drag or click waveform to seek
          </span>
          <span>{formatTime(totalDuration)}</span>
        </div>

        <div
          onClick={handleScrubberClick}
          onTouchStart={handleScrubberTouch}
          onTouchMove={handleScrubberTouch}
          className="relative h-11 bg-inset rounded-lg overflow-hidden cursor-pointer border border-border-subtle hover:border-border-strong touch-none select-none"
        >
          <div className="absolute inset-0 flex items-center justify-between px-2 gap-px sm:gap-[2px] pointer-events-none">
            {Array.from({ length: 90 }).map((_, i) => {
              const rawHeight = 18 + Math.sin(i * 0.3) * 34 + (i % 5) * 7;
              const height = Math.round(Math.min(92, Math.max(20, rawHeight)));
              const isPast = (i / 90) * totalDuration <= currentTime;
              return (
                <div
                  key={i}
                  className={`w-[2px] rounded-full transition-colors ${
                    isPast
                      ? "bg-emerald-500"
                      : "bg-zinc-300 dark:bg-zinc-700"
                  }`}
                  style={{ height: `${height}%` }}
                />
              );
            })}
          </div>

          <div
            className="absolute inset-y-0 left-0 bg-emerald-500/10 border-r-2 border-emerald-500 pointer-events-none"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Synchronized Chord Timeline */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Music4 className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-ink-primary">
              Chord Timeline
            </h3>
          </div>
          <span className="text-[11px] font-mono text-ink-muted">
            {chords.length} segments · Click any chord to seek
          </span>
        </div>

        <div
          ref={timelineScrollRef}
          className="relative w-full overflow-x-auto overflow-y-hidden rounded-lg border border-border-subtle bg-inset p-3 select-none touch-pan-x"
        >
          <div
            className="relative h-24"
            style={{ width: `${timelineTotalWidth}px` }}
          >
            {/* Time Ruler Marks */}
            <div className="absolute top-0 inset-x-0 h-5 border-b border-border-subtle flex items-center text-[10px] font-mono text-ink-muted pointer-events-none">
              {rulerMarks.map((m) => (
                <div
                  key={m.second}
                  className="absolute flex flex-col items-start"
                  style={{ left: `${m.left}px` }}
                >
                  <div className="w-px h-1.5 bg-border-strong" />
                  <span className="text-[9px] tabular-nums">{m.second}s</span>
                </div>
              ))}
            </div>

            {/* Chord Blocks Track */}
            <div className="absolute top-7 inset-x-0 bottom-0.5 flex items-center">
              {chords.map((chord, index) => {
                const blockLeft = chord.start_time * pixelsPerSecond;
                const blockWidth = Math.max(
                  46,
                  (chord.end_time - chord.start_time) * pixelsPerSecond - 4
                );
                const isActive =
                  currentTime >= chord.start_time &&
                  currentTime < chord.end_time;
                const isVoicingSelected =
                  selectedChordForVoicing?.chord === chord.chord;

                return (
                  <button
                    key={`${chord.chord}-${index}-${chord.start_time}`}
                    type="button"
                    onClick={() => {
                      // Mark chord before seekTo so activeChord effect does not double-trigger playChord
                      lastSynthChordRef.current = chord.chord;
                      seekTo(chord.start_time);
                      onSelectChordForVoicing?.(chord);
                      if (synthAuditionEnabled) {
                        guitarSynth.playChord(chord.chord, 1.8);
                      }
                    }}
                    title={`${chord.chord} (${chord.start_time.toFixed(1)}s–${chord.end_time.toFixed(1)}s) · ${(chord.confidence * 100).toFixed(0)}%`}
                    className={`group absolute inset-y-0 rounded-lg cursor-pointer flex flex-col justify-between p-2 text-left transition-colors border ${
                      isActive
                        ? "z-20 bg-emerald-500/14 border-emerald-500 shadow-xs"
                        : isVoicingSelected
                        ? "z-10 bg-elevated border-border-strong"
                        : "bg-surface border-border-subtle hover:border-border-strong hover:bg-elevated"
                    }`}
                    style={{
                      left: `${blockLeft}px`,
                      width: `${blockWidth}px`,
                    }}
                  >
                    {isActive && (
                      <div className="absolute top-0 inset-x-0 h-0.5 bg-emerald-500 rounded-t-lg" />
                    )}

                    <div className="flex items-center justify-between gap-1 w-full">
                      <span
                        className={`font-mono font-bold truncate leading-none ${
                          isActive
                            ? "text-emerald-700 dark:text-emerald-300 text-sm"
                            : "text-ink-primary text-xs"
                        }`}
                      >
                        {chord.chord}
                      </span>
                      <span className="text-[9px] font-mono tabular-nums px-1 py-px rounded bg-elevated text-ink-muted">
                        {(chord.confidence * 100).toFixed(0)}%
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[9px] font-mono tabular-nums text-ink-muted w-full">
                      <span>{chord.start_time.toFixed(1)}s</span>
                      <span>
                        {(chord.end_time - chord.start_time).toFixed(1)}s
                      </span>
                    </div>
                  </button>
                );
              })}

              {/* Playhead Line */}
              <div
                className="absolute inset-y-0 w-0.5 bg-emerald-500 z-30 pointer-events-none"
                style={{ left: `${currentTime * pixelsPerSecond}px` }}
              >
                <div className="w-2.5 h-2.5 -ml-1 -mt-1 bg-emerald-500 rounded-full ring-2 ring-surface" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
