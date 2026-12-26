import {
  CANONICAL_PIPELINE_STAGES,
  DEFAULT_GUITAR_TUNING,
} from "../types";
import type {
  AnalysisMode,
  AnalysisResponse,
  ArrangementRequest,
  ArrangementVariation,
  BackendHealthResult,
  ExportFormat,
  JobProgressEvent,
  PipelineStage,
  PipelineStepInfo,
  TablatureData,
  TablatureUpdateRequest,
  TransportType,
  TuningPreset,
  LiveChordFrameRequest,
  LiveChordDetectionResult,
  ChordLyricsSongItem,
  ChordLyricsSuggestResponse,
  YouTubeResolveResponse,
  RomajiTransliterateRequest,
  RomajiTransliterateResponse,
} from "../types";
import { CANONICAL_TUNING_PRESETS } from "./tuner-dsp";
import { matchChromaToChord } from "./chord-dsp";
import {
  buildMockArrangementVariation,
  MOCK_ANALYSIS_RESPONSE,
  resolveChordDiagram,
} from "./mock-data";
import {
  createClientFallbackExportBlob,
  getExportFormatSpec,
  triggerBrowserDownload,
} from "./export-utils";
import { applyTablatureUpdate, resolveNoteVoice } from "./tab-utils";

export interface AnalyzeOptions {
  onProgress?: (percent: number, stageText: string, event?: JobProgressEvent) => void;
  onProgressEvent?: (event: JobProgressEvent) => void;
  onTransportChange?: (transport: TransportType) => void;
  mockMode?: boolean;
  mode?: AnalysisMode;
  pollIntervalMs?: number;
  signal?: AbortSignal;
}

export interface UpdateTablatureResult {
  analysis: AnalysisResponse;
  persistedToBackend: boolean;
  notice: string;
}

export interface GenerateArrangementResult {
  variation: ArrangementVariation;
  persistedToBackend: boolean;
  notice: string;
}

export interface ExportTablatureResult {
  filename: string;
  fromBackend: boolean;
  notice: string;
}

export interface ChordLyricsSearchResponse {
  success: boolean;
  query: string;
  total: number;
  results: ChordLyricsSongItem[];
}

export interface LyricsTranslatedLine {
  original_line: string;
  stripped_lyrics: string;
  translated_lyrics: string;
}

export interface LyricsTranslateRequest {
  content: string;
  target_lang?: string;
  source_lang?: string;
}

export interface LyricsTranslateResponse {
  success: boolean;
  target_lang: string;
  lines: LyricsTranslatedLine[];
}

/**
 * Resolve API base URL safely for local, LAN, HTTPS, and reverse-proxied deployments (e.g., ngrok).
 * - If NEXT_PUBLIC_API_URL is explicitly configured and not a localhost URL on a remote origin, use it.
 * - In the browser without an explicit remote URL, return "" (same-origin via Next.js rewrites).
 * - Outside the browser (SSR/tests), use BACKEND_INTERNAL_URL or http://127.0.0.1:8000.
 */
export function resolveApiBaseUrl(options?: {
  envApiUrl?: string;
  envInternalUrl?: string;
  windowHostname?: string;
}): string {
  const rawApi = (
    options?.envApiUrl !== undefined
      ? options.envApiUrl
      : process.env.NEXT_PUBLIC_API_URL || ""
  )
    .trim()
    .replace(/\/+$/, "");

  const hostname =
    options?.windowHostname !== undefined
      ? options.windowHostname
      : typeof window !== "undefined"
        ? window.location.hostname
        : undefined;

  const isLocalHost = (host?: string) =>
    !host || host === "localhost" || host === "127.0.0.1" || host === "::1";

  if (rawApi) {
    const cleaned = rawApi.replace(/\/api\/v1\/analyze$/, "");
    // Avoid calling visitor's own localhost when served from a remote domain (e.g. ngrok)
    const pointsToLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(
      cleaned
    );
    if (hostname && !isLocalHost(hostname) && pointsToLocalhost) {
      return "";
    }
    return cleaned;
  }

  if (hostname !== undefined) {
    return "";
  }

  return (
    options?.envInternalUrl ||
    process.env.BACKEND_INTERNAL_URL ||
    "http://127.0.0.1:8000"
  ).replace(/\/+$/, "");
}

/**
 * Resolve WebSocket base URL, returning null when the browser is on a remote origin
 * without an explicit WS URL so the client cleanly uses same-origin HTTP polling.
 */
export function resolveWsBaseUrl(
  httpBaseUrl: string,
  options?: { envWsUrl?: string; windowHostname?: string }
): string | null {
  const rawWs = (
    options?.envWsUrl !== undefined
      ? options.envWsUrl
      : process.env.NEXT_PUBLIC_WS_URL || ""
  )
    .trim()
    .replace(/\/+$/, "");

  const hostname =
    options?.windowHostname !== undefined
      ? options.windowHostname
      : typeof window !== "undefined"
        ? window.location.hostname
        : undefined;

  const isLocalHost = (host?: string) =>
    !host || host === "localhost" || host === "127.0.0.1" || host === "::1";

  if (rawWs) {
    const pointsToLocalhost = /^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(
      rawWs
    );
    if (hostname && !isLocalHost(hostname) && pointsToLocalhost) {
      return null;
    }
    return rawWs;
  }

  if (httpBaseUrl) {
    return httpBaseUrl.replace(/^http:/, "ws:").replace(/^https:/, "wss:");
  }

  // Same-origin relative mode: use WS only on localhost; remote HTTPS proxies use HTTP polling
  if (hostname && isLocalHost(hostname)) {
    return "ws://127.0.0.1:8000";
  }
  return null;
}

