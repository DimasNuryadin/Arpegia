# Arpegia — Audit Fix Report V2 (Phase 1B Remediation)

Date: 2026-12-26  
Base commit: `9b30e51`  
External re-audit reference: [audit-ulang/Audit-Ulang-Arpegia.md](./audit-ulang/Audit-Ulang-Arpegia.md)  
Previous report: [AUDIT_FIX_REPORT.md](./AUDIT_FIX_REPORT.md)

All 6 remaining P0 and P1 findings from `audit-ulang/Audit-Ulang-Arpegia.md` have been independently reproduced, fixed without weakening assertions or changing public defaults, verified inside a **genuinely clean Lite Python virtual environment**, and tested across API, audio-engine, React/JSDOM, TypeScript, ESLint, and Next.js production build. No commits or pushes were made to GitHub.

---

## 1. Before vs After Verification Matrix

| Check | Before (`9b30e51`) | After (Phase 1B) |
| --- | --- | --- |
| Clean Lite venv (`requirements-lite.txt` only) | Failed (`ModuleNotFoundError: pykakasi`) | **Passed** (`CLEAN_LITE_VENV_IMPORT_OK`, `stem_service.is_available() == False`) |
| `audit-ulang/test_api_recheck.py` | 1 / 7 passed (6 failed) | **7 / 7 passed** |
| `audit-ulang/studio-recheck.test.mjs` | 1 / 5 passed (4 failed) | **5 / 5 passed** |
| `apps/api/tests` | 75 / 75 passed | **75 / 75 passed** (see note on `test_phase4_progress.py`) |
| `services/audio-engine/tests` | 63 / 70 passed (7 failed) | **70 / 70 passed** |
| `apps/web` `npm test` | 33 / 33 passed | **33 / 33 passed** |
| TypeScript (`npx tsc --noEmit`) | 0 errors | **0 errors** |
| ESLint (`npm run lint`) | 0 errors, 9 warnings | **0 errors** on modified files (`react-hooks/refs` fixed); 9 pre-existing warnings elsewhere |
| Next.js production build (`npm run build`) | 15/15 static routes | **15/15 static routes compiled** |

---

## 2. Findings Remediated & Exact Changes

### P0 · #1 — Lite Startup Failure (`pykakasi`)
- **Root cause:** `apps/api/app/services/chords_lyrics_service.py` eagerly imported `pykakasi`, which was missing from `apps/api/requirements-lite.txt`.
- **Fix:**
  - Added `pykakasi>=2.3.0` to `apps/api/requirements-lite.txt`.
  - Made `pykakasi` import lazy/optional in `apps/api/app/services/chords_lyrics_service.py` so startup succeeds even if `pykakasi` is absent, raising a clear `RuntimeError` only when transliteration is invoked.
- **Proof:** Created a fresh Python 3.11 venv (`uv venv`) with **only** `apps/api/requirements-lite.txt` (zero PyTorch/Demucs), verified `CLEAN_LITE_VENV_IMPORT_OK` and `stem_service.is_available() == False`. Also verified import with `torch`, `torchaudio`, `demucs`, and `pykakasi` all blocked in `sys.modules`.

### P0 · #2 — Offline Edit Data Loss & Stale Response Overwrites
- **Root cause:**
  - `StudioContext.handleUpdateTablature` sent only the latest single-note patch and unconditionally replaced state with the server response. An offline edit (`[5, 2]`) followed by a successful edit (`b` → 4) reverted the tab to `[3, 4]`.
  - No job-epoch or revision guard existed on `PUT /tablature` or `POST /arrange`, so a delayed response from song A could overwrite a newly loaded preset B.
- **Fix (`apps/web/src/context/StudioContext.tsx`):**
  - Added `analysisDataRef` (synced via `useEffect`, ESLint `react-hooks/refs` clean), `activeSessionEpochRef`, `tabSyncRevisionRef`, and `unsavedTabKeysRef`.
  - When a tab has pending prior unsaved edits (`unsavedTabKeysRef.current[syncKey]`), `handleUpdateTablature` sends the **full current** `{ tuning, capo, difficulty, measures, arrangement_id? }` snapshot so offline edits (`[5, 2]` → `[5, 4]`) are preserved end-to-end.
  - Guarded both `handleUpdateTablature` and `handleGenerateArrangement` against stale responses if the user switched songs/presets, reset, or issued a newer revision while the request was in flight.
- **Proof:** `audit-ulang/studio-recheck.test.mjs` — **5 / 5 passed**, including offline edit survival (`[5, 4]`) and delayed `PUT` not replacing a newly selected preset.

### P1 · #3 — Silent Audio Producing Notes in Arrangements, MIDI, and ASCII
- **Root cause:**
  - `synthesize_arrangement_variation` substituted demo `["G", "Em", "C", "D"]` chords on empty/silent input, truncated to `[:4]`, and generated notes even for `"N"` segments.
  - `_parse_engine_arrangements` always synthesized a default Fingerstyle arrangement even when all chords were `"N"`.
  - `services/audio-engine/engine/exporters.py` `export_to_midi_bytes` injected a fallback `midi: 43` note when `notes` was empty, and `export_to_ascii` injected `"C -> G -> Am -> F"` and lacked the `Source` header line.
