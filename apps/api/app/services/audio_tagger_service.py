"""Audio Format Converter & Metadata Tagger Service.

Converts uploaded audio files (WAV, MP3, FLAC, M4A, OGG) into MP3 (320k/192k),
FLAC, WAV, or M4A (AAC 256k) using bundled FFmpeg, and embeds full metadata tags
plus album cover art via Mutagen (ID3v2.3 for Windows Explorer compatibility).
"""

import base64
import logging
import os
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Dict, Optional

import imageio_ffmpeg
from mutagen import File as MutagenFile
from mutagen.flac import FLAC, Picture
from mutagen.id3 import (
    APIC,
    COMM,
    ID3,
    TALB,
    TCON,
    TDRC,
    TIT2,
    TPE1,
    TPE2,
    TRCK,
    ID3NoHeaderError,
)
from mutagen.mp4 import MP4, MP4Cover

logger = logging.getLogger(__name__)

SUPPORTED_OUTPUT_FORMATS = {
    "mp3_320": {"ext": ".mp3", "mime": "audio/mpeg", "codec": "libmp3lame", "bitrate": "320k", "label": "MP3 320 kbps (CBR)"},
    "mp3_192": {"ext": ".mp3", "mime": "audio/mpeg", "codec": "libmp3lame", "bitrate": "192k", "label": "MP3 192 kbps (CBR)"},
    "flac": {"ext": ".flac", "mime": "audio/flac", "codec": "flac", "bitrate": None, "label": "FLAC (Lossless)"},
    "wav": {"ext": ".wav", "mime": "audio/wav", "codec": "pcm_s16le", "bitrate": None, "label": "WAV (16-bit PCM)"},
    "m4a_256": {"ext": ".m4a", "mime": "audio/mp4", "codec": "aac", "bitrate": "256k", "label": "M4A / AAC 256 kbps"},
}


def _get_ffmpeg() -> str:
    return imageio_ffmpeg.get_ffmpeg_exe()


