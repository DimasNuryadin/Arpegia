"""Black-box checks for the Arpegia API and two job-lifecycle checks."""
import asyncio
import io
import wave
from unittest.mock import patch

import httpx
import mido
import pytest
from app.main import app
from app.services.analyzer_service import AnalyzerService, AnalysisResponse


def silent_wav():
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(22050)
        w.writeframes(bytes(22050 * 2 * 3))
    return buf.getvalue()


async def capture():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://in-process") as client:
        res = await client.post("/api/v1/analyze?mode=fast_chords",
            files={"file": ("silent.wav", silent_wav(), "audio/wav")})
        res.raise_for_status()
        data = res.json()
        path = "/api/v1/analyze/" + data["job_id"] + "/export"
        outputs = {}
        for fmt in ("midi", "ascii"):
            out = await client.get(path, params={"format":fmt})
            assert out.status_code in (200, 204, 422), out.status_code
            outputs[fmt] = out.content if out.status_code == 200 else None
        return data, outputs


@pytest.fixture(scope="module")
def silence():
    return asyncio.run(capture())


def test_primary_tab_keeps_silence(silence):
    data, _ = silence
    assert all(ch["chord"] == "N" for ch in data["chords"])
    assert not any(bar["notes"] for bar in data["tablature"]["measures"])


def test_arrangement_keeps_silence(silence):
    data, _ = silence
    count = sum(len(m["notes"]) for a in data["arrangements"]
                for m in a["tablature"]["measures"])
    assert count == 0, f"Unexpected arrangement notes on silent input: {count}"


def test_midi_keeps_silence(silence):
    _, outputs = silence
    if outputs["midi"] is not None:
        song = mido.MidiFile(file=io.BytesIO(outputs["midi"]))
        heard = [m.note for m in song if m.type == "note_on" and m.velocity > 0]
        assert not heard, f"Unexpected MIDI notes on silent input: {heard}"


def test_ascii_no_chord_placeholder(silence):
    _, outputs = silence
    if outputs["ascii"] is not None:
        text = outputs["ascii"].decode("utf-8")
        assert not any("->" in s for s in text.splitlines() if s.startswith("Chords"))


def test_ascii_discloses_pattern_origin(silence):
    data, outputs = silence
    if outputs["ascii"] is not None and data["tablature"].get("source") == "practice_pattern":
        text = outputs["ascii"].decode("utf-8").lower()
        assert any(t in text for t in ("practice pattern", "practice_pattern", "pola latihan"))


def test_failed_events_expire():
    service = AnalyzerService()
    sample = AnalysisResponse(job_id="fresh", status="completed",
        metadata={"filename":"probe.wav", "duration":1, "key":"C", "bpm":90})
    with patch("time.time", return_value=1000):
        service.update_job_progress("old", "failed", 0, "test failure")
    with patch("time.time", return_value=1000+service.JOB_TTL_SECONDS+60):
        service.save_job(sample)
        assert not service.has_job_or_progress("old")


def test_expired_result_without_new_save():
    service = AnalyzerService()
    sample = AnalysisResponse(job_id="old", status="completed",
        metadata={"filename":"probe.wav", "duration":1, "key":"C", "bpm":90})
    with patch("time.time", return_value=1000):
        service.save_job(sample)
    with patch("time.time", return_value=1000+service.JOB_TTL_SECONDS+60):
        assert service.get_job("old") is None

