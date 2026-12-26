"""Lyrics Search, Multi-Source Chord Sheet Adapter, Japanese Romaji & YouTube Resolver Service.

Integrates:
1. Built-in verified guitar chord+lyrics library.
2. Live LRCLIB public lyrics search (no API key required).
3. Multi-source public guitar chord sheet adapters (ChordTela, ChordWiki, J-Total Music)
   with a strict 5s timeout, in-memory TTL cache, chord-over-lyric -> inline [Chord]Lirik
   normalization, and dominant musical key detection.
4. Offline Japanese -> Romaji transliteration via pykakasi preserving all [Chord] and section tags.
5. No-API-key YouTube video resolver with in-memory TTL cache, strict 11-char regex validation,
   and privacy-enhanced youtube-nocookie.com embed URLs.
"""

from html import unescape
from html.parser import HTMLParser
import json
import logging
import re
import threading
import time
from typing import Any, Dict, List, Optional, Tuple
import unicodedata
import urllib.parse

try:
    import pykakasi  # type: ignore
except ImportError:
    pykakasi = None  # type: ignore
import requests

from app.schemas.analysis import ChordLyricsSuggestion

logger = logging.getLogger(__name__)

LRCLIB_SEARCH_URL = "https://lrclib.net/api/search"
GOOGLE_TRANSLATE_URL = "https://translate.googleapis.com/translate_a/single"
YOUTUBE_SEARCH_URL = "https://www.youtube.com/results"
YOUTUBE_WATCH_URL_TEMPLATE = "https://www.youtube.com/watch?v={video_id}"
YOUTUBE_EMBED_URL_TEMPLATE = "https://www.youtube-nocookie.com/embed/{video_id}"

CHORD_ADAPTER_TIMEOUT_SECONDS = 5.0
YOUTUBE_RESOLVE_TIMEOUT_SECONDS = 5.0
SUGGEST_LRCLIB_TIMEOUT_SECONDS = 2.5
CHORD_CACHE_TTL_SECONDS = 1800.0
YOUTUBE_CACHE_TTL_SECONDS = 3600.0
SUGGEST_CACHE_TTL_SECONDS = 300.0
MAX_CHORD_ENRICH_PER_SEARCH = 3
DEFAULT_SUGGEST_LIMIT = 8
MAX_SUGGEST_LIMIT = 15

YOUTUBE_VIDEO_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{11}$")
JAPANESE_CHAR_RE = re.compile(r"[\u3040-\u30ff\u4e00-\u9faf]")
BRACKET_TOKEN_RE = re.compile(r"(\[[^\]]+\])")
SECTION_HEADER_RE = re.compile(
    r"^\s*\[(?:Intro|Verse|Chorus|Pre-Chorus|Bridge|Outro|Solo|Interlude|Refrain|Hook|Coda|Intro/Outro|End).*?\]\s*$",
    re.I,
)
CHORD_TOKEN_RE = re.compile(
    r"^[A-G][#b]?(?:(?:maj|min|m|M|dim|aug|sus|add)?[0-9]*(?:maj|min|m|dim|aug|sus|add)?[0-9]*)"
    r"(?:\([^)]+\))?(?:/[A-G][#b]?)?$"
)

_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)


class _TTLCache:
    """Thread-safe bounded in-memory TTL cache."""

    def __init__(self, ttl_seconds: float, max_size: int = 256) -> None:
        self._ttl_seconds = ttl_seconds
        self._max_size = max_size
        self._store: Dict[str, Tuple[float, Any]] = {}
        self._lock = threading.Lock()

    def get(self, key: str) -> Tuple[bool, Any]:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return False, None
            expires_at, value = entry
            if now >= expires_at:
                del self._store[key]
                return False, None
            return True, value

    def set(self, key: str, value: Any, ttl_override: Optional[float] = None) -> None:
        ttl = self._ttl_seconds if ttl_override is None else ttl_override
        expires_at = time.monotonic() + ttl
        with self._lock:
            if len(self._store) >= self._max_size and key not in self._store:
                # Evict oldest entry
                oldest_key = min(self._store, key=lambda k: self._store[k][0])
                del self._store[oldest_key]
            self._store[key] = (expires_at, value)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


_chord_sheet_cache = _TTLCache(ttl_seconds=CHORD_CACHE_TTL_SECONDS, max_size=256)
_youtube_cache = _TTLCache(ttl_seconds=YOUTUBE_CACHE_TTL_SECONDS, max_size=512)
_suggest_cache = _TTLCache(ttl_seconds=SUGGEST_CACHE_TTL_SECONDS, max_size=512)

_kakasi_lock = threading.Lock()
_kakasi_instance: Optional[Any] = None


def _get_kakasi() -> Any:
    """Lazily initialize singleton pykakasi converter."""
    global _kakasi_instance
    if pykakasi is None:
        raise RuntimeError(
            "Japanese romaji transliteration requires 'pykakasi'. "
            "Install pykakasi>=2.3.0 to enable this feature."
        )
    if _kakasi_instance is None:
        with _kakasi_lock:
            if _kakasi_instance is None:
                _kakasi_instance = pykakasi.kakasi()
    return _kakasi_instance