def inspect_audio_metadata(file_bytes: bytes, filename: str) -> Dict[str, Any]:
    """Read existing audio properties, metadata tags, and embedded cover art."""
    suffix = Path(filename).suffix.lower() or ".mp3"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(file_bytes)
        tmp_path = tmp.name

    info: Dict[str, Any] = {
        "title": Path(filename).stem,
        "artist": "",
        "album": "",
        "album_artist": "",
        "year": "",
        "genre": "",
        "track_number": "",
        "comment": "",
        "duration_seconds": 0.0,
        "bitrate_kbps": 0,
        "sample_rate": 0,
        "channels": 0,
        "cover_art_data_url": None,
    }

    try:
        audio = MutagenFile(tmp_path)
        if audio is None:
            return info

        if audio.info:
            info["duration_seconds"] = round(float(getattr(audio.info, "length", 0.0) or 0.0), 2)
            bitrate = getattr(audio.info, "bitrate", 0) or 0
            info["bitrate_kbps"] = int(round(bitrate / 1000)) if bitrate else 0
            info["sample_rate"] = int(getattr(audio.info, "sample_rate", 0) or 0)
            info["channels"] = int(getattr(audio.info, "channels", 0) or 0)

        tags = audio.tags
        if not tags:
            return info

        # MP3 / ID3
        if isinstance(tags, ID3) or hasattr(tags, "getall"):
            def _id3_text(key: str) -> str:
                frame = tags.get(key)
                if frame and hasattr(frame, "text") and frame.text:
                    return str(frame.text[0])
                return ""

            info["title"] = _id3_text("TIT2") or info["title"]
            info["artist"] = _id3_text("TPE1")
            info["album"] = _id3_text("TALB")
            info["album_artist"] = _id3_text("TPE2")
            info["year"] = _id3_text("TDRC") or _id3_text("TYER")
            info["genre"] = _id3_text("TCON")
            info["track_number"] = _id3_text("TRCK")
            comms = tags.getall("COMM") if hasattr(tags, "getall") else []
            if comms and hasattr(comms[0], "text") and comms[0].text:
                info["comment"] = str(comms[0].text[0])
            apics = tags.getall("APIC") if hasattr(tags, "getall") else []
            if apics:
                pic = apics[0]
                mime = getattr(pic, "mime", "image/jpeg") or "image/jpeg"
                b64 = base64.b64encode(pic.data).decode("ascii")
                info["cover_art_data_url"] = f"data:{mime};base64,{b64}"

        # FLAC / OGG VorbisComment
        elif isinstance(audio, FLAC) or hasattr(tags, "get"):
            def _vc(k: str) -> str:
                val = tags.get(k)
                if isinstance(val, list) and val:
                    return str(val[0])
                if isinstance(val, str):
                    return val
                return ""

            # MP4 atoms
            if isinstance(audio, MP4):
                info["title"] = _vc("\xa9nam") or info["title"]
                info["artist"] = _vc("\xa9ART")
                info["album"] = _vc("\xa9alb")
                info["album_artist"] = _vc("aART")
                info["year"] = _vc("\xa9day")
                info["genre"] = _vc("\xa9gen")
                info["comment"] = _vc("\xa9cmt")
                trkn = tags.get("trkn")
                if trkn and isinstance(trkn, list) and trkn[0]:
                    info["track_number"] = str(trkn[0][0])
                covr = tags.get("covr")
                if covr and isinstance(covr, list):
                    img_bytes = bytes(covr[0])
                    mime = "image/png" if getattr(covr[0], "imageformat", None) == MP4Cover.FORMAT_PNG else "image/jpeg"
                    info["cover_art_data_url"] = f"data:{mime};base64,{base64.b64encode(img_bytes).decode('ascii')}"
            else:
                info["title"] = _vc("title") or info["title"]
                info["artist"] = _vc("artist")
                info["album"] = _vc("album")
                info["album_artist"] = _vc("albumartist")
                info["year"] = _vc("date") or _vc("year")
                info["genre"] = _vc("genre")
                info["track_number"] = _vc("tracknumber")
                info["comment"] = _vc("comment")
                if isinstance(audio, FLAC) and audio.pictures:
                    pic = audio.pictures[0]
                    mime = pic.mime or "image/jpeg"
                    info["cover_art_data_url"] = f"data:{mime};base64,{base64.b64encode(pic.data).decode('ascii')}"

    except Exception as exc:
        logger.warning("Metadata inspection fallback for %s: %s", filename, exc)
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass

    return info


def convert_and_tag_audio(
    file_bytes: bytes,
    original_filename: str,
    output_format: str,
    metadata: Dict[str, str],
    cover_bytes: Optional[bytes] = None,
    cover_mime: str = "image/jpeg",
) -> tuple[bytes, str, str]:
    """Convert audio bytes to target format and embed metadata + cover art.

    Returns (output_bytes, output_filename, mime_type).
    """
    if output_format not in SUPPORTED_OUTPUT_FORMATS:
        raise ValueError(f"Unsupported output format: {output_format}")

    spec = SUPPORTED_OUTPUT_FORMATS[output_format]
    in_ext = Path(original_filename).suffix.lower() or ".wav"

    with tempfile.TemporaryDirectory() as tmpdir:
        in_path = os.path.join(tmpdir, f"input{in_ext}")
        out_path = os.path.join(tmpdir, f"output{spec['ext']}")

        with open(in_path, "wb") as f:
            f.write(file_bytes)

        ffmpeg_exe = _get_ffmpeg()
        cmd = [
            ffmpeg_exe,
            "-y",
            "-i",
            in_path,
            "-vn",  # strip any existing video stream before clean re-tagging
            "-map_metadata",
            "-1",
            "-c:a",
            spec["codec"],
        ]
        if spec["bitrate"]:
            cmd.extend(["-b:a", spec["bitrate"]])
        if spec["ext"] == ".mp3":
            cmd.extend(["-ar", "44100"])
        cmd.append(out_path)

        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if proc.returncode != 0 or not os.path.exists(out_path):
            raise RuntimeError(f"FFmpeg conversion failed: {proc.stderr[-400:]}")

        _embed_tags(
            out_path=out_path,
            ext=spec["ext"],
            metadata=metadata,
            cover_bytes=cover_bytes,
            cover_mime=cover_mime,
        )

        with open(out_path, "rb") as f:
            result_bytes = f.read()

    safe_stem = _sanitize_filename(metadata.get("title") or Path(original_filename).stem)
    if metadata.get("artist"):
        safe_artist = _sanitize_filename(metadata["artist"])
        download_name = f"{safe_artist} - {safe_stem}{spec['ext']}"
    else:
        download_name = f"{safe_stem}{spec['ext']}"

    return result_bytes, download_name, spec["mime"]


