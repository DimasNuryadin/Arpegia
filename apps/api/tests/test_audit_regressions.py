"""Regression tests for all confirmed P0/P1 findings in Audit-Arpegia.md."""

import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.schemas.analysis import (
    AnalysisMetadata,
    AnalysisResponse,
    ArrangementVariation,
    ChordItem,
    TablatureData,
    TabMeasure,
    TabNote,
)
from app.services.analyzer_service import (
    analyzer_service,
    synthesize_chord_diagrams,
    synthesize_tablature,
)
from app.services.stem_service import StemSeparatorService


def test_finding1_lite_import_without_torch():
    """App gateway must import cleanly without torch, torchaudio, or demucs."""
    api_root = Path(__file__).resolve().parents[1]
    script = (
        "import sys; "
        "sys.modules['torch'] = None; "
        "sys.modules['torchaudio'] = None; "
        "sys.modules['demucs'] = None; "
        "import app.main; "
        "from app.services.stem_service import stem_service; "
        "assert stem_service.is_available() is False; "
        "print('LITE_IMPORT_OK')"
    )
    proc = subprocess.run(
        [sys.executable, "-c", script],
        cwd=str(api_root),
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, f"Lite import failed: {proc.stderr}\n{proc.stdout}"
    assert "LITE_IMPORT_OK" in proc.stdout


@pytest.mark.anyio
async def test_finding1_stems_endpoint_unavailable_in_lite(monkeypatch):
    """In Lite mode, /stems/status reports lite and /stems/separate returns 503."""
    from app.services import stem_service as stem_mod

    monkeypatch.setattr(stem_mod.stem_service, "is_available", lambda: False)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        status_res = await client.get("/api/v1/stems/status")
        assert status_res.status_code == 200
        body = status_res.json()
        assert body["available"] is False
        assert body["profile"] == "lite"

        sep_res = await client.post(
            "/api/v1/stems/separate",
            files={"file": ("short.wav", b"RIFF0000WAVEfmt ", "audio/wav")},
        )
        assert sep_res.status_code == 503


def test_finding2_silent_empty_and_unbounded_tablature():
    """Silent 'N' segments must emit 0 notes, empty lists must stay empty, no G/32 caps."""
    def simulate(symbol: str, count: int) -> TablatureData:
        segments = [
            ChordItem(chord=symbol, start_time=2.0 * i, end_time=2.0 * i + 2.0, confidence=0.91)
            for i in range(count)
        ]
        return analyzer_service._parse_engine_tablature(TablatureData().model_dump(), segments)

    silent = simulate("N", 1)
    assert len(silent.measures) == 1
    assert not any(m.notes for m in silent.measures), "Segment N must have zero notes"

    empty = simulate("D", 0)
    assert len(empty.measures) == 0
    assert empty.source == "none"

    g_long = simulate("G", 40)
    assert len(g_long.measures) == 40
    assert max(m.end_time for m in g_long.measures) == pytest.approx(80.0)
    assert g_long.source == "practice_pattern"

    d_long = simulate("D", 40)
    assert len(d_long.measures) == 40
    assert max(m.end_time for m in d_long.measures) == pytest.approx(80.0)
    assert d_long.source == "practice_pattern"

    assert synthesize_chord_diagrams([]) == []
    assert synthesize_tablature([]).measures == []


@pytest.mark.anyio
async def test_finding3_edit_variation_syncs_with_all_exports():
    """Editing a note from fret 3 to fret 5 on a variation updates all export formats."""
    job_id = "audit-reg-export-001"
    arr_id = "arr-custom-test"
    note_v1 = TabNote(
        id="n-1",
        start_time=0.0,
        duration=1.0,
        string=6,
        fret=3,
        midi=43,
        note_name="G2",
        confidence=0.95,
        technique="normal",
        voice="bass",
    )
    measure = TabMeasure(measure_number=1, start_time=0.0, end_time=2.0, notes=[note_v1])
    base_tab = TablatureData(measures=[measure], ascii_tab="", source="audio_transcription")
    variation = ArrangementVariation(
        arrangement_id=arr_id,
        title="Custom Variation",
        style="Fingerstyle",
        difficulty="Beginner",
        description="Test variation",
        chords_used=["G"],
        tablature=base_tab.model_copy(deep=True),
    )
    job = AnalysisResponse(
        job_id=job_id,
        status="completed",
        metadata=AnalysisMetadata(
            filename="test.wav", duration=2.0, key="G Major", bpm=120, time_signature="4/4"
        ),
        chords=[ChordItem(chord="G", start_time=0.0, end_time=2.0, confidence=0.95)],
        improvisations=[],
        chord_diagrams=[],
        tablature=base_tab,
        arrangements=[variation],
    )
    analyzer_service.save_job(job)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Update fret 3 -> fret 5 ONLY on the variation
        put_res = await client.put(
            f"/api/v1/analyze/{job_id}/tablature",
            json={
                "arrangement_id": arr_id,
                "notes": [{"id": "n-1", "string": 6, "fret": 5, "technique": "normal"}],
            },
        )
        assert put_res.status_code == 200, put_res.text
        updated_job = put_res.json()
        # Primary tab remains fret 3
        assert updated_job["tablature"]["measures"][0]["notes"][0]["fret"] == 3
        # Variation is updated to fret 5 (MIDI 45 = A2)
        updated_note = updated_job["arrangements"][0]["tablature"]["measures"][0]["notes"][0]
        assert updated_note["fret"] == 5
        assert updated_note["midi"] == 45
        assert updated_note["note_name"] == "A2"

        # ASCII export reflects fret 5
        ascii_res = await client.get(
            f"/api/v1/analyze/{job_id}/export",
            params={"format": "ascii", "arrangement_id": arr_id},
        )
        assert ascii_res.status_code == 200
        assert "E|-5" in ascii_res.text or "5-" in ascii_res.text

        # MusicXML export reflects <fret>5</fret>
        xml_res = await client.get(
            f"/api/v1/analyze/{job_id}/export",
            params={"format": "musicxml", "arrangement_id": arr_id},
        )
        assert xml_res.status_code == 200
        assert "<fret>5</fret>" in xml_res.text

        # MIDI export is valid non-empty SMF binary
        midi_res = await client.get(
            f"/api/v1/analyze/{job_id}/export",
            params={"format": "midi", "arrangement_id": arr_id},
        )
        assert midi_res.status_code == 200
        assert midi_res.content.startswith(b"MThd")

        # PDF export is valid non-empty PDF binary
        pdf_res = await client.get(
            f"/api/v1/analyze/{job_id}/export",
            params={"format": "pdf", "arrangement_id": arr_id},
        )
        assert pdf_res.status_code == 200
        assert pdf_res.content.startswith(b"%PDF")


def test_finding6_stem_ttl_cleanup():
    """Expired stem directories must be removed while fresh ones are retained."""
    with tempfile.TemporaryDirectory() as tmp:
        svc = StemSeparatorService(ttl_seconds=60)
        svc.storage_dir = Path(tmp)

        old_dir = svc.storage_dir / "old_job"
        old_dir.mkdir()
        (old_dir / "vocals.wav").write_bytes(b"old")
        old_ts = time.time() - 3600
        os.utime(old_dir, (old_ts, old_ts))

        fresh_dir = svc.storage_dir / "fresh_job"
        fresh_dir.mkdir()
        (fresh_dir / "vocals.wav").write_bytes(b"fresh")

        removed = svc.cleanup_expired_stems()
        assert removed == 1
        assert not old_dir.exists()
        assert fresh_dir.exists()


@pytest.mark.anyio
async def test_finding6_stem_download_blocks_path_traversal():
    """download_stem must reject path traversal attempts."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        res = await client.get("/api/v1/stems/download/job1/..%2F..%2Fsecret.wav")
        assert res.status_code in (400, 404)
