"""Stem separation endpoints using Meta AI HTDemucs 6s (optional Full profile)."""

import asyncio
import tempfile
import uuid
from pathlib import Path
from fastapi import APIRouter, File, UploadFile, HTTPException, status
from fastapi.responses import FileResponse
from app.core.config import settings
from app.services.stem_service import (
    StemSeparationUnavailableError,
    stem_service,
)

router = APIRouter(prefix="/stems", tags=["Stem Separation"])

UPLOAD_DIR = Path(tempfile.gettempdir()) / "arpegia_uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

# Limit concurrent CPU/GPU stem separation jobs to avoid saturating the API
_STEM_SEMAPHORE = asyncio.Semaphore(1)
_CHUNK_SIZE = 1024 * 1024  # 1MB


@router.get("/status")
async def get_stem_status():
    """Report whether optional neural stem separation dependencies are available."""
    available = stem_service.is_available()
    return {
        "available": available,
        "model": stem_service.model_name,
        "device": stem_service.device if available else "unavailable",
        "profile": "full" if available else "lite",
        "reason": None
        if available
        else "PyTorch, Torchaudio, and Demucs are not installed in this environment (Lite profile).",
    }


@router.post("/separate")
async def separate_audio(
    file: UploadFile = File(...),
):
    """Upload an audio file and separate it into 6 isolated neural stems via HTDemucs 6s."""
    if not stem_service.is_available():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "STEM_SEPARATION_UNAVAILABLE",
                "message": (
                    "Stem separation is unavailable in the Lite deployment profile "
                    "(requires PyTorch, Torchaudio, and Demucs)."
                ),
            },
        )

    file_ext = Path(file.filename or "").suffix.lower()
    if file_ext not in settings.ALLOWED_AUDIO_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported format '{file_ext}'. Allowed: {', '.join(settings.ALLOWED_AUDIO_EXTENSIONS)}",
        )

    job_id = str(uuid.uuid4())[:8]
    temp_path = UPLOAD_DIR / f"{job_id}{file_ext}"

    try:
        # Stream upload with enforced max size
        total_bytes = 0
        with open(temp_path, "wb") as buffer:
            while True:
                chunk = await file.read(_CHUNK_SIZE)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > settings.MAX_UPLOAD_SIZE_BYTES:
                    raise HTTPException(
                        status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                        detail=f"Uploaded file exceeds maximum allowed size of {settings.MAX_UPLOAD_SIZE_BYTES // (1024 * 1024)}MB.",
                    )
                buffer.write(chunk)

        if total_bytes == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded audio file is empty.",
            )

        # Bound concurrency and offload synchronous neural inference off the event loop
        async with _STEM_SEMAPHORE:
            result = await asyncio.to_thread(
                stem_service.separate_track, temp_path, job_id=job_id
            )
        return result
    except HTTPException:
        raise
    except StemSeparationUnavailableError as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "STEM_SEPARATION_UNAVAILABLE", "message": str(e)},
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Stem separation failed: {str(e)}",
        )
    finally:
        # Clean up temp upload file
        if temp_path.exists():
            try:
                temp_path.unlink()
            except OSError:
                pass


@router.get("/download/{job_id}/{filename}")
async def download_stem(job_id: str, filename: str):
    """Stream or download an isolated stem WAV file."""
    base_dir = stem_service.storage_dir.resolve()
    file_path = (base_dir / job_id / filename).resolve()
    try:
        file_path.relative_to(base_dir)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid stem path.",
        )

    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Stem file '{filename}' for job '{job_id}' not found.",
        )

    return FileResponse(
        path=file_path,
        media_type="audio/wav",
        filename=file_path.name,
    )