def clear_service_caches() -> None:
    """Clear in-memory TTL caches (primarily for deterministic unit testing)."""
    _chord_sheet_cache.clear()
    _youtube_cache.clear()
    _suggest_cache.clear()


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


# ============================================================================
# Japanese Script Detection & Offline Romaji Transliteration (pykakasi)
# ============================================================================


def contains_japanese(text: str) -> bool:
    """Return True if text contains Hiragana, Katakana, or Kanji characters."""
    if not text:
        return False
    return bool(JAPANESE_CHAR_RE.search(text))


def _transliterate_plain_japanese_segment(segment: str) -> str:
    """Transliterate a non-bracket text segment containing Japanese into Romaji."""
    if not contains_japanese(segment):
        return segment

    leading_ws = segment[: len(segment) - len(segment.lstrip())]
    trailing_ws = segment[len(segment.rstrip()) :]
    core = segment.strip()
    if not core:
        return segment

    kks = _get_kakasi()
    converted = kks.convert(core)

    out = ""
    punct_no_space_before = set(".,!?;:)]}\"’”」』、。")
    punct_no_space_after = set("([{\"‘“「『")

    for item in converted:
        token = str(item.get("hepburn") or item.get("orig") or "")
        if not token:
            continue

        # Normalize Japanese fullwidth punctuation if any remained
        token = (
            token.replace("。", ".")
            .replace("、", ",")
            .replace("！", "!")
            .replace("？", "?")
            .replace("　", " ")
        )

        if not out:
            out = token.lstrip()
            continue

        if token[0].isspace() or out[-1].isspace():
            out += token
        elif token[0] in punct_no_space_before or out[-1] in punct_no_space_after:
            out += token
        else:
            out += " " + token

    collapsed = re.sub(r" {2,}", " ", out).strip()
    return f"{leading_ws}{collapsed}{trailing_ws}"


def _capitalize_first_lyric_char(line: str) -> str:
    """Capitalize the first ASCII letter outside [...] bracket tokens on a line."""
    parts = BRACKET_TOKEN_RE.split(line)
    capitalized = False
    rebuilt: List[str] = []
    for part in parts:
        if not capitalized and part and not (part.startswith("[") and part.endswith("]")):
            chars = list(part)
            for idx, ch in enumerate(chars):
                if "a" <= ch <= "z":
                    chars[idx] = ch.upper()
                    capitalized = True
                    break
                if "A" <= ch <= "Z":
                    capitalized = True
                    break
            part = "".join(chars)
        rebuilt.append(part)
    return "".join(rebuilt)


def transliterate_japanese_preserving_chords(content: str) -> str:
    """Transliterate Japanese lyrics to Romaji offline while preserving [Chord] & section tags."""
    if not content:
        return content

    out_lines: List[str] = []
    for line in content.splitlines():
        if not contains_japanese(line):
            out_lines.append(line)
            continue

        parts = BRACKET_TOKEN_RE.split(line)
        line_parts: List[str] = []
        prev_was_jp = False

        for idx, part in enumerate(parts):
            if not part:
                continue

            is_bracket = part.startswith("[") and part.endswith("]")
            if is_bracket:
                has_following_non_empty = any(bool(p.strip()) for p in parts[idx + 1 :])
                if (
                    prev_was_jp
                    and has_following_non_empty
                    and line_parts
                    and not line_parts[-1].endswith((" ", "\t", "\n"))
                ):
                    line_parts.append(" ")
                line_parts.append(part)
                prev_was_jp = False
            else:
                if contains_japanese(part):
                    romaji_part = _transliterate_plain_japanese_segment(part)
                    line_parts.append(romaji_part)
                    prev_was_jp = True
                else:
                    line_parts.append(part)
                    prev_was_jp = False

        joined = "".join(line_parts)
        out_lines.append(_capitalize_first_lyric_char(joined))

    return "\n".join(out_lines)


# ============================================================================
# Chord Sheet Parsing, Inline Conversion & Dominant Key Detection
# ============================================================================

_NOTE_TO_SEMITONE = {
    "C": 0,
    "B#": 0,
    "C#": 1,
    "DB": 1,
    "D": 2,
    "D#": 3,
    "EB": 3,
    "E": 4,
    "FB": 4,
    "E#": 5,
    "F": 5,
    "F#": 6,
    "GB": 6,
    "G": 7,
    "G#": 8,
    "AB": 8,
    "A": 9,
    "A#": 10,
    "BB": 10,
    "B": 11,
    "CB": 11,
}
_SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
_FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]


def _extract_inline_chords(content: str) -> List[str]:
    """Return all valid chord symbols found inside [...] brackets."""
    chords: List[str] = []
    for match in re.finditer(r"\[([^\]]+)\]", content):
        token = match.group(1).strip()
        if CHORD_TOKEN_RE.match(token):
            chords.append(token)
    return chords


def _parse_chord_root_quality(chord: str) -> Optional[Tuple[int, bool, str]]:
    """Return (root_semitone, is_minor, original_root_spelling) for a chord symbol."""
    base = chord.split("/")[0].strip()
    m = re.match(r"^([A-G][#b]?)(.*)$", base)
    if not m:
        return None
    root_str, suffix = m.group(1), m.group(2)
    semitone = _NOTE_TO_SEMITONE.get(root_str.upper())
    if semitone is None:
        return None
    is_minor = bool(
        (suffix.startswith("m") and not suffix.startswith("maj"))
        or suffix.startswith("min")
        or suffix.startswith("dim")
    )
    return semitone, is_minor, root_str


