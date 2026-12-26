"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  Upload,
  Music,
  Image as ImageIcon,
  Download,
  Sparkles,
  Tag,
  Disc3,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
  Wand2,
  Play,
  Pause,
} from "lucide-react";
import { resolveApiBaseUrl } from "../lib/api";

const API_BASE = resolveApiBaseUrl();

interface OutputFormatOption {
  id: string;
  label: string;
  ext: string;
  badge: string;
  desc: string;
}

const OUTPUT_FORMATS: OutputFormatOption[] = [
  {
    id: "mp3_320",
    label: "MP3 320 kbps",
    ext: ".mp3",
    badge: "Recommended",
    desc: "CBR 320kbps + ID3v2.3 (Detail & gambar tampil di Properties Windows)",
  },
  {
    id: "flac",
    label: "FLAC Lossless",
    ext: ".flac",
    badge: "Hi-Res",
    desc: "Kompresi lossless tanpa pengurangan suara + Vorbis Picture Tag",
  },
  {
    id: "m4a_256",
    label: "M4A / AAC 256k",
    ext: ".m4a",
    badge: "Mobile / Apple",
    desc: "AAC 256kbps efisien untuk iOS, Android, dan iTunes",
  },
  {
    id: "wav",
    label: "WAV 16-bit PCM",
    ext: ".wav",
    badge: "Uncompressed",
    desc: "Audio mentah studio 44.1kHz + ID3v2 chunk",
  },
  {
    id: "mp3_192",
    label: "MP3 192 kbps",
    ext: ".mp3",
    badge: "Compact",
    desc: "Ukuran file lebih ringan dengan ID3v2.3 lengkap",
  },
];

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const [header, b64] = dataUrl.split(",");
    if (!b64) return null;
    const mimeMatch = header.match(/data:([^;]+);/);
    const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

