"use client";

import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import {
  Volume2,
  Play,
  Pause,
  Download,
  RotateCcw,
  Sliders,
  FileAudio,
  CheckCircle2,
  Music2,
  Info,
  ChevronDown,
  Loader2,
  Zap,
  Check,
  AlertCircle,
} from "lucide-react";
import { api } from "../lib/api";
import { formatMediaErrorMessage } from "../lib/media-error";

export interface StemTrack {
  id: "guitar" | "vocals" | "drums" | "bass" | "piano" | "other";
  name: string;
  icon: string;
  color: string;
  accentHex: string;
  volume: number; // 0 to 1
  pan: number; // -1 to 1
  isMuted: boolean;
  isSolo: boolean;
  activityLevel: number; // 0 to 1 for live VU meter
}

const INITIAL_STEMS: StemTrack[] = [
  {
    id: "guitar",
    name: "Guitar (Acoustic / Electric)",
    icon: "🎸",
    color: "amber",
    accentHex: "#f59e0b",
    volume: 1.0,
    pan: -0.2,
    isMuted: false,
    isSolo: false,
    activityLevel: 0,
  },
  {
    id: "vocals",
    name: "Vocals (Lead & Harmonies)",
    icon: "🎤",
    color: "sky",
    accentHex: "#0ea5e9",
    volume: 1.0,
    pan: 0,
    isMuted: false,
    isSolo: false,
    activityLevel: 0,
  },
  {
    id: "drums",
    name: "Drums & Percussion",
    icon: "🥁",
    color: "rose",
    accentHex: "#f43f5e",
    volume: 1.0,
    pan: 0,
    isMuted: false,
    isSolo: false,
    activityLevel: 0,
  },
  {
    id: "bass",
    name: "Bass Guitar & Sub",
    icon: "⚡",
    color: "indigo",
    accentHex: "#6366f1",
    volume: 1.0,
    pan: 0,
    isMuted: false,
    isSolo: false,
    activityLevel: 0,
  },
  {
    id: "piano",
    name: "Piano & Keyboards",
    icon: "🎹",
    color: "teal",
    accentHex: "#14b8a6",
    volume: 1.0,
    pan: 0.2,
    isMuted: false,
    isSolo: false,
    activityLevel: 0,
  },
  {
    id: "other",
    name: "Synths & Ambient FX",
    icon: "✨",
    color: "emerald",
    accentHex: "#10b981",
    volume: 1.0,
    pan: 0.25,
    isMuted: false,
    isSolo: false,
    activityLevel: 0,
  },
];

type SeparationModel = "htdemucs_6s" | "mel_band_roformer" | "ensemble_hybrid";

interface SeparationResult {
  job_id: string;
  status: string;
  model: string;
  duration: number;
  stems: Record<string, string>;
}

interface StemSplitterStudioProps {
  transcribeFile?: File | null;
  onSendToTabReader?: (title: string) => void;
}

// Convert AudioBuffer to downloadable 16-bit PCM WAV Blob
function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const format = 1; // PCM
  const bitDepth = 16;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const numSamples = buffer.length;
  const dataSize = numSamples * blockAlign;
  const headerSize = 44;
  const totalSize = headerSize + dataSize;
  const arrayBuffer = new ArrayBuffer(totalSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, totalSize - 8, true);
  writeString(8, "WAVE");

  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);

  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, buffer.getChannelData(c)[i]));
      const intSample = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      view.setInt16(offset, intSample, true);
      offset += 2;
    }
  }

  return new Blob([view], { type: "audio/wav" });
}

