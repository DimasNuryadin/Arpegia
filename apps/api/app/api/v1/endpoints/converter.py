"""Audio Converter & Metadata Tagger API endpoints."""

from typing import Optional
from urllib.parse import quote
from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from fastapi.responses import Response

from app.core.config import settings
from app.services.audio_tagger_service import (
    SUPPORTED_OUTPUT_FORMATS,
    convert_and_tag_audio,
    inspect_audio_metadata,
)

router = APIRouter(prefix="/converter", tags=["Audio Converter & Metadata Tagger"])


def _validate_audio_upload(file: UploadFile, content: bytes) -> None:
    if len(content) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded audio file is empty.",
        )
    if len(content) > settings.MAX_UPLOAD_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=f"Audio file exceeds maximum size of {settings.MAX_UPLOAD_SIZE_BYTES // (1024 * 1024)}MB.",
        )


@router.get("/formats", summary="List supported output audio formats")
async def get_supported_formats():
    return {
        "formats": [
            {"id": k, "label": v["label"], "ext": v["ext"]}
            for k, v in SUPPORTED_OUTPUT_FORMATS.items()
        ]
    }


@router.post("/inspect", summary="Inspect existing metadata & cover art of an audio file")
async def inspect_audio_file(
    file: UploadFile = File(..., description="Audio file (MP3, WAV, FLAC, M4A, OGG)"),
):
    content = await file.read()
    _validate_audio_upload(file, content)
    return inspect_audio_metadata(content, file.filename or "audio.mp3")


@router.post("/process", summary="Convert audio format and embed metadata tags + cover art")
async def process_audio_conversion(
    file: UploadFile = File(..., description="Source audio file"),
    output_format: str = Form("mp3_320"),
    title: str = Form(""),
    artist: str = Form(""),
    album: str = Form(""),
    album_artist: str = Form(""),
    year: str = Form(""),
    genre: str = Form(""),
    track_number: str = Form(""),
    comment: str = Form(""),
    cover_art: Optional[UploadFile] = File(None),
):
    if output_format not in SUPPORTED_OUTPUT_FORMATS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported output format '{output_format}'.",
        )

    content = await file.read()
    _validate_audio_upload(file, content)

    cover_bytes: Optional[bytes] = None
    cover_mime = "image/jpeg"
    if cover_art is not None:
        cover_bytes = await cover_art.read()
        if len(cover_bytes) > 10 * 1024 * 1024:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail="Cover art image must be smaller than 10MB.",
            )
        if cover_art.content_type:
            cover_mime = cover_art.content_type

    metadata = {
        "title": title,
        "artist": artist,
        "album": album,
        "album_artist": album_artist,
        "year": year,
        "genre": genre,
        "track_number": track_number,
        "comment": comment,
    }

    try:
        out_bytes, download_name, mime_type = convert_and_tag_audio(
            file_bytes=content,
            original_filename=file.filename or "audio.wav",
            output_format=output_format,
            metadata=metadata,
            cover_bytes=cover_bytes,
            cover_mime=cover_mime,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Audio conversion failed: {exc}",
        )

    encoded_name = quote(download_name)
    return Response(
        content=out_bytes,
        media_type=mime_type,
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{encoded_name}",
        },
    )
