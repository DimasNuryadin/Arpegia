"use client";

import React, { useState, useMemo, useCallback } from "react";
import { Navbar, TopLevelStudioMode } from "../components/Navbar";
import { LiveMicStudio } from "../components/LiveMicStudio";
import { AudioUpload } from "../components/AudioUpload";
import { MetadataCard } from "../components/MetadataCard";
import { AudioPlayerTimeline } from "../components/AudioPlayerTimeline";
import { TablatureViewer } from "../components/TablatureViewer";
import { ArrangementStudioPanel } from "../components/ArrangementStudioPanel";
import { ChordVoicingDiagram } from "../components/ChordVoicingDiagram";
import { ImprovisationPanel } from "../components/ImprovisationPanel";
import { GuitarFretboard } from "../components/GuitarFretboard";
import { PipelineProgressTracker } from "../components/PipelineProgressTracker";
import { TabReaderStudio } from "../components/TabReaderStudio";
import { StemSplitterStudio } from "../components/StemSplitterStudio";
import {
  AnalysisResponse,
  ArrangementRequest,
  ChordData,
  ExportFormat,
  TablatureUpdateRequest,
  UploadProgressState,
} from "../types";
import { MOCK_ANALYSIS_RESPONSE, PRESET_TRACKS } from "../lib/mock-data";
import { applyTablatureUpdate } from "../lib/tab-utils";
import { api } from "../lib/api";
import { useTheme } from "../lib/theme";
import {
  Music2,
  FileText,
  Layers,
  Activity,
  Play,
  Upload,
  Clock,
  KeyRound,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";

export type StudioSubTab =
  | "tablature"
  | "arrangements"
  | "fretboard"
  | "intelligence";

export default function Home() {
  const { theme, toggleTheme } = useTheme();

  // Application State
  const [studioMode, setStudioMode] = useState<TopLevelStudioMode>("upload_analysis");
  const [subTab, setSubTab] = useState<StudioSubTab>("tablature");
  const [showUploadZone, setShowUploadZone] = useState<boolean>(false);
  const [mockMode, setMockMode] = useState<boolean>(
    process.env.NEXT_PUBLIC_USE_MOCK === "true"
  );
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

  // Upload & Inference Progress State
  const [uploadState, setUploadState] = useState<UploadProgressState>({
    isUploading: false,
    progress: 0,
    stage: "idle",
  });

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
    return activeArrangement ? activeArrangement.tablature : analysisData.tablature;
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

  // Handle file selection and analysis
  const handleFileSelected = useCallback(
    async (file: File) => {
      setUploadedFile(file);
      setShowUploadZone(false);
      setUploadState({
        isUploading: true,
        progress: 0,
        stage: "uploading",
        errorMessage: `Uploading "${file.name}" to backend…`,
        transport: mockMode ? "mock" : "websocket",
        currentEvent: null,
      });

      try {
        const response = await api.analyzeAudio(file, {
          mockMode,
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

        await new Promise((resolve) => setTimeout(resolve, 350));

        setAnalysisData(response);
        setActiveArrangementId(null);
        if (response.chords && response.chords.length > 0) {
          setActiveChord(response.chords[0]);
          setSelectedVoicingChord(response.chords[0].chord);
        }
        setUploadState((prev) => ({
          ...prev,
          isUploading: false,
          progress: 100,
          stage: "completed",
        }));
        setStatusNotice(
          `Transcribed "${file.name}" (${response.chords.length} chords, ${response.tablature.measures.length} measures)`
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Analysis failed";
        setUploadState((prev) => ({
          ...prev,
          isUploading: false,
          progress: 0,
          stage: "error",
          errorMessage: msg,
        }));
        setStatusNotice(`Analysis error: ${msg}`);
      }
    },
    [mockMode]
  );

  // 1-Click Simulation of the 5-Stage Pipeline Tracker
  const handleSimulatePipeline = useCallback(async () => {
    const mockFile = new File(
      ["simulated guitar audio stream"],
      "fingerstyle_arrangement_demo.mp3",
      { type: "audio/mpeg" }
    );
    await handleFileSelected(mockFile);
  }, [handleFileSelected]);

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
          `Updated note in "${activeArrangement?.title || activeArrangementId}".`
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

  // Handle Arrangement Generation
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
        activeTitle: activeArrangement?.title || analysisData.metadata.filename,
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
    setAnalysisData(preset);
    setActiveArrangementId(null);
    if (preset.chords.length > 0) {
      setActiveChord(preset.chords[0]);
      setSelectedVoicingChord(preset.chords[0].chord);
    }
    setStatusNotice(
      `Loaded "${preset.metadata.filename}" (${preset.tablature.measures.length} measures)`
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

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-ink-primary transition-colors">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-3 focus:py-2 focus:rounded-lg focus:bg-ink-primary focus:text-canvas focus:text-xs focus:font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
      >
        Skip to main content
      </a>

      {/* Studio Header + Mobile PWA Bottom Bar */}
      <Navbar
        currentMode={studioMode}
        onSelectMode={(mode) => setStudioMode(mode)}
        mockMode={mockMode}
        onToggleMockMode={(val) => {
          setMockMode(val);
          setStatusNotice(
            val
              ? "Switched to Mock Engine (local simulation)"
              : `Switched to Live API (${api.getApiUrl()})`
          );
        }}
        onLoadPreset={handleLoadPreset}
        isProcessing={uploadState.isUploading}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      {/* Main Studio Workspace */}
      <main
        id="main-content"
        className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-24 md:pb-8 space-y-4 sm:space-y-5"
      >
        {/* Status / Feedback Banner */}
        {statusNotice && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-600/25 dark:border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-200"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Info className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" aria-hidden="true" />
              <span className="font-mono truncate">{statusNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              aria-label="Dismiss notification"
              className="p-1 rounded-md text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 cursor-pointer flex-shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Mode 1: Tab & Score Studio */}
        {studioMode === "tab_reader" ? (
          <section aria-label="Guitar Tab Reader and Playback Studio">
            <TabReaderStudio
              theme={theme}
              onSendToArrangement={(tab, title) => {
                setAnalysisData((prev) => ({
                  ...prev,
                  metadata: { ...prev.metadata, filename: title },
                  tablature: tab,
                }));
                setStudioMode("upload_analysis");
                setStatusNotice(`Imported "${title}" into Transcribe workspace`);
              }}
            />
          </section>
        ) : studioMode === "stem_splitter" ? (
          /* Mode 2: Stem Splitter & Multi-Track Mixer */
          <section aria-label="Stem Splitter and Multi-Track Mixer">
            <StemSplitterStudio
              initialFile={uploadedFile}
              onSendToTabReader={(title) => {
                setStudioMode("tab_reader");
                setStatusNotice(`Ready to transcribe guitar stem: "${title}"`);
              }}
            />
          </section>
        ) : studioMode === "live_mic" ? (
          /* Mode 3: Live Mic Studio */
          <LiveMicStudio mockMode={mockMode} />
        ) : uploadState.isUploading ? (
          /* Pipeline Processing Stepper */
          <section aria-label="Audio Pipeline Progress Tracker" className="space-y-4">
            <PipelineProgressTracker
              progressEvent={uploadState.currentEvent}
              overallPercent={uploadState.progress}
              currentMessage={uploadState.errorMessage}
              transport={uploadState.transport}
              fileName={uploadedFile?.name || analysisData.metadata.filename}
              isCompleted={uploadState.stage === "completed"}
              isError={uploadState.stage === "error"}
              errorMessage={
                uploadState.stage === "error"
                  ? uploadState.errorMessage
                  : undefined
              }
              onCancel={handleReset}
            />
          </section>
        ) : (
          /* Mode 4: Audio Transcribe Workspace */
          <div className="space-y-4 sm:space-y-5">
            {/* Collapsible Audio Upload Zone */}
            {showUploadZone && (
              <section aria-label="Audio Upload Zone" className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-ink-secondary">
                    Upload Audio File (.mp3, .wav)
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowUploadZone(false)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink-primary cursor-pointer"
                  >
                    <span>Close</span>
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
                <AudioUpload
                  onFileSelected={handleFileSelected}
                  uploadState={uploadState}
                  currentFileName={
                    uploadedFile?.name || analysisData.metadata.filename
                  }
                  onReset={handleReset}
                  onLoadDemoTrack={() => handleLoadPreset("neo-soul-g")}
                  onSimulatePipeline={handleSimulatePipeline}
                />
              </section>
            )}

            {/* 1. Track Deck Header */}
            <div className="studio-card rounded-xl p-3.5 sm:p-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                {/* Left: Track identity & key telemetry */}
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-elevated border border-border-subtle text-xs font-mono text-ink-primary min-w-0 max-w-full">
                    <Music2
                      className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 flex-shrink-0"
                      aria-hidden="true"
                    />
                    <span className="font-semibold truncate max-w-[180px] sm:max-w-xs">
                      {uploadedFile?.name || analysisData.metadata.filename}
                    </span>
                  </div>

                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-inset border border-border-subtle text-xs font-mono tabular-nums text-ink-secondary">
                    <KeyRound className="w-3 h-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <span className="text-ink-primary font-medium">{analysisData.metadata.key}</span>
                  </span>

                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-inset border border-border-subtle text-xs font-mono tabular-nums text-ink-secondary">
                    <Activity className="w-3 h-3 text-ink-muted" aria-hidden="true" />
                    <span>{Math.round(analysisData.metadata.bpm)} BPM</span>
                  </span>

                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-inset border border-border-subtle text-xs font-mono tabular-nums text-ink-secondary">
                    <Clock className="w-3 h-3 text-ink-muted" aria-hidden="true" />
                    <span>
                      {Math.floor(analysisData.metadata.duration / 60)}:
                      {Math.floor(analysisData.metadata.duration % 60)
                        .toString()
                        .padStart(2, "0")}
                    </span>
                  </span>

                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/10 border border-emerald-600/20 dark:border-emerald-500/25 text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    <span>{(averageConfidence * 100).toFixed(0)}% conf</span>
                  </span>
                </div>

                {/* Right: Primary Workspace Actions */}
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowUploadZone((prev) => !prev)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-border-strong bg-elevated hover:bg-surface text-xs font-medium text-ink-primary transition-colors active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                  >
                    <Upload className="w-3.5 h-3.5 text-ink-secondary" aria-hidden="true" />
                    <span>{showUploadZone ? "Hide Upload" : "Upload Audio"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSimulatePipeline}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-lg bg-ink-primary text-canvas hover:opacity-90 text-xs font-semibold transition-opacity active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
                  >
                    <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                    <span className="hidden sm:inline">Run Pipeline Demo</span>
                    <span className="sm:hidden">Run Demo</span>
                  </button>
                </div>
              </div>
            </div>

            {/* 2. Audio Player Timeline */}
            <section aria-label="Audio Player and Synchronized Chord Timeline">
              <AudioPlayerTimeline
                chords={analysisData.chords}
                totalDuration={analysisData.metadata.duration}
                audioFile={uploadedFile}
                onActiveChordChange={handleActiveChordChange}
                selectedChordForVoicing={activeChord}
                onSelectChordForVoicing={(chord) => {
                  setActiveChord(chord);
                  setSelectedVoicingChord(chord.chord);
                }}
                onPlaybackTimeChange={handlePlaybackTimeChange}
                seekRequest={seekRequest}
              />
            </section>

            {/* 3. Workspace Sub-Tabs Switcher (Overflow-Safe Segmented Bar) */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 border-b border-border-subtle pb-2.5">
              <div
                role="tablist"
                aria-label="Transcription workspace views"
                className="flex items-center gap-1 bg-inset border border-border-subtle rounded-lg p-1 overflow-x-auto no-scrollbar touch-pan-x max-w-full"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === "tablature"}
                  onClick={() => setSubTab("tablature")}
                  className={`flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-md text-xs font-medium whitespace-nowrap flex-shrink-0 transition-colors active:scale-[0.98] cursor-pointer ${
                    subTab === "tablature"
                      ? "bg-surface text-ink-primary border border-border-strong shadow-xs font-semibold"
                      : "text-ink-secondary hover:text-ink-primary border border-transparent"
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Tablature</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === "arrangements"}
                  onClick={() => setSubTab("arrangements")}
                  className={`flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-md text-xs font-medium whitespace-nowrap flex-shrink-0 transition-colors active:scale-[0.98] cursor-pointer ${
                    subTab === "arrangements"
                      ? "bg-surface text-ink-primary border border-border-strong shadow-xs font-semibold"
                      : "text-ink-secondary hover:text-ink-primary border border-transparent"
                  }`}
                >
                  <Layers className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                  <span>Arrangements</span>
                  <span className="rounded bg-elevated px-1.5 py-px text-[10px] font-mono tabular-nums text-ink-secondary">
                    {(analysisData.arrangements || []).length}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === "fretboard"}
                  onClick={() => setSubTab("fretboard")}
                  className={`flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-md text-xs font-medium whitespace-nowrap flex-shrink-0 transition-colors active:scale-[0.98] cursor-pointer ${
                    subTab === "fretboard"
                      ? "bg-surface text-ink-primary border border-border-strong shadow-xs font-semibold"
                      : "text-ink-secondary hover:text-ink-primary border border-transparent"
                  }`}
                >
                  <Music2 className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                  <span>Fretboard &amp; Voicings</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === "intelligence"}
                  onClick={() => setSubTab("intelligence")}
                  className={`flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-md text-xs font-medium whitespace-nowrap flex-shrink-0 transition-colors active:scale-[0.98] cursor-pointer ${
                    subTab === "intelligence"
                      ? "bg-surface text-ink-primary border border-border-strong shadow-xs font-semibold"
                      : "text-ink-secondary hover:text-ink-primary border border-transparent"
                  }`}
                >
                  <Activity className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                  <span>Song Details</span>
                </button>
              </div>

              <div className="hidden lg:flex items-center gap-3 text-xs font-mono text-ink-muted">
                <span>
                  Chord:{" "}
                  <strong className="text-ink-primary">{selectedVoicingChord}</strong>
                </span>
                <span aria-hidden="true">/</span>
                <span>
                  Tuning:{" "}
                  <strong className="text-ink-secondary">
                    {(
                      analysisData.tablature?.tuning || [
                        "E2",
                        "A2",
                        "D3",
                        "G3",
                        "B3",
                        "E4",
                      ]
                    ).join(" ")}
                  </strong>
                </span>
              </div>
            </div>

            {/* 4. Active Sub-Tab Content Deck */}
            {subTab === "tablature" && (
              <section aria-label="Interactive Guitar Tablature Viewer and Editor">
                <TablatureViewer
                  jobId={analysisData.job_id}
                  filename={analysisData.metadata.filename}
                  activeTitle={activeTabTitle}
                  activeArrangementId={activeArrangementId}
                  tablature={activeTablature}
                  currentTime={currentTime}
                  isMainPlayerPlaying={isPlaying}
                  onSeekMainPlayer={handleSeekFromTab}
                  onUpdateTablature={handleUpdateTablature}
                  onExportFormat={handleExportFormat}
                />
              </section>
            )}

            {subTab === "arrangements" && (
              <section aria-label="Guitar Arrangement Studio Panel">
                <ArrangementStudioPanel
                  jobId={analysisData.job_id}
                  originalTablature={analysisData.tablature}
                  arrangements={analysisData.arrangements || []}
                  activeArrangementId={activeArrangementId}
                  onSelectArrangement={(arrId) => setActiveArrangementId(arrId)}
                  onGenerateArrangement={handleGenerateArrangement}
                  onSelectChordForDiagram={(chord) => setSelectedVoicingChord(chord)}
                />
              </section>
            )}

            {subTab === "fretboard" && (
              <div className="space-y-4">
                <section aria-label="Full Guitar Fretboard Neck Visualizer">
                  <GuitarFretboard chordName={selectedVoicingChord || "G"} />
                </section>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <section
                    className="lg:col-span-2"
                    aria-label="Chord Improvisation Panel"
                  >
                    <ImprovisationPanel
                      improvisations={analysisData.improvisations}
                      activeChord={activeChord}
                      onSelectVoicingForDiagram={(chord) =>
                        setSelectedVoicingChord(chord)
                      }
                    />
                  </section>

                  <section
                    className="lg:col-span-1"
                    aria-label="Guitar Chord Voicing Diagram"
                  >
                    <ChordVoicingDiagram
                      selectedChordName={selectedVoicingChord || "G"}
                      activeChordName={activeChord?.chord}
                      chordDiagrams={analysisData.chord_diagrams}
                      tuning={analysisData.tablature?.tuning}
                      capo={analysisData.tablature?.capo}
                      onSelectChord={(chord) => setSelectedVoicingChord(chord)}
                    />
                  </section>
                </div>
              </div>
            )}

            {subTab === "intelligence" && (
              <div className="space-y-4">
                <section aria-label="Song Metadata Summary">
                  <MetadataCard
                    metadata={analysisData.metadata}
                    chordsCount={analysisData.chords.length}
                    averageConfidence={averageConfidence}
                    isPlaying={isPlaying}
                  />
                </section>

                {uploadState.currentEvent && uploadState.currentEvent.steps && (
                  <div className="studio-card rounded-xl p-4">
                    <h3 className="text-xs font-semibold text-ink-primary mb-3 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      5-Stage Audio Pipeline Execution Details
                    </h3>
                    <PipelineProgressTracker
                      progressEvent={uploadState.currentEvent}
                      overallPercent={100}
                      transport={uploadState.transport}
                      fileName={
                        uploadedFile?.name || analysisData.metadata.filename
                      }
                      isCompleted={true}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Desktop Studio Footer (Hidden behind bottom nav on small mobile to stay clean) */}
      <footer className="hidden md:block border-t border-border-subtle bg-surface/60 py-3">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 flex items-center justify-between gap-4 text-xs font-mono text-ink-muted">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
            <span translate="no" className="text-ink-secondary font-medium">
              Arpegia Studio
            </span>
          </div>

          <div className="flex items-center gap-3 text-[11px]">
            <span>
              API{" "}
              <code className="text-ink-secondary bg-elevated px-1.5 py-0.5 rounded border border-border-subtle">
                {api.getHttpBaseUrl()}
              </code>
            </span>
            <span>
              WS{" "}
              <code className="text-ink-secondary bg-elevated px-1.5 py-0.5 rounded border border-border-subtle">
                {api.getWsBaseUrl()}/ws/live-chord
              </code>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
