"use client";

import React, {
  createContext,
  useContext,
  useState,
  useMemo,
  useCallback,
  useEffect,
  useRef,
  ReactNode,
} from "react";
import {
  AnalysisMode,
  AnalysisResponse,
  ArrangementRequest,
  ArrangementVariation,
  BackendHealthStatus,
  ChordData,
  ExportFormat,
  TablatureData,
  TablatureUpdateRequest,
  UploadProgressState,
} from "../types";
import { MOCK_ANALYSIS_RESPONSE, PRESET_TRACKS } from "../lib/mock-data";
import { applyTablatureUpdate } from "../lib/tab-utils";
import { api } from "../lib/api";
import { useTheme, type ThemeMode } from "../lib/theme";

export interface TabScoreSession {
  hasLoadedScore: boolean;
  sourceType: "preset" | "gpx_sample" | "file_upload" | "ascii_paste" | null;
  presetId: string;
  title: string;
  genre: string;
  asciiText: string;
  binaryBuffer: ArrayBuffer | null;
  tablature: TablatureData | null;
}

interface StudioContextType {
  // Tab Score Studio Global Session
  tabScoreSession: TabScoreSession;
  setTabScoreSession: React.Dispatch<React.SetStateAction<TabScoreSession>>;

  // Analysis Data & Active Selection
  analysisData: AnalysisResponse;
  setAnalysisData: React.Dispatch<React.SetStateAction<AnalysisResponse>>;
  uploadedFile: File | null;
  setUploadedFile: React.Dispatch<React.SetStateAction<File | null>>;
  activeChord: ChordData | null;
  setActiveChord: React.Dispatch<React.SetStateAction<ChordData | null>>;
  selectedVoicingChord: string;
  setSelectedVoicingChord: React.Dispatch<React.SetStateAction<string>>;
  statusNotice: string | null;
  setStatusNotice: React.Dispatch<React.SetStateAction<string | null>>;

  // Arrangements & Tablature
  activeArrangementId: string | null;
  setActiveArrangementId: React.Dispatch<React.SetStateAction<string | null>>;
  activeArrangement: ArrangementVariation | null;
  activeTablature: TablatureData;
  activeTabTitle: string;
  averageConfidence: number;

  // Playback & Timing Synchronization
  currentTime: number;
  setCurrentTime: React.Dispatch<React.SetStateAction<number>>;
  isPlaying: boolean;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  seekRequest: { time: number; seq: number } | null;
  setSeekRequest: React.Dispatch<
    React.SetStateAction<{ time: number; seq: number } | null>
  >;
  pauseRequest: { seq: number } | null;

  // Upload & Inference Progress
  uploadState: UploadProgressState;
  setUploadState: React.Dispatch<React.SetStateAction<UploadProgressState>>;
  showUploadZone: boolean;
  setShowUploadZone: React.Dispatch<React.SetStateAction<boolean>>;
  analysisMode: AnalysisMode;

  // Engine Configuration & Theme
  mockMode: boolean;
  setMockMode: React.Dispatch<React.SetStateAction<boolean>>;
  backendStatus: BackendHealthStatus;
  backendHealthError: string | null;
  checkBackendHealth: () => Promise<void>;
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;

  // Actions
  handleFileSelected: (file: File, mode?: AnalysisMode) => Promise<void>;
  handleRetryAnalysis: () => Promise<void>;
  handleExtractFullTab: () => Promise<void>;
  handleOpenDemoMode: () => Promise<void>;
  handleSimulatePipeline: () => Promise<void>;
  handleUpdateTablature: (payload: TablatureUpdateRequest) => Promise<void>;
  handleGenerateArrangement: (request: ArrangementRequest) => Promise<void>;
  handleExportFormat: (format: ExportFormat, capoOverride?: number) => Promise<void>;
  handleReset: () => void;
  handleLoadPreset: (presetKey: string) => void;
  handleActiveChordChange: (chord: ChordData | null) => void;
  handlePlaybackTimeChange: (time: number, playing: boolean) => void;
  handleSeekFromTab: (time: number) => void;
  handlePauseMainPlayer: () => void;
}