def detect_dominant_key(content: str) -> str:
    """Estimate dominant musical key (e.g. 'C', 'Am', 'F#m') from inline [Chord] markers."""
    chords = _extract_inline_chords(content)
    if not chords:
        return "C"

    parsed = []
    root_spellings: Dict[int, str] = {}
    for ch in chords:
        info = _parse_chord_root_quality(ch)
        if info is not None:
            semi, is_minor, spelling = info
            parsed.append((semi, is_minor))
            root_spellings.setdefault(semi, spelling)

    if not parsed:
        return "C"

    # Diatonic triad templates: (semitone_offset, is_minor)
    major_diatonic = {(0, False), (2, True), (4, True), (5, False), (7, False), (9, True)}
    minor_diatonic = {(0, True), (3, False), (5, True), (7, True), (7, False), (8, False), (10, False)}

    best_score = -1.0
    best_key = "C"

    first_chord = parsed[0]
    last_chord = parsed[-1]

    for tonic in range(12):
        # Major candidate
        maj_score = 0.0
        for semi, is_min in parsed:
            rel = (semi - tonic) % 12
            if (rel, is_min) in major_diatonic:
                maj_score += 2.0 if rel == 0 else (1.3 if rel in (5, 7) else 1.0)
        if first_chord == (tonic, False):
            maj_score += 2.5
        if last_chord == (tonic, False):
            maj_score += 2.5

        if maj_score > best_score:
            best_score = maj_score
            name = root_spellings.get(tonic) or _SHARP_NAMES[tonic]
            best_key = name

        # Minor candidate
        min_score = 0.0
        for semi, is_min in parsed:
            rel = (semi - tonic) % 12
            if (rel, is_min) in minor_diatonic:
                min_score += 2.0 if rel == 0 else (1.3 if rel in (5, 7) else 1.0)
        if first_chord == (tonic, True):
            min_score += 2.5
        if last_chord == (tonic, True):
            min_score += 2.5

        if min_score > best_score:
            best_score = min_score
            name = root_spellings.get(tonic) or _SHARP_NAMES[tonic]
            best_key = f"{name}m"

    return best_key