export class ArpegiaApiClient {
  private httpBaseUrl: string;
  private analyzeUrl: string;
  private wsBaseUrl: string | null;

  constructor() {
    this.httpBaseUrl = resolveApiBaseUrl();
    this.analyzeUrl = `${this.httpBaseUrl}/api/v1/analyze`;
    this.wsBaseUrl = resolveWsBaseUrl(this.httpBaseUrl);
  }

  getApiUrl(): string {
    return this.analyzeUrl;
  }

  getHttpBaseUrl(): string {
    return this.httpBaseUrl;
  }

  getWsBaseUrl(): string | null {
    return this.wsBaseUrl;
  }

  /**
   * Actual backend health check against GET /health (same-origin proxy or configured API URL).
   */
  async checkHealth(signal?: AbortSignal): Promise<BackendHealthResult> {
    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort();
    signal?.addEventListener("abort", onExternalAbort, { once: true });
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 4500);

    try {
      const res = await fetch(`${this.httpBaseUrl}/health`, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) {
        return {
          ok: false,
          status: "offline",
          error: `HTTP ${res.status} ${res.statusText}`,
        };
      }
      const data = await res.json().catch(() => null);
      if (data && data.status === "ok") {
        return {
          ok: true,
          status: "online",
          service: data.service,
          version: data.version,
        };
      }
      return {
        ok: false,
        status: "offline",
        error: "Invalid health payload",
      };
    } catch (err: unknown) {
      return {
        ok: false,
        status: "offline",
        error: timedOut
          ? "Health check timed out"
          : err instanceof Error
            ? err.message
            : "Backend unreachable",
      };
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener("abort", onExternalAbort);
    }
  }

  getWsUrl(jobId: string): string | null {
    if (!this.wsBaseUrl) return null;
    return `${this.wsBaseUrl}/ws/analyze/${encodeURIComponent(jobId)}`;
  }

  getProgressUrl(jobId: string): string {
    return `${this.analyzeUrl}/${encodeURIComponent(jobId)}/progress`;
  }

  /**
   * Ensures every TablatureData has voice roles populated on all notes
   */
  private normalizeTablature(tab: TablatureData): TablatureData {
    return {
      ...tab,
      tuning:
        tab.tuning && tab.tuning.length === 6
          ? tab.tuning
          : DEFAULT_GUITAR_TUNING,
      capo: typeof tab.capo === "number" ? tab.capo : 0,
      difficulty: tab.difficulty || "Intermediate",
      measures: (tab.measures || []).map((m) => ({
        ...m,
        notes: (m.notes || []).map((n) => ({
          ...n,
          voice: resolveNoteVoice(n),
        })),
      })),
    };
  }

  /**
   * Ensures every AnalysisResponse contains valid Phase 2, Phase 3 & Phase 4 fields
   */
  public normalizeResponse(data: AnalysisResponse): AnalysisResponse {
    const chord_diagrams =
      data.chord_diagrams && data.chord_diagrams.length > 0
        ? data.chord_diagrams
        : Array.from(new Set((data.chords || []).map((c) => c.chord))).map(
            (chordName) => resolveChordDiagram(chordName)
          );

    const rawTablature = data.tablature ?? {
      tuning: DEFAULT_GUITAR_TUNING,
      capo: 0,
      difficulty: "Beginner",
      measures: [],
      ascii_tab: "",
    };
    const tablature = this.normalizeTablature(rawTablature);

    const rawArrangements = Array.isArray(data.arrangements)
      ? data.arrangements
      : [];

    const arrangements: ArrangementVariation[] = rawArrangements.map((arr) => ({
      ...arr,
      tablature: this.normalizeTablature(arr.tablature),
    }));

    return {
      ...data,
      chord_diagrams,
      tablature,
      arrangements,
      beats: Array.isArray(data.beats) ? data.beats : undefined,
      downbeats: Array.isArray(data.downbeats) ? data.downbeats : undefined,
      waveform_peaks: Array.isArray(data.waveform_peaks)
        ? data.waveform_peaks
        : undefined,
      analysis_mode: data.analysis_mode,
    };
  }

  /**
   * Helper to construct initial progress frame
   */
  public buildInitialProgressEvent(
    jobId: string,
    message = "Job queued for analysis..."
  ): JobProgressEvent {
    const steps: PipelineStepInfo[] = CANONICAL_PIPELINE_STAGES.map((s, idx) => ({
      stage: s.stage,
      label: s.label,
      status: idx === 0 ? "in_progress" : "pending",
      progress_percent: idx === 0 ? 10 : 0,
      detail: idx === 0 ? "Initializing Demucs source separation..." : null,
    }));

    return {
      event: "job.progress",
      job_id: jobId,
      status: "processing",
      current_stage: "separating_stems",
      overall_percent: 5,
      message,
      steps,
      updated_at: new Date().toISOString(),
      result: null,
      error: null,
    };
  }

  /**
   * Helper to construct completed progress frame
   */
  public buildCompletedProgressEvent(
    jobId: string,
    result: AnalysisResponse
  ): JobProgressEvent {
    const steps: PipelineStepInfo[] = CANONICAL_PIPELINE_STAGES.map((s) => ({
      stage: s.stage,
      label: s.label,
      status: "completed",
      progress_percent: 100,
      detail: s.description,
    }));

    return {
      event: "job.completed",
      job_id: jobId,
      status: "completed",
      current_stage: "completed",
      overall_percent: 100,
      message: "Analysis completed successfully!",
      steps,
      updated_at: new Date().toISOString(),
      result,
      error: null,
    };
  }

  /**
   * POST /api/v1/analyze?async_mode=true&mode=fast_chords|full
   * Phase 4 Dual-Transport Audio Analysis (WebSocket + HTTP Polling Fallback).
   * Strictly surfaces real backend errors without silently falling back to mock data.
   */
  async analyzeAudio(
    file: File,
    options?: AnalyzeOptions
  ): Promise<AnalysisResponse> {
    const mode: AnalysisMode = options?.mode ?? "fast_chords";
    const envMock = process.env.NEXT_PUBLIC_USE_MOCK === "true";
    const isMock = options?.mockMode ?? envMock;

    if (isMock) {
      options?.onTransportChange?.("mock");
      return this.simulateMockPipeline(file, { ...options, mode });
    }

    const externalSignal = options?.signal;
    if (externalSignal?.aborted) {
      const abortErr = new Error("Analisis dibatalkan.");
      abortErr.name = "AbortError";
      throw abortErr;
    }

    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

    const timeoutMs = mode === "full" ? 120000 : 60000;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      options?.onProgress?.(
        5,
        mode === "fast_chords"
          ? "Mengunggah audio ke Chord AI (Fast Mode)..."
          : "Mengunggah audio ke pipeline lengkap (Full Mode)..."
      );

      const formData = new FormData();
      formData.append("file", file);

      // Async upload request targeting POST /api/v1/analyze?async_mode=true&mode=...
      const query = new URLSearchParams({
        async_mode: "true",
        mode,
      });
      const uploadUrl = `${this.analyzeUrl}?${query.toString()}`;
      const response = await fetch(uploadUrl, {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        let errDetail = `${response.status} ${response.statusText}`;
        try {
          const errJson = await response.json();
          if (errJson?.error?.message) {
            errDetail = errJson.error.message;
          } else if (
            errJson?.detail &&
            typeof errJson.detail === "object" &&
            "message" in errJson.detail
          ) {
            errDetail = String(
              (errJson.detail as { message: unknown }).message
            );
          } else if (errJson?.detail) {
            errDetail =
              typeof errJson.detail === "string"
                ? errJson.detail
                : JSON.stringify(errJson.detail);
          }
        } catch {
          // ignore JSON parse errors
        }
        throw new Error(`Analisis gagal (HTTP ${response.status}): ${errDetail}`);
      }

      const data = await response.json();

      // Graceful compatibility check: if backend answered synchronously with complete analysis
      if (
        data.status === "completed" &&
        data.metadata &&
        data.chords &&
        Array.isArray(data.chords)
      ) {
        options?.onTransportChange?.("sync");
        const normalized = this.normalizeResponse({
          ...(data as AnalysisResponse),
          analysis_mode: (data as AnalysisResponse).analysis_mode ?? mode,
        });
        const syncEvent = this.buildCompletedProgressEvent(
          normalized.job_id || `job_${Date.now()}`,
          normalized
        );
        options?.onProgressEvent?.(syncEvent);
        options?.onProgress?.(100, "Analysis complete!", syncEvent);
        return normalized;
      }

      // Asynchronous streaming mode: parse job_id and initial progress
      const jobId = data.job_id;
      if (!jobId) {
        throw new Error("Respons backend tidak valid: job_id tidak ditemukan.");
      }

      const initialEvent: JobProgressEvent = data.steps
        ? (data as JobProgressEvent)
        : this.buildInitialProgressEvent(
            jobId,
            data.message || "Job accepted for processing"
          );

      options?.onProgressEvent?.(initialEvent);
      options?.onProgress?.(
        initialEvent.overall_percent,
        initialEvent.message,
        initialEvent
      );

      const tracked = await this.trackJobProgress(jobId, initialEvent, options);
      return {
        ...tracked,
        analysis_mode: tracked.analysis_mode ?? mode,
      };
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener("abort", onExternalAbort);
      if (err instanceof Error && err.name === "AbortError") {
        if (externalSignal?.aborted && !timedOut) {
          const cancelErr = new Error("Analisis dibatalkan.");
          cancelErr.name = "AbortError";
          throw cancelErr;
        }
        throw new Error(
          `Permintaan analisis timeout setelah ${Math.round(
            timeoutMs / 1000
          )} detik. Pastikan server backend aktif lalu coba lagi.`
        );
      }
      if (err instanceof TypeError) {
        throw new Error(
          `Tidak dapat terhubung ke server backend (${this.httpBaseUrl}). Periksa apakah API aktif atau buka Demo Mode.`
        );
      }
      if (err instanceof Error) {
        throw err;
      }
      throw new Error("Gagal menganalisis audio pada server backend.");
    }
  }

  /**
   * Dual-Transport Real-Time Progress Streamer:
   * 1. Attempts WebSocket connection to ws://localhost:8000/ws/analyze/{job_id}
   * 2. Automatically falls back to HTTP Polling GET /api/v1/analyze/{job_id}/progress every 800ms
   */
  async trackJobProgress(
    jobId: string,
    initialEvent: JobProgressEvent | null,
    options?: AnalyzeOptions
  ): Promise<AnalysisResponse> {
    const pollInterval =
      options?.pollIntervalMs ||
      Number(process.env.ARPEGIA_ASYNC_POLL_INTERVAL_MS) ||
      800;

    return new Promise<AnalysisResponse>((resolve, reject) => {
      const signal = options?.signal;
      let isFinished = false;
      let pollingIntervalId: ReturnType<typeof setInterval> | null = null;
      let ws: WebSocket | null = null;
      let pollFailures = 0;

      const onAbort = () => {
        if (isFinished) return;
        isFinished = true;
        cleanup();
        const cancelErr = new Error("Analisis dibatalkan.");
        cancelErr.name = "AbortError";
        reject(cancelErr);
      };

      const cleanup = () => {
        signal?.removeEventListener("abort", onAbort);
        if (pollingIntervalId) {
          clearInterval(pollingIntervalId);
          pollingIntervalId = null;
        }
        if (ws) {
          try {
            ws.onopen = null;
            ws.onmessage = null;
            ws.onerror = null;
            ws.onclose = null;
            if (
              ws.readyState === WebSocket.OPEN ||
              ws.readyState === WebSocket.CONNECTING
            ) {
              ws.close();
            }
          } catch {
            // ignore socket close errors
          }
          ws = null;
        }
      };

      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener("abort", onAbort, { once: true });

      const handleSuccess = async (event: JobProgressEvent) => {
        if (isFinished) return;
        isFinished = true;
        cleanup();

        options?.onProgressEvent?.(event);
        options?.onProgress?.(100, event.message || "Analysis complete!", event);

        if (event.result) {
          resolve(this.normalizeResponse(event.result));
        } else {
          try {
            const fullData = await this.getAnalysisJob(jobId);
            resolve(this.normalizeResponse(fullData));
          } catch (fetchErr) {
            reject(fetchErr);
          }
        }
      };

      const handleFailure = (event: JobProgressEvent) => {
        if (isFinished) return;
        isFinished = true;
        cleanup();

        options?.onProgressEvent?.(event);
        options?.onProgress?.(
          event.overall_percent || 0,
          event.message || "Analysis failed",
          event
        );

        const errorMsg =
          typeof event.error === "object" &&
          event.error !== null &&
          "message" in event.error
            ? String((event.error as { message: unknown }).message)
            : event.message || "Pipeline processing failed";
        reject(new Error(errorMsg));
      };

      const handleEventFrame = (event: JobProgressEvent) => {
        if (isFinished) return;

        options?.onProgressEvent?.(event);
        options?.onProgress?.(event.overall_percent, event.message, event);

        if (event.status === "completed" || event.event === "job.completed") {
          handleSuccess(event);
        } else if (event.status === "failed" || event.event === "job.failed") {
          handleFailure(event);
        }
      };

      const startHttpPolling = () => {
        if (isFinished || pollingIntervalId) return;

        console.info(
          `[Arpegia API] Initiating HTTP polling fallback for job "${jobId}" (interval: ${pollInterval}ms)`
        );
        options?.onTransportChange?.("polling");

        const poll = async () => {
          if (isFinished) return;
          try {
            const res = await fetch(this.getProgressUrl(jobId), { signal });
            if (!res.ok) {
              pollFailures++;
              if (pollFailures > 12) {
                throw new Error(
                  `Polling failed with HTTP ${res.status}: ${res.statusText}`
                );
              }
              return;
            }
            pollFailures = 0;
            const frame: JobProgressEvent = await res.json();
            handleEventFrame(frame);
          } catch (pollErr: unknown) {
            pollFailures++;
            if (pollFailures > 12 && !isFinished) {
              isFinished = true;
              cleanup();
              reject(
                pollErr instanceof Error
                  ? pollErr
                  : new Error("HTTP polling fallback failed repeatedly")
              );
            }
          }
        };

        // Poll immediately then on scheduled interval
        poll();
        pollingIntervalId = setInterval(poll, pollInterval);
      };

      // Attempt WebSocket transport only when an explicit or localhost WS base URL is available
      const wsUrl = this.getWsUrl(jobId);
      if (!wsUrl) {
        startHttpPolling();
        return;
      }
      try {
        if (typeof WebSocket !== "undefined") {
          ws = new WebSocket(wsUrl);

          ws.onopen = () => {
            options?.onTransportChange?.("websocket");
            console.info(`[Arpegia API] WebSocket connected to ${wsUrl}`);
          };

          ws.onmessage = (messageEvent) => {
            try {
              const frame: JobProgressEvent = JSON.parse(messageEvent.data);
              handleEventFrame(frame);
            } catch (jsonErr) {
              console.warn(
                "[Arpegia API] WebSocket frame parsing error:",
                jsonErr
              );
            }
          };

          ws.onerror = (err) => {
            console.warn(
              "[Arpegia API] WebSocket error encountered, switching to HTTP polling:",
              err
            );
            if (!isFinished) {
              startHttpPolling();
            }
          };

          ws.onclose = (closeEvent) => {
            if (!isFinished) {
              console.info(
                `[Arpegia API] WebSocket closed (code ${closeEvent.code}), switching to HTTP polling.`
              );
              startHttpPolling();
            }
          };
        } else {
          startHttpPolling();
        }
      } catch (wsErr) {
        console.warn(
          "[Arpegia API] Failed to instantiate WebSocket, falling back to HTTP polling:",
          wsErr
        );
        startHttpPolling();
      }

      // Safety timeout: abort if pipeline takes longer than 180 seconds
      setTimeout(() => {
        if (!isFinished) {
          isFinished = true;
          cleanup();
          reject(
            new Error(
              `Pipeline analysis timed out after 180 seconds for job ${jobId}`
            )
          );
        }
      }, 180000);
    });
  }

  /**
   * GET /api/v1/analyze/{job_id}/progress — Poll Pipeline Progress (HTTP Fallback)
   */
  async pollJobProgress(jobId: string): Promise<JobProgressEvent> {
    const response = await fetch(this.getProgressUrl(jobId), {
      method: "GET",
    });

    if (!response.ok) {
      throw new Error(
        `Failed to fetch job progress (${response.status}: ${response.statusText})`
      );
    }

    return response.json();
  }

  /**
   * GET /api/v1/analyze/{job_id} — Retrieve an existing analysis job
   */
  async getAnalysisJob(jobId: string): Promise<AnalysisResponse> {
    const response = await fetch(
      `${this.analyzeUrl}/${encodeURIComponent(jobId)}`,
      {
        method: "GET",
      }
    );

    if (!response.ok) {
      throw new Error(
        `Failed to fetch job ${jobId} (${response.status}: ${response.statusText})`
      );
    }

    const rawData: AnalysisResponse = await response.json();
    return this.normalizeResponse(rawData);
  }

  /**
   * PUT /api/v1/analyze/{job_id}/tablature — Update Tablature & Regenerate ASCII Tab
   */
  async updateTablature(
    jobId: string,
    payload: TablatureUpdateRequest,
    currentAnalysis: AnalysisResponse,
    mockMode = false
  ): Promise<UpdateTablatureResult> {
    const optimisticAnalysis: AnalysisResponse = payload.arrangement_id
      ? {
          ...currentAnalysis,
          arrangements: (currentAnalysis.arrangements || []).map((arr) =>
            arr.arrangement_id === payload.arrangement_id
              ? {
                  ...arr,
                  tablature: applyTablatureUpdate(arr.tablature, payload),
                }
              : arr
          ),
        }
      : {
          ...currentAnalysis,
          tablature: applyTablatureUpdate(currentAnalysis.tablature, payload),
        };

    const envMock = process.env.NEXT_PUBLIC_USE_MOCK === "true";
    const isMock = typeof mockMode === "boolean" ? mockMode : envMock;
    if (isMock) {
      return {
        analysis: optimisticAnalysis,
        persistedToBackend: false,
        notice:
          "Updated tablature & regenerated ASCII tab locally (Mock Engine active).",
      };
    }

    try {
      const endpoint = `${this.analyzeUrl}/${encodeURIComponent(
        jobId
      )}/tablature`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);

      const response = await fetch(endpoint, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        let errDetail = `${response.status} ${response.statusText}`;
        try {
          const errJson = await response.json();
          if (errJson?.error?.message) {
            errDetail = errJson.error.message;
          }
        } catch {
          // ignore
        }
        throw new Error(errDetail);
      }

      const rawUpdated: AnalysisResponse = await response.json();
      return {
        analysis: this.normalizeResponse(rawUpdated),
        persistedToBackend: true,
        notice: `Saved tablature edits to backend (PUT /api/v1/analyze/${jobId}/tablature).`,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Backend unreachable";
      console.warn(
        `[Arpegia API] PUT /tablature fallback to optimistic state (${msg}).`
      );
      return {
        analysis: optimisticAnalysis,
        persistedToBackend: false,
        notice: `Offline fallback — edit saved locally only (NOT synced to backend: ${msg}).`,
      };
    }
  }

  /**
   * POST /api/v1/analyze/{job_id}/arrange — Generate Style & Fingerstyle Arrangement (Phase 3)
   */
  async generateArrangement(
    jobId: string,
    request: ArrangementRequest,
    currentAnalysis?: AnalysisResponse,
    mockMode = false
  ): Promise<GenerateArrangementResult> {
    const fallbackVariation = buildMockArrangementVariation(
      request,
      currentAnalysis
    );

    const envMock = process.env.NEXT_PUBLIC_USE_MOCK === "true";
    const isMock = typeof mockMode === "boolean" ? mockMode : envMock;

    if (isMock) {
      await new Promise((resolve) => setTimeout(resolve, 350));
      return {
        variation: fallbackVariation,
        persistedToBackend: false,
        notice: `Generated "${fallbackVariation.title}" via Phase 3 AI Arrangement Studio (Mock Engine).`,
      };
    }

    try {
      const endpoint = `${this.analyzeUrl}/${encodeURIComponent(
        jobId
      )}/arrange`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 20000);

      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          style: request.style,
          difficulty: request.difficulty,
          capo: request.capo ?? 0,
          tempo_scale: request.tempo_scale ?? 1.0,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        let errDetail = `${response.status} ${response.statusText}`;
        try {
          const errJson = await response.json();
          if (errJson?.error?.message) {
            errDetail = errJson.error.message;
          }
        } catch {
          // ignore
        }
        throw new Error(errDetail);
      }

      const rawVariation: ArrangementVariation = await response.json();
      const normalizedVariation: ArrangementVariation = {
        ...rawVariation,
        tablature: this.normalizeTablature(rawVariation.tablature),
      };

      return {
        variation: normalizedVariation,
        persistedToBackend: true,
        notice: `Synthesized "${normalizedVariation.title}" via POST /api/v1/analyze/${jobId}/arrange.`,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Backend unreachable";
      console.warn(
        `[Arpegia API] POST /arrange fallback to deterministic studio generator (${msg}).`
      );
      return {
        variation: fallbackVariation,
        persistedToBackend: false,
        notice: `Offline fallback — generated "${fallbackVariation.title}" locally (NOT AI backend processing: ${msg}).`,
      };
    }
  }

  /**
   * GET /api/v1/analyze/{job_id}/export?format=<fmt>&arrangement_id=<id>
   */
  async exportTablature(params: {
    jobId: string;
    format: ExportFormat;
    arrangementId?: string | null;
    activeTablature: TablatureData;
    analysis?: AnalysisResponse;
    activeTitle?: string;
    activeStyle?: string;
    mockMode?: boolean;
    skipBackend?: boolean;
  }): Promise<ExportTablatureResult> {
    const {
      jobId,
      format,
      arrangementId,
      activeTablature,
      analysis,
      activeTitle,
      activeStyle,
      mockMode = false,
      skipBackend = false,
    } = params;

    const envMock = process.env.NEXT_PUBLIC_USE_MOCK === "true";
    const isMock = typeof mockMode === "boolean" ? mockMode : envMock;

    const triggerFallback = (reason?: string): ExportTablatureResult => {
      const { blob, filename } = createClientFallbackExportBlob(
        format,
        activeTablature,
        {
          jobId,
          title: activeTitle || analysis?.metadata?.filename,
          style: activeStyle || "Original Transcription",
          arrangementId,
          songMetadata: analysis?.metadata,
        }
      );
      triggerBrowserDownload(blob, filename);
      const spec = getExportFormatSpec(format);
      return {
        filename,
        fromBackend: false,
        notice: reason
          ? `Offline fallback — exported ${spec.label} (${filename}) locally (${reason}).`
          : `Exported ${spec.label} (${filename}) via local Studio Exporter (Mock Mode).`,
      };
    };

    if (isMock || skipBackend) {
      return triggerFallback(
        skipBackend ? "Menggunakan salinan editor terbaru (belum tersimpan di server)" : undefined
      );
    }

    try {
      const query = new URLSearchParams({ format });
      if (arrangementId) {
        query.set("arrangement_id", arrangementId);
      }
      const endpoint = `${this.analyzeUrl}/${encodeURIComponent(
        jobId
      )}/export?${query.toString()}`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);

      const response = await fetch(endpoint, {
        method: "GET",
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`);
      }

      const blob = await response.blob();
      const spec = getExportFormatSpec(format);

      const disposition = response.headers.get("Content-Disposition") || "";
      const filenameMatch = disposition.match(/filename="?([^";]+)"?/i);
      const filename =
        filenameMatch?.[1] || `arpegia-${jobId}.${spec.ext}`;

      triggerBrowserDownload(blob, filename);
      return {
        filename,
        fromBackend: true,
        notice: `Downloaded ${spec.label} (${filename}) from GET /api/v1/analyze/${jobId}/export.`,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Backend offline";
      console.warn(
        `[Arpegia API] GET /export fallback to client generator (${msg}).`
      );
      return triggerFallback(`Backend offline: ${msg}`);
    }
  }

  /**
   * Phase 4: Simulates a realistic step-by-step animated progression through all 5 PipelineStepInfo stages
   * (0% -> 25% -> 40% -> 60% -> 85% -> 100% over ~2.5 seconds).
   */
  public async simulateMockPipeline(
    file: File,
    options?: AnalyzeOptions,
    notice?: string
  ): Promise<AnalysisResponse> {
    const jobId = `job_sim_${Date.now()}`;
    const stages = [
      {
        stage: "separating_stems" as PipelineStage,
        overallPercent: 25,
        stepPercent: 100,
        message: "Separating audio stems (Demucs)...",
        detail: "Isolating guitar & bass tracks with Demucs...",
      },
      {
        stage: "detecting_key_tempo" as PipelineStage,
        overallPercent: 40,
        stepPercent: 100,
        message: "Detecting musical key & tempo...",
        detail: "Detected G Major @ 105 BPM (confidence 0.95)",
      },
      {
        stage: "detecting_chords" as PipelineStage,
        overallPercent: 60,
        stepPercent: 100,
        message: "Recognizing chords & improvisations...",
        detail: "Identified 4 harmonic chords & jazz/neo-soul voicings",
      },
      {
        stage: "transcribing_tablature" as PipelineStage,
        overallPercent: 85,
        stepPercent: 100,
        message: "Transcribing guitar tablature...",
        detail: "Basic Pitch polyphonic extraction + Viterbi trellis dynamic programming",
      },
      {
        stage: "generating_arrangement" as PipelineStage,
        overallPercent: 100,
        stepPercent: 100,
        message: notice || "Generating fingerstyle arrangement...",
        detail: "Synthesizing fingerstyle solo arrangement with alternating thumb bass",
      },
    ];

    // Initial 0% snapshot
    const initialSteps: PipelineStepInfo[] = CANONICAL_PIPELINE_STAGES.map(
      (s, idx) => ({
        stage: s.stage,
        label: s.label,
        status: idx === 0 ? "in_progress" : "pending",
        progress_percent: 0,
        detail: idx === 0 ? "Preparing Demucs audio separation..." : null,
      })
    );

    const startEvent: JobProgressEvent = {
      event: "job.progress",
      job_id: jobId,
      status: "processing",
      current_stage: "separating_stems",
      overall_percent: 0,
      message: "Initializing AI pipeline...",
      steps: initialSteps,
      updated_at: new Date().toISOString(),
      result: null,
      error: null,
    };

    options?.onProgressEvent?.(startEvent);
    options?.onProgress?.(0, startEvent.message, startEvent);

    // 5 stages * 500ms = 2500ms (~2.5 seconds)
    const delayPerStage = 500;

    for (let i = 0; i < stages.length; i++) {
      await new Promise((resolve) => setTimeout(resolve, delayPerStage));
      if (options?.signal?.aborted) {
        const cancelErr = new Error("Analisis dibatalkan.");
        cancelErr.name = "AbortError";
        throw cancelErr;
      }
      const current = stages[i];

      const currentSteps: PipelineStepInfo[] = CANONICAL_PIPELINE_STAGES.map(
        (s, sIdx) => {
          if (sIdx < i) {
            return {
              stage: s.stage,
              label: s.label,
              status: "completed",
              progress_percent: 100,
              detail: stages[sIdx].detail,
            };
          } else if (sIdx === i) {
            return {
              stage: s.stage,
              label: s.label,
              status: i === stages.length - 1 ? "completed" : "in_progress",
              progress_percent: current.stepPercent,
              detail: current.detail,
            };
          } else {
            return {
              stage: s.stage,
              label: s.label,
              status: "pending",
              progress_percent: 0,
              detail: null,
            };
          }
        }
      );

      const isLast = i === stages.length - 1;
      const completedResult: AnalysisResponse = {
        ...MOCK_ANALYSIS_RESPONSE,
        job_id: jobId,
        analysis_mode: options?.mode ?? "fast_chords",
        metadata: {
          ...MOCK_ANALYSIS_RESPONSE.metadata,
          filename: file.name || "uploaded_audio.mp3",
        },
      };
      const normalizedResult = this.normalizeResponse(completedResult);

      const event: JobProgressEvent = {
        event: isLast ? "job.completed" : "job.progress",
        job_id: jobId,
        status: isLast ? "completed" : "processing",
        current_stage: isLast ? "completed" : current.stage,
        overall_percent: current.overallPercent,
        message: current.message,
        steps: currentSteps,
        updated_at: new Date().toISOString(),
        result: isLast ? normalizedResult : null,
        error: null,
      };

      options?.onProgressEvent?.(event);
      options?.onProgress?.(current.overallPercent, current.message, event);

      if (isLast) {
        return normalizedResult;
      }
    }

    return this.normalizeResponse({
      ...MOCK_ANALYSIS_RESPONSE,
      job_id: jobId,
      metadata: {
        ...MOCK_ANALYSIS_RESPONSE.metadata,
        filename: file.name || "uploaded_audio.mp3",
      },
    });
  }

  /**
   * Phase 5: Retrieve all 5 guitar tuning presets with exact physical target frequencies
   * (GET /api/v1/tuner/presets) with built-in canonical offline fallback.
   */
  async getTuningPresets(referenceA4Hz = 440.0): Promise<TuningPreset[]> {
    try {
      const url = `${this.httpBaseUrl}/api/v1/tuner/presets?reference_a4_hz=${referenceA4Hz}`;
      const res = await fetch(url, { method: "GET" });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          return data as TuningPreset[];
        }
      }
    } catch {
      // Backend unavailable; graceful fallback
    }
    return CANONICAL_TUNING_PRESETS;
  }

  /**
   * Phase 5: Stateless single frame real-time chord detection (POST /api/v1/live/detect-chord)
   * with automatic client-side chroma template matching fallback.
   */
  async detectLiveChord(
    frame: LiveChordFrameRequest
  ): Promise<LiveChordDetectionResult> {
    try {
      const url = `${this.httpBaseUrl}/api/v1/live/detect-chord`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(frame),
      });
      if (res.ok) {
        const data = await res.json();
        return data as LiveChordDetectionResult;
      }
    } catch {
      // Network/server offline; client template matching fallback
    }
    return matchChromaToChord(frame.chroma || []);
  }

  /**
   * AI Stem Separation using Meta AI HTDemucs 6s (POST /api/v1/stems/separate)
   * Produces 6 true isolated neural stems: vocals, guitar, drums, bass, piano, other,
   * plus pre-rendered karaoke (no vocals) and backing track (no guitar).
   */
  async separateStems(file: File): Promise<{
    job_id: string;
    status: string;
    model: string;
    duration: number;
    stems: Record<string, string>;
  }> {
    const formData = new FormData();
    formData.append("file", file);

    const response = await fetch(`${this.httpBaseUrl}/api/v1/stems/separate`, {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(
        err.detail || `Stem separation failed with status ${response.status}`
      );
    }

    const data = await response.json();
    return data;
  }

  getStemDownloadUrl(relativeUrl: string): string {
    if (relativeUrl.startsWith("http://") || relativeUrl.startsWith("https://")) {
      return relativeUrl;
    }
    return `${this.httpBaseUrl}${relativeUrl}`;
  }

  /**
   * GET /api/v1/chords-lyrics/search?q=<query>
   * Search curated verified chord+lyrics and live LRCLIB lyrics with chord enrichment.
   */
  async searchLyricsChords(
    query: string,
    signal?: AbortSignal
  ): Promise<ChordLyricsSearchResponse> {
    const endpoint = `${this.httpBaseUrl}/api/v1/chords-lyrics/search?q=${encodeURIComponent(
      query
    )}`;
    const response = await fetch(endpoint, { method: "GET", signal });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(
        err.detail || `Pencarian lirik gagal (${response.status}: ${response.statusText})`
      );
    }
    return (await response.json()) as ChordLyricsSearchResponse;
  }

  /**
   * GET /api/v1/chords-lyrics/suggest?q=<query>&limit=<limit>
   * Fast autocomplete/typeahead song & artist suggestions with AbortSignal support.
   */
  async suggestLyricsSongs(
    query: string,
    limit = 8,
    signal?: AbortSignal
  ): Promise<ChordLyricsSuggestResponse> {
    const trimmed = query.trim();
    if (!trimmed) {
      return {
        query,
        suggestions: [],
      };
    }

    const params = new URLSearchParams({
      q: trimmed,
      limit: String(limit),
    });
    const endpoint = `${this.httpBaseUrl}/api/v1/chords-lyrics/suggest?${params.toString()}`;
    const response = await fetch(endpoint, { method: "GET", signal });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(
        err.detail ||
          `Saran pencarian gagal (${response.status}: ${response.statusText})`
      );
    }
    return (await response.json()) as ChordLyricsSuggestResponse;
  }

  /**
   * POST /api/v1/chords-lyrics/translate
   * Translate song lyrics line-by-line while preserving chord tokens.
   */
  async translateLyricsChords(
    payload: LyricsTranslateRequest,
    signal?: AbortSignal
  ): Promise<LyricsTranslateResponse> {
    const endpoint = `${this.httpBaseUrl}/api/v1/chords-lyrics/translate`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: payload.content,
        target_lang: payload.target_lang ?? "id",
        source_lang: payload.source_lang ?? "auto",
      }),
      signal,
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(
        err.detail || `Gagal menerjemahkan lirik (${response.status}: ${response.statusText})`
      );
    }
    return (await response.json()) as LyricsTranslateResponse;
  }

  /**
   * GET /api/v1/chords-lyrics/youtube?q=<query>
   * Resolve most relevant YouTube video ID and nocookie embed URL for a song query.
   */
  async resolveLyricsYouTubeVideo(
    query: string,
    signal?: AbortSignal
  ): Promise<YouTubeResolveResponse> {
    const trimmed = query.trim();
    if (!trimmed) {
      return {
        success: false,
        query,
        video_id: null,
        youtube_url: null,
        embed_url: null,
        title: null,
        source: "youtube",
      };
    }

    const endpoint = `${this.httpBaseUrl}/api/v1/chords-lyrics/youtube?q=${encodeURIComponent(
      trimmed
    )}`;
    const response = await fetch(endpoint, { method: "GET", signal });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(
        err.detail ||
          `YouTube resolve failed (${response.status}: ${response.statusText})`
      );
    }
    return (await response.json()) as YouTubeResolveResponse;
  }

  /**
   * POST /api/v1/chords-lyrics/romaji
   * Offline Japanese-to-Romaji transliteration preserving [Chord] and section tags.
   */
  async transliterateLyricsToRomaji(
    payload: string | RomajiTransliterateRequest,
    signal?: AbortSignal
  ): Promise<RomajiTransliterateResponse> {
    const content = typeof payload === "string" ? payload : payload.content;
    const body: RomajiTransliterateRequest = { content };

    const endpoint = `${this.httpBaseUrl}/api/v1/chords-lyrics/romaji`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(
        err.detail ||
          `Romaji transliteration failed (${response.status}: ${response.statusText})`
      );
    }
    return (await response.json()) as RomajiTransliterateResponse;
  }
}

export const api = new ArpegiaApiClient();

export async function suggestLyricsSongs(
  query: string,
  limit = 8,
  signal?: AbortSignal
): Promise<ChordLyricsSuggestResponse> {
  return api.suggestLyricsSongs(query, limit, signal);
}

export async function resolveLyricsYouTubeVideo(
  query: string,
  signal?: AbortSignal
): Promise<YouTubeResolveResponse> {
  return api.resolveLyricsYouTubeVideo(query, signal);
}

export async function transliterateLyricsToRomaji(
  payload: string | RomajiTransliterateRequest,
  signal?: AbortSignal
): Promise<RomajiTransliterateResponse> {
  return api.transliterateLyricsToRomaji(payload, signal);
}
