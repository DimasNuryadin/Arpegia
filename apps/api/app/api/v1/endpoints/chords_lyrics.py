"""Lyrics & Guitar Chords Search, Translation, Romaji & YouTube Resolver API endpoints."""

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.schemas.analysis import (
    ChordLyricsSuggestResponse,
    RomajiTransliterateRequest,
    RomajiTransliterateResponse,
    YouTubeResolveResponse,
)
from app.services.chords_lyrics_service import (
    contains_japanese,
    resolve_youtube_video,
    search_songs_and_lyrics,
    suggest_songs_for_query,
    translate_lyrics_preserving_chords,
    transliterate_japanese_preserving_chords,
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


@router.get(
    "/suggest",
    response_model=ChordLyricsSuggestResponse,
    summary="Fast autocomplete/typeahead song suggestions for Lyrics & Chords search",
)
async def suggest_lyrics_chords(
    q: str = Query("", description="Partial song title or artist name"),
    limit: int = Query(8, ge=1, le=15, description="Maximum number of suggestions (1..15)"),
) -> ChordLyricsSuggestResponse:
    suggestions = suggest_songs_for_query(q, limit=limit)
    return ChordLyricsSuggestResponse(
        query=q,
        suggestions=suggestions,
    )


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


@router.post(
    "/romaji",
    response_model=RomajiTransliterateResponse,
    summary="Offline Japanese-to-Romaji transliteration preserving [Chord] tags",
)
async def transliterate_romaji(payload: RomajiTransliterateRequest) -> RomajiTransliterateResponse:
    try:
        has_jp = contains_japanese(payload.content)
        romaji = (
            transliterate_japanese_preserving_chords(payload.content)
            if has_jp
            else payload.content
        )
        return RomajiTransliterateResponse(
            success=True,
            has_japanese=has_jp,
            original_content=payload.content,
            romaji_lyrics=romaji,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Romaji transliteration failed: {exc}",
        )


@router.get(
    "/youtube",
    response_model=YouTubeResolveResponse,
    summary="Resolve most relevant YouTube video ID and nocookie embed URL for a song query",
)
async def resolve_youtube(
    q: str = Query(..., min_length=1, description="Song search query (e.g. 'sukidakara yuika')"),
) -> YouTubeResolveResponse:
    if not q.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Query parameter 'q' must not be blank.",
        )
    resolved = resolve_youtube_video(q)
    return YouTubeResolveResponse(**resolved)
