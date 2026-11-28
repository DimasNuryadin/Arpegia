"""Lyrics Search & Multi-Language Translation Service.

Integrates with LRCLIB (free, open, no-API-key lyrics database) for live song lyrics search,
and translates lyrics line-by-line while preserving chord markers.
"""

import logging
import re
from typing import Any, Dict, List
import requests

logger = logging.getLogger(__name__)

LRCLIB_SEARCH_URL = "https://lrclib.net/api/search"
GOOGLE_TRANSLATE_URL = "https://translate.googleapis.com/translate_a/single"

# Curated starter songs with full accurate chords + lyrics
VERIFIED_CHORD_LYRICS_SONGS: List[Dict[str, Any]] = [
    {
        "id": "builtin-sheila-dan",
        "title": "Dan",
        "artist": "Sheila On 7",
        "key": "A",
        "bpm": 108,
        "content": """[Intro]
[A]  [E]  [F#m]  [D]

[Verse 1]
[A]Dan... [E]
[F#m]Dan bila esok datang kem[D]bali
[A]Seperti sedia ka[E]la
[F#m]Dimana kau bisa ber[D]canda

[Pre-Chorus]
[Bm]Dan perlahan kau pun [E]lupakan aku
[C#m]Mimpi burukmu [F#m]
[Bm]Dimana t'lah kutancap[E]kan duri tajam
[A]Kau pun menangis, menangis sa[E]daku...
[D]Maafkan aku...

[Chorus]
[A]Bukan maksudku, bukan inginku
[E]Melukaimu sadarkah kau di sini ku pun terluka
[F#m]Melupakanmu, menepikanmu
[D]Maafkan aku, lupakanlah saja diriku
[A]Bila itu bisa membuatmu [E]kembali bersinar
[F#m]Dan berpijar seperti dulu [D]kala
[A]Caci maki saja diriku...""",
    },
    {
        "id": "builtin-peterpan-semua-tentang-kita",
        "title": "Semua Tentang Kita",
        "artist": "Peterpan (NOAH)",
        "key": "C",
        "bpm": 88,
        "content": """[Intro]
[C]  [G]  [Am]  [Em]  [F]  [C]  [Am]  [G]

[Verse 1]
[C]Waktu ter[G]asa sema[Am]kin berla[Em]lu
[F]Tinggalkan ce[C]rita ten[Am]tang kita[G]
[C]Akan ti[G]ada la[Am]gi kini taw[Em]amu
[F]Tuk hapuskan [C]semua se[Am]pi di ha[G]ti

[Chorus]
[C]Ada ce[Bm]rita ten[Am]tang aku dan [G]dia
[F]Dan kita ber[C]sama sa[Am]at dulu ka[G]la
[C]Ada ce[Bm]rita ten[Am]tang masa yang in[G]dah
[F]Saat kita ber[C]duka sa[Am]at kita ter[G]tawa""",
    },
    {
        "id": "builtin-ed-sheeran-perfect",
        "title": "Perfect",
        "artist": "Ed Sheeran",
        "key": "G",
        "bpm": 95,
        "content": """[Verse 1]
I found a [G]love for [Em]me
Darling just [C]dive right in, and follow my [D]lead
Well I found a [G]girl, beautiful and [Em]sweet
I never [C]knew you were the someone waiting for [D]me

[Pre-Chorus]
'Cause we were just kids when we [G]fell in love
Not knowing [Em]what it was
I will not [C]give you up this [G]ti-[D]ime
But darling just [G]kiss me slow, your heart is [Em]all I own
And in your [C]eyes you're holding [D]mine

[Chorus]
Baby, [Em]I'm [C]dancing in the [G]dark, with [D]you between my [Em]arms
[C]Barefoot on the [G]grass, [D]listening to our [Em]favorite song
When you [C]said you looked a [G]mess, I whispered [D]underneath my [Em]breath
But you [C]heard it, darling [G]you look [D]perfect to[G]night""",
    },
    {
        "id": "builtin-eagles-hotel-california",
        "title": "Hotel California",
        "artist": "Eagles",
        "key": "Bm",
        "bpm": 74,
        "content": """[Verse 1]
[Bm]On a dark desert highway, [F#]cool wind in my hair
[A]Warm smell of colitas, [E]rising up through the air
[G]Up ahead in the distance, [D]I saw a shimmering light
[Em]My head grew heavy and my sight grew dim
[F#]I had to stop for the night

[Chorus]
[G]Welcome to the Hotel Cali[D]fornia
Such a [F#]lovely place (such a lovely place), such a [Bm]lovely face
[G]Plenty of room at the Hotel Cali[D]fornia
Any [Em]time of year (any time of year), you can [F#]find it here""",
    },
]


