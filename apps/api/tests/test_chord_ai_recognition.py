"""Chord AI Recognition Upgrade (Tahap 1) Test Suite.

Covers:
1. Slow progression C -> Am -> F -> G (all 4 chords detected without dropping C)
2. Bdim accuracy (not misclassified as G7), slash chord detection (D/F#), and 'N' on silent segments
3. Real .m4a decoding via imageio-ffmpeg fallback + accurate duration extraction
4. 60s+ audio in fast_chords mode completing well under 10s (target < 5s) with beats/downbeats/waveform_peaks
5. Structured error / failed status (NO silent fallback to G, Em, C, D) on invalid 29-byte non-audio input
"""

import asyncio
import io
import subprocess
import time
import wave
from pathlib import Path
from typing import List, Tuple

import imageio_ffmpeg
import numpy as np
import pytest
from httpx import AsyncClient

from app.services.analyzer_service import analyzer_service


def _synth_chord_segment(
    frequencies: List[float],
    duration_s: float,
    sr: int = 22050,
    amplitude: float = 0.75,
) -> np.ndarray:
    """Generate a clean harmonic chord segment with smooth attack/release envelope."""
    n = int(sr * duration_s)
    if not frequencies:
        return np.zeros(n, dtype=np.float32)
    t = np.linspace(0.0, duration_s, n, endpoint=False, dtype=np.float32)
    wave_sum = sum(np.sin(2.0 * np.pi * f * t) for f in frequencies) / max(len(frequencies), 1)
    fade = min(0.02, duration_s * 0.1)
    env = np.minimum(1.0, t / max(fade, 1e-4)) * np.minimum(1.0, (duration_s - t) / max(fade, 1e-4))
    return (wave_sum * env * amplitude).astype(np.float32)


def _encode_wav_bytes(y: np.ndarray, sr: int = 22050) -> bytes:
    """Encode a mono float32 waveform into 16-bit PCM WAV bytes."""
    pcm16 = np.int16(np.clip(y, -1.0, 1.0) * 32767)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm16.tobytes())
    return buf.getvalue()


def _build_progression_wav(
    segments: List[Tuple[List[float], float]],
    sr: int = 22050,
) -> bytes:
    """Concatenate chord/silence segments into a WAV byte buffer."""
    chunks = [_synth_chord_segment(freqs, dur, sr=sr) for freqs, dur in segments]
    y = np.concatenate(chunks) if chunks else np.zeros(sr, dtype=np.float32)
    return _encode_wav_bytes(y, sr=sr)