def _sanitize_filename(name: str) -> str:
    cleaned = "".join(c for c in name if c not in '\\/:*?"<>|').strip()
    return cleaned or "arpegia_export"


def _embed_tags(
    out_path: str,
    ext: str,
    metadata: Dict[str, str],
    cover_bytes: Optional[bytes],
    cover_mime: str,
) -> None:
    title = metadata.get("title", "").strip()
    artist = metadata.get("artist", "").strip()
    album = metadata.get("album", "").strip()
    album_artist = metadata.get("album_artist", "").strip()
    year = metadata.get("year", "").strip()
    genre = metadata.get("genre", "").strip()
    track_number = metadata.get("track_number", "").strip()
    comment = metadata.get("comment", "").strip()

    if ext in (".mp3", ".wav"):
        try:
            tags = ID3(out_path)
        except ID3NoHeaderError:
            tags = ID3()

        if title:
            tags.add(TIT2(encoding=3, text=title))
        if artist:
            tags.add(TPE1(encoding=3, text=artist))
        if album:
            tags.add(TALB(encoding=3, text=album))
        if album_artist:
            tags.add(TPE2(encoding=3, text=album_artist))
        if year:
            tags.add(TDRC(encoding=3, text=year))
        if genre:
            tags.add(TCON(encoding=3, text=genre))
        if track_number:
            tags.add(TRCK(encoding=3, text=track_number))
        if comment:
            tags.add(COMM(encoding=3, lang="eng", desc="", text=comment))
        if cover_bytes:
            tags.add(
                APIC(
                    encoding=3,
                    mime=cover_mime or "image/jpeg",
                    type=3,  # Front Cover
                    desc="Cover",
                    data=cover_bytes,
                )
            )
        # v2_version=3 guarantees Windows File Explorer Properties compatibility
        tags.save(out_path, v2_version=3)

    elif ext == ".flac":
        audio = FLAC(out_path)
        if title:
            audio["title"] = title
        if artist:
            audio["artist"] = artist
        if album:
            audio["album"] = album
        if album_artist:
            audio["albumartist"] = album_artist
        if year:
            audio["date"] = year
        if genre:
            audio["genre"] = genre
        if track_number:
            audio["tracknumber"] = track_number
        if comment:
            audio["comment"] = comment

        if cover_bytes:
            pic = Picture()
            pic.type = 3
            pic.mime = cover_mime or "image/jpeg"
            pic.desc = "Front Cover"
            pic.data = cover_bytes
            audio.clear_pictures()
            audio.add_picture(pic)
        audio.save()

    elif ext == ".m4a":
        audio = MP4(out_path)
        if title:
            audio["\xa9nam"] = title
        if artist:
            audio["\xa9ART"] = artist
        if album:
            audio["\xa9alb"] = album
        if album_artist:
            audio["aART"] = album_artist
        if year:
            audio["\xa9day"] = year
        if genre:
            audio["\xa9gen"] = genre
        if comment:
            audio["\xa9cmt"] = comment
        if track_number and track_number.isdigit():
            audio["trkn"] = [(int(track_number), 0)]
        if cover_bytes:
            fmt = MP4Cover.FORMAT_PNG if "png" in (cover_mime or "").lower() else MP4Cover.FORMAT_JPEG
            audio["covr"] = [MP4Cover(cover_bytes, imageformat=fmt)]
        audio.save()
