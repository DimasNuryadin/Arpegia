"use client";

import React, {
  createContext,
  useContext,
  useState,
  useMemo,
  useCallback,
  ReactNode,
} from "react";
import {
  AnalysisMode,
  AnalysisResponse,
  ArrangementRequest,
  ArrangementVariation,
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
  handleExportFormat: (format: ExportFormat) => Promise<void>;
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
  const { theme, setTheme, toggleTheme } = useTheme();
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
    return activeArrangement
      ? `${activeArrangement.title} (${activeArrangement.style})`
      : `Original Transcription Tab (${analysisData.metadata.filename})`;
  }, [activeArrangement, analysisData.metadata.filename]);

  // Calculate average AI confidence
  const averageConfidence = useMemo(() => {
    if (!analysisData.chords || analysisData.chords.length === 0) return 0.92;
    const sum = analysisData.chords.reduce((acc, c) => acc + c.confidence, 0);
    return sum / analysisData.chords.length;
  }, [analysisData.chords]);

  // Handle file selection and analysis (POST /api/v1/analyze?async_mode=true&mode=fast_chords|full)
  const handleFileSelected = useCallback(
    async (file: File, mode: AnalysisMode = "fast_chords") => {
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
          onProgress: (percent, stageText, event) => {
            setUploadState((prev) => ({
              ...prev,
              progress: percent,
              stage: percent < 100 ? "analyzing" : "completed",
              errorMessage: stageText,
              currentEvent: event ?? prev.currentEvent,
            }));
          },
          onProgressEvent: (event) => {
            setUploadState((prev) => ({
              ...prev,
              progress: event.overall_percent,
              stage: event.status === "completed" ? "completed" : "analyzing",
              errorMessage: event.message,
              currentEvent: event,
            }));
          },
          onTransportChange: (transport) => {
            setUploadState((prev) => ({
              ...prev,
              transport,
            }));
          },
        });

        // Brief delay for the user to perceive completion
        await new Promise((resolve) => setTimeout(resolve, 250));

        setAnalysisData(response);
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
      }
    },
    [mockMode]
  );

  // 1-Click Demo Simulation (explicitly uses mockMode: true, NEVER sends a fake text file to live backend)
  const runDemoSimulation = useCallback(
    async (mode: AnalysisMode = "fast_chords") => {
      const sampleFile = new File(
        ["demo"],
        "neo_soul_groove_g_major.mp3",
        { type: "audio/mpeg" }
      );
      setUploadedFile(null);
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
          onProgress: (percent, stageText, event) => {
            setUploadState((prev) => ({
              ...prev,
              progress: percent,
              stage: percent < 100 ? "analyzing" : "completed",
              errorMessage: stageText,
              currentEvent: event ?? prev.currentEvent,
            }));
          },
          onProgressEvent: (event) => {
            setUploadState((prev) => ({
              ...prev,
              progress: event.overall_percent,
              stage: event.status === "completed" ? "completed" : "analyzing",
              errorMessage: event.message,
              currentEvent: event,
            }));
          },
          onTransportChange: (transport) => {
            setUploadState((prev) => ({
              ...prev,
              transport,
            }));
          },
        });

        await new Promise((resolve) => setTimeout(resolve, 200));
        setAnalysisData(response);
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
        const msg = err instanceof Error ? err.message : "Demo simulation failed";
        setUploadState((prev) => ({
          ...prev,
          isUploading: false,
          progress: 0,
          stage: "error",
          errorMessage: msg,
        }));
      }
    },
    []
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

  // Handle Interactive Tablature Edit
  const handleUpdateTablature = useCallback(
    async (payload: TablatureUpdateRequest) => {
      if (activeArrangementId) {
        setAnalysisData((prev) => ({
          ...prev,
          arrangements: (prev.arrangements || []).map((arr) =>
            arr.arrangement_id === activeArrangementId
              ? {
                  ...arr,
                  tablature: applyTablatureUpdate(arr.tablature, payload),
                }
              : arr
          ),
        }));
        setStatusNotice(
          `Updated note in arrangement "${
            activeArrangement?.title || activeArrangementId
          }".`
        );
        return;
      }

      setAnalysisData((prev) => ({
        ...prev,
        tablature: applyTablatureUpdate(prev.tablature, payload),
      }));

      const result = await api.updateTablature(
        analysisData.job_id,
        payload,
        analysisData,
        mockMode
      );

      setAnalysisData(result.analysis);
      setStatusNotice(result.notice);
    },
    [analysisData, mockMode, activeArrangementId, activeArrangement]
  );

  // Handle AI Arrangement Generation
  const handleGenerateArrangement = useCallback(
    async (request: ArrangementRequest) => {
      const result = await api.generateArrangement(
        analysisData.job_id,
        request,
        analysisData,
        mockMode
      );

      setAnalysisData((prev) => {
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

        return {
          ...prev,
          arrangements: nextArrangements,
        };
      });

      setActiveArrangementId(result.variation.arrangement_id);
      if (result.variation.chords_used?.[0]) {
        setSelectedVoicingChord(result.variation.chords_used[0]);
      }
      setStatusNotice(result.notice);
    },
    [analysisData, mockMode]
  );

  // Handle Multi-Format Export
  const handleExportFormat = useCallback(
    async (format: ExportFormat) => {
      const result = await api.exportTablature({
        jobId: analysisData.job_id,
        format,
        arrangementId: activeArrangementId,
        activeTablature,
        analysis: analysisData,
        activeTitle:
          activeArrangement?.title || analysisData.metadata.filename,
        activeStyle: activeArrangement?.style || "Original Transcription",
        mockMode,
      });
      setStatusNotice(result.notice);
    },
    [
      analysisData,
      activeArrangementId,
      activeTablature,
      activeArrangement,
      mockMode,
    ]
  );

  // Reset state
  const handleReset = () => {
    setUploadedFile(null);
    setShowUploadZone(true);
    setUploadState({
      isUploading: false,
      progress: 0,
      stage: "idle",
    });
  };

  // Load a preset demo track
  const handleLoadPreset = (presetKey: string) => {
    const preset = PRESET_TRACKS[presetKey] || MOCK_ANALYSIS_RESPONSE;
    setUploadedFile(null);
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
  };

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