@pytest.mark.anyio
async def test_slow_progression_c_am_f_g_preserves_all_four_chords(client: AsyncClient) -> None:
    """Slow 8s progression C -> Am -> F -> G (2s per chord) must detect all 4 chords without dropping C."""
    wav_bytes = _build_progression_wav(
        [
            ([261.63, 329.63, 392.00], 2.0),  # C  (C4, E4, G4)
            ([220.00, 261.63, 329.63], 2.0),  # Am (A3, C4, E4)
            ([174.61, 220.00, 261.63], 2.0),  # F  (F3, A3, C4)
            ([196.00, 246.94, 293.66], 2.0),  # G  (G3, B3, D4)
        ]
    )

    resp = await client.post(
        "/api/v1/analyze?mode=fast_chords",
        files={"file": ("slow_c_am_f_g.wav", wav_bytes, "audio/wav")},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["status"] == "completed"
    assert data["analysis_mode"] == "fast_chords"
    assert data["metadata"]["key"] == "C Major"
    assert 60 <= data["metadata"]["bpm"] <= 180

    # Verify new Single Source of Truth contract fields
    assert isinstance(data["beats"], list) and len(data["beats"]) >= 4
    assert isinstance(data["downbeats"], list) and len(data["downbeats"]) >= 1
    assert isinstance(data["waveform_peaks"], list) and len(data["waveform_peaks"]) == 240
    assert all(0.0 <= p <= 1.0 for p in data["waveform_peaks"])

    detected_labels = [c["chord"] for c in data["chords"] if c["chord"] != "N"]
    assert detected_labels == ["C", "Am", "F", "G"], f"Got chords: {data['chords']}"

    # Verify extended ChordItem metadata fields
    for item in data["chords"]:
        assert item["root"] is not None
        assert item["quality"] in ("maj", "min")
        assert item["beat_index"] is not None and item["beat_index"] >= 0
        assert item["bar_number"] is not None and item["bar_number"] >= 1
        assert 0.0 <= item["confidence"] <= 1.0


@pytest.mark.anyio
async def test_bdim_slash_chord_d_over_fsharp_and_silence_no_chord(client: AsyncClient) -> None:
    """Verify Bdim (not misclassified as G7), slash chord D/F#, 'N' on silence, and G7."""
    wav_bytes = _build_progression_wav(
        [
            ([246.94, 293.66, 349.23], 2.0),          # Bdim: B3, D4, F4
            ([92.50, 293.66, 369.99, 440.00], 2.0),   # D/F#: F#2 bass + D4, F#4, A4
            ([], 2.0),                                # Pure silence -> 'N'
            ([196.00, 246.94, 293.66, 349.23], 2.0),  # G7: G3, B3, D4, F4
        ]
    )

    resp = await client.post(
        "/api/v1/analyze?mode=fast_chords",
        files={"file": ("bdim_slash_silence.wav", wav_bytes, "audio/wav")},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    chords = data["chords"]
    labels = [c["chord"] for c in chords]

    assert "Bdim" in labels, f"Expected 'Bdim' (not G7), got: {chords}"
    assert "D/F#" in labels, f"Expected slash chord 'D/F#', got: {chords}"
    assert "N" in labels, f"Expected 'N' on silent segment, got: {chords}"
    assert "G7" in labels, f"Expected 'G7' on dominant 7th segment, got: {chords}"

    # Verify exact sequence order: Bdim -> D/F# -> N -> G7
    assert labels == ["Bdim", "D/F#", "N", "G7"], f"Unexpected order: {chords}"

    bdim_item = chords[0]
    assert bdim_item["root"] == "B"
    assert bdim_item["quality"] == "dim"
    assert bdim_item["bass"] is None

    slash_item = chords[1]
    assert slash_item["root"] == "D"
    assert slash_item["quality"] == "maj"
    assert slash_item["bass"] == "F#"

    n_item = chords[2]
    assert n_item["root"] is None
    assert n_item["quality"] == "N"
    assert n_item["bass"] is None

    # Downstream diagrams must safely handle 'N', 'Bdim', and 'D/F#' without crashing
    diagram_names = [d["chord"] for d in data["chord_diagrams"]]
    assert "N" not in diagram_names
    assert "Bdim" in diagram_names
    assert "D/F#" in diagram_names


@pytest.mark.anyio
async def test_m4a_decoding_via_imageio_ffmpeg_fallback(
    client: AsyncClient, tmp_path: Path
) -> None:
    """Generate a real .m4a (AAC) file via imageio-ffmpeg and verify full API decoding & chord accuracy."""
    wav_bytes = _build_progression_wav(
        [
            ([261.63, 329.63, 392.00], 2.0),  # C
            ([220.00, 261.63, 329.63], 2.0),  # Am
            ([174.61, 220.00, 261.63], 2.0),  # F
            ([196.00, 246.94, 293.66], 2.0),  # G
        ]
    )
    wav_path = tmp_path / "source.wav"
    m4a_path = tmp_path / "chord_prog.m4a"
    wav_path.write_bytes(wav_bytes)

    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    proc = subprocess.run(
        [
            ffmpeg_exe,
            "-y",
            "-v",
            "error",
            "-i",
            str(wav_path),
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            str(m4a_path),
        ],
        capture_output=True,
        text=True,
        check=True,
        timeout=30,
    )
    assert proc.returncode == 0
    assert m4a_path.exists() and m4a_path.stat().st_size > 1000

    # Verify duration extraction works cleanly on .m4a (never returns fake 180.5s)
    extracted_dur = analyzer_service.extract_audio_duration(m4a_path, "chord_prog.m4a")
    assert 7.5 <= extracted_dur <= 8.5, f"Expected ~8.0s for .m4a, got {extracted_dur}"

    m4a_bytes = m4a_path.read_bytes()
    resp = await client.post(
        "/api/v1/analyze?mode=fast_chords",
        files={"file": ("chord_prog.m4a", m4a_bytes, "audio/mp4")},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["status"] == "completed"
    assert data["analysis_mode"] == "fast_chords"
    assert 7.5 <= data["metadata"]["duration"] <= 8.5
    labels = [c["chord"] for c in data["chords"] if c["chord"] != "N"]
    assert labels == ["C", "Am", "F", "G"], f"Unexpected .m4a chords: {data['chords']}"
    assert len(data["waveform_peaks"]) == 240


@pytest.mark.anyio
async def test_fast_chords_60s_plus_audio_completes_under_10_seconds(client: AsyncClient) -> None:
    """64-second audio track in fast_chords mode must finish well under 10s (target < 5s)."""
    cycle = [
        ([261.63, 329.63, 392.00], 2.0),  # C
        ([220.00, 261.63, 329.63], 2.0),  # Am
        ([174.61, 220.00, 261.63], 2.0),  # F
        ([196.00, 246.94, 293.66], 2.0),  # G
    ]
    wav_bytes = _build_progression_wav(cycle * 8)  # 64.0 seconds

    t0 = time.perf_counter()
    resp = await client.post(
        "/api/v1/analyze?mode=fast_chords",
        files={"file": ("long_64s_track.wav", wav_bytes, "audio/wav")},
    )
    elapsed = time.perf_counter() - t0

    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["status"] == "completed"
    assert data["analysis_mode"] == "fast_chords"
    assert pytest.approx(data["metadata"]["duration"], abs=0.2) == 64.0
    assert elapsed < 10.0, f"fast_chords 64s track took too long: {elapsed:.2f}s"
    assert len(data["chords"]) >= 16
    assert len(data["beats"]) >= 60
    assert len(data["downbeats"]) >= 15
    assert len(data["waveform_peaks"]) == 240


@pytest.mark.anyio
async def test_corrupt_non_audio_29_byte_text_fails_loudly_sync_and_async(
    client: AsyncClient, tmp_path: Path
) -> None:
    """Invalid 29-byte text payload MUST fail loudly (NO silent fallback to G, Em, C, D)."""
    fake_text = b"simulated guitar audio stream"
    assert len(fake_text) == 29

    # Verify duration extractor does not return fake 180.5s
    fake_path = tmp_path / "fake.mp3"
    fake_path.write_bytes(fake_text)
    assert analyzer_service.extract_audio_duration(fake_path, "fake.mp3") == 0.0

    # 1. Sync mode -> HTTP 422 structured ErrorEnvelope
    sync_resp = await client.post(
        "/api/v1/analyze",
        files={"file": ("fingerstyle_arrangement_demo.mp3", fake_text, "audio/mpeg")},
    )
    assert sync_resp.status_code == 422, f"Expected 422 on corrupt audio, got {sync_resp.status_code}: {sync_resp.text}"
    sync_err = sync_resp.json()
    assert "error" in sync_err
    assert sync_err["error"]["code"] in ("AUDIO_DECODE_FAILED", "PIPELINE_FAILED")
    assert "chords" not in sync_err

    # 2. Async mode -> job transitions to status='failed' with structured error (NOT G, Em, C, D)
    async_resp = await client.post(
        "/api/v1/analyze?async_mode=true",
        files={"file": ("fingerstyle_arrangement_demo.mp3", fake_text, "audio/mpeg")},
    )
    assert async_resp.status_code in (200, 202)
    job_id = async_resp.json()["job_id"]

    final_poll = None
    deadline = time.time() + 10.0
    while time.time() < deadline:
        poll = await client.get(f"/api/v1/analyze/{job_id}/progress")
        assert poll.status_code == 200
        payload = poll.json()
        if payload["status"] in ("completed", "failed"):
            final_poll = payload
            break
        await asyncio.sleep(0.1)

    assert final_poll is not None, "Async corrupt-audio job did not settle"
    assert final_poll["status"] == "failed", f"Corrupt audio must fail, got: {final_poll}"
    assert final_poll["event"] == "job.failed"
    assert final_poll["result"] is None
    assert final_poll["error"] is not None
    assert final_poll["error"]["code"] in ("AUDIO_DECODE_FAILED", "PIPELINE_FAILED")


def _synth_pop_chord_with_overtones_and_bleed(
    frequencies: List[float],
    duration_s: float,
    bleed_frequencies: List[float],
    sr: int = 22050,
    h2_ratio: float = 0.28,
    h3_ratio: float = 0.14,
    bleed_amp: float = 0.08,
    amplitude: float = 0.70,
) -> np.ndarray:
    """Synthesize pop-style chord audio with 2nd/3rd harmonics and subtle vocal bleed on 7th/9th tones."""
    n = int(sr * duration_s)
    t = np.linspace(0.0, duration_s, n, endpoint=False, dtype=np.float32)
    n_tones = max(len(frequencies), 1)
    wave_sum = sum(np.sin(2.0 * np.pi * f * t) for f in frequencies) / n_tones
    for f in frequencies:
        wave_sum += (h2_ratio / n_tones) * np.sin(2.0 * np.pi * (2.0 * f) * t)
        wave_sum += (h3_ratio / n_tones) * np.sin(2.0 * np.pi * (3.0 * f) * t)
    if bleed_frequencies and bleed_amp > 0.0:
        wave_sum += bleed_amp * (
            sum(np.sin(2.0 * np.pi * bf * t) for bf in bleed_frequencies) / len(bleed_frequencies)
        )
    # Rhythmic strum pulse at 120 BPM (2 Hz) so beat tracker locks onto pop meter
    strum_env = 0.75 + 0.25 * np.abs(np.cos(2.0 * np.pi * 1.0 * t))
    fade = min(0.02, duration_s * 0.1)
    edge_env = np.minimum(1.0, t / max(fade, 1e-4)) * np.minimum(1.0, (duration_s - t) / max(fade, 1e-4))
    return (wave_sum * strum_env * edge_env * amplitude).astype(np.float32)


@pytest.mark.anyio
async def test_fast_pop_chord_changes_with_overtones_and_bleed_no_stuck_or_spurious_maj7(
    client: AsyncClient,
) -> None:
    """Fast 1-2 bar pop chord changes with overtones & vocal bleed must not get stuck >15s
    and basic triads (C, G, Am, F) must not be beaten by spurious maj7 labels.
    """
    # 20s track at 120 BPM (1 bar = 2.0s, half-bar = 1.0s): fast 1s and 2s chord changes
    pop_sequence: List[Tuple[List[float], float, List[float], str]] = [
        ([261.63, 329.63, 392.00], 1.0, [493.88], "C"),   # C + B4 vocal bleed
        ([196.00, 246.94, 293.66], 1.0, [369.99], "G"),   # G + F#4 vocal bleed
        ([220.00, 261.63, 329.63], 2.0, [392.00], "Am"),  # Am + G4 vocal bleed
        ([174.61, 220.00, 261.63], 1.0, [329.63], "F"),   # F + E4 vocal bleed
        ([196.00, 246.94, 293.66], 1.0, [369.99], "G"),   # G + F#4 vocal bleed
        ([261.63, 329.63, 392.00], 2.0, [493.88], "C"),   # C + B4 vocal bleed
        ([220.00, 261.63, 329.63], 1.0, [392.00], "Am"),  # Am + G4 vocal bleed
        ([174.61, 220.00, 261.63], 1.0, [329.63], "F"),   # F + E4 vocal bleed
        ([261.63, 329.63, 392.00], 1.0, [493.88], "C"),   # C + B4 vocal bleed
        ([196.00, 246.94, 293.66], 1.0, [369.99], "G"),   # G + F#4 vocal bleed
        ([220.00, 261.63, 329.63], 2.0, [392.00], "Am"),  # Am + G4 vocal bleed
        ([174.61, 220.00, 261.63], 2.0, [329.63], "F"),   # F + E4 vocal bleed
        ([261.63, 329.63, 392.00], 2.0, [493.88], "C"),   # C + B4 vocal bleed
        ([196.00, 246.94, 293.66], 2.0, [369.99], "G"),   # G + F#4 vocal bleed
    ]
    chunks = [
        _synth_pop_chord_with_overtones_and_bleed(freqs, dur, bleed)
        for freqs, dur, bleed, _ in pop_sequence
    ]
    wav_bytes = _encode_wav_bytes(np.concatenate(chunks), sr=22050)

    resp = await client.post(
        "/api/v1/analyze?mode=fast_chords",
        files={"file": ("fast_pop_bleed.wav", wav_bytes, "audio/wav")},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["status"] == "completed"

    chords = [c for c in data["chords"] if c["chord"] != "N"]
    assert len(chords) >= 10, f"Expected fast chord transitions, got only {len(chords)}: {chords}"

    max_dur = max(c["end_time"] - c["start_time"] for c in chords)
    assert max_dur <= 15.0, f"Chord got stuck for {max_dur:.2f}s (> 15s): {chords}"

    labels = [c["chord"] for c in chords]
    for expected_triad in ("C", "G", "Am", "F"):
        assert expected_triad in labels, f"Missing basic triad '{expected_triad}' in {labels}"

    spurious_maj7 = [lbl for lbl in labels if lbl in ("Cmaj7", "Gmaj7", "Fmaj7")]
    assert len(spurious_maj7) == 0, f"Basic triads beaten by spurious maj7 labels: {labels}"


@pytest.mark.anyio
async def test_strong_seventh_chords_g7_dm7_cmaj7_remain_recognized(client: AsyncClient) -> None:
    """Genuine 4-note chords (G7, Dm7, Cmaj7) with strong extension tones must still win over triads."""
    wav_bytes = _build_progression_wav(
        [
            ([196.00, 246.94, 293.66, 349.23], 2.0),  # G7: G3, B3, D4, F4
            ([146.83, 174.61, 220.00, 261.63], 2.0),  # Dm7: D3, F3, A3, C4
            ([261.63, 329.63, 392.00, 493.88], 2.0),  # Cmaj7: C4, E4, G4, B4
        ]
    )

    resp = await client.post(
        "/api/v1/analyze?mode=fast_chords",
        files={"file": ("genuine_sevenths.wav", wav_bytes, "audio/wav")},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    labels = [c["chord"] for c in data["chords"] if c["chord"] != "N"]
    assert labels == ["G7", "Dm7", "Cmaj7"], f"Expected ['G7', 'Dm7', 'Cmaj7'], got {data['chords']}"
