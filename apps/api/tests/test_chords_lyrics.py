"""Unit and API tests for Phase 6 Lyrics, Chords Adapter, Japanese Romaji & YouTube Resolver."""

from pathlib import Path
import sys
from typing import Any, Dict, Optional
from unittest.mock import MagicMock, patch

from httpx import AsyncClient
import pytest
import requests

from app.schemas.analysis import (
    ChordLyricsSongItem,
    ChordLyricsSuggestion,
    ChordLyricsSuggestResponse,
    RomajiTransliterateRequest,
    RomajiTransliterateResponse,
    YouTubeResolveResponse,
)
from app.services.chords_lyrics_service import (
    clear_service_caches,
    contains_japanese,
    convert_chord_sheet_to_inline,
    detect_dominant_key,
    fetch_chords_for_song,
    is_valid_youtube_video_id,
    resolve_youtube_video,
    suggest_songs_for_query,
    transliterate_japanese_preserving_chords,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
SHARED_TYPES_DIR = REPO_ROOT / "packages" / "shared-types"
if str(SHARED_TYPES_DIR) not in sys.path:
    sys.path.insert(0, str(SHARED_TYPES_DIR))

from schemas import (  # type: ignore[import-not-found]  # noqa: E402
    ChordLyricsSongItem as SharedChordLyricsSongItem,
    ChordLyricsSuggestion as SharedChordLyricsSuggestion,
    ChordLyricsSuggestResponse as SharedChordLyricsSuggestResponse,
    RomajiTransliterateRequest as SharedRomajiRequest,
    RomajiTransliterateResponse as SharedRomajiResponse,
    YouTubeResolveResponse as SharedYouTubeResolveResponse,
)


@pytest.fixture(autouse=True)
def _reset_caches() -> None:
    clear_service_caches()


def _mock_http_response(
    *,
    ok: bool = True,
    status_code: int = 200,
    text: str = "",
    json_data: Optional[Any] = None,
) -> MagicMock:
    resp = MagicMock()
    resp.ok = ok
    resp.status_code = status_code
    resp.text = text
    resp.encoding = "utf-8"
    resp.apparent_encoding = "utf-8"
    if json_data is not None:
        resp.json.return_value = json_data
    return resp


# ============================================================================
# 1. Shared Contract Alignment Tests
# ============================================================================


def test_shared_types_contracts_align_with_api_schemas() -> None:
    sample_song = {
        "id": "lrclib-999",
        "title": "好きだから。",
        "artist": "『ユイカ』",
        "key": "G",
        "bpm": 100,
        "source": "LRCLIB Live Lyrics",
        "has_chords": True,
        "chord_source": "ChordWiki",
        "has_japanese": True,
        "youtube_video_id": "dQw4w9WgXcQ",
        "youtube_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "lyrics_with_chords": "[G]好きだから",
        "romaji_lyrics": "[G]Suki dakara",
    }
    api_item = ChordLyricsSongItem(**sample_song)
    shared_item = SharedChordLyricsSongItem(**sample_song)
    assert api_item.model_dump() == shared_item.model_dump()

    yt_payload = {
        "success": True,
        "query": "sukidakara yuika",
        "video_id": "eY1XtWyKlJA",
        "youtube_url": "https://www.youtube.com/watch?v=eY1XtWyKlJA",
        "embed_url": "https://www.youtube-nocookie.com/embed/eY1XtWyKlJA",
        "title": "『ユイカ』「好きだから。」MV",
        "source": "youtube",
    }
    assert YouTubeResolveResponse(**yt_payload).model_dump() == SharedYouTubeResolveResponse(**yt_payload).model_dump()

    romaji_req = {"content": "[C]好きだから"}
    assert RomajiTransliterateRequest(**romaji_req).model_dump() == SharedRomajiRequest(**romaji_req).model_dump()

    romaji_res = {
        "success": True,
        "has_japanese": True,
        "original_content": "[C]好きだから",
        "romaji_lyrics": "[C]Suki dakara",
    }
    assert RomajiTransliterateResponse(**romaji_res).model_dump() == SharedRomajiResponse(**romaji_res).model_dump()

    suggest_item = {
        "id": "builtin-ed-sheeran-perfect",
        "title": "Perfect",
        "artist": "Ed Sheeran",
        "has_chords": True,
        "has_japanese": False,
        "source": "Arpegia Verified Chords",
    }
    assert ChordLyricsSuggestion(**suggest_item).model_dump() == SharedChordLyricsSuggestion(**suggest_item).model_dump()

    suggest_res = {
        "query": "perf",
        "suggestions": [suggest_item],
    }
    assert ChordLyricsSuggestResponse(**suggest_res).model_dump() == SharedChordLyricsSuggestResponse(**suggest_res).model_dump()


# ============================================================================
# 2. Offline Japanese -> Romaji Transliteration Tests (pykakasi)
# ============================================================================


def test_transliterate_japanese_preserves_chords_and_sections() -> None:
    raw = "[Verse 1]\n[C]好きだから[G]愛してる\n[F#m7]ありがとう[Cmaj7/G]"
    romaji = transliterate_japanese_preserving_chords(raw)
    lines = romaji.splitlines()

    assert lines[0] == "[Verse 1]"
    assert "[C]" in lines[1]
    assert "[G]" in lines[1]
    assert "suki dakara" in lines[1].lower()
    assert "itoshi teru" in lines[1].lower()
    assert "[F#m7]" in lines[2]
    assert "[Cmaj7/G]" in lines[2]
    assert "arigatou" in lines[2].lower()


def test_transliterate_sukidakara_yuika_sample() -> None:
    sample = (
        "[Chorus]\n"
        "[G]かっこいいから[D]好きなんじゃない。\n"
        "[Em]好きだから[Bm]かっこいいんだよ。\n"
        "[C]誰かに[G]バカにされても[Am7]なんとも[D]ない"
    )
    assert contains_japanese(sample) is True
    romaji = transliterate_japanese_preserving_chords(sample)

    for tag in ("[Chorus]", "[G]", "[D]", "[Em]", "[Bm]", "[C]", "[Am7]"):
        assert tag in romaji
    assert "suki" in romaji.lower()
    assert "kakkoii" in romaji.lower()
    assert not contains_japanese(romaji)


def test_transliterate_leaves_non_japanese_lyrics_untouched() -> None:
    english = "[Verse 1]\nI found a [G]love for [Em]me\nDarling just [C]dive right in"
    assert contains_japanese(english) is False
    assert transliterate_japanese_preserving_chords(english) == english


@pytest.mark.anyio
async def test_romaji_endpoint_success_and_validation(client: AsyncClient) -> None:
    res = await client.post(
        "/api/v1/chords-lyrics/romaji",
        json={"content": "[C]好きだから[G]そばにいて"},
    )
    assert res.status_code == 200
    body = res.json()
    parsed = RomajiTransliterateResponse(**body)
    assert parsed.success is True
    assert parsed.has_japanese is True
    assert "[C]" in parsed.romaji_lyrics
    assert "[G]" in parsed.romaji_lyrics
    assert "suki dakara" in parsed.romaji_lyrics.lower()

    # Non-Japanese input
    res_en = await client.post(
        "/api/v1/chords-lyrics/romaji",
        json={"content": "[G]Perfect night"},
    )
    assert res_en.status_code == 200
    assert res_en.json()["has_japanese"] is False
    assert res_en.json()["romaji_lyrics"] == "[G]Perfect night"

    # Empty content rejected by Pydantic validation
    res_err = await client.post("/api/v1/chords-lyrics/romaji", json={"content": ""})
    assert res_err.status_code == 422


# ============================================================================
# 3. Chord Sheet Parser, Key Detection & Multi-Source Adapter Fallbacks
# ============================================================================


def test_convert_chord_over_lyric_and_detect_key() -> None:
    chord_over_lyric = (
        "[Intro]\n"
        "G   D   Em   C\n\n"
        "[Verse 1]\n"
        "G          D\n"
        "好きだから\n"
        "Em         C\n"
        "君が好きだよ\n"
        "G          D        G\n"
        "ずっとそばにいたい\n"
    )
    inline = convert_chord_sheet_to_inline(chord_over_lyric)
    assert inline is not None
    assert "[G]  [D]  [Em]  [C]" in inline
    assert "[G]" in inline and "[D]" in inline and "[Em]" in inline and "[C]" in inline
    assert detect_dominant_key(inline) == "G"


def test_chord_adapter_timeout_safe_fallback_and_cache() -> None:
    with patch(
        "app.services.chords_lyrics_service.requests.get",
        side_effect=requests.Timeout("Simulated 5s timeout"),
    ):
        res = fetch_chords_for_song("好きだから", "ユイカ")
        assert res is None

    clear_service_caches()

    # Valid ChordWiki response + TTL cache verification
    search_html = '<a href="/wiki/%E5%A5%BD%E3%81%8D%E3%81%A0%E3%81%8B%E3%82%89">好きだから ユイカ</a>'
    song_html = (
        '<p class="line">[G]かっこいいから[D]好きなんじゃない</p>'
        '<p class="line">[Em]好きだから[C]かっこいいんだよ</p>'
        '<p class="line">[G]ずっと[D]そばに[G]いて</p>'
    )
    with patch(
        "app.services.chords_lyrics_service.requests.get",
        side_effect=[
            _mock_http_response(text=search_html),
            _mock_http_response(text=song_html),
        ],
    ) as mock_get:
        first = fetch_chords_for_song("好きだから", "ユイカ")
        assert first is not None
        assert first["chord_source"] == "ChordWiki"
        assert first["key"] == "G"
        assert "[G]かっこいいから[D]好きなんじゃない" in first["lyrics_with_chords"]
        assert mock_get.call_count == 2

        # Second call must hit TTL cache without any HTTP call
        second = fetch_chords_for_song("好きだから", "ユイカ")
        assert second == first
        assert mock_get.call_count == 2


@pytest.mark.anyio
async def test_search_endpoint_sukidakara_yuika_with_chord_enrichment_and_fallback(
    client: AsyncClient,
) -> None:
    lrclib_items = [
        {
            "id": 424242,
            "trackName": "好きだから。",
            "artistName": "『ユイカ』",
            "albumName": "紺色に憧れて",
            "plainLyrics": "かっこいいから好きなんじゃない。\n好きだからかっこいいんだよ。",
        }
    ]

    # Case A: Chord adapter fails/times out -> graceful LRCLIB fallback with has_chords=False & auto Romaji
    def side_effect_timeout(url: str, *args: Any, **kwargs: Any) -> MagicMock:
        if "lrclib.net" in url:
            return _mock_http_response(json_data=lrclib_items)
        raise requests.Timeout("chord site timeout")

    with patch("app.services.chords_lyrics_service.requests.get", side_effect=side_effect_timeout):
        res = await client.get("/api/v1/chords-lyrics/search", params={"q": "sukidakara yuika"})

    assert res.status_code == 200
    payload = res.json()
    assert payload["success"] is True
    assert payload["total"] == 1
    item = ChordLyricsSongItem(**payload["results"][0])
    assert item.id == "lrclib-424242"
    assert item.has_chords is False
    assert item.chord_source is None
    assert item.has_japanese is True
    assert item.romaji_lyrics is not None
    assert "kakkoii" in item.romaji_lyrics.lower()

    # Case B: Chord adapter succeeds -> has_chords=True, chord_source set, Romaji preserves [Chord]
    clear_service_caches()

    def side_effect_with_chords(url: str, *args: Any, **kwargs: Any) -> MagicMock:
        if "lrclib.net" in url:
            return _mock_http_response(json_data=lrclib_items)
        if "chordwiki.org/wiki.cgi" in url:
            return _mock_http_response(
                text='<a href="/wiki/sukidakara">好きだから ユイカ</a>'
            )
        if "chordwiki.org/wiki/" in url:
            return _mock_http_response(
                text=(
                    '<p class="line">[G]かっこいいから[D]好きなんじゃない。</p>'
                    '<p class="line">[Em]好きだから[C]かっこいいんだよ。</p>'
                )
            )
        return _mock_http_response(ok=False, status_code=404)

    with patch("app.services.chords_lyrics_service.requests.get", side_effect=side_effect_with_chords):
        res_ok = await client.get("/api/v1/chords-lyrics/search", params={"q": "sukidakara yuika"})

    assert res_ok.status_code == 200
    enriched = ChordLyricsSongItem(**res_ok.json()["results"][0])
    assert enriched.has_chords is True
    assert enriched.chord_source == "ChordWiki"
    assert enriched.has_japanese is True
    assert "[G]" in enriched.lyrics_with_chords
    assert enriched.romaji_lyrics is not None
    assert "[G]" in enriched.romaji_lyrics
    assert "[D]" in enriched.romaji_lyrics
    assert "[Em]" in enriched.romaji_lyrics


# ============================================================================
# 4. YouTube Video Resolver & Strict Regex Validation Tests
# ============================================================================


def test_youtube_video_id_regex_validation() -> None:
    assert is_valid_youtube_video_id("dQw4w9WgXcQ") is True
    assert is_valid_youtube_video_id("aB1_-9XyZ01") is True
    assert is_valid_youtube_video_id(None) is False
    assert is_valid_youtube_video_id("") is False
    assert is_valid_youtube_video_id("short123") is False
    assert is_valid_youtube_video_id("toolong123456") is False
    assert is_valid_youtube_video_id("invalid!@#$") is False


@pytest.mark.anyio
async def test_youtube_resolver_endpoint_valid_cached_and_invalid_id(client: AsyncClient) -> None:
    valid_html = (
        '<script>var ytInitialData = {"contents":{"twoColumnSearchResultsRenderer":'
        '{"primaryContents":{"sectionListRenderer":{"contents":[{"itemSectionRenderer":'
        '{"contents":[{"videoRenderer":{"videoId":"eY1XtWyKlJA","title":{"runs":'
        '[{"text":"『ユイカ』「好きだから。」MV"}]}}}]}}]}}}}};</script>'
    )
    with patch(
        "app.services.chords_lyrics_service.requests.get",
        return_value=_mock_http_response(text=valid_html),
    ) as mock_get:
        res1 = await client.get(
            "/api/v1/chords-lyrics/youtube",
            params={"q": "sukidakara yuika"},
        )
        assert res1.status_code == 200
        data1 = YouTubeResolveResponse(**res1.json())
        assert data1.success is True
        assert data1.video_id == "eY1XtWyKlJA"
        assert data1.youtube_url == "https://www.youtube.com/watch?v=eY1XtWyKlJA"
        assert data1.embed_url == "https://www.youtube-nocookie.com/embed/eY1XtWyKlJA"
        assert mock_get.call_count == 1

        # Second call hits TTL cache
        res2 = await client.get(
            "/api/v1/chords-lyrics/youtube",
            params={"q": "sukidakara yuika"},
        )
        assert res2.status_code == 200
        assert res2.json()["video_id"] == "eY1XtWyKlJA"
        assert mock_get.call_count == 1

    # Invalid videoId in HTML must be rejected strictly
    clear_service_caches()
    bad_html = '<script>var ytInitialData = {"videoId":"bad_id_!@#"};</script>"videoId":"not_valid"'
    with patch(
        "app.services.chords_lyrics_service.requests.get",
        return_value=_mock_http_response(text=bad_html),
    ):
        res_bad = await client.get(
            "/api/v1/chords-lyrics/youtube",
            params={"q": "unknown query"},
        )
        assert res_bad.status_code == 200
        bad_data = YouTubeResolveResponse(**res_bad.json())
        assert bad_data.success is False
        assert bad_data.video_id is None
        assert bad_data.embed_url is None

    # Blank query rejected cleanly
    res_blank = await client.get("/api/v1/chords-lyrics/youtube", params={"q": "   "})
    assert res_blank.status_code == 400


def test_youtube_resolver_timeout_returns_safe_empty() -> None:
    with patch(
        "app.services.chords_lyrics_service.requests.get",
        side_effect=requests.Timeout("YouTube timeout"),
    ):
        res = resolve_youtube_video("sukidakara yuika")
    assert res["success"] is False
    assert res["video_id"] is None
    assert res["embed_url"] is None


# ============================================================================
# 5. Fast Autocomplete / Typeahead Suggestions Tests
# ============================================================================


def test_suggest_prefix_ranking_photogr_prioritizes_photograph() -> None:
    lrclib_items = [
        {
            "id": 101,
            "trackName": "Best Photograph",
            "artistName": "Some Band",
            "plainLyrics": "Look at this photograph",
        },
        {
            "id": 102,
            "trackName": "Memories of Photogr",
            "artistName": "Another Artist",
            "plainLyrics": "In a frame",
        },
        {
            "id": 103,
            "trackName": "Photographic",
            "artistName": "Depeche Mode",
            "plainLyrics": "Lyrics mentioning nothing",
        },
        {
            "id": 104,
            "trackName": "Photograph",
            "artistName": "Ed Sheeran",
            "plainLyrics": "Loving can hurt",
        },
        {
            "id": 105,
            "trackName": "Myphotogr Tune",
            "artistName": "Indie Band",
            "plainLyrics": "Substring match only",
        },
    ]

    with patch(
        "app.services.chords_lyrics_service.requests.get",
        return_value=_mock_http_response(json_data=lrclib_items),
    ) as mock_get:
        suggestions = suggest_songs_for_query("photogr", limit=8)

    assert len(suggestions) == 5
    assert suggestions[0].title == "Photograph"
    assert suggestions[0].artist == "Ed Sheeran"
    # Prefix matches ("Photograph", "Photographic") must outrank word-boundary & substring matches
    titles = [item.title for item in suggestions]
    assert titles.index("Photograph") < titles.index("Best Photograph")
    assert titles.index("Photographic") < titles.index("Best Photograph")
    assert titles.index("Best Photograph") < titles.index("Myphotogr Tune")
    assert mock_get.call_count == 1
    assert mock_get.call_args.kwargs["timeout"] == 2.5


def test_suggest_prioritizes_has_chords_on_equal_score() -> None:
    from app.services.chords_lyrics_service import _chord_sheet_cache

    _chord_sheet_cache.set(
        "photographic::depeche mode",
        {"lyrics_with_chords": "[Am]White house", "key": "Am", "chord_source": "ChordTela"},
    )
    lrclib_items = [
        {
            "id": 111,
            "trackName": "Photograph",
            "artistName": "Ed Sheeran",
            "plainLyrics": "Loving can hurt",
        },
        {
            "id": 112,
            "trackName": "Photographic",
            "artistName": "Depeche Mode",
            "plainLyrics": "White house",
        },
    ]
    with patch(
        "app.services.chords_lyrics_service.requests.get",
        return_value=_mock_http_response(json_data=lrclib_items),
    ):
        suggestions = suggest_songs_for_query("photogr", limit=8)

    assert len(suggestions) == 2
    assert suggestions[0].title == "Photographic"
    assert suggestions[0].has_chords is True
    assert suggestions[1].title == "Photograph"
    assert suggestions[1].has_chords is False


def test_suggest_deduplicates_title_and_artist_preferring_verified_and_chords() -> None:
    lrclib_items = [
        {
            "id": 201,
            "trackName": "  Perfect ",
            "artistName": "ed sheeran",
            "plainLyrics": "I found a love for me",
        },
        {
            "id": 202,
            "trackName": "Perfect",
            "artistName": "Ed Sheeran",
            "plainLyrics": "Duplicate LRCLIB entry",
        },
        {
            "id": 203,
            "trackName": "Perfect Strangers",
            "artistName": "Jonas Blue",
            "plainLyrics": "Maybe we are perfect strangers",
        },
        {
            "id": 204,
            "trackName": "perfect strangers",
            "artistName": "jonas blue",
            "plainLyrics": "Duplicate LRCLIB entry",
        },
    ]

    with patch(
        "app.services.chords_lyrics_service.requests.get",
        return_value=_mock_http_response(json_data=lrclib_items),
    ):
        suggestions = suggest_songs_for_query("perf", limit=8)

    # Expect exactly 2 deduplicated songs: Perfect (Ed Sheeran) and Perfect Strangers (Jonas Blue)
    assert len(suggestions) == 2
    assert suggestions[0].id == "builtin-ed-sheeran-perfect"
    assert suggestions[0].title == "Perfect"
    assert suggestions[0].has_chords is True
    assert suggestions[0].source == "Arpegia Verified Chords"
    assert suggestions[1].title == "Perfect Strangers"
    assert suggestions[1].has_chords is False


def test_suggest_short_query_under_two_chars_skips_external_lrclib() -> None:
    with patch(
        "app.services.chords_lyrics_service.requests.get",
        side_effect=AssertionError("External LRCLIB must not be called for queries < 2 chars"),
    ) as mock_get:
        empty_res = suggest_songs_for_query("   ")
        assert empty_res == []

        single_char_res = suggest_songs_for_query("d")
        assert len(single_char_res) == 1
        assert single_char_res[0].id == "builtin-sheila-dan"
        assert single_char_res[0].title == "Dan"
        assert single_char_res[0].has_chords is True
        assert mock_get.call_count == 0


def test_suggest_graceful_fallback_on_lrclib_timeout_or_error() -> None:
    with patch(
        "app.services.chords_lyrics_service.requests.get",
        side_effect=requests.Timeout("LRCLIB timed out"),
    ):
        # Should still return matching verified built-in song without raising
        suggestions = suggest_songs_for_query("perf", limit=8)

    assert len(suggestions) == 1
    assert suggestions[0].id == "builtin-ed-sheeran-perfect"
    assert suggestions[0].title == "Perfect"

    with patch(
        "app.services.chords_lyrics_service.requests.get",
        side_effect=requests.ConnectionError("Network down"),
    ):
        empty_suggestions = suggest_songs_for_query("photogr", limit=8)

    assert empty_suggestions == []


def test_suggest_ttl_cache_and_japanese_regex_without_pykakasi() -> None:
    lrclib_items = [
        {
            "id": 301,
            "trackName": "好きだから。",
            "artistName": "『ユイカ』",
            "plainLyrics": "かっこいいから好きなんじゃない。",
        }
    ]
    with patch(
        "app.services.chords_lyrics_service.requests.get",
        return_value=_mock_http_response(json_data=lrclib_items),
    ) as mock_get, patch(
        "app.services.chords_lyrics_service.transliterate_japanese_preserving_chords",
        side_effect=AssertionError("pykakasi must not run in /suggest"),
    ):
        first = suggest_songs_for_query("  好き  ", limit=5)
        second = suggest_songs_for_query("好き", limit=5)

    assert len(first) == 1
    assert first[0].has_japanese is True
    assert first == second
    assert mock_get.call_count == 1


@pytest.mark.anyio
async def test_suggest_endpoint_returns_valid_schema_and_enforces_limit(
    client: AsyncClient,
) -> None:
    lrclib_items = [
        {
            "id": 501,
            "trackName": "Photograph",
            "artistName": "Ed Sheeran",
            "plainLyrics": "Loving can hurt",
        },
        {
            "id": 502,
            "trackName": "A Photograph of You",
            "artistName": "Depeche Mode",
            "plainLyrics": "Look at this",
        },
    ]
    with patch(
        "app.services.chords_lyrics_service.requests.get",
        return_value=_mock_http_response(json_data=lrclib_items),
    ):
        res = await client.get("/api/v1/chords-lyrics/suggest", params={"q": "photogr", "limit": 8})

    assert res.status_code == 200
    parsed = ChordLyricsSuggestResponse(**res.json())
    assert parsed.query == "photogr"
    assert len(parsed.suggestions) == 2
    assert parsed.suggestions[0].title == "Photograph"
    assert parsed.suggestions[0].artist == "Ed Sheeran"

    # Limit bounds (1..15) validated by FastAPI
    res_low = await client.get("/api/v1/chords-lyrics/suggest", params={"q": "photogr", "limit": 0})
    assert res_low.status_code == 422

    res_high = await client.get("/api/v1/chords-lyrics/suggest", params={"q": "photogr", "limit": 16})
    assert res_high.status_code == 422
