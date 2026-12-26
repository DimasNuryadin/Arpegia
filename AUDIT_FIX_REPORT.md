# Arpegia — Audit Fix Report

Date: 2026-12-26  
Base commit: `aa9792e`  
Audit reference: [Audit-Arpegia.md](./Audit-Arpegia.md)

All confirmed **P0** and **P1** findings from `Audit-Arpegia.md` have been independently reproduced, covered with regression tests, fixed without UI redesign or feature removal, and verified across backend, frontend, TypeScript, ESLint, and production build checks. No commits or pushes were made to GitHub.

---

## 1. Verified Findings & Classification

| ID | Priority | Finding | Classification | Verification Evidence |
| --- | --- | --- | --- | --- |
| 1 | P0 | Lite profile crashes on startup (`ModuleNotFoundError: torch`) & missing `langgraph` in `requirements-lite.txt` | **Confirmed** | Importing `app.main` with `torch`/`torchaudio`/`demucs` blocked in `sys.modules` raised `ModuleNotFoundError: import of torch halted; None in sys.modules`. |
| 2 | P0 | Synthesized tablature disguised as transcription; silent `N` emits 4 notes; empty list emits 4 notes; `G` special-cased to 1 bar; 32-segment cap; fake 92% confidence; empty arrangements replaced by demo | **Confirmed** | Reproduced verbatim: `N` (1 seg) → 1 bar, 4 notes; `D` (0 seg) → 1 bar, 4 notes (2.4s); `G` (40 seg) → 1 bar (2.0s); `D` (40 seg) → 32 bars (64.0s). |
| 3 | P0 | Variation edits only update React state; exports fetch stale server copy via `GET` | **Confirmed** | `StudioContext.tsx` `handleUpdateTablature` returned early without backend sync when `activeArrangementId` was set; `PUT /tablature` did not accept `arrangement_id`. |
| 4 | P1 | 41/168 chord voicings incorrect (17 out-of-chord tones, 24 missing 6ths); lyric lines transposed as chords (`"Aku Bisa"` → `"Bku C#isa"`) | **Confirmed** | Reproduced verbatim with Node 24: `17` out-of-chord tones (`Fsus2`, `F#sus2`, `Gsus2`, `G#sus2`, `Gsus4`, 10 `add9`, `Fdim7`, `A#dim7`), `24` missing 6ths (all `6` & `m6`), `"Aku Bisa"` → `"Bku C#isa"`. |
| 5 | P1 | Cancel/reset does not abort active upload/polling/WS or ignore stale responses | **Confirmed** | `handleReset` cleared UI state without `AbortController` or monotonic request ID gating in `StudioContext.tsx` and `api.ts`. |
| 6 | P1 | Sync stem separation in async handler; unbounded temp WAV & in-memory job growth; path traversal risk; compose spins up unused/no-op services; missing `npm test` script | **Confirmed** | Verified directly in `stems.py`, `stem_service.py`, `analyzer_service.py`, `docker-compose.yml`, and `apps/web/package.json`. |

---

## 2. Root Cause Analysis

1. **Lite vs Full Dependencies (`P0`)**
   - `apps/api/app/api/v1/__init__.py` unconditionally imported `stems.py`, which imported `stem_service.py`.
   - `stem_service.py` performed top-level eager imports of `torch`, `torchaudio`, and `demucs`.
   - `services/audio-engine/engine/orchestrator.py` imports `langgraph`, which was absent from `apps/api/requirements-lite.txt`.

2. **Transcription Source & Silent/Empty/Long Segments (`P0`)**
   - `synthesize_tablature()` in `apps/api/app/services/analyzer_service.py` contained a legacy `if not chords or chords[0].chord == "G":` shortcut, did not handle `N` (no-chord/silence), and truncated `chords[:32]`.
   - `synthesize_chord_diagrams()` fabricated `["G", "Em", "C", "D"]` when no chords were present.
   - `TablatureData` lacked a `source` field, `StudioContext.tsx` hardcoded `"Original Transcription Tab"`, `averageConfidence` defaulted to `0.92` for empty chords, and `api.ts` `normalizeResponse` injected `DEFAULT_FINGERSTYLE_ARRANGEMENT` when `arrangements` was empty.