def search_songs_and_lyrics(query: str) -> List[Dict[str, Any]]:
    """Search curated chord+lyrics library AND live LRCLIB lyrics API."""
    q = query.strip()
    results: List[Dict[str, Any]] = []
    seen_keys = set()

    # 1. Match built-in verified chord+lyrics songs first
    q_lower = q.lower()
    for song in VERIFIED_CHORD_LYRICS_SONGS:
        if (
            not q_lower
            or q_lower in song["title"].lower()
            or q_lower in song["artist"].lower()
        ):
            results.append(
                {
                    "id": song["id"],
                    "title": song["title"],
                    "artist": song["artist"],
                    "album": "Koleksi Chord Terverifikasi",
                    "key": song["key"],
                    "bpm": song["bpm"],
                    "has_chords": True,
                    "source": "Arpegia Verified Chords",
                    "content": song["content"],
                }
            )
            seen_keys.add((song["title"].lower(), song["artist"].lower()))

    if not q:
        return results

    # 2. Live search via LRCLIB (open public lyrics database)
    try:
        resp = requests.get(
            LRCLIB_SEARCH_URL,
            params={"q": q},
            headers={"User-Agent": "Arpegia-Guitar-Studio/1.0"},
            timeout=8,
        )
        if resp.ok:
            items = resp.json()
            if isinstance(items, list):
                for item in items[:15]:
                    title = str(item.get("trackName") or item.get("name") or "").strip()
                    artist = str(item.get("artistName") or "").strip()
                    plain_lyrics = str(item.get("plainLyrics") or "").strip()
                    if not title or not plain_lyrics:
                        continue
                    dedup_key = (title.lower(), artist.lower())
                    if dedup_key in seen_keys:
                        continue
                    seen_keys.add(dedup_key)
                    results.append(
                        {
                            "id": f"lrclib-{item.get('id', len(results))}",
                            "title": title,
                            "artist": artist or "Unknown Artist",
                            "album": str(item.get("albumName") or ""),
                            "key": "C",
                            "bpm": 100,
                            "has_chords": False,
                            "source": "LRCLIB Live Lyrics",
                            "content": plain_lyrics,
                        }
                    )
    except Exception as exc:
        logger.warning("LRCLIB live search failed for '%s': %s", q, exc)

    return results


def _translate_text_chunk(text: str, target_lang: str, source_lang: str = "auto") -> str:
    """Translate a plain text block using Google Translate public GTX endpoint."""
    if not text.strip():
        return text
    resp = requests.get(
        GOOGLE_TRANSLATE_URL,
        params={
            "client": "gtx",
            "sl": source_lang,
            "tl": target_lang,
            "dt": "t",
            "q": text,
        },
        headers={"User-Agent": "Mozilla/5.0"},
        timeout=10,
    )
    resp.raise_for_status()
    data = resp.json()
    # data[0] is a list of [translated_segment, original_segment, ...]
    segments = data[0] if isinstance(data, list) and data else []
    return "".join(str(seg[0]) for seg in segments if isinstance(seg, list) and seg and seg[0])


def translate_lyrics_preserving_chords(
    content: str,
    target_lang: str = "id",
    source_lang: str = "auto",
) -> List[Dict[str, str]]:
    """Translate lyrics line-by-line while stripping/preserving chord tokens cleanly.

    Returns a list of { original_line, stripped_lyrics, translated_lyrics } for every line.
    """
    lines = content.splitlines()
    clean_lines: List[str] = []
    section_re = re.compile(r"^\s*\[(?:Intro|Verse|Chorus|Pre-Chorus|Bridge|Outro|Solo|Interlude|Refrain).*?\]\s*$", re.I)
    bracket_chord_re = re.compile(r"\[([^\]]+)\]")

    # Track which lines are actual lyric lines (not empty, not section headers, not chord-only lines)
    lyric_indices: List[int] = []
    for idx, line in enumerate(lines):
        stripped = line.strip()
        if not stripped or section_re.match(stripped):
            clean_lines.append("")
            continue
        # Remove [Chord] tokens to get pure lyric text for clean translation
        no_brackets = bracket_chord_re.sub("", line).strip()
        # Also detect chord-only lines like "C   G   Am   F"
        tokens = no_brackets.split()
        chord_like_re = re.compile(r"^[A-G][#b]?(?:m|maj|min|dim|aug|sus|add)?[0-9]*(?:/[A-G][#b]?)?$")
        if not no_brackets or (tokens and all(chord_like_re.match(t) for t in tokens)):
            clean_lines.append("")
            continue
        clean_lines.append(no_brackets)
        lyric_indices.append(idx)

    translations: Dict[int, str] = {}
    if lyric_indices:
        # Batch translate in chunks of ~25 lines using newline separator
        batch_size = 25
        for start in range(0, len(lyric_indices), batch_size):
            batch_idxs = lyric_indices[start : start + batch_size]
            batch_text = "\n".join(clean_lines[i] for i in batch_idxs)
            try:
                translated_block = _translate_text_chunk(batch_text, target_lang, source_lang)
                translated_parts = translated_block.splitlines()
                for offset, orig_idx in enumerate(batch_idxs):
                    if offset < len(translated_parts):
                        translations[orig_idx] = translated_parts[offset].strip()
                    else:
                        translations[orig_idx] = clean_lines[orig_idx]
            except Exception as exc:
                logger.warning("Lyrics translation chunk failed: %s", exc)
                for orig_idx in batch_idxs:
                    translations[orig_idx] = clean_lines[orig_idx]

    return [
        {
            "original_line": lines[i],
            "stripped_lyrics": clean_lines[i],
            "translated_lyrics": translations.get(i, ""),
        }
        for i in range(len(lines))
    ]
