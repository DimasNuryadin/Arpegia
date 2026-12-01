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
  Repeat,
  X,
  ArrowRight,
  AlertCircle,
} from "lucide-react";
import { ChordData } from "../types";
import {
  guitarSynth,
  DEFAULT_GUITAR_VOLUME,
  MAX_GUITAR_VOLUME,
  clampGuitarVolume,
} from "../lib/synth";
import {
  simplifyChordToTriad,
  transposeChord,
} from "../lib/chord-transposer";
import { formatMediaErrorMessage } from "../lib/media-error";

export interface AudioPlayerTimelineProps {
  chords: ChordData[];
  totalDuration: number;
  audioFile: File | null;
  beats?: number[];
  downbeats?: number[];
  waveformPeaks?: number[];
  bpm?: number;
  timeSignature?: string;
  transposeSemitones?: number;
  capoFret?: number;
  simplifyChords?: boolean;
  onActiveChordChange?: (chord: ChordData | null) => void;
  selectedChordForVoicing?: ChordData | null;
  onSelectChordForVoicing?: (chord: ChordData) => void;
  onPlaybackTimeChange?: (currentTime: number, isPlaying: boolean) => void;
  seekRequest?: { time: number; seq: number } | null;
  pauseRequest?: { seq: number } | null;
}

function formatChordForDisplay(
  chordName: string,
  transposeSemitones: number,
  capoFret: number,
  simplifyChords: boolean
): string {
  if (!chordName || chordName.trim().toUpperCase() === "N") return "N";
  const netShift = transposeSemitones - capoFret;
  const shifted = netShift !== 0 ? transposeChord(chordName, netShift) : chordName;
  return simplifyChords ? simplifyChordToTriad(shifted) : shifted;
}

function formatChordForSound(
  chordName: string,
  transposeSemitones: number
): string {
  if (!chordName || chordName.trim().toUpperCase() === "N") return "N";
  return transposeSemitones !== 0
    ? transposeChord(chordName, transposeSemitones)
    : chordName;
}

function resamplePeaks(peaks: number[], targetCount = 140): number[] {
  if (!peaks || peaks.length === 0) return [];
  if (peaks.length === targetCount) {
    return peaks.map((p) => Math.max(0.06, Math.min(1, Math.abs(p))));
  }
  const out: number[] = [];
  const step = peaks.length / targetCount;
  for (let i = 0; i < targetCount; i++) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.floor((i + 1) * step));
    let maxVal = 0;
    for (let j = start; j < end && j < peaks.length; j++) {
      const v = Math.abs(peaks[j] || 0);
      if (v > maxVal) maxVal = v;
    }
    out.push(Math.max(0.06, Math.min(1, maxVal)));
  }
  return out;
}

function findChordIndexAtTime(chords: ChordData[], timeSec: number): number {
  if (!chords || chords.length === 0) return -1;
  const idx = chords.findIndex(
    (c) => timeSec >= c.start_time && timeSec < c.end_time
  );
  if (idx !== -1) return idx;
  return timeSec >= chords[chords.length - 1].end_time
    ? chords.length - 1
    : 0;
}