export function StemSplitterStudio({
  transcribeFile,
  onSendToTabReader,
}: StemSplitterStudioProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processProgress, setProcessProgress] = useState(0);
  const [isExportingWav, setIsExportingWav] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<SeparationModel>("htdemucs_6s");
  const [showTechSpecs, setShowTechSpecs] = useState(false);

  // Neural HTDemucs 6s separation state
  const [separatedStems, setSeparatedStems] = useState<SeparationResult | null>(null);
  const [isNeuralMode, setIsNeuralMode] = useState(false);
  const [isNeuralSeparating, setIsNeuralSeparating] = useState(false);
  const [neuralProgressText, setNeuralProgressText] = useState("");
  const [neuralError, setNeuralError] = useState<string | null>(null);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(128);
  const [masterVolume, setMasterVolume] = useState(1.0);

  // Multi-track stems
  const [stems, setStems] = useState<StemTrack[]>(INITIAL_STEMS);

  // Audio References
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const directGainRef = useRef<GainNode | null>(null);
  const karaokeGainRef = useRef<GainNode | null>(null);

  // Stem gains and analysers refs
  const stemGainsRef = useRef<Record<string, GainNode>>({});
  const stemAnalysersRef = useRef<Record<string, AnalyserNode>>({});
  const animFrameRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Neural stem playback nodes
  const stemBuffersRef = useRef<Record<string, AudioBuffer>>({});
  const neuralSourcesRef = useRef<Record<string, AudioBufferSourceNode>>({});
  const neuralGainNodesRef = useRef<Record<string, GainNode>>({});
  const playbackStartTimeRef = useRef<number>(0);
  const playbackOffsetRef = useRef<number>(0);

  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioErrorState, setAudioErrorState] = useState<{
    file: File | null;
    message: string;
  } | null>(null);
  const audioError =
    audioErrorState && audioErrorState.file === selectedFile
      ? audioErrorState.message
      : null;

  // Manage object URL lifecycle safely under React StrictMode
  useEffect(() => {
    if (!selectedFile) {
      queueMicrotask(() => setAudioUrl(null));
      return;
    }
    let active = true;
    const url = URL.createObjectURL(selectedFile);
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
  }, [selectedFile]);

  // Check if any track is soloed or muted
  const hasActiveSolo = useMemo(() => stems.some((s) => s.isSolo), [stems]);
  const hasActiveMute = useMemo(() => stems.some((s) => s.isMuted), [stems]);

  // Apply stem gains across both Neural buffers and Web Audio DSP
  const applyStemGains = useCallback(
    (currentStems: StemTrack[], currentMasterVolume: number) => {
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      const now = ctx.currentTime;

      if (masterGainRef.current) {
        masterGainRef.current.gain.setValueAtTime(currentMasterVolume, now);
      }

      if (isNeuralMode) {
        // True isolated Neural Multi-Track Playback (Zero Bleed)
        currentStems.forEach((track) => {
          const gainNode = neuralGainNodesRef.current[track.id];
          if (!gainNode) return;

          let effectiveGain = 0;
          if (hasActiveSolo) {
            effectiveGain = track.isSolo && !track.isMuted ? track.volume : 0;
          } else {
            // When muted: exactly 0.00 gain -> 0.00% vocal bleed, total silence
            effectiveGain = track.isMuted ? 0 : track.volume;
          }
          gainNode.gain.setValueAtTime(effectiveGain, now);
        });
      } else {
        // Instant Browser DSP Preview Mode (Center-Channel Vocal Cancellation)
        const vocalTrack = currentStems.find((s) => s.id === "vocals");
        const isVocalMuted = vocalTrack?.isMuted || (vocalTrack?.volume ?? 1) === 0;
        const anyFilteringActive =
          hasActiveSolo || hasActiveMute || currentStems.some((s) => s.volume < 0.95);

        if (hasActiveSolo) {
          // SOLO ACTIVE: Mute direct unadulterated track completely!
          if (directGainRef.current) directGainRef.current.gain.setValueAtTime(0, now);
          if (karaokeGainRef.current) karaokeGainRef.current.gain.setValueAtTime(0, now);

          currentStems.forEach((track) => {
            const gainNode = stemGainsRef.current[track.id];
            if (!gainNode) return;
            const boostVal = track.isSolo && !track.isMuted ? track.volume * 1.6 : 0;
            gainNode.gain.setValueAtTime(boostVal, now);
          });
        } else if (isVocalMuted) {
          // VOCALS MUTED: Engage Center-Channel Phase Inversion (L - R) + Mono Sub-Bass
          if (directGainRef.current) directGainRef.current.gain.setValueAtTime(0, now);
          // Karaoke bus passes pure destructive vocal cancellation
          if (karaokeGainRef.current) karaokeGainRef.current.gain.setValueAtTime(1.2, now);
          if (stemGainsRef.current.vocals) stemGainsRef.current.vocals.gain.setValueAtTime(0, now);

          // Allow subtle boost/cut for other instruments
          currentStems.forEach((track) => {
            if (track.id === "vocals") return;
            const gainNode = stemGainsRef.current[track.id];
            if (!gainNode) return;
            const boostGain = track.isMuted ? 0 : Math.max(0, (track.volume - 1.0) * 0.8);
            gainNode.gain.setValueAtTime(boostGain, now);
          });
        } else if (!anyFilteringActive) {
          // Pure unadulterated original audio
          if (directGainRef.current) directGainRef.current.gain.setValueAtTime(1.0, now);
          if (karaokeGainRef.current) karaokeGainRef.current.gain.setValueAtTime(0, now);
          Object.keys(stemGainsRef.current).forEach((key) => {
            stemGainsRef.current[key]?.gain.setValueAtTime(0, now);
          });
        } else {
          // Vocal volume attenuated or instruments customized
          const vocalVol = vocalTrack?.volume ?? 1.0;
          if (directGainRef.current) directGainRef.current.gain.setValueAtTime(vocalVol, now);
          if (karaokeGainRef.current)
            karaokeGainRef.current.gain.setValueAtTime((1.0 - vocalVol) * 1.2, now);

          currentStems.forEach((track) => {
            const gainNode = stemGainsRef.current[track.id];
            if (!gainNode) return;
            const effectiveGain = track.isMuted
              ? 0
              : track.id === "vocals"
              ? 0
              : Math.max(0, (track.volume - 1.0) * 0.8);
            gainNode.gain.setValueAtTime(effectiveGain, now);
          });
        }
      }
    },
    [isNeuralMode, hasActiveSolo, hasActiveMute]
  );

  // Initialize Web Audio DSP routing on audio element
  const initWebAudioRouting = useCallback(() => {
    if (!audioRef.current || sourceNodeRef.current) return;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = audioCtxRef.current || new AudioCtx();
      audioCtxRef.current = ctx;

      if (ctx.state === "suspended") {
        ctx.resume().catch((err) => console.warn("AudioContext resume warning:", err));
      }

      const source = ctx.createMediaElementSource(audioRef.current);
      sourceNodeRef.current = source;

      // Master output gain
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(masterVolume, ctx.currentTime);
      masterGain.connect(ctx.destination);
      masterGainRef.current = masterGain;

      // Direct pristine passthrough gain (used when no tracks are muted or soloed)
      const directGain = ctx.createGain();
      directGain.gain.setValueAtTime(1.0, ctx.currentTime);
      source.connect(directGain);
      directGain.connect(masterGain);
      directGainRef.current = directGain;

      // ==========================================================
      // ADVANCED VOCAL REMOVER (Center-Channel Phase Inversion L - R)
      // Cancels center lead vocals via destructive phase interference
      // while keeping bass/kick mono (<150Hz) and wide stereo instruments!
      // ==========================================================
      const splitter = ctx.createChannelSplitter(2);
      source.connect(splitter);

      // 1. Mono Sub-Bass (< 150Hz) - Preserves kick drum and bass from phase cancellation
      const bassL = ctx.createBiquadFilter();
      bassL.type = "lowpass";
      bassL.frequency.setValueAtTime(150, ctx.currentTime);
      splitter.connect(bassL, 0);

      const bassR = ctx.createBiquadFilter();
      bassR.type = "lowpass";
      bassR.frequency.setValueAtTime(150, ctx.currentTime);
      splitter.connect(bassR, 1);

      // 2. Mid/High Frequencies (> 150Hz) for vocal subtraction
      const midHighL = ctx.createBiquadFilter();
      midHighL.type = "highpass";
      midHighL.frequency.setValueAtTime(150, ctx.currentTime);
      splitter.connect(midHighL, 0);

      const midHighR = ctx.createBiquadFilter();
      midHighR.type = "highpass";
      midHighR.frequency.setValueAtTime(150, ctx.currentTime);
      splitter.connect(midHighR, 1);

      // 3. Phase Inverter for Right Channel: gain = -1.0
      const inverterR = ctx.createGain();
      inverterR.gain.setValueAtTime(-1.0, ctx.currentTime);
      midHighR.connect(inverterR);

      // 4. Side Channel = L + (-R) = L - R (Center Lead Vocal cancels out!)
      const sideChannel = ctx.createGain();
      sideChannel.gain.setValueAtTime(1.0, ctx.currentTime);
      midHighL.connect(sideChannel);
      inverterR.connect(sideChannel);

      // 5. Dual Deep Vocal Formant Notch Filters
      // Upper formant / sibilance notch (-22dB at 2.4kHz, Q=1.2)
      const vocalNotch = ctx.createBiquadFilter();
      vocalNotch.type = "peaking";
      vocalNotch.frequency.setValueAtTime(2400, ctx.currentTime);
      vocalNotch.Q.setValueAtTime(1.2, ctx.currentTime);
      vocalNotch.gain.setValueAtTime(-22, ctx.currentTime);
      sideChannel.connect(vocalNotch);

      // Lower formant / vocal fundamental body notch (-18dB at 1000Hz, Q=1.0)
      const vocalNotchLow = ctx.createBiquadFilter();
      vocalNotchLow.type = "peaking";
      vocalNotchLow.frequency.setValueAtTime(1000, ctx.currentTime);
      vocalNotchLow.Q.setValueAtTime(1.0, ctx.currentTime);
      vocalNotchLow.gain.setValueAtTime(-18, ctx.currentTime);
      vocalNotch.connect(vocalNotchLow);

      // 6. Stereo Output Merger for Clean Backing Track (Vocal-Free Karaoke Bus)
      const karaokeMerger = ctx.createChannelMerger(2);

      const leftSum = ctx.createGain();
      bassL.connect(leftSum);
      vocalNotchLow.connect(leftSum);
      leftSum.connect(karaokeMerger, 0, 0);

      const sideInvertR = ctx.createGain();
      sideInvertR.gain.setValueAtTime(-1.0, ctx.currentTime);
      vocalNotchLow.connect(sideInvertR);

      const rightSum = ctx.createGain();
      bassR.connect(rightSum);
      sideInvertR.connect(rightSum);
      rightSum.connect(karaokeMerger, 0, 1);

      // 7. Karaoke Gain Node
      const karaokeGain = ctx.createGain();
      karaokeGain.gain.setValueAtTime(0, ctx.currentTime);
      karaokeMerger.connect(karaokeGain);
      karaokeGain.connect(masterGain);
      karaokeGainRef.current = karaokeGain;

      // ==========================================================
      // ISOLATED STEM CHANNELS (Center Vocal, Bass, Drums, Guitar, etc.)
      // ==========================================================

      // 1. Bass Channel (Lowpass filter at 220Hz)
      const bassFilter = ctx.createBiquadFilter();
      bassFilter.type = "lowpass";
      bassFilter.frequency.setValueAtTime(220, ctx.currentTime);
      bassFilter.Q.setValueAtTime(1.0, ctx.currentTime);
      const bassGain = ctx.createGain();
      const bassAnalyser = ctx.createAnalyser();
      bassAnalyser.fftSize = 256;
      source.connect(bassFilter);
      bassFilter.connect(bassAnalyser); // Direct metering of bass frequency energy
      bassFilter.connect(bassGain);
      bassGain.connect(masterGain);
      stemGainsRef.current.bass = bassGain;
      stemAnalysersRef.current.bass = bassAnalyser;

      // 2. Drums Channel (Kick thump <120Hz + Cymbal/Snare sizzle >4200Hz)
      const kickFilter = ctx.createBiquadFilter();
      kickFilter.type = "lowpass";
      kickFilter.frequency.setValueAtTime(120, ctx.currentTime);

      const cymbalFilter = ctx.createBiquadFilter();
      cymbalFilter.type = "highpass";
      cymbalFilter.frequency.setValueAtTime(4200, ctx.currentTime);

      const drumsGain = ctx.createGain();
      const drumsAnalyser = ctx.createAnalyser();
      drumsAnalyser.fftSize = 256;

      source.connect(kickFilter);
      source.connect(cymbalFilter);

      kickFilter.connect(drumsAnalyser);
      cymbalFilter.connect(drumsAnalyser);

      kickFilter.connect(drumsGain);
      cymbalFilter.connect(drumsGain);
      drumsGain.connect(masterGain);
      stemGainsRef.current.drums = drumsGain;
      stemAnalysersRef.current.drums = drumsAnalyser;

      // 3. Vocals Channel (Center Vocal Extractor: Center = (L + R) / 2)
      const centerL = ctx.createGain();
      centerL.gain.setValueAtTime(0.5, ctx.currentTime);
      midHighL.connect(centerL);

      const centerR = ctx.createGain();
      centerR.gain.setValueAtTime(0.5, ctx.currentTime);
      midHighR.connect(centerR);

      const centerBus = ctx.createGain();
      centerL.connect(centerBus);
      centerR.connect(centerBus);

      const vocalsFilter = ctx.createBiquadFilter();
      vocalsFilter.type = "bandpass";
      vocalsFilter.frequency.setValueAtTime(2200, ctx.currentTime);
      vocalsFilter.Q.setValueAtTime(0.9, ctx.currentTime);
      const vocalsGain = ctx.createGain();
      const vocalsAnalyser = ctx.createAnalyser();
      vocalsAnalyser.fftSize = 256;

      centerBus.connect(vocalsFilter);
      vocalsFilter.connect(vocalsAnalyser);
      vocalsFilter.connect(vocalsGain);
      vocalsGain.connect(masterGain);
      stemGainsRef.current.vocals = vocalsGain;
      stemAnalysersRef.current.vocals = vocalsAnalyser;

      // 4. Guitar Channel (Bandpass 950Hz guitar body & acoustic strumming)
      const guitarFilter = ctx.createBiquadFilter();
      guitarFilter.type = "bandpass";
      guitarFilter.frequency.setValueAtTime(950, ctx.currentTime);
      guitarFilter.Q.setValueAtTime(0.9, ctx.currentTime);
      const guitarGain = ctx.createGain();
      const guitarAnalyser = ctx.createAnalyser();
      guitarAnalyser.fftSize = 256;
      source.connect(guitarFilter);
      guitarFilter.connect(guitarAnalyser);
      guitarFilter.connect(guitarGain);
      guitarGain.connect(masterGain);
      stemGainsRef.current.guitar = guitarGain;
      stemAnalysersRef.current.guitar = guitarAnalyser;

      // 5. Piano Channel (Bandpass 1600Hz body & keyboard articulation)
      const pianoFilter = ctx.createBiquadFilter();
      pianoFilter.type = "bandpass";
      pianoFilter.frequency.setValueAtTime(1600, ctx.currentTime);
      pianoFilter.Q.setValueAtTime(0.8, ctx.currentTime);
      const pianoGain = ctx.createGain();
      const pianoAnalyser = ctx.createAnalyser();
      pianoAnalyser.fftSize = 256;
      source.connect(pianoFilter);
      pianoFilter.connect(pianoAnalyser);
      pianoFilter.connect(pianoGain);
      pianoGain.connect(masterGain);
      stemGainsRef.current.piano = pianoGain;
      stemAnalysersRef.current.piano = pianoAnalyser;

      // 6. Keys / Other Channel (Highpass 3600Hz sheen and atmosphere)
      const otherFilter = ctx.createBiquadFilter();
      otherFilter.type = "highpass";
      otherFilter.frequency.setValueAtTime(3600, ctx.currentTime);
      otherFilter.Q.setValueAtTime(0.7, ctx.currentTime);
      const otherGain = ctx.createGain();
      const otherAnalyser = ctx.createAnalyser();
      otherAnalyser.fftSize = 256;
      source.connect(otherFilter);
      otherFilter.connect(otherAnalyser);
      otherFilter.connect(otherGain);
      otherGain.connect(masterGain);
      stemGainsRef.current.other = otherGain;
      stemAnalysersRef.current.other = otherAnalyser;

      // Apply stem gains immediately so that any mute/solo/volume set prior to playback takes effect
      applyStemGains(stems, masterVolume);
    } catch (err) {
      console.warn("Web Audio Routing notice:", err);
    }
  }, [masterVolume, stems, applyStemGains]);

  // Dedicated Gain and Analyser nodes for true isolated Neural stem playback
  const setupNeuralAudioNodes = useCallback(
    (ctx: AudioContext) => {
      if (!masterGainRef.current) {
        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(masterVolume, ctx.currentTime);
        masterGain.connect(ctx.destination);
        masterGainRef.current = masterGain;
      }

      const stemKeys: Array<StemTrack["id"]> = [
        "guitar",
        "vocals",
        "drums",
        "bass",
        "piano",
        "other",
      ];
      stemKeys.forEach((key) => {
        if (!neuralGainNodesRef.current[key]) {
          const gainNode = ctx.createGain();
          const analyserNode = ctx.createAnalyser();
          analyserNode.fftSize = 256;

          gainNode.connect(analyserNode);
          analyserNode.connect(masterGainRef.current!);

          neuralGainNodesRef.current[key] = gainNode;
          stemAnalysersRef.current[key] = analyserNode;
        }
      });
    },
    [masterVolume]
  );

  // Update stem gains whenever stems or masterVolume changes
  useEffect(() => {
    applyStemGains(stems, masterVolume);
  }, [stems, masterVolume, applyStemGains]);

  // 60fps VU Meter animation loop reading real audio frequencies
  useEffect(() => {
    const loop = () => {
      if (isPlaying) {
        // Neural mode playback time progress tracker
        if (isNeuralMode && separatedStems && audioCtxRef.current) {
          const ctx = audioCtxRef.current;
          const elapsed = Math.max(0, ctx.currentTime - playbackStartTimeRef.current);
          const current = playbackOffsetRef.current + elapsed;
          if (current >= duration) {
            // Track reached end
            Object.values(neuralSourcesRef.current).forEach((src) => {
              try {
                src.stop();
                src.disconnect();
              } catch {}
            });
            neuralSourcesRef.current = {};
            setIsPlaying(false);
            setCurrentTime(0);
            playbackOffsetRef.current = 0;
          } else {
            setCurrentTime(current);
          }
        }

        setStems((prev) =>
          prev.map((track) => {
            const isSilenced = track.isMuted || (hasActiveSolo && !track.isSolo);
            const analyser = stemAnalysersRef.current[track.id];
            if (analyser && !isSilenced) {
              const data = new Uint8Array(analyser.frequencyBinCount);
              analyser.getByteFrequencyData(data);
              let sum = 0;
              for (let i = 0; i < data.length; i++) {
                sum += data[i];
              }
              const avg = sum / data.length;
              // Map 0-255 byte frequency to 0-1 scale
              const rawLevel = Math.min(1.0, (avg / 100) * track.volume * masterVolume);
              return { ...track, activityLevel: Math.max(0.04, rawLevel) };
            }
            return { ...track, activityLevel: 0 };
          })
        );
      } else {
        setStems((prev) => prev.map((t) => ({ ...t, activityLevel: 0 })));
      }

      animFrameRef.current = requestAnimationFrame(loop);
    };

    animFrameRef.current = requestAnimationFrame(loop);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [isPlaying, masterVolume, isNeuralMode, separatedStems, duration, hasActiveSolo]);

  // Toggle Play / Pause (handles both Neural multi-track and DSP preview)
  const togglePlay = async () => {
    if (!selectedFile) {
      fileInputRef.current?.click();
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === "suspended") {
      await ctx.resume();
    }

    if (isNeuralMode && separatedStems) {
      if (isPlaying) {
        // Pause neural playback
        const now = ctx.currentTime;
        const elapsed = Math.max(0, now - playbackStartTimeRef.current);
        const newOffset = Math.min(duration, playbackOffsetRef.current + elapsed);
        playbackOffsetRef.current = newOffset;
        setCurrentTime(newOffset);
        Object.values(neuralSourcesRef.current).forEach((src) => {
          try {
            src.stop();
            src.disconnect();
          } catch {}
        });
        neuralSourcesRef.current = {};
        setIsPlaying(false);
      } else {
        // Start synchronized neural multi-track playback
        setupNeuralAudioNodes(ctx);
        const now = ctx.currentTime;
        playbackStartTimeRef.current = now;
        let startOffset = playbackOffsetRef.current;
        if (startOffset >= duration) {
          startOffset = 0;
          playbackOffsetRef.current = 0;
          setCurrentTime(0);
        }

        const stemKeys: Array<StemTrack["id"]> = [
          "guitar",
          "vocals",
          "drums",
          "bass",
          "piano",
          "other",
        ];
        stemKeys.forEach((key) => {
          const buffer = stemBuffersRef.current[key];
          const gainNode = neuralGainNodesRef.current[key];
          if (!buffer || !gainNode) return;

          const src = ctx.createBufferSource();
          src.buffer = buffer;
          src.connect(gainNode);
          src.start(now, startOffset);
          neuralSourcesRef.current[key] = src;
        });

        setIsPlaying(true);
      }
      return;
    }

    // Instant DSP preview with native <audio>
    if (!audioRef.current || !audioUrl) return;
    if (!sourceNodeRef.current) {
      initWebAudioRouting();
    }
    if (audioCtxRef.current && audioCtxRef.current.state === "suspended") {
      try {
        await audioCtxRef.current.resume();
      } catch (err) {
        console.warn("AudioContext resume warning:", err);
      }
    }

    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      try {
        setAudioErrorState(null);
        await audioRef.current.play();
        setIsPlaying(true);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") return;
        console.warn("Audio play prevented:", err);
        const detail =
          err instanceof Error && err.message
            ? `Gagal memutar audio: ${err.message}`
            : "Gagal memulai pemutaran audio.";
        setAudioErrorState({ file: selectedFile, message: detail });
        setIsPlaying(false);
      }
    }
  };

  const handleAudioError = useCallback(
    (e: React.SyntheticEvent<HTMLAudioElement>) => {
      const mediaError = e.currentTarget.error;
      const detail = formatMediaErrorMessage(mediaError);
      console.error("StemSplitterStudio playback/decode error:", mediaError ?? e);
      setIsPlaying(false);
      setAudioErrorState({ file: selectedFile, message: detail });
    },
    [selectedFile]
  );

  // Seek on audio scrubber (both Neural & DSP)
  const seekToTime = (rawTime: number) => {
    if (duration <= 0) return;
    const newTime = Math.max(0, Math.min(duration, rawTime));

    if (isNeuralMode && separatedStems) {
      const ctx = audioCtxRef.current;
      if (!ctx) {
        playbackOffsetRef.current = newTime;
        setCurrentTime(newTime);
        return;
      }

      if (isPlaying) {
        // Stop current sources
        Object.values(neuralSourcesRef.current).forEach((src) => {
          try {
            src.stop();
            src.disconnect();
          } catch {}
        });
        neuralSourcesRef.current = {};

        // Start new synchronized sources at newTime
        setupNeuralAudioNodes(ctx);
        const now = ctx.currentTime;
        playbackStartTimeRef.current = now;
        playbackOffsetRef.current = newTime;
        setCurrentTime(newTime);

        const stemKeys: Array<StemTrack["id"]> = [
          "guitar",
          "vocals",
          "drums",
          "bass",
          "piano",
          "other",
        ];
        stemKeys.forEach((key) => {
          const buffer = stemBuffersRef.current[key];
          const gainNode = neuralGainNodesRef.current[key];
          if (!buffer || !gainNode) return;

          const src = ctx.createBufferSource();
          src.buffer = buffer;
          src.connect(gainNode);
          src.start(now, newTime);
          neuralSourcesRef.current[key] = src;
        });
      } else {
        playbackOffsetRef.current = newTime;
        setCurrentTime(newTime);
      }
      return;
    }

    if (audioRef.current) {
      audioRef.current.currentTime = newTime;
      setCurrentTime(newTime);
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekToTime(ratio * duration);
  };

  const handleToggleMute = (id: string) => {
    setStems((prev) =>
      prev.map((s) => (s.id === id ? { ...s, isMuted: !s.isMuted } : s))
    );
  };

  const handleToggleSolo = (id: string) => {
    setStems((prev) =>
      prev.map((s) => (s.id === id ? { ...s, isSolo: !s.isSolo } : s))
    );
  };

  const handleVolumeChange = (id: string, val: number) => {
    setStems((prev) =>
      prev.map((s) => (s.id === id ? { ...s, volume: val } : s))
    );
  };

  const handlePanChange = (id: string, val: number) => {
    setStems((prev) =>
      prev.map((s) => (s.id === id ? { ...s, pan: val } : s))
    );
  };

  // Quick preset: Solo Guitar
  const handleQuickSoloGuitar = () => {
    setStems((prev) =>
      prev.map((s) => ({
        ...s,
        isSolo: s.id === "guitar",
        isMuted: false,
      }))
    );
  };

  // Quick preset: Backing Track (No Guitar)
  const handleQuickBackingTrack = () => {
    setStems((prev) =>
      prev.map((s) => ({
        ...s,
        isSolo: false,
        isMuted: s.id === "guitar",
      }))
    );
  };

  // Quick preset: Karaoke (No Vocals)
  const handleQuickKaraoke = () => {
    setStems((prev) =>
      prev.map((s) => ({
        ...s,
        isSolo: false,
        isMuted: s.id === "vocals",
      }))
    );
  };

  // Reset all mutes and solos
  const handleResetMixer = () => {
    setStems((prev) =>
      prev.map((s) => ({
        ...s,
        isSolo: false,
        isMuted: false,
        volume: 1.0,
        pan: 0,
      }))
    );
  };

  // Handle file upload
  const handleFileUpload = (file: File) => {
    if (isPlaying) {
      if (isNeuralMode) {
        Object.values(neuralSourcesRef.current).forEach((src) => {
          try {
            src.stop();
            src.disconnect();
          } catch {}
        });
        neuralSourcesRef.current = {};
      } else if (audioRef.current) {
        audioRef.current.pause();
      }
      setIsPlaying(false);
    }

    setSelectedFile(file);
    setSeparatedStems(null);
    setIsNeuralMode(false);
    setNeuralError(null);
    setCurrentTime(0);
    playbackOffsetRef.current = 0;
    stemBuffersRef.current = {};

    setIsProcessing(true);
    setProcessProgress(0);

    let p = 0;
    const interval = setInterval(() => {
      p += 10;
      setProcessProgress(Math.min(100, p));
      if (p >= 100) {
        clearInterval(interval);
        setTimeout(() => {
          setIsProcessing(false);
        }, 300);
      }
    }, 120);
  };

  // Trigger true Neural Audio Source Separation via Meta AI HTDemucs 6s
  const handleTriggerNeuralSeparation = async () => {
    if (!selectedFile) {
      fileInputRef.current?.click();
      return;
    }

    if (isPlaying) {
      if (isNeuralMode) {
        Object.values(neuralSourcesRef.current).forEach((src) => {
          try {
            src.stop();
            src.disconnect();
          } catch {}
        });
        neuralSourcesRef.current = {};
      } else if (audioRef.current) {
        audioRef.current.pause();
      }
      setIsPlaying(false);
    }

    setIsNeuralSeparating(true);
    setNeuralProgressText("Mengunggah lagu ke mesin Meta AI HTDemucs 6s...");
    setNeuralError(null);

    try {
      setNeuralProgressText("Menjalankan pemisahan saraf 6-stem (Deep Learning Demixing)...");
      const result = await api.separateStems(selectedFile);
      setSeparatedStems(result);

      setNeuralProgressText("Mendekode trek WAV beresolusi tinggi ke Web Audio RAM...");
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      setupNeuralAudioNodes(ctx);

      const stemKeys: Array<StemTrack["id"]> = [
        "guitar",
        "vocals",
        "drums",
        "bass",
        "piano",
        "other",
      ];
      let loadedCount = 0;

      await Promise.all(
        stemKeys.map(async (key) => {
          const relUrl = result.stems[key];
          if (!relUrl) return;
          const fullUrl = api.getStemDownloadUrl(relUrl);
          const res = await fetch(fullUrl);
          if (!res.ok) {
            throw new Error(`Gagal mengunduh stem ${key}: status ${res.status}`);
          }
          const ab = await res.arrayBuffer();
          const decoded = await ctx.decodeAudioData(ab);
          stemBuffersRef.current[key] = decoded;
          loadedCount++;
          setNeuralProgressText(
            `Menyinkronkan trek instrumen (${loadedCount}/${stemKeys.length})...`
          );
        })
      );

      setIsNeuralMode(true);
      setDuration(result.duration);
      setCurrentTime(0);
      playbackOffsetRef.current = 0;
    } catch (err: unknown) {
      console.error("Neural stem separation error:", err);
      const msg = err instanceof Error ? err.message : String(err);
      setNeuralError(msg || "Gagal memproses pemisahan AI. Pastikan server backend aktif.");
    } finally {
      setIsNeuralSeparating(false);
      setNeuralProgressText("");
    }
  };

  // Download isolated track (uses direct AI neural WAV if available, otherwise renders offline DSP)
  const handleDownloadTrack = async (targetStem: string) => {
    if (!selectedFile) {
      alert("Silakan upload file audio terlebih dahulu!");
      return;
    }

    // Direct download of true Neural AI WAV stems
    if (separatedStems) {
      let relUrl = "";
      if (targetStem === "Backing_Track_Minus_Guitar" || targetStem === "backing_track") {
        relUrl = separatedStems.stems.backing_track;
      } else if (targetStem === "karaoke") {
        relUrl = separatedStems.stems.karaoke;
      } else if (separatedStems.stems[targetStem]) {
        relUrl = separatedStems.stems[targetStem];
      }

      if (relUrl) {
        const fullUrl = api.getStemDownloadUrl(relUrl);
        const trackTitle = selectedFile.name.replace(/\.[^/.]+$/, "");
        const filename = `${trackTitle}_[${targetStem}].wav`;
        const a = document.createElement("a");
        a.href = fullUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        return;
      }
    }

    // Offline DSP rendering fallback if neural separation hasn't been run yet
    setIsExportingWav(targetStem);
    try {
      const arrayBuffer = await selectedFile.arrayBuffer();
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const tempCtx = new AudioCtx();
      const decodedBuffer = await tempCtx.decodeAudioData(arrayBuffer);

      // Create OfflineAudioContext to render the filtered track in high resolution
      const offlineCtx = new OfflineAudioContext(
        2,
        decodedBuffer.length,
        decodedBuffer.sampleRate
      );

      const bufferSource = offlineCtx.createBufferSource();
      bufferSource.buffer = decodedBuffer;

      if (targetStem === "karaoke" || targetStem === "Karaoke") {
        // True Center-Channel Phase Cancellation Vocal Remover (L - R)
        const splitter = offlineCtx.createChannelSplitter(2);
        bufferSource.connect(splitter);

        const bassL = offlineCtx.createBiquadFilter();
        bassL.type = "lowpass";
        bassL.frequency.setValueAtTime(150, 0);
        splitter.connect(bassL, 0);

        const bassR = offlineCtx.createBiquadFilter();
        bassR.type = "lowpass";
        bassR.frequency.setValueAtTime(150, 0);
        splitter.connect(bassR, 1);

        const midHighL = offlineCtx.createBiquadFilter();
        midHighL.type = "highpass";
        midHighL.frequency.setValueAtTime(150, 0);
        splitter.connect(midHighL, 0);

        const midHighR = offlineCtx.createBiquadFilter();
        midHighR.type = "highpass";
        midHighR.frequency.setValueAtTime(150, 0);
        splitter.connect(midHighR, 1);

        const invR = offlineCtx.createGain();
        invR.gain.setValueAtTime(-1.0, 0);
        midHighR.connect(invR);

        const side = offlineCtx.createGain();
        side.gain.setValueAtTime(1.0, 0);
        midHighL.connect(side);
        invR.connect(side);

        const notch = offlineCtx.createBiquadFilter();
        notch.type = "peaking";
        notch.frequency.setValueAtTime(2400, 0);
        notch.Q.setValueAtTime(1.2, 0);
        notch.gain.setValueAtTime(-22, 0);
        side.connect(notch);

        const notchLow = offlineCtx.createBiquadFilter();
        notchLow.type = "peaking";
        notchLow.frequency.setValueAtTime(1000, 0);
        notchLow.Q.setValueAtTime(1.0, 0);
        notchLow.gain.setValueAtTime(-18, 0);
        notch.connect(notchLow);

        const outLeft = offlineCtx.createGain();
        bassL.connect(outLeft);
        notchLow.connect(outLeft);
        outLeft.connect(offlineCtx.destination, 0, 0);

        const sideInv = offlineCtx.createGain();
        sideInv.gain.setValueAtTime(-1.0, 0);
        notchLow.connect(sideInv);

        const outRight = offlineCtx.createGain();
        bassR.connect(outRight);
        sideInv.connect(outRight);
        outRight.connect(offlineCtx.destination, 0, 1);
      } else if (targetStem === "guitar") {
        const filter = offlineCtx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(950, 0);
        filter.Q.setValueAtTime(0.9, 0);
        bufferSource.connect(filter);
        filter.connect(offlineCtx.destination);
      } else if (targetStem === "vocals") {
        const splitter = offlineCtx.createChannelSplitter(2);
        bufferSource.connect(splitter);

        const midL = offlineCtx.createGain();
        midL.gain.setValueAtTime(0.5, 0);
        splitter.connect(midL, 0);

        const midR = offlineCtx.createGain();
        midR.gain.setValueAtTime(0.5, 0);
        splitter.connect(midR, 1);

        const center = offlineCtx.createGain();
        midL.connect(center);
        midR.connect(center);

        const filter = offlineCtx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(2200, 0);
        filter.Q.setValueAtTime(0.9, 0);
        center.connect(filter);
        filter.connect(offlineCtx.destination);
      } else if (targetStem === "bass") {
        const filter = offlineCtx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(220, 0);
        bufferSource.connect(filter);
        filter.connect(offlineCtx.destination);
      } else if (targetStem === "drums") {
        const kick = offlineCtx.createBiquadFilter();
        kick.type = "lowpass";
        kick.frequency.setValueAtTime(120, 0);
        const cymbal = offlineCtx.createBiquadFilter();
        cymbal.type = "highpass";
        cymbal.frequency.setValueAtTime(4200, 0);
        bufferSource.connect(kick);
        bufferSource.connect(cymbal);
        kick.connect(offlineCtx.destination);
        cymbal.connect(offlineCtx.destination);
      } else if (targetStem === "piano") {
        const filter = offlineCtx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(1600, 0);
        filter.Q.setValueAtTime(0.8, 0);
        bufferSource.connect(filter);
        filter.connect(offlineCtx.destination);
      } else if (targetStem === "Backing_Track_Minus_Guitar") {
        const filter = offlineCtx.createBiquadFilter();
        filter.type = "notch";
        filter.frequency.setValueAtTime(950, 0);
        filter.Q.setValueAtTime(1.2, 0);
        bufferSource.connect(filter);
        filter.connect(offlineCtx.destination);
      } else {
        const filter = offlineCtx.createBiquadFilter();
        filter.type = "highpass";
        filter.frequency.setValueAtTime(3600, 0);
        bufferSource.connect(filter);
        filter.connect(offlineCtx.destination);
      }

      bufferSource.start(0);

      const renderedBuffer = await offlineCtx.startRendering();
      const wavBlob = audioBufferToWavBlob(renderedBuffer);

      const trackTitle = selectedFile.name.replace(/\.[^/.]+$/, "");
      const filename = `${trackTitle}_[${targetStem}].wav`;

      const downloadUrl = URL.createObjectURL(wavBlob);
      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(downloadUrl);
    } catch (err) {
      console.error("Stem WAV export error:", err);
      alert("Failed to export stem: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsExportingWav(null);
    }
  };

  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs < 0) return "00:00.0";
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    const ms = Math.floor((secs % 1) * 10);
    return `${m.toString().padStart(2, "0")}:${s
      .toString()
      .padStart(2, "0")}.${ms}`;
  };

  return (
    <div className="w-full space-y-4">
      {/* Hidden native audio element playing the real uploaded file */}
      <audio
        ref={audioRef}
        src={audioUrl ?? undefined}
        preload="auto"
        onLoadStart={() => setAudioErrorState(null)}
        onError={handleAudioError}
        onTimeUpdate={() => {
          if (audioRef.current) {
            setCurrentTime(audioRef.current.currentTime);
          }
        }}
        onDurationChange={() => {
          if (audioRef.current && !isNaN(audioRef.current.duration)) {
            setDuration(audioRef.current.duration);
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
      />

      {/* 1. Studio Header & Engine Controls */}
      <div className="studio-card rounded-xl p-4 sm:p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-elevated border border-border-subtle text-emerald-600 dark:text-emerald-400">
                <Sliders className="h-4 w-4" aria-hidden="true" />
              </div>
              <h1 className="text-base sm:text-lg font-semibold tracking-tight text-ink-primary">
                Stem Splitter &amp; 6-Track Mixer
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/12 border border-emerald-600/25 px-2 py-0.5 text-[11px] font-mono font-medium text-emerald-700 dark:text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Web Audio DSP · HTDemucs 6s
              </span>
            </div>
            <p className="text-xs text-ink-secondary max-w-2xl">
              Isolate guitar, vocals, drums, bass, piano, and synth stems. Solo guitar to study phrasing, mute vocals for karaoke, or export custom backing tracks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-lg border border-border-subtle bg-inset px-2.5 h-9 text-xs font-mono max-w-full min-w-0">
              <span className="text-ink-muted mr-1.5 flex-shrink-0">Model</span>
              <select
                value={selectedModel}
                onChange={(e) =>
                  setSelectedModel(e.target.value as SeparationModel)
                }
                className="bg-transparent text-ink-primary text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 rounded cursor-pointer min-w-0 truncate"
                aria-label="Separation AI Model"
              >
                <option value="htdemucs_6s">HTDemucs 6s (Meta AI)</option>
                <option value="mel_band_roformer">Mel-Band Roformer</option>
                <option value="ensemble_hybrid">Ensemble Hybrid</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setShowTechSpecs((prev) => !prev)}
              className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg border border-border-subtle bg-elevated px-3 py-1.5 text-xs font-medium text-ink-primary hover:bg-inset active:scale-[0.98] cursor-pointer"
            >
              <Info className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
              <span>Specs</span>
              <ChevronDown
                className={`h-3 w-3 text-ink-muted transition-transform ${
                  showTechSpecs ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {showTechSpecs && (
          <div className="mt-4 pt-4 border-t border-border-subtle grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-ink-secondary">
            <div className="rounded-lg bg-inset border border-border-subtle p-3 space-y-1">
              <div className="font-mono font-semibold text-ink-primary">
                HTDemucs 6-Stem (Meta AI)
              </div>
              <p className="text-[11px] leading-relaxed">
                Hybrid Transformer architecture separating dedicated Guitar and Piano stems alongside Vocals, Drums, Bass, and Other.
              </p>
            </div>

            <div className="rounded-lg bg-inset border border-border-subtle p-3 space-y-1">
              <div className="font-mono font-semibold text-ink-primary">
                Mel-Band Roformer
              </div>
              <p className="text-[11px] leading-relaxed">
                High-SDR spectral separation model optimized for clean vocal and percussion isolation with minimal phase artifacts.
              </p>
            </div>

            <div className="rounded-lg bg-inset border border-border-subtle p-3 space-y-1">
              <div className="font-mono font-semibold text-ink-primary">
                Real-Time Web Audio Bus
              </div>
              <p className="text-[11px] leading-relaxed">
                Instant multi-band preview routing with 60fps VU metering, per-track mute/solo, pan controls, and 16-bit PCM WAV export.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 2. File Ingestion & Quick Presets */}
      <div className="studio-card rounded-xl p-4">
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.flac,.m4a"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files[0]) {
              handleFileUpload(e.target.files[0]);
            }
          }}
        />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-elevated border border-border-subtle text-emerald-600 dark:text-emerald-400 flex-shrink-0">
              <FileAudio className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono font-semibold text-ink-primary truncate max-w-[220px] sm:max-w-xs">
                  {selectedFile ? selectedFile.name : "No audio file loaded"}
                </span>
                {selectedFile && (
                  <span className="rounded-md bg-emerald-500/12 border border-emerald-600/25 px-1.5 py-0.5 text-[10px] font-mono text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> Ready
                  </span>
                )}
              </div>
              <p className="text-[11px] text-ink-muted font-mono">
                {selectedFile
                  ? `${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB · Press Play below or run Neural 6-Stem Separation`
                  : "Upload an MP3, WAV, or FLAC track to begin splitting stems"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg bg-ink-primary hover:opacity-90 text-canvas font-semibold px-3 py-1.5 text-xs transition-opacity active:scale-[0.98] cursor-pointer"
            >
              <FileAudio className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{selectedFile ? "Replace Track" : "Upload Audio"}</span>
            </button>

            {transcribeFile && selectedFile !== transcribeFile && (
              <button
                type="button"
                data-testid="load-from-transcribe-btn"
                onClick={() => handleFileUpload(transcribeFile)}
                title={`Muat audio dari AI Transcribe (${transcribeFile.name})`}
                className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/18 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 transition-colors active:scale-[0.98] cursor-pointer max-w-full"
              >
                <Music2 className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
                <span className="truncate max-w-[240px]">
                  Muat audio dari AI Transcribe ({transcribeFile.name})
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleQuickSoloGuitar}
              className="inline-flex items-center min-h-[36px] rounded-lg border border-border-subtle bg-elevated hover:bg-inset px-2.5 py-1.5 text-xs font-medium text-ink-primary active:scale-[0.98] cursor-pointer"
            >
              Solo Guitar
            </button>

            <button
              type="button"
              onClick={handleQuickBackingTrack}
              className="inline-flex items-center min-h-[36px] rounded-lg border border-border-subtle bg-elevated hover:bg-inset px-2.5 py-1.5 text-xs font-medium text-ink-primary active:scale-[0.98] cursor-pointer"
            >
              No Guitar
            </button>

            <button
              type="button"
              onClick={handleQuickKaraoke}
              className="inline-flex items-center min-h-[36px] rounded-lg border border-border-subtle bg-elevated hover:bg-inset px-2.5 py-1.5 text-xs font-medium text-ink-primary active:scale-[0.98] cursor-pointer"
            >
              No Vocals
            </button>

            <button
              type="button"
              onClick={handleResetMixer}
              title="Reset mixer"
              aria-label="Reset mixer"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-inset text-ink-secondary hover:text-ink-primary hover:bg-elevated active:scale-95 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {isProcessing && (
          <div className="mt-4 pt-3.5 border-t border-border-subtle space-y-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-ink-secondary flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-ping" />
                Initializing 6-track bus &amp; DSP Vocal Remover…
              </span>
              <span className="text-ink-primary font-semibold tabular-nums">
                {processProgress}%
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-elevated overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-[width] duration-150"
                style={{ width: `${processProgress}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* 2.5 Neural Separation Command Bar */}
      {selectedFile && (
        <div className="studio-card rounded-xl p-4 sm:p-5">
          {!isNeuralMode && !isNeuralSeparating && (
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Zap className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span className="text-sm font-semibold text-ink-primary">
                    Neural 6-Stem Separation (HTDemucs 6s)
                  </span>
                  <span className="rounded-md bg-emerald-500/12 border border-emerald-600/25 px-2 py-0.5 text-[10px] font-mono text-emerald-700 dark:text-emerald-400">
                    Zero Bleed WAV
                  </span>
                </div>
                <p className="text-xs text-ink-secondary max-w-2xl leading-relaxed">
                  Currently using instant real-time DSP preview. Run neural separation to decode 6 discrete studio WAV stems with zero bleed when muted.
                </p>
              </div>

              <button
                type="button"
                onClick={handleTriggerNeuralSeparation}
                disabled={isNeuralSeparating}
                className="inline-flex items-center justify-center gap-2 min-h-[38px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs px-4 py-2 transition-colors active:scale-[0.98] cursor-pointer flex-shrink-0"
              >
                <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Run Neural Separation</span>
              </button>
            </div>
          )}

          {isNeuralSeparating && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-500" aria-hidden="true" />
                  <div>
                    <div className="text-xs font-semibold text-ink-primary">
                      Running HTDemucs 6s Neural Separation…
                    </div>
                    <div className="text-[11px] text-ink-muted font-mono">
                      {neuralProgressText || "Demixing audio stems…"}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-mono text-ink-muted hidden sm:inline">
                  44.1 kHz · 16-bit PCM
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-elevated overflow-hidden">
                <div className="h-full w-2/5 rounded-full bg-emerald-500 animate-pulse" />
              </div>
            </div>
          )}

          {isNeuralMode && separatedStems && (
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    HTDemucs 6s Stems Active
                  </span>
                  <span className="text-[11px] font-mono text-ink-muted">
                    6 tracks loaded ({separatedStems.duration}s)
                  </span>
                </div>
                <p className="text-xs text-ink-secondary">
                  Playback is now driven by isolated neural WAV buffers.
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleDownloadTrack("karaoke")}
                  className="inline-flex items-center gap-1.5 min-h-[34px] rounded-lg border border-border-subtle bg-elevated hover:bg-inset text-ink-primary px-3 py-1.5 text-xs font-medium cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Karaoke WAV</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadTrack("backing_track")}
                  className="inline-flex items-center gap-1.5 min-h-[34px] rounded-lg border border-border-subtle bg-elevated hover:bg-inset text-ink-primary px-3 py-1.5 text-xs font-medium cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Backing WAV</span>
                </button>
              </div>
            </div>
          )}

          {neuralError && (
            <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                <span>{neuralError}</span>
              </div>
              <button
                type="button"
                onClick={handleTriggerNeuralSeparation}
                className="rounded-md bg-rose-500/20 border border-rose-500/35 px-2.5 py-1 text-xs font-medium cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}
        </div>
      )}

      {/* 3. Master Transport & Scrubber */}
      <div className="studio-card rounded-xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={togglePlay}
              disabled={!selectedFile}
              className={`flex h-10 w-10 items-center justify-center rounded-lg font-bold transition-colors active:scale-95 cursor-pointer flex-shrink-0 ${
                !selectedFile
                  ? "bg-elevated text-ink-muted opacity-50 cursor-not-allowed"
                  : isPlaying
                  ? "bg-emerald-600 text-white hover:bg-emerald-500"
                  : "bg-ink-primary text-canvas hover:opacity-90"
              }`}
              aria-label={isPlaying ? "Pause stems" : "Play stems"}
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>

            <div className="min-w-0">
              <div className="text-sm font-mono font-semibold tabular-nums text-ink-primary">
                {formatTime(currentTime)}{" "}
                <span className="text-ink-muted font-normal">
                  / {formatTime(duration)}
                </span>
              </div>
              <div className="text-xs text-ink-secondary truncate">
                {isPlaying
                  ? isNeuralMode
                    ? "Playing 6 isolated neural stems"
                    : "Playing 6-band real-time DSP bus"
                  : selectedFile
                  ? "Ready for playback"
                  : "Upload an audio file to enable transport"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 bg-inset border border-border-subtle px-3 h-9 rounded-lg">
              <Volume2 className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={masterVolume}
                onChange={(e) => setMasterVolume(parseFloat(e.target.value))}
                className="w-20 accent-emerald-500 cursor-pointer"
                aria-label="Master Volume"
              />
              <span className="text-xs font-mono tabular-nums text-ink-primary w-8 text-right">
                {Math.round(masterVolume * 100)}%
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleDownloadTrack("Backing_Track_Minus_Guitar")}
              disabled={!selectedFile || !!isExportingWav}
              className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg bg-elevated hover:bg-inset border border-border-subtle px-3 py-1.5 text-xs font-medium text-ink-primary active:scale-[0.98] cursor-pointer disabled:opacity-40"
            >
              {isExportingWav === "Backing_Track_Minus_Guitar" ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Exporting…</span>
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Export Backing WAV</span>
                </>
              )}
            </button>
          </div>
        </div>

        {audioError && (
          <div
            role="alert"
            data-testid="splitter-audio-error"
            className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2"
          >
            <AlertCircle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
            <span>{audioError}</span>
          </div>
        )}

        {/* Scrubber */}
        <div
          role="slider"
          tabIndex={0}
          aria-label="Seek audio position"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          onClick={handleSeek}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              e.preventDefault();
              const delta = e.key === "ArrowRight" ? 5 : -5;
              seekToTime(currentTime + delta);
            }
          }}
          className="group relative h-4 w-full cursor-pointer flex items-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
        >
          <div className="h-1.5 w-full rounded-full bg-elevated">
            <div
              className="relative h-full rounded-full bg-emerald-500"
              style={{
                width: `${duration > 0 ? (currentTime / duration) * 100 : 0}%`,
              }}
            >
              <div className="absolute right-0 top-1/2 h-3.5 w-3.5 -translate-y-1/2 translate-x-1/2 rounded-full border-2 border-surface bg-emerald-500 shadow-xs" />
            </div>
          </div>
        </div>
      </div>

      {/* 4. Multi-Track Mixer Strips */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <span className="text-xs font-semibold text-ink-primary">
            Mixer Channels ({stems.length})
          </span>
          <span className="text-[11px] font-mono text-ink-muted">
            M = Mute · S = Solo · Drag faders for gain &amp; pan
          </span>
        </div>

        {stems.map((track) => (
          <div
            key={track.id}
            className={`studio-card rounded-xl p-3.5 transition-opacity ${
              track.isSolo
                ? "ring-1 ring-amber-500/50"
                : track.isMuted
                ? "opacity-55"
                : ""
            }`}
          >
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              {/* Track Identity */}
              <div className="md:col-span-3 flex items-center gap-2.5 min-w-0">
                <span
                  className="h-8 w-1.5 rounded-full flex-shrink-0"
                  style={{ backgroundColor: track.accentHex }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-semibold text-ink-primary truncate">
                      {track.name}
                    </span>
                    {track.id === "vocals" && track.isMuted && (
                      <span className="rounded bg-emerald-500/12 border border-emerald-600/25 dark:border-emerald-500/30 px-1.5 py-0.5 text-[9px] font-mono text-emerald-700 dark:text-emerald-400 font-medium">
                        {isNeuralMode ? "0.00% Vocal Bleed" : "Phase Cancel (L - R)"}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-ink-muted flex items-center gap-1">
                    <span>{track.id}</span>
                    <span>·</span>
                    <span style={{ color: track.accentHex }}>
                      {isNeuralMode
                        ? "HTDemucs WAV"
                        : track.id === "vocals"
                        ? "Center Vocal Extractor"
                        : track.id === "guitar"
                        ? "Guitar Band DSP"
                        : "Channel Stem"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Mute / Solo & VU Meter */}
              <div className="md:col-span-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleMute(track.id)}
                  aria-label={`Mute ${track.name}`}
                  aria-pressed={track.isMuted}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg text-xs font-mono font-bold transition-colors active:scale-95 cursor-pointer border ${
                    track.isMuted
                      ? "bg-rose-600 text-white border-rose-600"
                      : "bg-inset text-ink-secondary hover:text-ink-primary border-border-subtle"
                  }`}
                >
                  M
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleSolo(track.id)}
                  aria-label={`Solo ${track.name}`}
                  aria-pressed={track.isSolo}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg text-xs font-mono font-bold transition-colors active:scale-95 cursor-pointer border ${
                    track.isSolo
                      ? "bg-amber-500 text-zinc-950 border-amber-500"
                      : "bg-inset text-ink-secondary hover:text-ink-primary border-border-subtle"
                  }`}
                >
                  S
                </button>

                <div className="flex-1 flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-ink-muted">
                    <span>VU</span>
                    <span>
                      {track.isMuted
                        ? "MUTED"
                        : !isPlaying
                        ? "-inf"
                        : `${Math.round(track.activityLevel * 100)}%`}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded bg-inset overflow-hidden border border-border-subtle p-px">
                    <div
                      className="h-full rounded-xs transition-[width] duration-75"
                      style={{
                        width: `${track.activityLevel * 100}%`,
                        backgroundColor:
                          track.activityLevel > 0.8
                            ? "#ef4444"
                            : track.activityLevel > 0.55
                            ? "#f59e0b"
                            : track.accentHex,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Volume & Pan Faders */}
              <div className="md:col-span-4 flex items-center gap-3 min-w-0">
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-ink-muted">
                    <span>Gain</span>
                    <span className="text-ink-primary">
                      {Math.round(track.volume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={track.volume}
                    disabled={track.isMuted}
                    onChange={(e) =>
                      handleVolumeChange(track.id, parseFloat(e.target.value))
                    }
                    className="w-full h-1.5 accent-emerald-500 rounded-lg cursor-pointer disabled:opacity-30"
                    aria-label={`${track.name} Volume`}
                  />
                </div>

                <div className="w-20 space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-ink-muted">
                    <span>Pan</span>
                    <span className="text-ink-primary">
                      {track.pan === 0
                        ? "C"
                        : track.pan < 0
                        ? `L${Math.round(Math.abs(track.pan) * 50)}`
                        : `R${Math.round(track.pan * 50)}`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-1"
                    max="1"
                    step="0.05"
                    value={track.pan}
                    disabled={track.isMuted}
                    onChange={(e) =>
                      handlePanChange(track.id, parseFloat(e.target.value))
                    }
                    className="w-full h-1.5 accent-zinc-500 rounded-lg cursor-pointer disabled:opacity-30"
                    aria-label={`${track.name} Pan`}
                  />
                </div>
              </div>

              {/* Export Stem Button */}
              <div className="md:col-span-2 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => handleDownloadTrack(track.id)}
                  disabled={!selectedFile || isExportingWav === track.id}
                  className="inline-flex items-center gap-1.5 min-h-[34px] rounded-lg border border-border-subtle bg-elevated hover:bg-inset px-2.5 py-1 text-xs font-mono text-ink-primary active:scale-[0.98] cursor-pointer disabled:opacity-40"
                  title={`Export isolated ${track.name} as WAV`}
                >
                  {isExportingWav === track.id ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  )}
                  <span>WAV</span>
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* 5. Integration Hub */}
      <div className="studio-card rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-ink-primary">
            Stem Export &amp; Tablature Handoff
          </div>
          <div className="text-xs text-ink-secondary mt-0.5">
            Download the backing track WAV or route the guitar stem to the Tab Reader.
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleDownloadTrack("Backing_Track_Minus_Guitar")}
            disabled={!selectedFile || !!isExportingWav}
            className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg bg-ink-primary hover:opacity-90 px-3.5 py-1.5 text-xs font-semibold text-canvas active:scale-[0.98] cursor-pointer disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Backing Track WAV</span>
          </button>

          {onSendToTabReader && (
            <button
              type="button"
              onClick={() =>
                onSendToTabReader(selectedFile?.name || "Isolated Guitar Track")
              }
              className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg border border-border-strong bg-elevated hover:bg-inset px-3.5 py-1.5 text-xs font-medium text-ink-primary active:scale-[0.98] cursor-pointer"
            >
              <Music2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Open in Tab Reader</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