const StudioContext = createContext<StudioContextType | undefined>(undefined);

export function StudioProvider({ children }: { children: ReactNode }) {
  // Tab Score Studio Session State (Survives navigation between pages)
  const [tabScoreSession, setTabScoreSession] = useState<TabScoreSession>({
    hasLoadedScore: false,
    sourceType: null,
    presetId: "",
    title: "",
    genre: "",
    asciiText: "",
    binaryBuffer: null,
    tablature: null,
  });

  // Core Application State
  const [mockMode, setMockMode] = useState<boolean>(
    process.env.NEXT_PUBLIC_USE_MOCK === "true"
  );
  const [backendStatus, setBackendStatus] = useState<BackendHealthStatus>(
    process.env.NEXT_PUBLIC_USE_MOCK === "true" ? "mock" : "connecting"
  );
  const [backendHealthError, setBackendHealthError] = useState<string | null>(null);
  const { theme, setTheme, toggleTheme } = useTheme();

  const checkBackendHealth = useCallback(async () => {
    if (mockMode) {
      setBackendStatus("mock");
      setBackendHealthError(null);
      return;
    }
    setBackendStatus("connecting");
    const result = await api.checkHealth();
    setBackendStatus(result.status);
    setBackendHealthError(result.ok ? null : result.error || "Backend unreachable");
  }, [mockMode]);

  useEffect(() => {
    if (mockMode) {
      return;
    }
    let cancelled = false;
    const runCheck = async () => {
      const result = await api.checkHealth();
      if (cancelled) return;
      setBackendStatus(result.status);
      setBackendHealthError(result.ok ? null : result.error || "Backend unreachable");
    };
    void runCheck();
    const intervalId = setInterval(() => {
      void runCheck();
    }, 30000);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [mockMode]);
  const [analysisData, setAnalysisData] =
    useState<AnalysisResponse>(MOCK_ANALYSIS_RESPONSE);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [activeChord, setActiveChord] = useState<ChordData | null>(
    MOCK_ANALYSIS_RESPONSE.chords[0] || null
  );
  const [selectedVoicingChord, setSelectedVoicingChord] = useState<string>("G");
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Active arrangement variation ID (null = Original Transcription Tab)
  const [activeArrangementId, setActiveArrangementId] = useState<string | null>(
    null
  );

  // Synchronized Playback Time & Seek State
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [seekRequest, setSeekRequest] = useState<{
    time: number;
    seq: number;
  } | null>(null);
  const [pauseRequest, setPauseRequest] = useState<{ seq: number } | null>(
    null
  );

  // Upload & Inference Progress State
  const [uploadState, setUploadState] = useState<UploadProgressState>({
    isUploading: false,
    progress: 0,
    stage: "idle",
  });
  // Show the upload zone directly when no file has been uploaded yet
  const [showUploadZone, setShowUploadZone] = useState<boolean>(true);
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>("fast_chords");
  const [lastAttemptedFile, setLastAttemptedFile] = useState<File | null>(null);
  const [unsavedTabKeys, setUnsavedTabKeys] = useState<Record<string, boolean>>({});
  const activeRequestIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const analysisDataRef = useRef<AnalysisResponse>(analysisData);
  const tabSyncRevisionRef = useRef<Record<string, number>>({});
  const unsavedTabKeysRef = useRef<Record<string, boolean>>({});
  const activeSessionEpochRef = useRef<number>(0);
  useEffect(() => {
    analysisDataRef.current = analysisData;
  }, [analysisData]);

  const cancelActiveRequest = useCallback(() => {
    activeRequestIdRef.current += 1;
    activeSessionEpochRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  const beginRequest = useCallback(() => {
    cancelActiveRequest();
    const requestId = activeRequestIdRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    return { requestId, signal: controller.signal };
  }, [cancelActiveRequest]);

  // Resolve currently active arrangement variation and tablature data
  const activeArrangement = useMemo(() => {
    if (!activeArrangementId) return null;
    return (
      (analysisData.arrangements || []).find(
        (a) => a.arrangement_id === activeArrangementId
      ) || null
    );
  }, [analysisData.arrangements, activeArrangementId]);

  const activeTablature = useMemo(() => {
    return activeArrangement
      ? activeArrangement.tablature
      : analysisData.tablature;
  }, [activeArrangement, analysisData.tablature]);

  const activeTabTitle = useMemo(() => {
    if (activeArrangement) {
      return `${activeArrangement.title} (${activeArrangement.style})`;
    }
    const source = activeTablature.source;
    const mode = analysisData.analysis_mode;
    if (source === "practice_pattern" || (!source && mode === "fast_chords")) {
      return `Practice Pattern (${analysisData.metadata.filename})`;
    }
    if (source === "demo") {
      return `Demo Sample (${analysisData.metadata.filename})`;
    }
    if (source === "none" || activeTablature.measures.length === 0) {
      return `No Tablature (${analysisData.metadata.filename})`;
    }
    return `Audio Transcription (${analysisData.metadata.filename})`;
  }, [
    activeArrangement,
    activeTablature.source,
    activeTablature.measures.length,
    analysisData.analysis_mode,
    analysisData.metadata.filename,
  ]);

  // Calculate average AI confidence over playable (non-"N") chords only
  const averageConfidence = useMemo(() => {
    const playable = (analysisData.chords || []).filter(
      (c) => c.chord && c.chord.toUpperCase() !== "N" && c.chord !== "—"
    );
    if (playable.length === 0) return 0;
    const sum = playable.reduce((acc, c) => acc + c.confidence, 0);
    return sum / playable.length;
  }, [analysisData.chords]);

  // Handle file selection and analysis (POST /api/v1/analyze?async_mode=true&mode=fast_chords|full)
  const handleFileSelected = useCallback(
    async (file: File, mode: AnalysisMode = "fast_chords") => {
      const { requestId, signal } = beginRequest();
      setUploadedFile(file);
      setLastAttemptedFile(file);
      setAnalysisMode(mode);
      setShowUploadZone(false);
      setStatusNotice(null);
      setUploadState({
        isUploading: true,
        progress: 0,
        stage: "uploading",
        errorMessage:
          mode === "fast_chords"
            ? `Mengunggah "${file.name}" ke Chord AI (Fast Mode)...`
            : `Mengunggah "${file.name}" untuk ekstraksi tab lengkap (Full Mode)...`,
        transport: mockMode ? "mock" : "websocket",
        currentEvent: null,
      });

      try {
        const response = await api.analyzeAudio(file, {
          mockMode,
          mode,
          signal,
          onProgress: (percent, stageText, event) => {
            if (requestId !== activeRequestIdRef.current) return;
            setUploadState((prev) => ({
              ...prev,
              progress: percent,
              stage: percent < 100 ? "analyzing" : "completed",
              errorMessage: stageText,
              currentEvent: event ?? prev.currentEvent,
            }));
          },
          onProgressEvent: (event) => {
            if (requestId !== activeRequestIdRef.current) return;
            setUploadState((prev) => ({
              ...prev,
              progress: event.overall_percent,
              stage: event.status === "completed" ? "completed" : "analyzing",
              errorMessage: event.message,
              currentEvent: event,
            }));
          },
          onTransportChange: (transport) => {
            if (requestId !== activeRequestIdRef.current) return;
            setUploadState((prev) => ({
              ...prev,
              transport,
            }));
          },
        });

        // Brief delay for the user to perceive completion
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (requestId !== activeRequestIdRef.current) return;

        setAnalysisData(response);
        setUnsavedTabKeys({});
        setActiveArrangementId(null);
        const firstPlayableChord =
          response.chords.find((c) => c.chord && c.chord !== "N") ||
          response.chords[0] ||
          null;
        if (firstPlayableChord) {
          setActiveChord(firstPlayableChord);
          setSelectedVoicingChord(firstPlayableChord.chord);
        }
        setUploadState((prev) => ({
          ...prev,
          isUploading: false,
          progress: 100,
          stage: "completed",
          errorMessage: undefined,
        }));
        const modeLabel =
          (response.analysis_mode ?? mode) === "full"
            ? "Full Mode"
            : "Fast Chords";
        setStatusNotice(
          `${modeLabel} selesai: "${file.name}" (${response.chords.length} chord, ${response.metadata.bpm} BPM, ${response.metadata.key})`
        );
      } catch (err: unknown) {
        if (requestId !== activeRequestIdRef.current) return;
        if (err instanceof Error && err.name === "AbortError") return;
        const msg =
          err instanceof Error
            ? err.message
            : "Gagal menganalisis audio. Periksa server backend lalu coba lagi.";
        setUploadState((prev) => ({
          ...prev,
          isUploading: false,
          progress: 0,
          stage: "error",
          errorMessage: msg,
        }));
        setStatusNotice(null);
      } finally {
        if (requestId === activeRequestIdRef.current) {
          abortControllerRef.current = null;
        }
      }
    },
    [mockMode, beginRequest]
  );

  // 1-Click Demo Simulation (explicitly uses mockMode: true, NEVER sends a fake text file to live backend)
  const runDemoSimulation = useCallback(
    async (mode: AnalysisMode = "fast_chords") => {
      const { requestId, signal } = beginRequest();
      const sampleFile = new File(
        ["demo"],
        "neo_soul_groove_g_major.mp3",
        { type: "audio/mpeg" }
      );
      setUploadedFile(null);
      setLastAttemptedFile(null);
      setAnalysisMode(mode);
      setShowUploadZone(false);
      setStatusNotice(null);
      setUploadState({
        isUploading: true,
        progress: 0,
        stage: "uploading",
        errorMessage: "Memuat Demo Mode Studio (simulasi Chord AI)...",
        transport: "mock",
        currentEvent: null,
      });

      try {
        const response = await api.analyzeAudio(sampleFile, {
          mockMode: true,
          mode,
          signal,
          onProgress: (percent, stageText, event) => {
            if (requestId !== activeRequestIdRef.current) return;
            setUploadState((prev) => ({
              ...prev,
              progress: percent,
              stage: percent < 100 ? "analyzing" : "completed",
              errorMessage: stageText,
              currentEvent: event ?? prev.currentEvent,
            }));
          },
          onProgressEvent: (event) => {
            if (requestId !== activeRequestIdRef.current) return;
            setUploadState((prev) => ({
              ...prev,
              progress: event.overall_percent,
              stage: event.status === "completed" ? "completed" : "analyzing",
              errorMessage: event.message,
              currentEvent: event,
            }));
          },
          onTransportChange: (transport) => {
            if (requestId !== activeRequestIdRef.current) return;
            setUploadState((prev) => ({
              ...prev,
              transport,
            }));
          },
        });

        await new Promise((resolve) => setTimeout(resolve, 200));
        if (requestId !== activeRequestIdRef.current) return;
        setAnalysisData(response);
        setUnsavedTabKeys({});
        setActiveArrangementId(null);
        const firstPlayableChord =
          response.chords.find((c) => c.chord && c.chord !== "N") ||
          response.chords[0] ||
          null;
        if (firstPlayableChord) {
          setActiveChord(firstPlayableChord);
          setSelectedVoicingChord(firstPlayableChord.chord);
        }
        setUploadState((prev) => ({
          ...prev,
          isUploading: false,
          progress: 100,
          stage: "completed",
          errorMessage: undefined,
        }));
        setStatusNotice(
          `Demo Mode aktif: "${response.metadata.filename}" (${response.chords.length} chord, ${response.metadata.bpm} BPM)`
        );
      } catch (err: unknown) {
        if (requestId !== activeRequestIdRef.current) return;
        if (err instanceof Error && err.name === "AbortError") return;
        const msg = err instanceof Error ? err.message : "Demo simulation failed";
        setUploadState((prev) => ({
          ...prev,
          isUploading: false,
          progress: 0,
          stage: "error",
          errorMessage: msg,
        }));
      } finally {
        if (requestId === activeRequestIdRef.current) {
          abortControllerRef.current = null;
        }
      }
    },
    [beginRequest]
  );

  const handleSimulatePipeline = useCallback(async () => {
    await runDemoSimulation("fast_chords");
  }, [runDemoSimulation]);

  const handleOpenDemoMode = useCallback(async () => {
    setMockMode(true);
    await runDemoSimulation("fast_chords");
  }, [runDemoSimulation]);

  const handleRetryAnalysis = useCallback(async () => {
    const targetFile = lastAttemptedFile || uploadedFile;
    if (!targetFile) {
      setShowUploadZone(true);
      setUploadState({
        isUploading: false,
        progress: 0,
        stage: "idle",
      });
      return;
    }
    await handleFileSelected(targetFile, analysisMode);
  }, [lastAttemptedFile, uploadedFile, analysisMode, handleFileSelected]);

  const handleExtractFullTab = useCallback(async () => {
    const targetFile = uploadedFile || lastAttemptedFile;
    if (targetFile) {
      await handleFileSelected(targetFile, "full");
    } else {
      await runDemoSimulation("full");
    }
  }, [uploadedFile, lastAttemptedFile, handleFileSelected, runDemoSimulation]);

  // Handle Interactive Tablature Edit (syncs full updated tab snapshot + guards against stale responses)
  const handleUpdateTablature = useCallback(
    async (payload: TablatureUpdateRequest) => {
      const baseAnalysis = analysisDataRef.current;
      const targetJobId = baseAnalysis.job_id;
      const targetEpoch = activeSessionEpochRef.current;
      const tabKey = activeArrangementId || "__primary__";
      const syncKey = `${targetJobId}::${tabKey}`;
      const nextRevision = (tabSyncRevisionRef.current[syncKey] ?? 0) + 1;
      tabSyncRevisionRef.current[syncKey] = nextRevision;

      const updatedTablature: TablatureData = activeArrangementId
        ? applyTablatureUpdate(
            (baseAnalysis.arrangements || []).find(
              (arr) => arr.arrangement_id === activeArrangementId
            )?.tablature ?? baseAnalysis.tablature,
            payload
          )
        : applyTablatureUpdate(baseAnalysis.tablature, payload);

      const updatedSnapshot: AnalysisResponse = activeArrangementId
        ? {
            ...baseAnalysis,
            arrangements: (baseAnalysis.arrangements || []).map((arr) =>
              arr.arrangement_id === activeArrangementId
                ? { ...arr, tablature: updatedTablature }
                : arr
            ),
          }
        : {
            ...baseAnalysis,
            tablature: updatedTablature,
          };

      // Send full current measures/tuning/capo/difficulty so any prior offline edit is preserved
      const hasPendingPrior = Boolean(unsavedTabKeysRef.current[syncKey]);
      const scopedPayload: TablatureUpdateRequest = hasPendingPrior
        ? {
            tuning: updatedTablature.tuning,
            capo: updatedTablature.capo,
            difficulty: updatedTablature.difficulty,
            measures: updatedTablature.measures,
            ...(activeArrangementId ? { arrangement_id: activeArrangementId } : {}),
          }
        : activeArrangementId
          ? { ...payload, arrangement_id: activeArrangementId }
          : payload;

      const isLocalDemoJob =
        baseAnalysis.tablature.source === "demo" ||
        targetJobId.startsWith("job_sim_");

      analysisDataRef.current = updatedSnapshot;
      setAnalysisData(updatedSnapshot);
      unsavedTabKeysRef.current[syncKey] = !isLocalDemoJob;
      setUnsavedTabKeys((prev) => ({ ...prev, [tabKey]: !isLocalDemoJob }));

      const result = await api.updateTablature(
        targetJobId,
        scopedPayload,
        updatedSnapshot,
        mockMode || isLocalDemoJob
      );

      // Guard 1: Discard stale response if user switched songs/presets or reset
      if (
        activeSessionEpochRef.current !== targetEpoch ||
        analysisDataRef.current.job_id !== targetJobId
      ) {
        return;
      }

      // Guard 2: Discard outdated revision if a newer local edit happened while in flight
      if ((tabSyncRevisionRef.current[syncKey] ?? 0) !== nextRevision) {
        return;
      }

      const stillUnsaved = !result.persistedToBackend && !mockMode;
      unsavedTabKeysRef.current[syncKey] = stillUnsaved;
      analysisDataRef.current = result.analysis;
      setAnalysisData(result.analysis);
      setUnsavedTabKeys((prev) => ({
        ...prev,
        [tabKey]: stillUnsaved,
      }));
      setStatusNotice(
        result.persistedToBackend || mockMode
          ? result.notice
          : `Belum tersimpan di server: ${result.notice}`
      );
    },
    [mockMode, activeArrangementId]
  );

  // Handle AI Arrangement Generation (rejects silent/empty sources & handles local demo jobs explicitly)
  const handleGenerateArrangement = useCallback(
    async (request: ArrangementRequest) => {
      const baseAnalysis = analysisDataRef.current;
      const targetJobId = baseAnalysis.job_id;
      const targetEpoch = activeSessionEpochRef.current;

      const hasPlayableChords = (baseAnalysis.chords || []).some(
        (c) => c.chord && c.chord.toUpperCase() !== "N" && c.chord !== "—"
      );
      const hasPitchedNotes = (baseAnalysis.tablature?.measures || []).some(
        (m) => m.notes && m.notes.length > 0
      );
      if (!hasPlayableChords && !hasPitchedNotes) {
        const msg =
          "Cannot generate an arrangement for silent audio or an analysis with no detected chords or pitched notes.";
        setStatusNotice(msg);
        throw new Error(msg);
      }

      const isLocalDemoJob =
        baseAnalysis.tablature.source === "demo" ||
        targetJobId.startsWith("job_sim_");

      const result = await api.generateArrangement(
        targetJobId,
        request,
        baseAnalysis,
        mockMode || isLocalDemoJob
      );

      if (
        activeSessionEpochRef.current !== targetEpoch ||
        analysisDataRef.current.job_id !== targetJobId
      ) {
        return;
      }

      setAnalysisData((prev) => {
        if (prev.job_id !== targetJobId) return prev;
        const existingList = prev.arrangements || [];
        const existingIdx = existingList.findIndex(
          (a) => a.arrangement_id === result.variation.arrangement_id
        );
        const nextArrangements =
          existingIdx >= 0
            ? existingList.map((item, idx) =>
                idx === existingIdx ? result.variation : item
              )
            : [...existingList, result.variation];

        const next = {
          ...prev,
          arrangements: nextArrangements,
        };
        analysisDataRef.current = next;
        return next;
      });

      setActiveArrangementId(result.variation.arrangement_id);
      if (result.variation.chords_used?.[0]) {
        setSelectedVoicingChord(result.variation.chords_used[0]);
      }
      setStatusNotice(
        isLocalDemoJob && !mockMode
          ? `Demo mode — generated "${result.variation.title}" locally (not a backend analysis job).`
          : result.notice
      );
    },
    [mockMode]
  );

  // Handle Multi-Format Export (syncs active capo override + uses visible editor copy when unsaved)
  const handleExportFormat = useCallback(
    async (format: ExportFormat, capoOverride?: number) => {
      const tabKey = activeArrangementId || "__primary__";
      const hasUnsaved = Boolean(unsavedTabKeys[tabKey]);
      const savedCapo = activeTablature.capo || 0;
      const effectiveCapo =
        typeof capoOverride === "number" ? capoOverride : savedCapo;
      const capoDiffers = effectiveCapo !== savedCapo;
      const tabForExport = capoDiffers
        ? { ...activeTablature, capo: effectiveCapo }
        : activeTablature;

      const result = await api.exportTablature({
        jobId: analysisData.job_id,
        format,
        arrangementId: activeArrangementId,
        activeTablature: tabForExport,
        analysis: analysisData,
        activeTitle:
          activeArrangement?.title || analysisData.metadata.filename,
        activeStyle:
          activeArrangement?.style ||
          activeTablature.source ||
          "Original Transcription",
        mockMode,
        skipBackend: hasUnsaved || capoDiffers,
      });
      setStatusNotice(result.notice);
    },
    [
      analysisData,
      activeArrangementId,
      activeTablature,
      activeArrangement,
      mockMode,
      unsavedTabKeys,
    ]
  );

  // Reset state and cancel any in-flight request
  const handleReset = useCallback(() => {
    cancelActiveRequest();
    setUploadedFile(null);
    setLastAttemptedFile(null);
    setShowUploadZone(true);
    setUploadState({
      isUploading: false,
      progress: 0,
      stage: "idle",
    });
  }, [cancelActiveRequest]);

  // Load a preset demo track and cancel any in-flight request
  const handleLoadPreset = useCallback(
    (presetKey: string) => {
      cancelActiveRequest();
      const preset = PRESET_TRACKS[presetKey] || MOCK_ANALYSIS_RESPONSE;
      setUploadedFile(null);
      setLastAttemptedFile(null);
      setUnsavedTabKeys({});
      setShowUploadZone(false);
      setUploadState({
        isUploading: false,
        progress: 0,
        stage: "idle",
      });
      setAnalysisData(preset);
      setActiveArrangementId(null);
      if (preset.chords.length > 0) {
        setActiveChord(preset.chords[0]);
        setSelectedVoicingChord(preset.chords[0].chord);
      }
      setStatusNotice(
        `Loaded preset: "${preset.metadata.filename}" (${preset.tablature.measures.length} measures)`
      );
    },
    [cancelActiveRequest]
  );

  const handleActiveChordChange = useCallback((chord: ChordData | null) => {
    setActiveChord(chord);
    if (chord) {
      setSelectedVoicingChord(chord.chord);
    }
  }, []);

  const handlePlaybackTimeChange = useCallback(
    (time: number, playing: boolean) => {
      setCurrentTime(time);
      setIsPlaying(playing);
    },
    []
  );

  const handleSeekFromTab = useCallback((time: number) => {
    setCurrentTime(time);
    setSeekRequest((prev) => ({ time, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const handlePauseMainPlayer = useCallback(() => {
    setIsPlaying(false);
    setPauseRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const value: StudioContextType = {
    analysisData,
    setAnalysisData,
    uploadedFile,
    setUploadedFile,
    activeChord,
    setActiveChord,
    selectedVoicingChord,
    setSelectedVoicingChord,
    statusNotice,
    setStatusNotice,
    activeArrangementId,
    setActiveArrangementId,
    activeArrangement,
    activeTablature,
    activeTabTitle,
    averageConfidence,
    currentTime,
    setCurrentTime,
    isPlaying,
    setIsPlaying,
    seekRequest,
    setSeekRequest,
    pauseRequest,
    uploadState,
    setUploadState,
    showUploadZone,
    setShowUploadZone,
    analysisMode,
    tabScoreSession,
    setTabScoreSession,
    mockMode,
    setMockMode,
    backendStatus: mockMode ? "mock" : backendStatus,
    backendHealthError: mockMode ? null : backendHealthError,
    checkBackendHealth,
    theme,
    setTheme,
    toggleTheme,
    handleFileSelected,
    handleRetryAnalysis,
    handleExtractFullTab,
    handleOpenDemoMode,
    handleSimulatePipeline,
    handleUpdateTablature,
    handleGenerateArrangement,
    handleExportFormat,
    handleReset,
    handleLoadPreset,
    handleActiveChordChange,
    handlePlaybackTimeChange,
    handleSeekFromTab,
    handlePauseMainPlayer,
  };

  return (
    <StudioContext.Provider value={value}>{children}</StudioContext.Provider>
  );
}

export function useStudio() {
  const context = useContext(StudioContext);
  if (!context) {
    throw new Error("useStudio must be used within a StudioProvider");
  }
  return context;
}