3. **Editor vs Export Desynchronization (`P0`)**
   - `StudioContext.tsx` skipped `api.updateTablature` when `activeArrangementId` was non-null.
   - `TablatureUpdateRequest` and `analyzer_service.update_tablature` had no `arrangement_id` field.
   - `api.ts` `updateTablature` optimistic fallback always modified `currentAnalysis.tablature` instead of the target arrangement.
   - `api.ts` `exportTablature` always fetched from the server even when local edits had failed to persist.

4. **Chord Voicing Intervals & Lyric Transposition (`P1`)**
   - `OPEN_CHORD_VOICINGS.Gsus4` played fret 2 on string 5 (`B`, the major 3rd).
   - E-shape movable `sus2` played fret `f` on string 3 (major 3rd).
   - `isDom7` matched `quality.includes("9")`, causing `add9` chords to include a flat 7th.
   - `6` and `m6` had no dedicated voicing branches, falling back to plain major/minor triads.
   - `dim7` had an incorrect `if (f <= 1)` branch for `Fdim7` and `A#dim7`.
   - `CHORD_TOKEN_RE` allowed arbitrary lowercase letters (`[a-z0-9#b+-]*`) after `A–G`, causing Indonesian/English words like `"Aku"`, `"Bisa"`, `"Cinta"`, and `"Dia"` to be transposed as chords.

5. **Cancellation, Race Conditions & Stale State (`P1`)**
   - `api.analyzeAudio`, `trackJobProgress` (WebSocket + HTTP polling), and `simulateMockPipeline` accepted no `AbortSignal`.
   - `StudioContext.tsx` had no request generation ID to discard late-arriving progress or completion callbacks after Cancel, Demo, Preset load, or a newer upload.

6. **Resource Management, Operational Hardening & Web Tests (`P1`)**
   - `POST /api/v1/stems/separate` ran blocking neural separation synchronously on the FastAPI event loop without size streaming limits or concurrency bounds.
   - `stem_service.storage_dir` accumulated WAV directories indefinitely, and `download_stem` did not validate resolved paths against `storage_dir`.
   - `AnalyzerService._jobs` / `_progress_registry` had no TTL or max-size eviction.
   - `docker-compose.yml` unconditionally started `postgres`, `redis`, and the no-op `audio-engine` container even for lightweight deployments.
   - `apps/web/package.json` had no `"test"` script, and three library files used value imports for TypeScript-only interfaces, preventing Node 24 native test execution.

---

## 3. Files Modified & Added