- **Fix:**
  - `apps/api/app/services/analyzer_service.py`: removed demo chord fallback and `[:4]` cap from `synthesize_arrangement_variation`; emitted rest measures (`notes=[]`) for `"N"` segments; set `source="practice_pattern"` or `"none"`; `_parse_engine_arrangements` only synthesizes a default variation when at least one playable non-`"N"` chord exists.
  - `services/audio-engine/engine/exporters.py`: removed fallback `midi: 43` note in `export_to_midi_bytes`; changed empty chord progression in `export_to_ascii` to `"None"`; added `Source : <label>` header so ASCII exports always disclose `Practice Pattern`, `Audio Transcription`, `Demo Sample`, or `None (no notes)`.
  - `apps/api/tests/test_phase4_progress.py`: updated `test_sync_mode_backward_compatibility` to upload a C-major triad WAV instead of digital silence (`b"\x00\x00"`), keeping every assertion intact.
- **Proof:** `audit-ulang/test_api_recheck.py` silence tests (primary tab, arrangement, MIDI, ASCII chord placeholder, ASCII source disclosure) — all **passed**.

### P1 · #4 — Inconsistent Tablature `source` Metadata
- **Root cause:** Demo presets in `mock-data.ts` omitted `source: "demo"`, causing `StudioContext.activeTabTitle` to label them `"Audio Transcription"`. `applyTablatureUpdate` in `tab-utils.ts` dropped `source` when returning the updated object.
- **Fix:**
  - `apps/web/src/lib/mock-data.ts`: added `source: "demo"` to `MOCK_ANALYSIS_RESPONSE`, preset tracks, and default arrangements, and `source: "practice_pattern"` to `buildMockArrangementVariation`.
  - `apps/web/src/lib/tab-utils.ts`: preserved `currentTab.source` in `applyTablatureUpdate`.
- **Proof:** Both source assertions in `audit-ulang/studio-recheck.test.mjs` — **passed**.

### P1 · #5 — Expired Jobs & Failed Progress Events Never Evicted
- **Root cause:** `_evict_stale_jobs_locked()` only ran inside `save_job()` and only checked `_job_timestamps`, so expired jobs remained readable before the next save and failed events accumulated indefinitely without TTL or cap.
- **Fix (`apps/api/app/services/analyzer_service.py`):**
  - Added `_progress_timestamps` updated in `update_job_progress`.
  - Extended `_evict_stale_jobs_locked()` to evict expired `completed`/`failed` entries from `_progress_registry` (never touching active `queued`/`processing` jobs) and cap terminal progress snapshots at `MAX_STORED_JOBS` (200).
  - Called `_evict_stale_jobs_locked()` under lock in `get_job`, `get_progress`, and `has_job_or_progress`.
- **Proof:** `test_failed_events_expire` and `test_expired_result_without_new_save` in `audit-ulang/test_api_recheck.py` — **passed**.

### P1 · #6 — Audio-Engine Tests Aligned with `mode="full"`
- **Root cause:** 6 legacy Phase 2/3/4 tests expected full Demucs/tablature/arrangement output while calling `run_pipeline()` without `mode="full"` (the public default is `fast_chords`), and `test_mocked_demucs_execution_and_harmonic_mix` didn't mock `_separate_in_process` when Demucs was installed locally.
- **Fix:** Passed `mode="full"` explicitly in those full-pipeline tests without changing `run_pipeline()` defaults or weakening any assertion. Mocked `_separate_in_process` to return `None` in `test_mocked_demucs_execution_and_harmonic_mix`.
- **Files updated:**
  - `services/audio-engine/tests/test_ml_pipeline_and_viterbi.py`
  - `services/audio-engine/tests/test_phase2_guitar_intelligence.py`
  - `services/audio-engine/tests/test_phase3_arrangements_and_exporters.py`
  - `services/audio-engine/tests/test_phase4_progress_callbacks.py`
- **Proof:** `services/audio-engine/tests` — **70 / 70 passed**.

---

## 3. Files Modified in Phase 1B

- `apps/api/requirements-lite.txt`
- `apps/api/app/services/chords_lyrics_service.py`
- `apps/api/app/services/analyzer_service.py`
- `apps/api/tests/test_phase4_progress.py`
- `services/audio-engine/engine/exporters.py`
- `services/audio-engine/tests/test_ml_pipeline_and_viterbi.py`
- `services/audio-engine/tests/test_phase2_guitar_intelligence.py`
- `services/audio-engine/tests/test_phase3_arrangements_and_exporters.py`
- `services/audio-engine/tests/test_phase4_progress_callbacks.py`
- `apps/web/src/context/StudioContext.tsx`
- `apps/web/src/lib/tab-utils.ts`
- `apps/web/src/lib/mock-data.ts`

---

## 4. Remaining Risks / Out of Scope

- **No persistent DB storage yet**: Jobs and progress events are still in-memory (now properly TTL-expired and capped at 200).
- **Pre-existing ESLint warnings**: 9 warnings remain in untouched components (`AudioConverterStudio.tsx`, `OnlineTabExplorer.tsx`, `TabReaderStudio.tsx`).
- **Real-world audio benchmarking**: Automated tests use synthetic WAVs and mock signals; evaluating transcription accuracy on labeled live guitar recordings remains future work.
