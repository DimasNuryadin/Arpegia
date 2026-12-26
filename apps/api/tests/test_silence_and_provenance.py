"""Regression tests for silent audio metadata, arrangement rejection, provenance, and export validation."""

import io
import math
import struct
import sys
import wave
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app

ENGINE_PATH = str(Path(__file__).resolve().parents[3] / "services" / "audio-engine")
if ENGINE_PATH not in sys.path:
    sys.path.insert(0, ENGINE_PATH)


def _silent_wav(duration_seconds: float = 8.0, sample_rate: int = 22050) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        w.writeframes(bytes(int(sample_rate * duration_seconds) * 2))
    return buf.getvalue()


def _c_major_wav(duration_seconds: float = 2.0, sample_rate: int = 22050) -> bytes:
    buf = io.BytesIO()
    frames = bytearray()
    for i in range(int(sample_rate * duration_seconds)):
        t = i / sample_rate
        s = (
            math.sin(2.0 * math.pi * 261.63 * t)
            + math.sin(2.0 * math.pi * 329.63 * t)
            + math.sin(2.0 * math.pi * 392.00 * t)
        ) / 3.0
        frames.extend(struct.pack("<h", int(s * 0.6 * 32767)))
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        w.writeframes(bytes(frames))
    return buf.getvalue()


@pytest.mark.anyio
async def test_8s_silent_wav_metadata_and_arrangement_rejection():
    """8-second silent WAV must report Unknown key, 0 BPM, 0 playable chords, 0 notes, and reject /arrange."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        res = await client.post(
            "/api/v1/analyze?mode=fast_chords",
            files={"file": ("silence_8s.wav", _silent_wav(8.0), "audio/wav")},
        )
        assert res.status_code == 200, res.text
        data = res.json()

        # Truthful metadata (no fabricated C Major / 120 BPM)
        assert data["metadata"]["key"] == "Unknown"
        assert data["metadata"]["bpm"] == 0
        assert data["beats"] == []
        assert data["downbeats"] == []

        # Zero playable chords and zero transcription notes
        playable_chords = [
            c for c in data["chords"] if c["chord"] and c["chord"].upper() != "N"
        ]
        assert playable_chords == []
        assert sum(len(m["notes"]) for m in data["tablature"]["measures"]) == 0
        assert data["arrangements"] == []

        # Backend MUST reject source-based arrangement generation with 422 NO_MUSICAL_CONTENT
        job_id = data["job_id"]
        arr_res = await client.post(
            f"/api/v1/analyze/{job_id}/arrange",
            json={
                "style": "Fingerstyle",
                "difficulty": "Beginner",
                "capo": 0,
                "tempo_scale": 1.0,
            },
        )
        assert arr_res.status_code == 422, arr_res.text
        assert arr_res.json()["error"]["code"] == "NO_MUSICAL_CONTENT"

        # ASCII export must disclose no chords and no notes
        ascii_res = await client.get(
            f"/api/v1/analyze/{job_id}/export", params={"format": "ascii"}
        )
        assert ascii_res.status_code == 200
        ascii_text = ascii_res.text
        assert "Chords         : None" in ascii_text
        assert "Source         : None (no notes)" in ascii_text

        # MIDI export must be valid SMF header with no fabricated note-on events
        midi_res = await client.get(
            f"/api/v1/analyze/{job_id}/export", params={"format": "midi"}
        )
        assert midi_res.status_code == 200
        assert midi_res.content.startswith(b"MThd")
        assert b"\x90" not in midi_res.content


def test_engine_arrangement_generator_rejects_empty_chords():
    """Direct call to engine arrangement_generator with empty chords & notes must raise ValueError."""
    from engine.arrangement_generator import generate_arrangement

    with pytest.raises(ValueError, match="no valid pitched notes or playable chords"):
        generate_arrangement(
            metadata={"filename": "empty.wav", "duration": 8.0, "key": "Unknown", "bpm": 0},
            chords=[],
            base_tablature={"measures": [], "tuning": ["E2", "A2", "D3", "G3", "B3", "E4"]},
            style="Fingerstyle",
            difficulty="Beginner",
            capo=0,
            tempo_scale=1.0,
        )


@pytest.mark.anyio
async def test_missing_demo_job_id_returns_404():
    """Requesting /arrange for a nonexistent analysis job ID must return 404 JOB_NOT_FOUND."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        res = await client.post(
            "/api/v1/analyze/job_nonexistent_demo/arrange",
            json={
                "style": "Fingerstyle",
                "difficulty": "Beginner",
                "capo": 0,
                "tempo_scale": 1.0,
            },
        )
        assert res.status_code == 404
        assert res.json()["error"]["code"] == "JOB_NOT_FOUND"


@pytest.mark.anyio
async def test_playable_job_export_discloses_practice_pattern_provenance():
    """Fast-chords analysis on pitched audio must disclose Practice Pattern provenance in ASCII export."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        res = await client.post(
            "/api/v1/analyze?mode=fast_chords",
            files={"file": ("c_major.wav", _c_major_wav(2.0), "audio/wav")},
        )
        assert res.status_code == 200
        data = res.json()
        assert data["tablature"]["source"] == "practice_pattern"

        ascii_res = await client.get(
            f"/api/v1/analyze/{data['job_id']}/export", params={"format": "ascii"}
        )
        assert ascii_res.status_code == 200
        assert "practice pattern" in ascii_res.text.lower()