### Modified (17 files)
- `apps/api/requirements-lite.txt` — added `langgraph>=0.2.0`
- `apps/api/app/services/stem_service.py` — lazy optional `torch`/`torchaudio`/`demucs` imports, `is_available()`, `StemSeparationUnavailableError`, TTL cleanup (`cleanup_expired_stems`)
- `apps/api/app/api/v1/endpoints/stems.py` — added `GET /api/v1/stems/status`, `503` guard in Lite mode, chunked upload size limit, `asyncio.Semaphore(1)` + `asyncio.to_thread()`, path traversal protection on `download_stem`
- `apps/api/app/schemas/analysis.py` — added `TablatureSource`, `TablatureData.source`, `TablatureUpdateRequest.arrangement_id`
- `apps/api/app/services/analyzer_service.py` — removed `G` shortcut and `[:32]` cap, made `N` emit rest measures with 0 notes, empty lists return empty tab/diagrams, labeled `source`, added `arrangement_id` editing support in `update_tablature`, added bounded TTL/size eviction in `save_job`
- `apps/api/app/services/export_service.py` — added `# Source: ...` header to ASCII tab export
- `apps/api/tests/test_analyze.py` — updated `test_analyze_valid_wav` to use chorded WAV (`create_synthetic_chord_wav_bytes`) instead of pure silence
- `apps/web/src/types/index.ts` — mirrored `TablatureSource`, `TablatureData.source`, `TablatureUpdateRequest.arrangement_id`
- `apps/web/src/lib/chord-transposer.ts` — fixed `Gsus4`, E-shape `sus2`, `add9`, `6`, `m6`, `dim7` voicings; tightened `CHORD_TOKEN_RE`
- `apps/web/src/lib/api.ts` — stopped injecting fake `DEFAULT_FINGERSTYLE_ARRANGEMENT` for empty arrays; added `AbortSignal` support to `analyzeAudio`/`trackJobProgress`/`simulateMockPipeline`; fixed `updateTablature` optimistic fallback for `arrangement_id`; added `skipBackend` export guard; removed unused import
- `apps/web/src/context/StudioContext.tsx` — added `activeRequestIdRef` + `AbortController` cancellation/stale guards; synced arrangement edits to backend with `unsavedTabKeys` tracking (`"Belum tersimpan"` notice + local export fallback); truthful `activeTabTitle` and `0` confidence for empty chords
- `apps/web/src/components/MetadataCard.tsx` — display `"—"` instead of `0%` when `chordsCount === 0`
- `apps/web/src/lib/tab-utils.ts` — converted type-only imports to `import type`
- `apps/web/src/lib/chord-dsp.ts` — converted type-only imports to `import type`
- `apps/web/src/lib/synth.ts` — converted type-only imports to `import type`
- `apps/web/package.json` — added `"test"` script running all web unit & regression tests natively in Node 24
- `docker-compose.yml` — gated `audio-engine`, `postgres`, and `redis` behind `profiles: ["full"]` and removed mandatory `depends_on` from `api`

### Added (3 files)
- `apps/api/tests/test_audit_regressions.py` — 6 backend regression tests for Findings 1, 2, 3, and 6
- `apps/web/src/lib/__tests__/audit-regressions.test.ts` — 4 web regression tests for Finding 4
- `apps/web/scripts/ts-loader.mjs` — lightweight zero-dependency Node 24 ESM resolver hook for `.ts` and directory index imports

---

## 4. Implementation Summary

- **Lite deployment**: `StemSeparatorService` checks `importlib.util.find_spec` without importing PyTorch/Demucs at module load. `GET /api/v1/stems/status` exposes `{ available, profile, model, device, reason }`. `POST /api/v1/stems/separate` returns HTTP `503` in Lite mode and executes in a bounded worker thread in Full mode.
- **Tablature truthfulness**: `synthesize_tablature` produces rest measures (`notes=[]`) for `N` segments, empty `TablatureData(source="none")` for empty chord lists, and scales cleanly beyond 32 segments including songs starting on `G`. `StudioContext.tsx` labels `Practice Pattern`, `Audio Transcription`, `Demo Sample`, and `No Tablature` distinctly.
- **Editor-to-export sync**: `PUT /api/v1/analyze/{job_id}/tablature` now accepts `arrangement_id` and recomputes MIDI, note names, and ASCII tab on the target variation. The frontend tracks `unsavedTabKeys` per tab and exports directly from the visible `activeTablature` whenever backend sync fails or is offline.
- **Chord voicings & lyric transpose**: All 168 tested chords (12 roots × 14 qualities) plus flat enharmonics produce strictly in-chord pitch classes and include the major 6th on all `6`/`m6` shapes. `CHORD_TOKEN_RE` rejects ordinary words while keeping slash chords, `Bm7(b5)`, `F#m7b5`, and ChordPro inline syntax intact.
- **Cancellation & stale state**: Every upload, demo run, preset switch, or reset increments `activeRequestIdRef` and aborts the active `AbortController` (propagated to `fetch`, HTTP polling, WebSocket, and mock simulation). All state writes are gated by `requestId === activeRequestIdRef.current`.
- **Resource cleanup & Compose**: `cleanup_expired_stems()` removes expired WAV directories; `download_stem` rejects path traversal; `AnalyzerService.save_job()` evicts expired/excess in-memory jobs (max 200, TTL 6h); `docker-compose.yml` uses `profiles: ["full"]` for optional heavy services.