export function AudioConverterStudio() {
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [isInspecting, setIsInspecting] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Audio technical specs
  const [sourceSpecs, setSourceSpecs] = useState<{
    duration: number;
    sampleRate: number;
    bitrateKbps: number;
    channels: number;
  } | null>(null);

  // Editable metadata fields
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [albumArtist, setAlbumArtist] = useState("");
  const [year, setYear] = useState("");
  const [genre, setGenre] = useState("");
  const [trackNumber, setTrackNumber] = useState("");
  const [comment, setComment] = useState("");

  // Cover art state
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);

  // Selected output format
  const [outputFormat, setOutputFormat] = useState<string>("mp3_320");

  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    };
  }, [audioPreviewUrl]);

  const handleSelectAudio = async (file: File) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setAudioFile(file);

    if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    setAudioPreviewUrl(URL.createObjectURL(file));
    setIsPlayingPreview(false);

    // Default fallback title from filename
    const stem = file.name.replace(/\.[^/.]+$/, "");
    setTitle(stem);
    setArtist("");
    setAlbum("");
    setAlbumArtist("");
    setYear("");
    setGenre("");
    setTrackNumber("");
    setComment("");
    setCoverFile(null);
    setCoverPreviewUrl(null);
    setSourceSpecs(null);

    // Inspect existing tags via backend
    setIsInspecting(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`${API_BASE}/api/v1/converter/inspect`, {
        method: "POST",
        body: fd,
      });
      if (res.ok) {
        const data = await res.json();
        setTitle(data.title || stem);
        setArtist(data.artist || "");
        setAlbum(data.album || "");
        setAlbumArtist(data.album_artist || "");
        setYear(data.year || "");
        setGenre(data.genre || "");
        setTrackNumber(data.track_number || "");
        setComment(data.comment || "");
        if (data.cover_art_data_url) {
          setCoverPreviewUrl(data.cover_art_data_url);
        }
        setSourceSpecs({
          duration: data.duration_seconds || 0,
          sampleRate: data.sample_rate || 0,
          bitrateKbps: data.bitrate_kbps || 0,
          channels: data.channels || 0,
        });
      }
    } catch {
      // Non-fatal: user can still fill tags manually
    } finally {
      setIsInspecting(false);
    }
  };

  const handleSelectCover = (file: File) => {
    setCoverFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCoverPreviewUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleParseFilename = () => {
    if (!audioFile) return;
    const stem = audioFile.name.replace(/\.[^/.]+$/, "");
    if (stem.includes(" - ")) {
      const [parsedArtist, ...rest] = stem.split(" - ");
      setArtist(parsedArtist.trim());
      setTitle(rest.join(" - ").trim());
    } else {
      setTitle(stem.trim());
    }
  };

  const toggleAudioPreview = () => {
    if (!audioRef.current) return;
    if (isPlayingPreview) {
      audioRef.current.pause();
      setIsPlayingPreview(false);
    } else {
      audioRef.current.play();
      setIsPlayingPreview(true);
    }
  };

  const handleConvertAndDownload = async () => {
    if (!audioFile) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsConverting(true);

    try {
      const fd = new FormData();
      fd.append("file", audioFile);
      fd.append("output_format", outputFormat);
      fd.append("title", title);
      fd.append("artist", artist);
      fd.append("album", album);
      fd.append("album_artist", albumArtist);
      fd.append("year", year);
      fd.append("genre", genre);
      fd.append("track_number", trackNumber);
      fd.append("comment", comment);

      if (coverFile) {
        fd.append("cover_art", coverFile);
      } else if (coverPreviewUrl && coverPreviewUrl.startsWith("data:")) {
        const blob = dataUrlToBlob(coverPreviewUrl);
        if (blob) {
          fd.append("cover_art", blob, "cover.jpg");
        }
      }

      const res = await fetch(`${API_BASE}/api/v1/converter/process`, {
        method: "POST",
        body: fd,
      });

      if (!res.ok) {
        let errText = `Conversion failed (HTTP ${res.status})`;
        try {
          const errJson = await res.json();
          errText = errJson.detail || errJson.error?.message || errText;
        } catch {
          // ignore
        }
        throw new Error(errText);
      }

      const blob = await res.blob();
      const disp = res.headers.get("Content-Disposition") || "";
      let filename = `${artist ? `${artist} - ` : ""}${title || "arpegia_export"}${
        OUTPUT_FORMATS.find((f) => f.id === outputFormat)?.ext || ".mp3"
      }`;
      const utf8Match = disp.match(/filename\*=UTF-8''([^;]+)/i);
      if (utf8Match && utf8Match[1]) {
        filename = decodeURIComponent(utf8Match[1]);
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setSuccessMsg(
        `Berhasil! File "${filename}" telah dikonversi dan metadata + cover art sudah tertanam.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengonversi file audio."
      );
    } finally {
      setIsConverting(false);
    }
  };

  return (
    <div className="w-full max-w-5xl mx-auto space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-mono font-semibold text-amber-300 border border-amber-500/30">
              <Tag className="w-3 h-3" />
              FFmpeg + Mutagen ID3v2.3
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-100 mt-1.5">
            Audio Converter &amp; Metadata Tagger
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-0.5">
            Konversi audio ke MP3 320kbps, FLAC, M4A, atau WAV dan tanamkan detail lagu + gambar album agar terbaca di Properties Windows &amp; pemutar musik.
          </p>
        </div>
      </div>

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f) handleSelectAudio(f);
        }}
        className="rounded-2xl border border-dashed border-white/[0.14] bg-zinc-900/50 hover:border-amber-500/40 transition-colors p-5 sm:p-6"
      >
        <input
          ref={audioInputRef}
          type="file"
          accept=".mp3,.wav,.flac,.m4a,.ogg,audio/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleSelectAudio(f);
          }}
        />

        {!audioFile ? (
          <div className="flex flex-col items-center justify-center text-center py-6 gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-400">
              <Upload className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-semibold text-zinc-100">
                Pilih atau seret file audio ke sini
              </p>
              <p className="text-xs text-zinc-400 mt-1 font-mono">
                Mendukung MP3, WAV, FLAC, M4A, OGG (Maks 50 MB)
              </p>
            </div>
            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-mono font-bold transition active:scale-[0.98] cursor-pointer"
            >
              Pilih File Audio
            </button>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <button
                type="button"
                onClick={toggleAudioPreview}
                className="w-11 h-11 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer"
                title={isPlayingPreview ? "Jeda preview" : "Putar preview"}
              >
                {isPlayingPreview ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-zinc-100 truncate">
                  {audioFile.name}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-400 mt-0.5">
                  <span>{(audioFile.size / (1024 * 1024)).toFixed(2)} MB</span>
                  {isInspecting && (
                    <span className="text-amber-400 flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" /> Membaca tag...
                    </span>
                  )}
                  {sourceSpecs && sourceSpecs.sampleRate > 0 && (
                    <>
                      <span>•</span>
                      <span>{(sourceSpecs.sampleRate / 1000).toFixed(1)} kHz</span>
                      {sourceSpecs.bitrateKbps > 0 && (
                        <>
                          <span>•</span>
                          <span>{sourceSpecs.bitrateKbps} kbps</span>
                        </>
                      )}
                      {sourceSpecs.duration > 0 && (
                        <>
                          <span>•</span>
                          <span>
                            {Math.floor(sourceSpecs.duration / 60)}:
                            {String(Math.floor(sourceSpecs.duration % 60)).padStart(2, "0")}
                          </span>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
              {audioPreviewUrl && (
                <audio
                  ref={audioRef}
                  src={audioPreviewUrl}
                  onEnded={() => setIsPlayingPreview(false)}
                  className="hidden"
                />
              )}
            </div>

            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg border border-white/[0.12] bg-zinc-900 hover:bg-zinc-800 text-xs font-mono text-zinc-300 transition active:scale-95 cursor-pointer shrink-0"
            >
              Ganti File
            </button>
          </div>
        )}
      </div>

      {/* Main Editor Grid */}
      {audioFile && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column: Cover Art + Output Format */}
          <div className="lg:col-span-5 space-y-5">
            {/* Cover Art Card */}
            <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
                  <span>Album Cover Art</span>
                </h2>
                {coverPreviewUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setCoverFile(null);
                      setCoverPreviewUrl(null);
                    }}
                    className="text-[11px] font-mono text-rose-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" /> Hapus
                  </button>
                )}
              </div>

              <input
                ref={coverInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleSelectCover(f);
                }}
              />

              <div className="flex items-start sm:items-center gap-3.5 sm:gap-4">
                <div
                  onClick={() => coverInputRef.current?.click()}
                  className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl border border-white/[0.1] bg-zinc-950 flex items-center justify-center overflow-hidden shrink-0 cursor-pointer hover:border-amber-400/50 transition group relative"
                >
                  {coverPreviewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={coverPreviewUrl}
                      alt="Album Cover"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Disc3 className="w-10 h-10 text-zinc-700 group-hover:text-amber-400/70 transition" />
                  )}
                </div>

                <div className="space-y-2 flex-1 min-w-0">
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Gambar ini akan ditanamkan langsung ke dalam file audio dan tampil sebagai thumbnail di Windows Explorer &amp; pemutar musik.
                  </p>
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg border border-white/[0.12] bg-zinc-800 hover:bg-zinc-700 text-xs font-mono text-zinc-200 transition active:scale-95 cursor-pointer"
                  >
                    {coverPreviewUrl ? "Ubah Gambar" : "Upload Gambar"}
                  </button>
                </div>
              </div>
            </div>

            {/* Output Format Selector */}
            <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-4 space-y-3">
              <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Format &amp; Kualitas Output</span>
              </h2>

              <div className="space-y-2">
                {OUTPUT_FORMATS.map((fmt) => {
                  const isSelected = outputFormat === fmt.id;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => setOutputFormat(fmt.id)}
                      className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer active:scale-[0.99] ${
                        isSelected
                          ? "bg-amber-500/10 border-amber-500/50 shadow-sm"
                          : "bg-zinc-950/60 border-white/[0.06] hover:border-white/[0.14]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-mono font-bold ${
                            isSelected ? "text-amber-300" : "text-zinc-200"
                          }`}
                        >
                          {fmt.label}
                        </span>
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            isSelected
                              ? "bg-amber-500/20 border-amber-500/40 text-amber-200"
                              : "bg-zinc-900 border-white/[0.08] text-zinc-400"
                          }`}
                        >
                          {fmt.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-1">{fmt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column: Metadata Editor */}
          <div className="lg:col-span-7 min-w-0 rounded-2xl border border-white/[0.08] bg-zinc-900/60 p-4 sm:p-5 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-mono font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                  <Music className="w-3.5 h-3.5 text-amber-400" />
                  <span>Detail Metadata (Properties)</span>
                </h2>
                <button
                  type="button"
                  onClick={handleParseFilename}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-white/[0.1] bg-zinc-800/80 hover:bg-zinc-800 text-[11px] font-mono text-zinc-300 transition cursor-pointer"
                  title="Pisahkan Artis - Judul otomatis dari nama file"
                >
                  <Wand2 className="w-3 h-3 text-amber-400" />
                  <span>Isi dari Nama File</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-mono text-zinc-400 mb-1">
                    Judul Lagu (Title)
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Contoh: START!"
                    className="w-full px-3 py-2 rounded-xl border border-white/[0.1] bg-zinc-950 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono text-zinc-400 mb-1">
                    Artis (Contributing Artists)
                  </label>
                  <input
                    type="text"
                    value={artist}
                    onChange={(e) => setArtist(e.target.value)}
                    placeholder="Contoh: DEPAPEPE"
                    className="w-full px-3 py-2 rounded-xl border border-white/[0.1] bg-zinc-950 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono text-zinc-400 mb-1">
                    Album
                  </label>
                  <input
                    type="text"
                    value={album}
                    onChange={(e) => setAlbum(e.target.value)}
                    placeholder="Contoh: Let's Go!!!"
                    className="w-full px-3 py-2 rounded-xl border border-white/[0.1] bg-zinc-950 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono text-zinc-400 mb-1">
                    Album Artist
                  </label>
                  <input
                    type="text"
                    value={albumArtist}
                    onChange={(e) => setAlbumArtist(e.target.value)}
                    placeholder="Opsional"
                    className="w-full px-3 py-2 rounded-xl border border-white/[0.1] bg-zinc-950 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono text-zinc-400 mb-1">
                    Genre
                  </label>
                  <input
                    type="text"
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                    placeholder="Contoh: Acoustic Fingerstyle"
                    className="w-full px-3 py-2 rounded-xl border border-white/[0.1] bg-zinc-950 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono text-zinc-400 mb-1">
                    Tahun (Year)
                  </label>
                  <input
                    type="text"
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    placeholder="2005"
                    className="w-full px-3 py-2 rounded-xl border border-white/[0.1] bg-zinc-950 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono text-zinc-400 mb-1">
                    Nomor Trek (Track #)
                  </label>
                  <input
                    type="text"
                    value={trackNumber}
                    onChange={(e) => setTrackNumber(e.target.value)}
                    placeholder="1"
                    className="w-full px-3 py-2 rounded-xl border border-white/[0.1] bg-zinc-950 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-mono text-zinc-400 mb-1">
                    Komentar / Catatan (Comments)
                  </label>
                  <input
                    type="text"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Contoh: Arpegia Studio Export"
                    className="w-full px-3 py-2 rounded-xl border border-white/[0.1] bg-zinc-950 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>
            </div>

            {/* Action & Status Footer */}
            <div className="space-y-3 pt-4 border-t border-white/[0.08]">
              {errorMsg && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-mono text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {successMsg && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-mono text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleConvertAndDownload}
                disabled={isConverting}
                className="w-full py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950 font-mono font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] shadow-lg shadow-amber-500/15 cursor-pointer"
              >
                {isConverting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Mengonversi &amp; Menanamkan Metadata...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>
                      Konversi ke {OUTPUT_FORMATS.find((f) => f.id === outputFormat)?.label} &amp; Download
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
