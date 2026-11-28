"""Lyrics & Guitar Chords Search + Translation API endpoints."""

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.services.chords_lyrics_service import (
    search_songs_and_lyrics,
    translate_lyrics_preserving_chords,
)

router = APIRouter(prefix="/chords-lyrics", tags=["Lyrics & Chords Intelligence"])


class TranslateLyricsRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=20000)
    target_lang: str = Field("id", min_length=2, max_length=10)
    source_lang: str = Field("auto", min_length=2, max_length=10)


@router.get("/search", summary="Search verified chord+lyrics and live LRCLIB song lyrics")
async def search_lyrics_chords(
    q: str = Query("", description="Song title or artist name"),
):
    results = search_songs_and_lyrics(q)
    return {
        "success": True,
        "query": q,
        "total": len(results),
        "results": results,
    }


@router.post("/translate", summary="Translate song lyrics while preserving chord lines")
async def translate_lyrics(payload: TranslateLyricsRequest):
    try:
        lines = translate_lyrics_preserving_chords(
            content=payload.content,
            target_lang=payload.target_lang,
            source_lang=payload.source_lang,
        )
        return {
            "success": True,
            "target_lang": payload.target_lang,
            "lines": lines,
        }
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Translation failed: {exc}",
        )