---

## 5. Verification Results (Before vs After)

| Check | Before Fixes | After Fixes |
| --- | --- | --- |
| Lite import without `torch`/`torchaudio`/`demucs` | Failed (`ModuleNotFoundError`) | **Passed** (`LITE_IMPORT_OK`) |
| Fallback tablature (`N`, empty, 40×`G`, 40×`D`) | 4 bugs (fake notes, 1-bar `G`, 32-bar cap) | **Passed** (0 notes on `N`, empty on `[]`, 40 bars / 80s on both `G` and `D`) |
| Chord voicing audit (12 roots × 14 qualities) | Failed (17 out-of-chord, 24 missing 6ths) | **Passed** (0 out-of-chord, 0 missing 6ths, flat spellings verified) |
| Lyric transpose (`"Aku Bisa"`, `"Cinta"`, `"Dia"`) | Failed (`"Bku C#isa"`, `"Dinta"`, `"Eia"`) | **Passed** (all preserved as `plain`; `G/B`→`A/C#`, `Bm7(b5)`→`C#m7(b5)`) |
| Variation edit (fret 3→5) synced to exports | Failed (stale fret 3 downloaded) | **Passed** (ASCII, MusicXML `<fret>5</fret>`, MIDI, PDF verified) |
| Web unit & regression tests (`npm test`) | No script; failed without loader | **33 / 33 passed** |
| TypeScript check (`npx tsc --noEmit`) | — | **0 errors** |
| ESLint (`npm run lint`) | — | **0 errors, 9 pre-existing warnings** (unused import warning in `api.ts` removed) |
| Next.js production build (`npm run build`) | — | **Passed** (15/15 static routes compiled) |
| Backend API pytest (`apps/api/tests`) | 69 passed | **75 / 75 passed** (69 existing + 6 new regression tests; `test_analyze_valid_wav` updated to send chorded WAV) |
| Audio-engine pytest (`services/audio-engine/tests`) | 63 passed, 7 failed (pre-existing `fast_chords` default vs older tests) | Unchanged (noted under Unresolved Items) |

---

## 6. Unresolved Items (Out of Scope / Pre-Existing)

1. **7 pre-existing failures in `services/audio-engine/tests`**: Older Phase 2/3/4 tests expect `run_pipeline()` to default to `full` mode (Demucs + tablature + arrangements), whereas `run_pipeline()` currently defaults to `fast_chords`. These were left untouched to avoid altering unrelated test expectations or pipeline defaults.
2. **Persistent backend storage across restarts**: Jobs are still stored in memory (now bounded by TTL/max-size eviction). Adding PostgreSQL/SQLite persistence is a larger architectural change deferred beyond this bugfix pass.
3. **Audio-engine microservice worker**: `Dockerfile.audio-engine` remains a placeholder container because the API invokes `services/audio-engine` directly in-process. It is now gated behind `docker compose --profile full`.
4. **Live microphone / real guitar accuracy**: Unit and DSP tests use synthetic signals. Measuring chord/tab accuracy against annotated real guitar recordings requires a labeled audio dataset.

---

## 7. Remaining Regression Risks

- **Fast-mode UX messaging**: Backend `fast_chords` still returns a clearly labeled `practice_pattern` tablature derived from detected chords when full transcription is skipped. While now truthfully titled and exported with `# Source: Practice Pattern`, users may still benefit from a UI toggle to request full transcription directly from the results screen.
- **Node 24 `--experimental-transform-types`**: `apps/web/package.json`'s `npm test` uses Node 24's experimental transform flag solely to run `constructor(private readonly hooks?: ...)` in `synth.ts`. Re-check when upgrading Node major versions.
- **Pre-existing ESLint warnings**: 9 warnings remain in unrelated files (`AudioConverterStudio.tsx`, `OnlineTabExplorer.tsx`, `TabReaderStudio.tsx`).