class _HTMLTextExtractor(HTMLParser):
    """Lightweight stdlib HTML -> clean text extractor preserving line breaks."""

    def __init__(self) -> None:
        super().__init__()
        self._chunks: List[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        tag_lower = tag.lower()
        if tag_lower in ("script", "style", "noscript"):
            self._skip_depth += 1
        elif self._skip_depth == 0 and tag_lower in ("br", "p", "div", "li", "tr", "h1", "h2", "h3", "h4"):
            self._chunks.append("\n")

    def handle_endtag(self, tag: str) -> None:
        tag_lower = tag.lower()
        if tag_lower in ("script", "style", "noscript"):
            self._skip_depth = max(0, self._skip_depth - 1)
        elif self._skip_depth == 0 and tag_lower in ("p", "div", "li", "tr", "h1", "h2", "h3", "h4", "pre"):
            self._chunks.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            self._chunks.append(data)

    def get_text(self) -> str:
        return unescape("".join(self._chunks))


def _html_to_text(raw_html: str) -> str:
    """Convert raw HTML snippet into plain text with preserved line breaks."""
    parser = _HTMLTextExtractor()
    parser.feed(raw_html)
    parser.close()
    return parser.get_text()


def _is_chord_only_line(line: str) -> bool:
    """Return True when a line consists solely of valid guitar chord tokens."""
    stripped = line.strip()
    if not stripped or SECTION_HEADER_RE.match(stripped):
        return False
    # Ignore already-inline bracketed lines
    if "[" in stripped and "]" in stripped:
        return False

    tokens = stripped.split()
    if not tokens:
        return False
    if not all(CHORD_TOKEN_RE.match(tok) for tok in tokens):
        return False
    # Guard against single English lyric word "A"
    if len(tokens) == 1 and tokens[0] == "A":
        return False
    return True


def _visual_width(ch: str) -> int:
    """Approximate monospace display width (2 for CJK full-width, 1 otherwise)."""
    return 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1


def _char_index_for_visual_col(text: str, target_col: int) -> int:
    """Find character index in text corresponding to monospace visual column."""
    col = 0
    for idx, ch in enumerate(text):
        if col >= target_col:
            return idx
        col += _visual_width(ch)
    return len(text)


def _merge_chord_and_lyric_lines(chord_line: str, lyric_line: str) -> str:
    """Insert [Chord] markers from a chord-above-lyric line inline into the lyric line."""
    chord_matches = list(re.finditer(r"\S+", chord_line))
    if not chord_matches:
        return lyric_line

    insertions: List[Tuple[int, str]] = []
    trailing_chords: List[str] = []

    lyric_visual_len = sum(_visual_width(c) for c in lyric_line)
    for m in chord_matches:
        chord_sym = m.group(0)
        col = m.start()
        if col <= lyric_visual_len:
            char_idx = _char_index_for_visual_col(lyric_line, col)
            insertions.append((char_idx, f"[{chord_sym}]"))
        else:
            trailing_chords.append(f"[{chord_sym}]")

    # Apply insertions from right to left so indices remain valid
    result = lyric_line
    for char_idx, tag in sorted(insertions, key=lambda x: x[0], reverse=True):
        result = result[:char_idx] + tag + result[char_idx:]

    if trailing_chords:
        sep = " " if result and not result.endswith(" ") else ""
        result = result + sep + " ".join(trailing_chords)

    return result


def convert_chord_sheet_to_inline(raw_text: str) -> Optional[str]:
    """Normalize ChordPro, inline [Chord], or chord-above-lyric sheets to inline [Chord]Lirik.

    Returns None if fewer than 2 valid guitar chords are present.
    """
    if not raw_text or not raw_text.strip():
        return None

    text = raw_text.replace("\r\n", "\n").replace("\r", "\n")

    # Convert ChordPro directives if present
    cleaned_lines: List[str] = []
    for line in text.splitlines():
        stripped = line.strip()
        # ChordPro comment/section directive e.g. {c: Chorus} or {comment: Verse 1}
        comment_match = re.match(r"^\{(?:c|comment)\s*:\s*([^}]+)\}$", stripped, re.I)
        if comment_match:
            cleaned_lines.append(f"[{comment_match.group(1).strip()}]")
            continue
        # Skip ChordPro metadata directives like {title:...}, {artist:...}, {soc}, {eoc}
        if re.match(r"^\{[a-zA-Z_-]+(?:\s*:[^}]*)?\}$", stripped):
            continue
        cleaned_lines.append(line.rstrip())

    # If already inline [Chord] format with enough chords, return normalized text
    candidate_inline = "\n".join(cleaned_lines).strip()
    if len(_extract_inline_chords(candidate_inline)) >= 2:
        return candidate_inline

    # Otherwise convert chord-above-lyric pairs into inline [Chord]Lirik
    out_lines: List[str] = []
    i = 0
    n = len(cleaned_lines)
    while i < n:
        curr = cleaned_lines[i]
        if _is_chord_only_line(curr):
            next_line = cleaned_lines[i + 1] if i + 1 < n else ""
            if (
                next_line.strip()
                and not _is_chord_only_line(next_line)
                and not SECTION_HEADER_RE.match(next_line.strip())
            ):
                out_lines.append(_merge_chord_and_lyric_lines(curr, next_line))
                i += 2
                continue
            else:
                tokens = curr.strip().split()
                out_lines.append("  ".join(f"[{tok}]" for tok in tokens))
                i += 1
                continue
        out_lines.append(curr)
        i += 1

    final_text = "\n".join(out_lines).strip()
    if len(_extract_inline_chords(final_text)) < 2:
        return None
    return final_text


# ============================================================================
# Public Chord Sheet Adapters (5s Timeout + In-Memory TTL Cache)
# ============================================================================


def _title_artist_match_score(candidate_text: str, title: str, artist: str) -> float:
    """Compute simple token overlap score to ensure fetched page matches the song."""
    cand_lower = candidate_text.lower()
    score = 0.0
    title_tokens = [t for t in re.split(r"\s+", title.strip().lower()) if len(t) >= 2]
    artist_tokens = [t for t in re.split(r"\s+", artist.strip().lower()) if len(t) >= 2]

    if title.strip().lower() in cand_lower:
        score += 3.0
    for tok in title_tokens:
        if tok in cand_lower:
            score += 1.0
    for tok in artist_tokens:
        if tok in cand_lower:
            score += 1.0
    return score


def _fetch_chordwiki_chords(title: str, artist: str, timeout: float = CHORD_ADAPTER_TIMEOUT_SECONDS) -> Optional[Dict[str, Any]]:
    """Fetch public ChordPro-formatted chord sheets from ja.chordwiki.org."""
    query = f"{title} {artist}".strip()
    search_url = "https://ja.chordwiki.org/wiki.cgi"
    try:
        resp = requests.get(
            search_url,
            params={"c": "search", "k": query},
            headers={"User-Agent": _USER_AGENT},
            timeout=timeout,
        )
        if not resp.ok or "captcha" in resp.text.lower():
            return None

        # Find first candidate /wiki/<slug> link
        links = re.findall(r'href="(/wiki/[^"]+)"[^>]*>([^<]+)</a>', resp.text, re.I)
        best_href: Optional[str] = None
        best_score = 0.0
        for href, link_text in links[:10]:
            score = _title_artist_match_score(unescape(link_text), title, artist)
            if score > best_score:
                best_score = score
                best_href = href

        if not best_href:
            # Direct page lookup fallback
            best_href = f"/wiki/{urllib.parse.quote(title.strip())}"

        page_resp = requests.get(
            f"https://ja.chordwiki.org{best_href}",
            headers={"User-Agent": _USER_AGENT},
            timeout=timeout,
        )
        if not page_resp.ok:
            return None

        # ChordWiki renders chords in <p class="line">...</p> or <div class="main">
        line_blocks = re.findall(r'<p class="line"[^>]*>(.*?)</p>', page_resp.text, re.S | re.I)
        if line_blocks:
            extracted_lines = [_html_to_text(b).replace("\n", "").strip() for b in line_blocks]
            raw_sheet = "\n".join(extracted_lines)
        else:
            raw_sheet = _html_to_text(page_resp.text)

        inline = convert_chord_sheet_to_inline(raw_sheet)
        if not inline:
            return None
        return {
            "lyrics_with_chords": inline,
            "key": detect_dominant_key(inline),
            "chord_source": "ChordWiki",
        }
    except Exception as exc:
        logger.debug("ChordWiki adapter failed for '%s - %s': %s", title, artist, exc)
        return None


def _fetch_chordtela_chords(title: str, artist: str, timeout: float = CHORD_ADAPTER_TIMEOUT_SECONDS) -> Optional[Dict[str, Any]]:
    """Fetch public chord sheets from ChordTela WordPress public endpoints."""
    query = f"{artist} {title}".strip()
    try:
        resp = requests.get(
            "https://www.chordtela.com/wp-json/wp/v2/posts",
            params={"search": query, "per_page": 3},
            headers={"User-Agent": _USER_AGENT, "Accept": "application/json"},
            timeout=timeout,
        )
        if not resp.ok:
            return None

        posts = resp.json()
        if not isinstance(posts, list) or not posts:
            return None

        for post in posts:
            post_title = _html_to_text(str(post.get("title", {}).get("rendered", "")))
            if _title_artist_match_score(post_title, title, artist) < 1.0:
                continue
            rendered_html = str(post.get("content", {}).get("rendered", ""))
            pre_blocks = re.findall(r"<pre[^>]*>(.*?)</pre>", rendered_html, re.S | re.I)
            raw_sheet = _html_to_text("\n".join(pre_blocks)) if pre_blocks else _html_to_text(rendered_html)
            inline = convert_chord_sheet_to_inline(raw_sheet)
            if inline:
                return {
                    "lyrics_with_chords": inline,
                    "key": detect_dominant_key(inline),
                    "chord_source": "ChordTela",
                }
        return None
    except Exception as exc:
        logger.debug("ChordTela adapter failed for '%s - %s': %s", title, artist, exc)
        return None


def _fetch_jtotal_chords(title: str, artist: str, timeout: float = CHORD_ADAPTER_TIMEOUT_SECONDS) -> Optional[Dict[str, Any]]:
    """Fetch public Japanese guitar chord sheets from J-Total Music."""
    query = f"{title} {artist}".strip()
    try:
        resp = requests.get(
            "https://music.j-total.net/search/",
            params={"q": query},
            headers={"User-Agent": _USER_AGENT},
            timeout=timeout,
        )
        if not resp.ok or "captcha" in resp.text.lower():
            return None

        links = re.findall(r'href="(https?://music\.j-total\.net/data/[^"]+)"[^>]*>([^<]+)</a>', resp.text, re.I)
        if not links:
            return None

        best_url: Optional[str] = None
        best_score = 0.0
        for url, link_text in links[:8]:
            score = _title_artist_match_score(unescape(link_text), title, artist)
            if score > best_score:
                best_score = score
                best_url = url

        if not best_url:
            return None

        song_resp = requests.get(best_url, headers={"User-Agent": _USER_AGENT}, timeout=timeout)
        if not song_resp.ok:
            return None

        if song_resp.encoding and song_resp.encoding.lower() == "iso-8859-1":
            song_resp.encoding = song_resp.apparent_encoding or "utf-8"

        pre_blocks = re.findall(r"<tt[^>]*>(.*?)</tt>|<pre[^>]*>(.*?)</pre>", song_resp.text, re.S | re.I)
        extracted = "\n".join(b[0] or b[1] for b in pre_blocks if (b[0] or b[1]))
        raw_sheet = _html_to_text(extracted) if extracted else _html_to_text(song_resp.text)
        inline = convert_chord_sheet_to_inline(raw_sheet)
        if not inline:
            return None
        return {
            "lyrics_with_chords": inline,
            "key": detect_dominant_key(inline),
            "chord_source": "J-Total Music",
        }
    except Exception as exc:
        logger.debug("J-Total adapter failed for '%s - %s': %s", title, artist, exc)
        return None


def fetch_chords_for_song(title: str, artist: str) -> Optional[Dict[str, Any]]:
    """Resolve and cache a public guitar chord sheet for a song, returning None on miss/timeout."""
    clean_title = title.strip()
    clean_artist = artist.strip()
    if not clean_title:
        return None

    cache_key = f"{clean_title.lower()}::{clean_artist.lower()}"
    hit, cached = _chord_sheet_cache.get(cache_key)
    if hit:
        return cached

    is_jp = contains_japanese(f"{clean_title} {clean_artist}")
    adapters = (
        [_fetch_chordwiki_chords, _fetch_jtotal_chords, _fetch_chordtela_chords]
        if is_jp
        else [_fetch_chordtela_chords, _fetch_chordwiki_chords]
    )

    result: Optional[Dict[str, Any]] = None
    for adapter in adapters:
        result = adapter(clean_title, clean_artist, timeout=CHORD_ADAPTER_TIMEOUT_SECONDS)
        if result is not None:
            break

    # Cache hits for full TTL, misses for shorter 5 minutes
    _chord_sheet_cache.set(cache_key, result, ttl_override=None if result is not None else 300.0)
    return result


# ============================================================================
# YouTube Video Resolver (No Paid API Key, TTL Cache, Strict 11-Char Regex)
# ============================================================================


def is_valid_youtube_video_id(video_id: Optional[str]) -> bool:
    """Strictly validate YouTube video ID against ^[a-zA-Z0-9_-]{11}$."""
    if not video_id or not isinstance(video_id, str):
        return False
    return bool(YOUTUBE_VIDEO_ID_RE.match(video_id))


def _extract_youtube_candidate_from_html(html: str) -> Optional[Tuple[str, Optional[str]]]:
    """Extract the most relevant valid (video_id, title) from YouTube search HTML."""
    if not html:
        return None

    # Attempt structured ytInitialData JSON parse first
    data_match = re.search(r"var ytInitialData\s*=\s*(\{.*?\});\s*</script>", html, re.S)
    if data_match:
        try:
            payload = json.loads(data_match.group(1))
            contents = (
                payload.get("contents", {})
                .get("twoColumnSearchResultsRenderer", {})
                .get("primaryContents", {})
                .get("sectionListRenderer", {})
                .get("contents", [])
            )
            for section in contents:
                items = section.get("itemSectionRenderer", {}).get("contents", [])
                for item in items:
                    vr = item.get("videoRenderer")
                    if not isinstance(vr, dict):
                        continue
                    vid = str(vr.get("videoId") or "")
                    if is_valid_youtube_video_id(vid):
                        runs = vr.get("title", {}).get("runs", [])
                        title = str(runs[0].get("text")) if runs and isinstance(runs[0], dict) else None
                        return vid, title
        except Exception:
            pass

    # Fallback regex match over videoRenderer JSON fragments in HTML
    for m in re.finditer(r'"videoId"\s*:\s*"([^"]+)"', html):
        candidate_id = m.group(1)
        if is_valid_youtube_video_id(candidate_id):
            return candidate_id, None

    return None


def resolve_youtube_video(query: str) -> Dict[str, Any]:
    """Resolve the most relevant YouTube video_id for a song query without a paid API key."""
    q = query.strip()
    if not q:
        return {
            "success": False,
            "query": query,
            "video_id": None,
            "youtube_url": None,
            "embed_url": None,
            "title": None,
            "source": "youtube",
        }

    cache_key = q.lower()
    hit, cached = _youtube_cache.get(cache_key)
    if hit and isinstance(cached, dict):
        return cached

    video_id: Optional[str] = None
    video_title: Optional[str] = None

    try:
        resp = requests.get(
            YOUTUBE_SEARCH_URL,
            params={"search_query": q},
            headers={
                "User-Agent": _USER_AGENT,
                "Accept-Language": "en-US,en;q=0.9",
            },
            timeout=YOUTUBE_RESOLVE_TIMEOUT_SECONDS,
        )
        if resp.ok:
            extracted = _extract_youtube_candidate_from_html(resp.text)
            if extracted:
                cand_id, cand_title = extracted
                if is_valid_youtube_video_id(cand_id):
                    video_id = cand_id
                    video_title = cand_title
    except Exception as exc:
        logger.warning("YouTube resolve failed for '%s': %s", q, exc)

    if is_valid_youtube_video_id(video_id):
        result = {
            "success": True,
            "query": q,
            "video_id": video_id,
            "youtube_url": YOUTUBE_WATCH_URL_TEMPLATE.format(video_id=video_id),
            "embed_url": YOUTUBE_EMBED_URL_TEMPLATE.format(video_id=video_id),
            "title": video_title,
            "source": "youtube",
        }
        _youtube_cache.set(cache_key, result)
        return result

    return {
        "success": False,
        "query": q,
        "video_id": None,
        "youtube_url": None,
        "embed_url": None,
        "title": None,
        "source": "youtube",
    }


# ============================================================================
# Song & Lyrics Search Orchestrator
# ============================================================================


def _build_song_item(
    *,
    song_id: str,
    title: str,
    artist: str,
    album: Optional[str],
    key: str,
    bpm: int,
    source: str,
    has_chords: bool,
    chord_source: Optional[str],
    lyrics_with_chords: str,
) -> Dict[str, Any]:
    """Build a canonical ChordLyricsSongItem dict with automatic Romaji & cached YouTube."""
    has_jp = contains_japanese(lyrics_with_chords)
    romaji = (
        transliterate_japanese_preserving_chords(lyrics_with_chords) if has_jp else None
    )

    yt_video_id: Optional[str] = None
    yt_url: Optional[str] = None
    yt_hit, yt_cached = _youtube_cache.get(f"{artist} {title}".strip().lower())
    if yt_hit and isinstance(yt_cached, dict):
        cand_id = yt_cached.get("video_id")
        if is_valid_youtube_video_id(cand_id):
            yt_video_id = cand_id
            yt_url = yt_cached.get("youtube_url")

    return {
        "id": song_id,
        "title": title,
        "artist": artist,
        "album": album,
        "key": key,
        "bpm": bpm,
        "source": source,
        "has_chords": has_chords,
        "chord_source": chord_source,
        "has_japanese": has_jp,
        "youtube_video_id": yt_video_id,
        "youtube_url": yt_url,
        "lyrics_with_chords": lyrics_with_chords,
        "content": lyrics_with_chords,
        "romaji_lyrics": romaji,
    }


def search_songs_and_lyrics(query: str) -> List[Dict[str, Any]]:
    """Search curated chord+lyrics library AND live LRCLIB lyrics API with chord & Romaji enrichment."""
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
                _build_song_item(
                    song_id=song["id"],
                    title=song["title"],
                    artist=song["artist"],
                    album="Koleksi Chord Terverifikasi",
                    key=song["key"],
                    bpm=int(song["bpm"]),
                    source="Arpegia Verified Chords",
                    has_chords=True,
                    chord_source="Arpegia Verified Chords",
                    lyrics_with_chords=song["content"],
                )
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
                chord_fetch_attempts = 0
                for item in items[:15]:
                    title = str(item.get("trackName") or item.get("name") or "").strip()
                    artist = str(item.get("artistName") or "").strip() or "Unknown Artist"
                    plain_lyrics = str(item.get("plainLyrics") or "").strip()
                    if not title or not plain_lyrics:
                        continue
                    dedup_key = (title.lower(), artist.lower())
                    if dedup_key in seen_keys:
                        continue
                    seen_keys.add(dedup_key)

                    lyrics_text = plain_lyrics
                    detected_key = "C"
                    has_chords = False
                    chord_source: Optional[str] = None

                    # Check cache first for all items; only perform live chord fetch for top matches
                    cache_key = f"{title.lower()}::{artist.lower()}"
                    cache_hit, cached_chords = _chord_sheet_cache.get(cache_key)
                    chord_match: Optional[Dict[str, Any]] = None
                    if cache_hit:
                        chord_match = cached_chords
                    elif chord_fetch_attempts < MAX_CHORD_ENRICH_PER_SEARCH:
                        chord_fetch_attempts += 1
                        chord_match = fetch_chords_for_song(title, artist)

                    if chord_match and chord_match.get("lyrics_with_chords"):
                        lyrics_text = str(chord_match["lyrics_with_chords"])
                        detected_key = str(chord_match.get("key") or "C")
                        has_chords = True
                        chord_source = str(chord_match.get("chord_source") or "Public Chord Sheet")

                    results.append(
                        _build_song_item(
                            song_id=f"lrclib-{item.get('id', len(results))}",
                            title=title,
                            artist=artist,
                            album=str(item.get("albumName") or "") or None,
                            key=detected_key,
                            bpm=100,
                            source="LRCLIB Live Lyrics",
                            has_chords=has_chords,
                            chord_source=chord_source,
                            lyrics_with_chords=lyrics_text,
                        )
                    )
    except Exception as exc:
        logger.warning("LRCLIB live search failed for '%s': %s", q, exc)

    return results


# ============================================================================
# Fast Typeahead / Autocomplete Song Suggestions
# ============================================================================

_SUGGEST_WORD_SPLIT_RE = re.compile(r"[\s\-_/()\[\],.:;!?'\"]+")


def _normalize_suggest_text(text: str) -> str:
    """Normalize text for case-insensitive, whitespace-collapsed matching."""
    normalized = unicodedata.normalize("NFKC", text or "").strip().lower()
    return re.sub(r"\s+", " ", normalized)


def _tokenize_suggest_words(normalized_text: str) -> List[str]:
    """Split normalized text into non-empty word tokens on whitespace and punctuation."""
    return [tok for tok in _SUGGEST_WORD_SPLIT_RE.split(normalized_text) if tok]


def _score_suggestion_match(normalized_query: str, title_norm: str, artist_norm: str) -> int:
    """Score a candidate suggestion according to typeahead best-practice ranking tiers."""
    if title_norm == normalized_query:
        return 100
    if title_norm.startswith(normalized_query):
        return 90

    title_words = _tokenize_suggest_words(title_norm)
    artist_words = _tokenize_suggest_words(artist_norm)

    if any(word.startswith(normalized_query) for word in title_words):
        return 75
    if artist_norm == normalized_query:
        return 70
    if artist_norm.startswith(normalized_query):
        return 65
    if any(word.startswith(normalized_query) for word in artist_words):
        return 60

    q_tokens = _tokenize_suggest_words(normalized_query)
    if len(q_tokens) > 1:
        all_words = title_words + artist_words
        if all(any(word.startswith(qt) for word in all_words) for qt in q_tokens):
            return 55

    if normalized_query in title_norm:
        return 50
    if normalized_query in artist_norm:
        return 45
    if normalized_query in f"{title_norm} {artist_norm}":
        return 40

    return 10


def _upsert_suggestion_candidate(
    candidates: Dict[Tuple[str, str], Tuple[Tuple[int, int], ChordLyricsSuggestion]],
    suggestion: ChordLyricsSuggestion,
    *,
    is_verified: bool,
) -> None:
    """Deduplicate by (normalized_title, normalized_artist), preferring chords & verified source."""
    dedup_key = (
        _normalize_suggest_text(suggestion.title),
        _normalize_suggest_text(suggestion.artist),
    )
    priority = (1 if suggestion.has_chords else 0, 1 if is_verified else 0)
    existing = candidates.get(dedup_key)
    if existing is None or priority > existing[0]:
        candidates[dedup_key] = (priority, suggestion)


def suggest_songs_for_query(query: str, limit: int = DEFAULT_SUGGEST_LIMIT) -> List[ChordLyricsSuggestion]:
    """Return fast ranked & deduplicated autocomplete suggestions without heavy scraping/pykakasi."""
    normalized_query = _normalize_suggest_text(query)
    if not normalized_query:
        return []

    effective_limit = max(1, min(int(limit), MAX_SUGGEST_LIMIT))
    cache_key = f"{effective_limit}:{normalized_query}"
    hit, cached = _suggest_cache.get(cache_key)
    if hit and isinstance(cached, list):
        return cached

    candidates: Dict[Tuple[str, str], Tuple[Tuple[int, int], ChordLyricsSuggestion]] = {}

    # 1. Verified built-in chord+lyrics candidates
    is_short_query = len(normalized_query) < 2
    for song in VERIFIED_CHORD_LYRICS_SONGS:
        title = str(song["title"])
        artist = str(song["artist"])
        title_norm = _normalize_suggest_text(title)
        artist_norm = _normalize_suggest_text(artist)

        if is_short_query:
            title_words = _tokenize_suggest_words(title_norm)
            artist_words = _tokenize_suggest_words(artist_norm)
            matches = (
                title_norm.startswith(normalized_query)
                or artist_norm.startswith(normalized_query)
                or any(w.startswith(normalized_query) for w in title_words)
                or any(w.startswith(normalized_query) for w in artist_words)
            )
        else:
            matches = _score_suggestion_match(normalized_query, title_norm, artist_norm) > 10

        if not matches:
            continue

        _upsert_suggestion_candidate(
            candidates,
            ChordLyricsSuggestion(
                id=str(song["id"]),
                title=title,
                artist=artist,
                has_chords=True,
                has_japanese=contains_japanese(f"{title} {artist} {song.get('content', '')}"),
                source="Arpegia Verified Chords",
            ),
            is_verified=True,
        )

    # 2. Live LRCLIB candidates (only for queries >= 2 chars, fast 2.5s timeout, no chord scraping/pykakasi)
    lrclib_succeeded = False
    if not is_short_query:
        try:
            resp = requests.get(
                LRCLIB_SEARCH_URL,
                params={"q": normalized_query},
                headers={"User-Agent": "Arpegia-Guitar-Studio/1.0"},
                timeout=SUGGEST_LRCLIB_TIMEOUT_SECONDS,
            )
            if resp.ok:
                items = resp.json()
                if isinstance(items, list):
                    lrclib_succeeded = True
                    for idx, item in enumerate(items[:25]):
                        if not isinstance(item, dict):
                            continue
                        title = str(item.get("trackName") or item.get("name") or "").strip()
                        artist = str(item.get("artistName") or "").strip() or "Unknown Artist"
                        if not title:
                            continue

                        chord_cache_key = f"{title.lower()}::{artist.lower()}"
                        chord_hit, cached_chords = _chord_sheet_cache.get(chord_cache_key)
                        has_chords = bool(
                            chord_hit
                            and isinstance(cached_chords, dict)
                            and cached_chords.get("lyrics_with_chords")
                        )
                        plain_preview = str(item.get("plainLyrics") or "")
                        has_jp = contains_japanese(f"{title} {artist} {plain_preview}")

                        _upsert_suggestion_candidate(
                            candidates,
                            ChordLyricsSuggestion(
                                id=f"lrclib-{item.get('id', idx)}",
                                title=title,
                                artist=artist,
                                has_chords=has_chords,
                                has_japanese=has_jp,
                                source="LRCLIB Live Lyrics",
                            ),
                            is_verified=False,
                        )
        except Exception as exc:
            logger.debug("LRCLIB suggest failed for '%s': %s", normalized_query, exc)

    def _rank_key(
        entry: Tuple[Tuple[int, int], ChordLyricsSuggestion],
    ) -> Tuple[int, int, int, int, str, str]:
        (_, is_verified_flag), suggestion = entry
        t_norm = _normalize_suggest_text(suggestion.title)
        a_norm = _normalize_suggest_text(suggestion.artist)
        score = _score_suggestion_match(normalized_query, t_norm, a_norm)
        return (
            -score,
            0 if suggestion.has_chords else 1,
            0 if is_verified_flag else 1,
            len(t_norm),
            t_norm,
            a_norm,
        )

    ranked = [
        suggestion for _, suggestion in sorted(candidates.values(), key=_rank_key)
    ][:effective_limit]

    if is_short_query or lrclib_succeeded:
        _suggest_cache.set(cache_key, ranked)

    return ranked


# ============================================================================
# Line-by-Line Multi-Language Lyrics Translation
# ============================================================================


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
    bracket_chord_re = re.compile(r"\[([^\]]+)\]")

    lyric_indices: List[int] = []
    for idx, line in enumerate(lines):
        stripped = line.strip()
        if not stripped or SECTION_HEADER_RE.match(stripped):
            clean_lines.append("")
            continue
        no_brackets = bracket_chord_re.sub("", line).strip()
        tokens = no_brackets.split()
        if not no_brackets or (tokens and all(CHORD_TOKEN_RE.match(t) for t in tokens)):
            clean_lines.append("")
            continue
        clean_lines.append(no_brackets)
        lyric_indices.append(idx)

    translations: Dict[int, str] = {}
    if lyric_indices:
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