export function AudioPlayerTimeline({
  chords,
  totalDuration,
  audioFile,
  beats,
  downbeats,
  waveformPeaks,
  bpm = 105,
  timeSignature = "4/4",
  transposeSemitones = 0,
  capoFret = 0,
  simplifyChords = false,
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
  const [volume, setVolume] = useState(0.75);
  const [isMuted, setIsMuted] = useState(false);
  const [guitarVolume, setGuitarVolume] = useState<number>(() => {
    const current =
      typeof guitarSynth?.getGuitarVolume === "function"
        ? guitarSynth.getGuitarVolume()
        : DEFAULT_GUITAR_VOLUME;
    return clampGuitarVolume(current);
  });

  // Default synthAuditionEnabled = false when playing a real audio file so synth doesn't layer over original audio
  const [synthAuditionOverride, setSynthAuditionOverride] = useState<{
    file: File | null;
    enabled: boolean;
  } | null>(null);
  const synthAuditionEnabled =
    synthAuditionOverride && synthAuditionOverride.file === audioFile
      ? synthAuditionOverride.enabled
      : !audioFile;
  const setSynthAuditionEnabled = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setSynthAuditionOverride((prev) => {
        const current =
          prev && prev.file === audioFile ? prev.enabled : !audioFile;
        const resolved = typeof next === "function" ? next(current) : next;
        return { file: audioFile, enabled: resolved };
      });
    },
    [audioFile]
  );

  // Timeline UI state
  const [followPlayhead, setFollowPlayhead] = useState(true);
  const [pixelsPerSecond, setPixelsPerSecond] = useState(75);
  const [decodedWaveform, setDecodedWaveform] = useState<{
    file: File | null;
    peaks: number[];
  }>({ file: null, peaks: [] });
  const [isScrubbing, setIsScrubbing] = useState(false);

  // A-B Section Loop state scoped to active track (auto-resets when track changes without setState in useEffect)
  const trackKey = `${audioFile?.name ?? "demo"}:${totalDuration}`;
  const [loopState, setLoopState] = useState<{
    trackKey: string;
    a: number | null;
    b: number | null;
    enabled: boolean;
  }>({ trackKey, a: null, b: null, enabled: false });

  const loopA = loopState.trackKey === trackKey ? loopState.a : null;
  const loopB = loopState.trackKey === trackKey ? loopState.b : null;
  const isLoopEnabled =
    loopState.trackKey === trackKey ? loopState.enabled : false;

  const updateLoopState = useCallback(
    (
      updater: (prev: {
        a: number | null;
        b: number | null;
        enabled: boolean;
      }) => { a: number | null; b: number | null; enabled: boolean }
    ) => {
      setLoopState((prev) => {
        const base =
          prev.trackKey === trackKey
            ? { a: prev.a, b: prev.b, enabled: prev.enabled }
            : { a: null, b: null, enabled: false };
        return { trackKey, ...updater(base) };
      });
    },
    [trackKey]
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playPromiseRef = useRef<Promise<void> | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const playheadMarkerRef = useRef<HTMLDivElement | null>(null);
  const waveformProgressRef = useRef<HTMLDivElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const currentTimeRef = useRef<number>(0);
  const lastSynthChordKeyRef = useRef<string | null>(null);
  const lastHandledSeekSeqRef = useRef<number>(0);
  const lastHandledPauseSeqRef = useRef<number>(pauseRequest?.seq ?? 0);
  const lastNotifiedTimeRef = useRef<number>(-1);
  const lastNotifiedPlayingRef = useRef<boolean>(false);
  const lastParentNotifyTimestampRef = useRef<number>(0);
  const lastStateCommitRef = useRef<number>(0);
  const lastUiChordIndexRef = useRef<number>(-1);
  const lastNotifiedChordKeyRef = useRef<string | null | undefined>(undefined);

  // Refs for rAF loop & callbacks so passive effects never chain updates at 25fps
  const onActiveChordChangeRef = useRef(onActiveChordChange);
  const onPlaybackTimeChangeRef = useRef(onPlaybackTimeChange);
  const isPlayingRef = useRef(isPlaying);
  const chordsRef = useRef(chords);
  const followPlayheadRef = useRef(followPlayhead);
  const pixelsPerSecondRef = useRef(pixelsPerSecond);
  const loopConfigRef = useRef({ enabled: false, a: null as number | null, b: null as number | null });

  useEffect(() => {
    onActiveChordChangeRef.current = onActiveChordChange;
  }, [onActiveChordChange]);

  useEffect(() => {
    onPlaybackTimeChangeRef.current = onPlaybackTimeChange;
  }, [onPlaybackTimeChange]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    chordsRef.current = chords;
  }, [chords]);

  useEffect(() => {
    followPlayheadRef.current = followPlayhead;
  }, [followPlayhead]);

  useEffect(() => {
    pixelsPerSecondRef.current = pixelsPerSecond;
  }, [pixelsPerSecond]);

  useEffect(() => {
    loopConfigRef.current = { enabled: isLoopEnabled, a: loopA, b: loopB };
  }, [isLoopEnabled, loopA, loopB]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  // Sync guitar chord synth volume to Web Audio engine
  useEffect(() => {
    guitarSynth?.setGuitarVolume?.(synthAuditionEnabled ? guitarVolume : 0);
  }, [guitarVolume, synthAuditionEnabled]);

  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioErrorState, setAudioErrorState] = useState<{
    file: File | null;
    message: string;
  } | null>(null);
  const audioError =
    audioErrorState && audioErrorState.file === audioFile
      ? audioErrorState.message
      : null;

  useEffect(() => {
    if (!audioFile) {
      queueMicrotask(() => setAudioUrl(null));
      return;
    }
    let active = true;
    const url = URL.createObjectURL(audioFile);
    queueMicrotask(() => {
      if (active) {
        setAudioUrl(url);
      }
    });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
      setAudioUrl(null);
    };
  }, [audioFile]);

  // Locally decode audioFile via Web Audio API when backend waveform_peaks are unavailable
  useEffect(() => {
    if (waveformPeaks && waveformPeaks.length > 0) {
      return;
    }
    if (!audioFile || typeof window === "undefined") {
      return;
    }

    let cancelled = false;
    const targetFile = audioFile;
    const decodeLocalWaveform = async () => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return;
        const arrayBuf = await targetFile.arrayBuffer();
        const tempCtx = new AudioCtx();
        try {
          const audioBuf = await tempCtx.decodeAudioData(arrayBuf.slice(0));
          if (cancelled) return;
          const channel = audioBuf.getChannelData(0);
          const buckets = 140;
          const blockSize = Math.max(1, Math.floor(channel.length / buckets));
          const raw: number[] = [];
          let globalMax = 0.001;
          for (let i = 0; i < buckets; i++) {
            const start = i * blockSize;
            const end = Math.min(channel.length, start + blockSize);
            let peak = 0;
            // Stride sampling for fast decoding on long audio files
            const stride = Math.max(1, Math.floor((end - start) / 256));
            for (let j = start; j < end; j += stride) {
              const absVal = Math.abs(channel[j]);
              if (absVal > peak) peak = absVal;
            }
            raw.push(peak);
            if (peak > globalMax) globalMax = peak;
          }
          setDecodedWaveform({
            file: targetFile,
            peaks: raw.map((v) => Math.max(0.06, v / globalMax)),
          });
        } finally {
          tempCtx.close().catch(() => {});
        }
      } catch {
        // Ignore decode failure (non-decodable mock or unsupported codec)
      }
    };

    decodeLocalWaveform();
    return () => {
      cancelled = true;
    };
  }, [audioFile, waveformPeaks]);

  const decodedPeaks = useMemo(
    () => (decodedWaveform.file === audioFile ? decodedWaveform.peaks : []),
    [decodedWaveform, audioFile]
  );

  // Effective normalized waveform bars (backend waveform_peaks -> local Web Audio decode -> clean minimal baseline)
  const waveformBars = useMemo(() => {
    if (waveformPeaks && waveformPeaks.length > 0) {
      return resamplePeaks(waveformPeaks, 140);
    }
    if (decodedPeaks.length > 0) {
      return resamplePeaks(decodedPeaks, 140);
    }
    return Array.from({ length: 140 }, () => 0.18);
  }, [waveformPeaks, decodedPeaks]);

  const hasRealWaveform =
    (waveformPeaks && waveformPeaks.length > 0) || decodedPeaks.length > 0;

  // Beats & downbeats grid (prefer backend beats/downbeats; synthesize grid from BPM if absent)
  const { resolvedBeats, resolvedDownbeats, beatsPerBar } = useMemo(() => {
    const parsedNum = parseInt(timeSignature.split("/")[0] || "4", 10);
    const bpb = Number.isFinite(parsedNum) && parsedNum >= 2 && parsedNum <= 12 ? parsedNum : 4;

    if (beats && beats.length > 0) {
      const db =
        downbeats && downbeats.length > 0
          ? downbeats
          : beats.filter((_, idx) => idx % bpb === 0);
      return { resolvedBeats: beats, resolvedDownbeats: db, beatsPerBar: bpb };
    }

    const beatDur = 60 / Math.max(40, Math.min(240, bpm || 105));
    const genBeats: number[] = [];
    const genDownbeats: number[] = [];
    let idx = 0;
    for (let t = 0; t <= totalDuration; t += beatDur) {
      genBeats.push(Number(t.toFixed(3)));
      if (idx % bpb === 0) genDownbeats.push(Number(t.toFixed(3)));
      idx++;
    }
    return {
      resolvedBeats: genBeats,
      resolvedDownbeats: genDownbeats,
      beatsPerBar: bpb,
    };
  }, [beats, downbeats, bpm, timeSignature, totalDuration]);

  const downbeatBarMap = useMemo(() => {
    const map = new Map<number, number>();
    resolvedDownbeats.forEach((d, idx) => {
      map.set(Math.round(d * 100), idx + 1);
    });
    return map;
  }, [resolvedDownbeats]);

  // Active chord index & next chord lookup
  const { activeChordIndex, activeChord, nextChord } = useMemo(() => {
    const idx = findChordIndexAtTime(chords, currentTime);
    if (idx === -1) {
      return { activeChordIndex: -1, activeChord: null, nextChord: null };
    }
    const current = chords[idx] || null;
    // Find next chord segment (skipping duplicate identical chord labels if adjacent)
    let next: ChordData | null = null;
    for (let j = idx + 1; j < chords.length; j++) {
      if (chords[j].chord !== current?.chord) {
        next = chords[j];
        break;
      }
    }
    if (!next && idx + 1 < chords.length) {
      next = chords[idx + 1];
    }
    return { activeChordIndex: idx, activeChord: current, nextChord: next };
  }, [chords, currentTime]);

  useEffect(() => {
    lastUiChordIndexRef.current = activeChordIndex;
  }, [activeChordIndex]);

  // Display labels for Hero & Next Chord (respecting Transpose, Capo, and Simple/Full mode)
  const activeDisplayChord = useMemo(() => {
    if (!activeChord) return "—";
    return formatChordForDisplay(
      activeChord.chord,
      transposeSemitones,
      capoFret,
      simplifyChords
    );
  }, [activeChord, transposeSemitones, capoFret, simplifyChords]);

  const activeSoundingChord = useMemo(() => {
    if (!activeChord) return "—";
    return formatChordForSound(activeChord.chord, transposeSemitones);
  }, [activeChord, transposeSemitones]);

  const nextDisplayChord = useMemo(() => {
    if (!nextChord) return null;
    return formatChordForDisplay(
      nextChord.chord,
      transposeSemitones,
      capoFret,
      simplifyChords
    );
  }, [nextChord, transposeSemitones, capoFret, simplifyChords]);

  // Compute current bar/beat & 4-beat countdown to next chord change
  const {
    currentBarNumber,
    currentBeatInBar,
    beatsUntilNext,
    secondsUntilNext,
    activeChordProgressPct,
  } = useMemo(() => {
    let beatIdx = 0;
    for (let i = 0; i < resolvedBeats.length; i++) {
      if (resolvedBeats[i] <= currentTime + 0.03) {
        beatIdx = i;
      } else {
        break;
      }
    }

    let barNum = 1;
    let lastDownbeatTime = 0;
    for (let i = 0; i < resolvedDownbeats.length; i++) {
      if (resolvedDownbeats[i] <= currentTime + 0.03) {
        barNum = i + 1;
        lastDownbeatTime = resolvedDownbeats[i];
      } else {
        break;
      }
    }

    // Count beats since last downbeat (1..beatsPerBar)
    let beatInBar = 1;
    for (let i = 0; i < resolvedBeats.length; i++) {
      if (
        resolvedBeats[i] > lastDownbeatTime + 0.03 &&
        resolvedBeats[i] <= currentTime + 0.03
      ) {
        beatInBar++;
      }
    }
    beatInBar = Math.max(1, Math.min(beatsPerBar, beatInBar));

    // Beats remaining until nextChord.start_time
    let remainingBeats: number | null = null;
    let remainingSec: number | null = null;
    if (nextChord) {
      remainingSec = Math.max(0, nextChord.start_time - currentTime);
      let count = 0;
      for (let i = beatIdx + 1; i < resolvedBeats.length; i++) {
        if (resolvedBeats[i] <= nextChord.start_time + 0.04) {
          count++;
        } else {
          break;
        }
      }
      if (count === 0 && remainingSec > 0.05) {
        const beatDur = 60 / Math.max(40, bpm || 105);
        count = Math.max(1, Math.ceil(remainingSec / beatDur));
      }
      remainingBeats = Math.max(1, count);
    }

    let chordPct = 0;
    if (activeChord && activeChord.end_time > activeChord.start_time) {
      chordPct = Math.max(
        0,
        Math.min(
          100,
          ((currentTime - activeChord.start_time) /
            (activeChord.end_time - activeChord.start_time)) *
            100
        )
      );
    }

    return {
      currentBarNumber: activeChord?.bar_number ?? barNum,
      currentBeatInBar: beatInBar,
      beatsUntilNext: remainingBeats,
      secondsUntilNext: remainingSec,
      activeChordProgressPct: chordPct,
    };
  }, [
    resolvedBeats,
    resolvedDownbeats,
    beatsPerBar,
    currentTime,
    nextChord,
    activeChord,
    bpm,
  ]);

  // Direct 60fps DOM sync helper (no `behavior: "smooth"` inside rAF!)
  const syncVisualPlayhead = useCallback(
    (timeSec: number) => {
      const px = timeSec * pixelsPerSecondRef.current;
      if (playheadMarkerRef.current) {
        playheadMarkerRef.current.style.transform = `translate3d(${px}px, 0, 0)`;
      }
      if (waveformProgressRef.current && totalDuration > 0) {
        const pct = Math.max(0, Math.min(100, (timeSec / totalDuration) * 100));
        waveformProgressRef.current.style.width = `${pct}%`;
      }
      if (followPlayheadRef.current && timelineScrollRef.current) {
        // Center-locked scroll: track starts at 50% viewport width, so scrollLeft = px centers playhead
        timelineScrollRef.current.scrollLeft = Math.max(0, px);
      }
    },
    [totalDuration]
  );

  // Coarse parent notification helper (>= 220ms during playback, immediate on play/pause/seek)
  // Called from rAF or user handlers so passive effects never chain parent state updates at 25fps.
  const notifyPlaybackTime = useCallback(
    (time: number, playing: boolean, nowMs: number, force = false) => {
      if (
        !force &&
        lastNotifiedPlayingRef.current === playing &&
        (nowMs - lastParentNotifyTimestampRef.current < 220 ||
          Math.abs(time - lastNotifiedTimeRef.current) < 0.05)
      ) {
        return;
      }
      lastParentNotifyTimestampRef.current = nowMs;
      lastNotifiedTimeRef.current = time;
      lastNotifiedPlayingRef.current = playing;
      onPlaybackTimeChangeRef.current?.(time, playing);
    },
    []
  );

  // Keep DOM scroll aligned when zoom/follow/duration changes while paused
  useEffect(() => {
    syncVisualPlayhead(currentTimeRef.current);
  }, [pixelsPerSecond, followPlayhead, totalDuration, syncVisualPlayhead]);

  // Pause HTML audio immediately if an external pause request arrives (e.g., TablatureViewer Play Tab)
  useEffect(() => {
    if (pauseRequest && pauseRequest.seq !== lastHandledPauseSeqRef.current) {
      lastSynthChordKeyRef.current = null;
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    }
  }, [pauseRequest]);

  // Reset tracked synth chord whenever playback is paused or stopped
  useEffect(() => {
    if (!isPlaying) {
      lastSynthChordKeyRef.current = null;
    }
  }, [isPlaying]);

  // Main 60fps requestAnimationFrame playback + smooth center-locked scroll + A-B loop
  useEffect(() => {
    let lastTimestamp = performance.now();

    const loop = (timestamp: number) => {
      const delta = Math.min(0.1, Math.max(0, (timestamp - lastTimestamp) / 1000));
      lastTimestamp = timestamp;

      if (
        pauseRequest &&
        pauseRequest.seq !== lastHandledPauseSeqRef.current
      ) {
        lastHandledPauseSeqRef.current = pauseRequest.seq;
        lastSynthChordKeyRef.current = null;
        if (audioRef.current && !audioRef.current.paused) {
          audioRef.current.pause();
        }
        lastNotifiedPlayingRef.current = false;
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
        currentTimeRef.current = clamped;
        lastNotifiedTimeRef.current = clamped;
        lastParentNotifyTimestampRef.current = timestamp;
        setCurrentTime(clamped);
        syncVisualPlayhead(clamped);
        if (audioRef.current && audioUrl) {
          audioRef.current.currentTime = clamped;
        }
      }

      if (isPlaying) {
        let nextTime = currentTimeRef.current;
        let ended = false;

        if (audioRef.current && audioUrl) {
          nextTime = audioRef.current.currentTime;
          if (audioRef.current.ended) {
            ended = true;
          }
        } else {
          nextTime = currentTimeRef.current + delta * playbackRate;
          if (nextTime >= totalDuration) {
            ended = true;
          }
        }

        if (ended) {
          lastSynthChordKeyRef.current = null;
          currentTimeRef.current = 0;
          setCurrentTime(0);
          syncVisualPlayhead(0);
          setIsPlaying(false);
          notifyPlaybackTime(0, false, timestamp, true);
          animFrameRef.current = requestAnimationFrame(loop);
          return;
        }

        // Enforce A-B Section Loop cleanly at 60fps
        const { enabled, a, b } = loopConfigRef.current;
        if (enabled && a !== null && b !== null && b > a + 0.1) {
          if (nextTime >= b || nextTime < a - 0.15) {
            nextTime = a;
            lastSynthChordKeyRef.current = null;
            if (audioRef.current && audioUrl) {
              audioRef.current.currentTime = a;
            }
          }
        }

        currentTimeRef.current = nextTime;
        // 60fps direct DOM update for strip scroll + playhead beam + waveform progress
        syncVisualPlayhead(nextTime);

        // Commit local React state at ~7Hz (>= 135ms) or immediately when active chord changes
        const curChords = chordsRef.current;
        let crossedChordBoundary = false;
        if (curChords.length > 0) {
          const prevIdx = lastUiChordIndexRef.current;
          const prevSeg = prevIdx >= 0 ? curChords[prevIdx] : undefined;
          if (
            !prevSeg ||
            nextTime < prevSeg.start_time ||
            nextTime >= prevSeg.end_time
          ) {
            const nextIdx = findChordIndexAtTime(curChords, nextTime);
            if (nextIdx !== prevIdx) {
              lastUiChordIndexRef.current = nextIdx;
              crossedChordBoundary = true;
            }
          }
        }

        if (
          crossedChordBoundary ||
          timestamp - lastStateCommitRef.current >= 135
        ) {
          lastStateCommitRef.current = timestamp;
          setCurrentTime(nextTime);
        }

        // Propagate playback time to StudioContext only at coarse >= 220ms intervals
        notifyPlaybackTime(nextTime, true, timestamp);
      }

      animFrameRef.current = requestAnimationFrame(loop);
    };

    animFrameRef.current = requestAnimationFrame(loop);

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [
    isPlaying,
    audioUrl,
    playbackRate,
    totalDuration,
    seekRequest,
    pauseRequest,
    syncVisualPlayhead,
    notifyPlaybackTime,
  ]);

  // Notify parent only when active chord truly changes & optionally audition chords via guitarSynth
  useEffect(() => {
    const chordKey = activeChord
      ? `${activeChordIndex}:${activeChord.chord}:${activeChord.start_time}`
      : null;

    if (lastNotifiedChordKeyRef.current !== chordKey) {
      lastNotifiedChordKeyRef.current = chordKey;
      onActiveChordChangeRef.current?.(activeChord);
    }

    if (pauseRequest && pauseRequest.seq !== lastHandledPauseSeqRef.current) {
      return;
    }

    const synthChordKey = activeChord
      ? `${activeChordIndex}:${activeSoundingChord}`
      : null;

    if (
      isPlaying &&
      synthAuditionEnabled &&
      activeChord &&
      synthChordKey !== lastSynthChordKeyRef.current
    ) {
      lastSynthChordKeyRef.current = synthChordKey;
      guitarSynth.playChord(activeSoundingChord, 1.8);
    }
  }, [
    activeChord,
    activeChordIndex,
    activeSoundingChord,
    isPlaying,
    synthAuditionEnabled,
    pauseRequest,
  ]);

  // Safe playback controls that gracefully handle AbortError when play is interrupted by pause/scrub
  const safePlay = useCallback(async () => {
    if (!audioRef.current || !audioUrl) return;
    try {
      setAudioErrorState(null);
      setIsPlaying(true);
      const promise = audioRef.current.play();
      playPromiseRef.current = promise;
      await promise;
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      console.warn("Audio playback error:", err);
      const detail =
        err instanceof Error && err.message
          ? `Gagal memutar audio: ${err.message}`
          : "Gagal memulai pemutaran audio.";
      setAudioErrorState({ file: audioFile, message: detail });
      setIsPlaying(false);
    } finally {
      playPromiseRef.current = null;
    }
  }, [audioFile, audioUrl]);

  const handleAudioError = useCallback(
    (e: React.SyntheticEvent<HTMLAudioElement>) => {
      const mediaError = e.currentTarget.error;
      const detail = formatMediaErrorMessage(mediaError);
      console.error("AudioPlayerTimeline playback/decode error:", mediaError ?? e);
      setIsPlaying(false);
      setAudioErrorState({ file: audioFile, message: detail });
    },
    [audioFile]
  );

  const safePause = useCallback(async () => {
    lastSynthChordKeyRef.current = null;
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
          lastSynthChordKeyRef.current = null;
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

  // Sync play/pause transitions to StudioContext only when isPlaying actually changes
  useEffect(() => {
    if (pauseRequest && pauseRequest.seq !== lastHandledPauseSeqRef.current) {
      return;
    }
    if (lastNotifiedPlayingRef.current !== isPlaying) {
      notifyPlaybackTime(
        currentTimeRef.current,
        isPlaying,
        performance.now(),
        true
      );
    }
  }, [isPlaying, pauseRequest, notifyPlaybackTime]);

  const seekTo = useCallback(
    (timestamp: number) => {
      const clampedTime = Math.max(0, Math.min(totalDuration, timestamp));
      currentTimeRef.current = clampedTime;
      setCurrentTime(clampedTime);
      syncVisualPlayhead(clampedTime);
      if (audioRef.current && audioUrl) {
        audioRef.current.currentTime = clampedTime;
      }
      notifyPlaybackTime(
        clampedTime,
        isPlayingRef.current,
        performance.now(),
        true
      );
    },
    [totalDuration, audioUrl, syncVisualPlayhead, notifyPlaybackTime]
  );

  const jumpTime = (delta: number) => seekTo(currentTimeRef.current + delta);

  // Accurate pointer drag scrubbing on waveform
  const scrubFromClientX = useCallback(
    (clientX: number, rect: DOMRect) => {
      const ratio = Math.max(
        0,
        Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))
      );
      seekTo(ratio * totalDuration);
    },
    [seekTo, totalDuration]
  );

  const handleWaveformPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsScrubbing(true);
    scrubFromClientX(e.clientX, e.currentTarget.getBoundingClientRect());
  };

  const handleWaveformPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    scrubFromClientX(e.clientX, e.currentTarget.getBoundingClientRect());
  };

  const handleWaveformPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isScrubbing) {
      setIsScrubbing(false);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }
    }
  };

  // A-B Loop Handlers
  const handleSetLoopA = () => {
    const t = Number(currentTimeRef.current.toFixed(2));
    updateLoopState((prev) => {
      if (prev.b !== null && prev.b <= t + 0.2) {
        return { a: t, b: null, enabled: false };
      }
      return { a: t, b: prev.b, enabled: prev.b !== null };
    });
  };

  const handleSetLoopB = () => {
    const t = Number(currentTimeRef.current.toFixed(2));
    updateLoopState((prev) => {
      if (prev.a === null) {
        const autoA = Math.max(0, Number((t - 4).toFixed(2)));
        const autoB = Math.max(autoA + 1, t);
        return { a: autoA, b: autoB, enabled: true };
      }
      if (t <= prev.a + 0.2) {
        return { a: t, b: Math.max(t + 0.5, prev.a), enabled: true };
      }
      return { a: prev.a, b: t, enabled: true };
    });
  };

  const handleClearLoop = () => {
    updateLoopState(() => ({ a: null, b: null, enabled: false }));
  };

  const formatTime = (seconds: number): string => {
    const safe = Math.max(0, seconds);
    const mins = Math.floor(safe / 60);
    const secs = Math.floor(safe % 60);
    const tenths = Math.floor((safe % 1) * 10);
    return `${mins.toString().padStart(2, "0")}:${secs
      .toString()
      .padStart(2, "0")}.${tenths}`;
  };

  const timelineTotalWidth = Math.max(640, totalDuration * pixelsPerSecond);

  const loopAPct =
    loopA !== null && totalDuration > 0 ? (loopA / totalDuration) * 100 : null;
  const loopBPct =
    loopB !== null && totalDuration > 0 ? (loopB / totalDuration) * 100 : null;

  return (
    <div className="studio-card w-full rounded-xl p-4 sm:p-5 space-y-4">
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          onLoadStart={() => setAudioErrorState(null)}
          onError={handleAudioError}
          onEnded={() => {
            lastSynthChordKeyRef.current = null;
            currentTimeRef.current = 0;
            setCurrentTime(0);
            syncVisualPlayhead(0);
            setIsPlaying(false);
            notifyPlaybackTime(0, false, performance.now(), true);
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
        />
      )}

      {audioError && (
        <div
          role="alert"
          data-testid="audio-playback-error"
          className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
          <span>{audioError}</span>
        </div>
      )}

      {/* 1. Hero Active Chord + Next Chord 4-Beat Countdown */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        {/* Centerpiece Active Chord Card */}
        <div className="md:col-span-6 relative overflow-hidden rounded-xl border border-border-strong bg-inset p-4 flex flex-col justify-between gap-3">
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-mono">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="relative flex h-2 w-2 flex-shrink-0">
                {isPlaying && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                )}
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    isPlaying ? "bg-emerald-500" : "bg-zinc-500"
                  }`}
                />
              </span>
              <span className="uppercase tracking-wider text-ink-muted font-semibold whitespace-nowrap">
                Now Playing
              </span>
              <span className="px-1.5 py-0.5 rounded bg-surface border border-border-subtle text-ink-secondary tabular-nums whitespace-nowrap text-[10px]">
                Bar {currentBarNumber} · Beat {currentBeatInBar}/{beatsPerBar}
              </span>
            </div>

            {activeChord && activeChord.chord !== "N" && (
              <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-600/25 tabular-nums font-semibold whitespace-nowrap text-[10px]">
                {(activeChord.confidence * 100).toFixed(0)}% conf
              </span>
            )}
          </div>

          <div className="flex items-baseline justify-between gap-3 py-1">
            <div className="flex items-baseline gap-3 min-w-0">
              <span
                data-testid="hero-active-chord"
                className="text-4xl sm:text-5xl font-bold font-mono tracking-tight text-ink-primary truncate"
              >
                {activeDisplayChord}
              </span>
              {activeDisplayChord === "N" ? (
                <span className="text-xs font-mono text-ink-muted">
                  No chord / Silence
                </span>
              ) : (capoFret > 0 || transposeSemitones !== 0) &&
                activeDisplayChord !== activeChord?.chord ? (
                <span className="text-xs font-mono text-ink-muted truncate">
                  {capoFret > 0
                    ? `Sounding ${activeSoundingChord}`
                    : `Orig ${activeChord?.chord}`}
                </span>
              ) : null}
            </div>

            {activeChord && (
              <span className="text-xs font-mono tabular-nums text-ink-muted flex-shrink-0 whitespace-nowrap">
                {activeChord.start_time.toFixed(1)}s –{" "}
                {activeChord.end_time.toFixed(1)}s
              </span>
            )}
          </div>

          {/* Active Chord Hold Progress Bar */}
          <div className="space-y-1">
            <div className="w-full h-1.5 rounded-full bg-elevated overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full transition-[width] duration-75"
                style={{ width: `${activeChordProgressPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Next Chord Preview + 4-Beat Countdown Card */}
        <button
          type="button"
          onClick={() => {
            if (!nextChord) return;
            lastSynthChordKeyRef.current = null;
            seekTo(nextChord.start_time);
            onSelectChordForVoicing?.(nextChord);
          }}
          disabled={!nextChord}
          className="md:col-span-6 text-left rounded-xl border border-border-subtle bg-inset hover:border-border-strong p-4 flex flex-col justify-between gap-3 transition-colors active:scale-[0.99] cursor-pointer disabled:cursor-default disabled:hover:border-border-subtle"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-mono">
            <span className="inline-flex items-center gap-1 uppercase tracking-wider text-ink-muted font-semibold whitespace-nowrap">
              <ArrowRight className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" aria-hidden="true" />
              Next Chord
            </span>
            {beatsUntilNext !== null && secondsUntilNext !== null ? (
              <span
                className={`px-1.5 py-0.5 rounded-md tabular-nums font-semibold border whitespace-nowrap text-[10px] ${
                  beatsUntilNext <= 4
                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                    : "bg-surface text-ink-secondary border-border-subtle"
                }`}
              >
                {beatsUntilNext === 1
                  ? "Next beat"
                  : `In ${beatsUntilNext} beats`}{" "}
                · {secondsUntilNext.toFixed(1)}s
              </span>
            ) : (
              <span className="text-ink-muted whitespace-nowrap">End of track</span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="text-[11px] font-mono text-ink-muted">Next:</div>
              <div
                data-testid="next-chord-label"
                className="text-2xl sm:text-3xl font-bold font-mono tracking-tight text-ink-primary truncate"
              >
                {nextDisplayChord || "End"}
              </div>
            </div>

            {/* 4-Beat Countdown Indicator */}
            <div
              aria-label={
                beatsUntilNext !== null
                  ? `${beatsUntilNext} beats until next chord`
                  : "No upcoming chord"
              }
              className="flex items-center gap-1 flex-shrink-0"
            >
              {[4, 3, 2, 1].map((beatSlot) => {
                const isCountdownActive =
                  beatsUntilNext !== null &&
                  beatsUntilNext <= 4 &&
                  beatSlot >= beatsUntilNext;
                const isCurrentBeatPip =
                  beatsUntilNext !== null && beatsUntilNext === beatSlot;
                return (
                  <div
                    key={beatSlot}
                    className={`flex items-center justify-center w-6 h-6 sm:w-7 sm:h-7 rounded-md font-mono text-[11px] sm:text-xs font-bold tabular-nums border transition-all ${
                      isCurrentBeatPip
                        ? "bg-amber-500 text-zinc-950 border-amber-400 scale-105 shadow-xs"
                        : isCountdownActive
                        ? "bg-emerald-500/18 text-emerald-700 dark:text-emerald-300 border-emerald-500/40"
                        : "bg-surface text-ink-muted border-border-subtle"
                    }`}
                  >
                    {beatSlot}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="text-[10px] font-mono text-ink-muted flex items-center justify-between gap-2">
            <span className="whitespace-nowrap">4-beat cue</span>
            <span className="whitespace-nowrap">
              {nextChord ? "Tap to jump" : "Final chord"}
            </span>
          </div>
        </button>
      </div>

      {/* 2. Transport + A-B Section Loop + Timeline Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3.5 border-b border-border-subtle">
        {/* Left: Transport + A-B Loop */}
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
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
                <Play
                  className="w-4 h-4 fill-current ml-0.5"
                  aria-hidden="true"
                />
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
                lastSynthChordKeyRef.current = null;
                seekTo(isLoopEnabled && loopA !== null ? loopA : 0);
              }}
              title="Restart track"
              aria-label="Restart track"
              className="flex items-center justify-center w-9 h-9 rounded-lg bg-inset hover:bg-elevated text-ink-muted hover:text-ink-primary border border-border-subtle transition-colors active:scale-[0.96] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="h-5 w-px bg-border-subtle hidden sm:block" />

          {/* A-B Section Loop Controls */}
          <div className="flex flex-wrap items-center gap-1 bg-inset border border-border-subtle rounded-lg p-1 text-xs font-mono">
            <button
              type="button"
              onClick={handleSetLoopA}
              title="Set Loop Point A at current playhead"
              className={`min-h-[28px] px-2 py-0.5 rounded-md font-semibold transition-colors active:scale-[0.96] cursor-pointer ${
                loopA !== null
                  ? "bg-amber-500/18 text-amber-700 dark:text-amber-300 border border-amber-500/35"
                  : "text-ink-secondary hover:text-ink-primary hover:bg-elevated"
              }`}
            >
              {loopA !== null ? `A ${formatTime(loopA)}` : "Set A"}
            </button>
            <button
              type="button"
              onClick={handleSetLoopB}
              title="Set Loop Point B at current playhead"
              className={`min-h-[28px] px-2 py-0.5 rounded-md font-semibold transition-colors active:scale-[0.96] cursor-pointer ${
                loopB !== null
                  ? "bg-amber-500/18 text-amber-700 dark:text-amber-300 border border-amber-500/35"
                  : "text-ink-secondary hover:text-ink-primary hover:bg-elevated"
              }`}
            >
              {loopB !== null ? `B ${formatTime(loopB)}` : "Set B"}
            </button>
            {loopA !== null && loopB !== null && (
              <button
                type="button"
                onClick={() =>
                  updateLoopState((prev) => ({
                    ...prev,
                    enabled: !prev.enabled,
                  }))
                }
                aria-pressed={isLoopEnabled}
                title={isLoopEnabled ? "Disable A-B loop" : "Enable A-B loop"}
                className={`inline-flex items-center gap-1 min-h-[28px] px-2 py-0.5 rounded-md font-semibold transition-colors active:scale-[0.96] cursor-pointer ${
                  isLoopEnabled
                    ? "bg-emerald-600 text-white"
                    : "bg-elevated text-ink-secondary hover:text-ink-primary"
                }`}
              >
                <Repeat className="w-3 h-3" aria-hidden="true" />
                <span>Loop</span>
              </button>
            )}
            {(loopA !== null || loopB !== null) && (
              <button
                type="button"
                onClick={handleClearLoop}
                aria-label="Clear A-B loop"
                title="Clear A-B loop"
                className="inline-flex items-center justify-center w-7 h-7 rounded-md text-ink-muted hover:text-rose-600 dark:hover:text-rose-400 hover:bg-elevated transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Right: Follow Playhead, Speed, Zoom */}
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 sm:gap-2 w-full lg:w-auto">
          <button
            type="button"
            onClick={() => setFollowPlayhead(!followPlayhead)}
            title="Center-lock timeline to playhead"
            className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
              followPlayhead
                ? "bg-elevated text-ink-primary border-border-strong font-semibold"
                : "bg-inset text-ink-muted border-border-subtle hover:text-ink-primary"
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Center Lock</span>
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
              onClick={() => setPixelsPerSecond((p) => Math.max(40, p - 15))}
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
              onClick={() => setPixelsPerSecond((p) => Math.min(160, p + 15))}
              title="Zoom in timeline"
              aria-label="Zoom in timeline"
              className="p-1.5 text-ink-secondary hover:text-ink-primary hover:bg-elevated rounded transition-colors cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* 3. Audio Balance Mixer: Original Track vs Optional Chord Synth Audition */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-inset border border-border-subtle rounded-xl px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
          {/* Music Track Volume */}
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
            <span className="text-ink-secondary font-medium">Audio</span>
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
            />
            <span className="text-[11px] tabular-nums text-sky-600 dark:text-sky-400 font-semibold min-w-[34px]">
              {isMuted ? "0%" : `${Math.round(volume * 100)}%`}
            </span>
          </div>

          <div className="h-4 w-px bg-border-subtle hidden sm:block" />

          {/* Guitar Chord Synth Audition Volume (OFF by default when playing real audio) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSynthAuditionEnabled(!synthAuditionEnabled)}
              aria-label={
                synthAuditionEnabled ? "Mute chord synth" : "Enable chord synth"
              }
              title={
                synthAuditionEnabled
                  ? "Chord synth active: click to mute"
                  : "Chord synth OFF: click to layer guitar chord synth"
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
            />
            <span className="text-[11px] tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold min-w-[38px]">
              {!synthAuditionEnabled
                ? "OFF"
                : `${Math.round(guitarVolume * 100)}%`}
            </span>
          </div>
        </div>

        {/* Quick Balance Presets */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          <button
            type="button"
            onClick={() => {
              setVolume(0.85);
              setIsMuted(false);
              setSynthAuditionEnabled(false);
              guitarSynth?.setGuitarVolume?.(0);
              if (audioRef.current) {
                audioRef.current.volume = 0.85;
                audioRef.current.muted = false;
              }
            }}
            className={`px-2 py-1 rounded-md border transition-colors cursor-pointer ${
              !synthAuditionEnabled
                ? "bg-elevated border-border-strong text-ink-primary font-semibold"
                : "bg-surface hover:bg-elevated border-border-subtle text-ink-secondary"
            }`}
            title="Listen to original audio only (Chord Synth OFF)"
          >
            Original Only
          </button>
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
            title="Mute backing track, listen to guitar chord synth (85%)"
          >
            Solo Chord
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
            title="Balanced mix (Audio 50%, Guitar Chords 65%)"
          >
            Balanced
          </button>
        </div>
      </div>

      {/* 4. Real Waveform Scrubber with A-B Loop Region Overlay */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs font-mono tabular-nums text-ink-muted">
          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
            {formatTime(currentTime)}
          </span>
          <span className="text-[11px] truncate px-2">
            {hasRealWaveform
              ? "Waveform scrubber · Drag or tap to seek"
              : "Timeline scrubber · Drag or tap to seek"}
          </span>
          <span>{formatTime(totalDuration)}</span>
        </div>

        <div
          role="slider"
          aria-label="Audio waveform position"
          aria-valuemin={0}
          aria-valuemax={Math.round(totalDuration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onPointerDown={handleWaveformPointerDown}
          onPointerMove={handleWaveformPointerMove}
          onPointerUp={handleWaveformPointerUp}
          onPointerCancel={handleWaveformPointerUp}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") {
              e.preventDefault();
              jumpTime(2);
            } else if (e.key === "ArrowLeft") {
              e.preventDefault();
              jumpTime(-2);
            }
          }}
          className={`relative h-14 bg-inset rounded-lg overflow-hidden border border-border-subtle hover:border-border-strong touch-none select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 ${
            isScrubbing ? "cursor-grabbing" : "cursor-grab"
          }`}
        >
          {/* A-B Loop Highlight Region */}
          {loopAPct !== null && loopBPct !== null && (
            <div
              className={`absolute inset-y-0 pointer-events-none z-10 border-x-2 ${
                isLoopEnabled
                  ? "bg-amber-500/18 border-amber-500"
                  : "bg-amber-500/8 border-amber-500/45"
              }`}
              style={{
                left: `${Math.min(loopAPct, loopBPct)}%`,
                width: `${Math.max(0.5, Math.abs(loopBPct - loopAPct))}%`,
              }}
            />
          )}
          {loopAPct !== null && (
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-amber-500 z-20 pointer-events-none"
              style={{ left: `${loopAPct}%` }}
            >
              <span className="absolute top-0.5 left-1 px-1 rounded bg-amber-500 text-[9px] font-mono font-bold text-zinc-950">
                A
              </span>
            </div>
          )}
          {loopBPct !== null && (
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-amber-500 z-20 pointer-events-none"
              style={{ left: `${loopBPct}%` }}
            >
              <span className="absolute top-0.5 -translate-x-full -ml-1 px-1 rounded bg-amber-500 text-[9px] font-mono font-bold text-zinc-950">
                B
              </span>
            </div>
          )}

          {/* Real Waveform Bars (from backend waveform_peaks or local Web Audio decode) */}
          <div className="absolute inset-0 flex items-center justify-between px-1.5 gap-[1px] pointer-events-none">
            {waveformBars.map((peak, i) => {
              const heightPct = Math.round(Math.max(10, Math.min(94, peak * 94)));
              const barTime = (i / Math.max(1, waveformBars.length - 1)) * totalDuration;
              const isPast = barTime <= currentTime;
              return (
                <div
                  key={i}
                  className={`flex-1 max-w-[4px] min-w-[1px] rounded-full ${
                    isPast
                      ? "bg-emerald-500"
                      : "bg-zinc-300 dark:bg-zinc-700"
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
              );
            })}
          </div>

          {/* 60fps Playhead Progress Overlay */}
          <div
            ref={waveformProgressRef}
            className="absolute inset-y-0 left-0 w-0 bg-emerald-500/10 border-r-2 border-emerald-500 pointer-events-none z-20"
          />
        </div>
      </div>

      {/* 5. Smooth 60fps Center-Locked Scrolling Chord Strip + Beat & Bar Grid */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Music4 className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-ink-primary">
              Chord AI Beat-Synced Strip
            </h3>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-elevated border border-border-subtle text-ink-muted">
              {bpm} BPM · {timeSignature}
            </span>
          </div>
          <span className="text-[11px] font-mono text-ink-muted">
            {chords.length} segments · Tap any chord to inspect voicing
          </span>
        </div>

        <div className="relative rounded-lg border border-border-subtle bg-inset overflow-hidden">
          {/* Fixed Center Playhead Reticle (aligned with scrollLeft = t * pixelsPerSecond) */}
          {followPlayhead && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center"
            >
              <div className="w-2.5 h-2.5 bg-emerald-500 rotate-45 -mt-1 rounded-[1px] shadow-xs" />
              <div className="w-0.5 flex-1 bg-emerald-500/90" />
            </div>
          )}

          {/* Edge fade vignettes for sleek studio scrolling */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-[var(--bg-inset)] to-transparent z-20"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[var(--bg-inset)] to-transparent z-20"
          />

          <div
            ref={timelineScrollRef}
            onWheel={() => {
              if (isPlaying && followPlayhead) {
                setFollowPlayhead(false);
              }
            }}
            className="relative w-full overflow-x-auto overflow-y-hidden py-3 select-none touch-pan-x no-scrollbar"
          >
            <div
              className="inline-flex items-stretch"
              style={{ paddingLeft: "50%", paddingRight: "50%" }}
            >
              <div
                className="relative h-28 flex-shrink-0"
                style={{ width: `${timelineTotalWidth}px` }}
              >
              {/* Beat & Bar Grid Lines */}
              <div className="absolute inset-0 pointer-events-none">
                {resolvedBeats.map((beatTime, bIdx) => {
                  const leftPx = beatTime * pixelsPerSecond;
                  const barNum = downbeatBarMap.get(Math.round(beatTime * 100)) ?? null;
                  const isDownbeat = barNum !== null;
                  return (
                    <div
                      key={`beat-${bIdx}`}
                      className="absolute top-0 bottom-0"
                      style={{ left: `${leftPx}px` }}
                    >
                      {isDownbeat ? (
                        <>
                          <div className="w-px h-full bg-border-strong/75" />
                          <span className="absolute top-0 left-1 text-[9px] font-mono font-semibold tabular-nums text-ink-secondary">
                            {barNum}
                          </span>
                        </>
                      ) : (
                        <div className="w-px h-full bg-border-subtle/60" />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* A-B Loop Highlight inside Chord Strip */}
              {loopA !== null && loopB !== null && (
                <div
                  className={`absolute top-5 bottom-0 pointer-events-none z-10 rounded-md border-x ${
                    isLoopEnabled
                      ? "bg-amber-500/12 border-amber-500/60"
                      : "bg-amber-500/6 border-amber-500/30"
                  }`}
                  style={{
                    left: `${Math.min(loopA, loopB) * pixelsPerSecond}px`,
                    width: `${Math.max(4, Math.abs(loopB - loopA) * pixelsPerSecond)}px`,
                  }}
                />
              )}

              {/* Top Ruler Divider */}
              <div className="absolute top-4 inset-x-0 h-px bg-border-subtle pointer-events-none" />

              {/* Chord Blocks Track */}
              <div className="absolute top-6 inset-x-0 bottom-0.5 flex items-center">
                {chords.map((chord, index) => {
                  const blockLeft = chord.start_time * pixelsPerSecond;
                  const blockWidth = Math.max(
                    48,
                    (chord.end_time - chord.start_time) * pixelsPerSecond - 4
                  );
                  const isActive = index === activeChordIndex;
                  const isVoicingSelected =
                    selectedChordForVoicing?.start_time === chord.start_time &&
                    selectedChordForVoicing?.chord === chord.chord;
                  const displayLabel = formatChordForDisplay(
                    chord.chord,
                    transposeSemitones,
                    capoFret,
                    simplifyChords
                  );
                  const isNoChord = displayLabel === "N";

                  return (
                    <button
                      key={`${chord.chord}-${index}-${chord.start_time}`}
                      type="button"
                      onClick={() => {
                        const soundLabel = formatChordForSound(
                          chord.chord,
                          transposeSemitones
                        );
                        lastSynthChordKeyRef.current = `${index}:${soundLabel}`;
                        seekTo(chord.start_time);
                        onSelectChordForVoicing?.(chord);
                        if (synthAuditionEnabled && !isNoChord) {
                          guitarSynth.playChord(soundLabel, 1.8);
                        }
                      }}
                      title={`${displayLabel} (${chord.start_time.toFixed(1)}s–${chord.end_time.toFixed(1)}s) · ${(chord.confidence * 100).toFixed(0)}%`}
                      className={`group absolute inset-y-0 rounded-lg cursor-pointer flex flex-col justify-between p-2 text-left transition-colors border active:scale-[0.98] ${
                        isActive
                          ? "z-20 bg-emerald-500/15 border-emerald-500 shadow-xs"
                          : isVoicingSelected
                          ? "z-10 bg-elevated border-border-strong"
                          : isNoChord
                          ? "bg-surface/40 border-border-subtle/60 text-ink-muted"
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
                              ? "text-emerald-700 dark:text-emerald-300 text-base"
                              : isNoChord
                              ? "text-ink-muted text-xs"
                              : "text-ink-primary text-sm"
                          }`}
                        >
                          {displayLabel}
                        </span>
                        {!isNoChord && blockWidth >= 68 && (
                          <span className="text-[9px] font-mono tabular-nums px-1 py-px rounded bg-elevated text-ink-muted flex-shrink-0">
                            {(chord.confidence * 100).toFixed(0)}%
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[9px] font-mono tabular-nums text-ink-muted w-full">
                        <span>{chord.start_time.toFixed(1)}s</span>
                        {blockWidth >= 74 && (
                          <span>
                            {(chord.end_time - chord.start_time).toFixed(1)}s
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}

                {/* Track-local Playhead Line (visible when Center Lock is OFF, always updated at 60fps via transform) */}
                <div
                  ref={playheadMarkerRef}
                  className={`absolute inset-y-0 left-0 w-0.5 bg-emerald-500 z-30 pointer-events-none will-change-transform ${
                    followPlayhead ? "opacity-0" : "opacity-100"
                  }`}
                >
                  <div className="w-2.5 h-2.5 -ml-1 -mt-1 bg-emerald-500 rounded-full ring-2 ring-surface" />
                </div>
              </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
