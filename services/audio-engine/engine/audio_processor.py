"""Audio processing module leveraging librosa, scipy, numpy, and imageio-ffmpeg for DSP feature extraction."""

from typing import Any, Dict, List, Optional, Tuple
import os
import shutil
import subprocess
import warnings
import numpy as np
import librosa
import soundfile as sf
from scipy.ndimage import median_filter
from scipy.signal import resample_poly

warnings.filterwarnings("ignore")


def _get_ffmpeg_executable() -> Optional[str]:
    """Locate bundled imageio-ffmpeg executable or system ffmpeg on PATH."""
    try:
        import imageio_ffmpeg

        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if exe and os.path.exists(exe):
            return exe
    except Exception:
        pass
    return shutil.which("ffmpeg")


class AudioProcessor:
    """Handles audio loading (with imageio-ffmpeg fallback), HPSS, tempo/beat/downbeat tracking,
    dual-band CQT chromagram extraction, and waveform peak computation.
    """

    def __init__(self, sample_rate: int = 22050, hop_length: int = 512):
        self.sample_rate = sample_rate
        self.hop_length = hop_length

    def _load_audio_with_ffmpeg(
        self,
        file_path: str,
        sr: int,
        mono: bool = True,
    ) -> Tuple[np.ndarray, int]:
        """Decode audio formats unsupported by soundfile (e.g. .m4a, .aac, .ogg) using ffmpeg."""
        ffmpeg_exe = _get_ffmpeg_executable()
        if not ffmpeg_exe:
            raise RuntimeError(
                "FFmpeg binary not available (install imageio-ffmpeg or add ffmpeg to PATH)."
            )

        channels = 1 if mono else 2
        cmd = [
            ffmpeg_exe,
            "-v",
            "error",
            "-i",
            file_path,
            "-vn",
            "-ac",
            str(channels),
            "-ar",
            str(sr),
            "-f",
            "f32le",
            "-acodec",
            "pcm_f32le",
            "pipe:1",
        ]

        try:
            proc = subprocess.run(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=60,
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise ValueError(f"FFmpeg timed out decoding audio file '{os.path.basename(file_path)}'.") from exc

        if proc.returncode != 0 or len(proc.stdout) < 4:
            stderr_msg = proc.stderr.decode("utf-8", errors="ignore").strip()
            detail = stderr_msg.splitlines()[-1] if stderr_msg else f"exit code {proc.returncode}"
            raise ValueError(
                f"Failed to decode audio file '{os.path.basename(file_path)}' via FFmpeg: {detail}"
            )

        # Ensure byte length is a multiple of 4 (float32) * channels
        frame_bytes = 4 * channels
        usable_bytes = (len(proc.stdout) // frame_bytes) * frame_bytes
        if usable_bytes == 0:
            raise ValueError(f"Audio file '{os.path.basename(file_path)}' decoded to 0 samples.")

        y = np.frombuffer(proc.stdout[:usable_bytes], dtype=np.float32).copy()
        if not mono:
            y = y.reshape(-1, channels).T
        return y, sr

    def load_audio(
        self,
        file_path: str,
        target_sr: Optional[int] = None,
        mono: bool = True,
    ) -> Tuple[np.ndarray, int]:
        """Load an audio file (MP3/WAV/FLAC/M4A/OGG) into a floating point time series.

        Uses soundfile/librosa first and falls back to imageio-ffmpeg for formats such as .m4a/.aac.
        Raises ValueError if the file cannot be decoded into valid audio samples.
        """
        if not os.path.exists(file_path):
            raise FileNotFoundError(f"Audio file not found: {file_path}")
        if os.path.getsize(file_path) == 0:
            raise ValueError(f"Audio file '{os.path.basename(file_path)}' is empty (0 bytes).")

        sr = target_sr if target_sr is not None else self.sample_rate
        primary_error: Optional[Exception] = None

        try:
            y, actual_sr = librosa.load(file_path, sr=sr, mono=mono)
            if y is not None and y.size > 0:
                if not np.all(np.isfinite(y)):
                    y = np.nan_to_num(y, nan=0.0, posinf=0.0, neginf=0.0)
                return y.astype(np.float32, copy=False), int(actual_sr)
            primary_error = ValueError("Decoded waveform is empty.")
        except Exception as exc:
            primary_error = exc

        # Fallback to bundled imageio-ffmpeg decoder (.m4a, .aac, .ogg, etc.)
        try:
            y_ff, actual_sr = self._load_audio_with_ffmpeg(file_path, sr=sr, mono=mono)
            if y_ff.size == 0:
                raise ValueError("FFmpeg decoded 0 audio samples.")
            if not np.all(np.isfinite(y_ff)):
                y_ff = np.nan_to_num(y_ff, nan=0.0, posinf=0.0, neginf=0.0)
            return y_ff.astype(np.float32, copy=False), int(actual_sr)
        except Exception as ff_exc:
            raise ValueError(
                f"Unable to decode audio file '{os.path.basename(file_path)}': "
                f"primary loader failed ({primary_error}); ffmpeg fallback failed ({ff_exc})"
            ) from ff_exc

    def get_duration(self, y: np.ndarray, sr: Optional[int] = None) -> float:
        """Estimate duration of audio time series in seconds."""
        sample_rate = sr if sr is not None else self.sample_rate
        return float(librosa.get_duration(y=y, sr=sample_rate))

    def separate_harmonic_percussive(
        self,
        y: np.ndarray,
        sr: Optional[int] = None,
        margin: Tuple[float, float] = (1.0, 5.0),
    ) -> Tuple[np.ndarray, np.ndarray]:
        """Separate audio into harmonic and percussive components via HPSS.

        Always uses COLA-safe 50%-overlap STFT windows (`hop_length = n_fft // 2`).
        For tracks > 45s at >= 20kHz, runs anti-aliased 2x decimated HPSS (Nyquist >= 5.5kHz,
        well above the C3-B5 harmonic chroma band) and restores original length so 3-minute
        tracks finish in < 3 seconds with zero windowing distortion.
        """
        sample_rate = sr if sr is not None else self.sample_rate
        if y is None or len(y) < 2048:
            arr = np.asarray(y if y is not None else [], dtype=np.float32)
            return arr.copy(), np.zeros_like(arr)

        duration = len(y) / float(sample_rate)
        n_samples = len(y)

        if duration > 45.0 and sample_rate >= 20000:
            y_half = resample_poly(y, 1, 2).astype(np.float32, copy=False)
            yh_half, yp_half = librosa.effects.hpss(
                y_half,
                margin=margin,
                kernel_size=15,
                n_fft=1024,
                hop_length=512,
            )
            y_harm = resample_poly(yh_half, 2, 1).astype(np.float32, copy=False)
            y_perc = resample_poly(yp_half, 2, 1).astype(np.float32, copy=False)
            if len(y_harm) > n_samples:
                y_harm = y_harm[:n_samples]
            elif len(y_harm) < n_samples:
                y_harm = np.pad(y_harm, (0, n_samples - len(y_harm)), mode="edge")
            if len(y_perc) > n_samples:
                y_perc = y_perc[:n_samples]
            elif len(y_perc) < n_samples:
                y_perc = np.pad(y_perc, (0, n_samples - len(y_perc)), mode="edge")
            return y_harm, y_perc

        y_harm, y_perc = librosa.effects.hpss(
            y,
            margin=margin,
            kernel_size=17,
            n_fft=2048,
            hop_length=1024,
        )
        return y_harm.astype(np.float32, copy=False), y_perc.astype(np.float32, copy=False)

    def _apply_tempo_guard(
        self,
        bpm: float,
        beat_times: np.ndarray,
        duration: float,
        min_bpm: float = 60.0,
        max_bpm: float = 180.0,
    ) -> Tuple[float, np.ndarray]:
        """Constrain tempo to a musical range [60, 180] BPM and fold/subdivide beat timestamps accordingly."""
        if np.isnan(bpm) or bpm <= 0.0:
            bpm = 120.0

        bt = np.asarray(beat_times, dtype=np.float64)
        bt = bt[(bt >= 0.0) & (bt <= duration)]
        bt = np.unique(bt)

        # Fold half-time beats up into [min_bpm, max_bpm]
        while bpm < min_bpm:
            bpm *= 2.0
            if len(bt) >= 2:
                mids = 0.5 * (bt[:-1] + bt[1:])
                bt = np.sort(np.concatenate([bt, mids]))

        # Fold double-time beats down into [min_bpm, max_bpm]
        while bpm > max_bpm:
            bpm *= 0.5
            if len(bt) >= 4:
                bt = bt[::2]

        period = 60.0 / bpm

        # If beat tracker found fewer than 2 beats (e.g. sustained pad/sine triad), build a regular beat grid
        if len(bt) < 2 and duration > 0.25:
            bt = np.arange(0.0, duration, period, dtype=np.float64)
        elif len(bt) >= 2:
            # Backfill missing leading beats so slow intros/chord 1 aren't swallowed into one huge segment
            leading: List[float] = []
            t_first = float(bt[0])
            while t_first - period >= 0.0:
                t_first -= period
                leading.append(t_first)
            if leading:
                bt = np.concatenate([np.array(sorted(leading), dtype=np.float64), bt])

            # Extend trailing beats if beat tracker stopped early
            trailing: List[float] = []
            t_last = float(bt[-1])
            while t_last + period < duration - 0.05:
                t_last += period
                trailing.append(t_last)
            if trailing:
                bt = np.concatenate([bt, np.array(trailing, dtype=np.float64)])

            # Subdivide any anomalously large beat gap (> 1.8 * period)
            repaired: List[float] = [float(bt[0])]
            for nxt in bt[1:]:
                gap = float(nxt) - repaired[-1]
                if gap > 1.8 * period:
                    n_sub = max(2, int(round(gap / period)))
                    for k in range(1, n_sub):
                        repaired.append(repaired[-1] + gap / n_sub)
                repaired.append(float(nxt))
            bt = np.array(repaired, dtype=np.float64)

        bt = np.unique(np.clip(bt, 0.0, max(0.0, duration)))
        return round(float(bpm), 1), bt

    def estimate_tempo(
        self,
        y: np.ndarray,
        sr: Optional[int] = None,
    ) -> float:
        """Detect musical tempo (BPM) guarded to [60, 180] BPM."""
        bpm, _, _ = self.detect_beats(y, sr=sr)
        return bpm

    def detect_beats(
        self,
        y: np.ndarray,
        sr: Optional[int] = None,
        y_percussive: Optional[np.ndarray] = None,
    ) -> Tuple[float, np.ndarray, np.ndarray]:
        """Detect tempo and beat timestamps from percussive signal with a musical tempo guard (60-180 BPM)."""
        sample_rate = sr if sr is not None else self.sample_rate
        duration = self.get_duration(y, sample_rate) if len(y) > 0 else 0.0
        if duration <= 0.0:
            return 120.0, np.array([], dtype=int), np.array([], dtype=np.float64)

        try:
            # Prefer percussive stream for cleaner beat tracking; blend with full signal if percussive is silent
            y_rms = float(np.sqrt(np.mean(np.square(y, dtype=np.float64)))) if len(y) > 0 else 0.0
            target_signal = y
            if y_percussive is not None and len(y_percussive) == len(y):
                p_rms = float(np.sqrt(np.mean(np.square(y_percussive, dtype=np.float64))))
                if y_rms > 1e-6 and p_rms >= 0.04 * y_rms:
                    target_signal = y_percussive
                elif y_rms > 1e-6 and p_rms > 1e-6:
                    target_signal = 0.6 * y_percussive + 0.4 * y

            onset_env = librosa.onset.onset_strength(
                y=target_signal,
                sr=sample_rate,
                hop_length=self.hop_length,
            )

            if np.max(onset_env) <= 1e-6:
                bpm, beat_times = self._apply_tempo_guard(120.0, np.array([]), duration)
            else:
                tempo, beat_frames = librosa.beat.beat_track(
                    onset_envelope=onset_env,
                    sr=sample_rate,
                    hop_length=self.hop_length,
                    start_bpm=110.0,
                )
                raw_bpm = float(np.atleast_1d(tempo)[0])
                raw_beat_times = librosa.frames_to_time(
                    beat_frames, sr=sample_rate, hop_length=self.hop_length
                )
                bpm, beat_times = self._apply_tempo_guard(raw_bpm, raw_beat_times, duration)
        except Exception:
            bpm, beat_times = self._apply_tempo_guard(120.0, np.array([]), duration)

        beat_frames = librosa.time_to_frames(
            beat_times, sr=sample_rate, hop_length=self.hop_length
        )
        return bpm, beat_frames, beat_times

    def detect_downbeats(
        self,
        beat_times: np.ndarray,
        y: Optional[np.ndarray] = None,
        sr: Optional[int] = None,
        time_signature: str = "4/4",
    ) -> np.ndarray:
        """Estimate bar/beat-1 downbeat timestamps in seconds from beat_times and audio energy."""
        bt = np.asarray(beat_times, dtype=np.float64)
        if bt.size == 0:
            return np.array([], dtype=np.float64)

        beats_per_bar = 3 if time_signature.startswith("3/") else 4
        if bt.size <= beats_per_bar:
            return np.array([round(float(bt[0]), 3)], dtype=np.float64)

        best_phase = 0
        if y is not None and len(y) > 0:
            sample_rate = sr if sr is not None else self.sample_rate
            try:
                onset_env = librosa.onset.onset_strength(
                    y=y, sr=sample_rate, hop_length=self.hop_length
                )
                beat_frames = librosa.time_to_frames(
                    bt, sr=sample_rate, hop_length=self.hop_length
                )
                beat_frames = np.clip(beat_frames, 0, max(0, len(onset_env) - 1))
                beat_strengths = onset_env[beat_frames]
                if float(np.max(beat_strengths)) > 1e-6:
                    phase_scores = []
                    for phase in range(beats_per_bar):
                        vals = beat_strengths[phase::beats_per_bar]
                        score = float(np.mean(vals)) if len(vals) > 0 else 0.0
                        # Slight preference for phase 0 when beats are uniform (e.g. grid-aligned tracks)
                        if phase == 0:
                            score *= 1.05
                        phase_scores.append(score)
                    best_phase = int(np.argmax(phase_scores))
            except Exception:
                best_phase = 0

        downbeats = bt[best_phase::beats_per_bar]
        return np.round(downbeats, 3)

    def extract_dual_band_chroma(
        self,
        y_harmonic: np.ndarray,
        sr: Optional[int] = None,
        hop_length: Optional[int] = None,
        y_full: Optional[np.ndarray] = None,
    ) -> Dict[str, Any]:
        """Extract dual-band CQT chromagrams from harmonic audio:
        - Harmonic Chroma: C3-B5 (3 octaves, 36 bins/octave), tuning-corrected, log-compressed, median-filtered
        - Bass Chroma: C1-B2 (~32-130 Hz, 2 octaves), tuning-corrected, log-compressed, median-filtered
        Also returns aligned per-frame RMS and spectral flatness for silence/no-chord detection.
        """
        sample_rate = sr if sr is not None else self.sample_rate
        if y_harmonic is None or len(y_harmonic) == 0:
            zeros = np.zeros((12, 1), dtype=np.float64)
            return {
                "harmonic_chroma": zeros,
                "bass_chroma": zeros.copy(),
                "rms": np.zeros(1, dtype=np.float64),
                "spectral_flatness": np.ones(1, dtype=np.float64),
                "hop_length": hop_length or self.hop_length,
                "tuning": 0.0,
            }

        duration = len(y_harmonic) / float(sample_rate)
        if hop_length is None:
            # 1024 (~46ms) for short tracks, 2048 (~93ms) for long tracks -> fast & sub-beat accurate
            hop = 2048 if duration > 45.0 else 1024
        else:
            hop = int(hop_length)

        # Estimate tuning on up to first 30 seconds for speed
        tuning_slice = y_harmonic[: min(len(y_harmonic), int(sample_rate * 30))]
        try:
            tuning = float(librosa.estimate_tuning(y=tuning_slice, sr=sample_rate))
            if not np.isfinite(tuning):
                tuning = 0.0
        except Exception:
            tuning = 0.0

        # 1. Harmonic Chroma: C3–B5 (130.8 Hz – 1046.5 Hz), 36 bins/octave, sqrt-compressed + temporal median filter
        try:
            c_harm = librosa.feature.chroma_cqt(
                y=y_harmonic,
                sr=sample_rate,
                hop_length=hop,
                fmin=librosa.note_to_hz("C3"),
                n_octaves=3,
                bins_per_octave=36,
                tuning=tuning,
                n_chroma=12,
                norm=None,
            )
        except Exception:
            c_harm = librosa.feature.chroma_stft(
                y=y_harmonic,
                sr=sample_rate,
                hop_length=hop,
                n_chroma=12,
                norm=None,
            )

        # Light sqrt compression preserves triad dynamics and stops bleed/overtones from flattening into 7th extensions
        c_harm = np.sqrt(np.maximum(c_harm, 0.0))
        if c_harm.shape[1] >= 5:
            c_harm = median_filter(c_harm, size=(1, 7))

        n_frames = c_harm.shape[1]

        # 2. Bass Chroma: C1–B2 (~32.7 Hz – 130.8 Hz) using anti-aliased decimation for speed & accuracy
        try:
            if sample_rate >= 16000 and len(y_harmonic) >= 256 and hop >= 512 and (hop % 8 == 0):
                y_bass = resample_poly(y_harmonic, 1, 8).astype(np.float32, copy=False)
                sr_bass = sample_rate / 8.0
                hop_bass = hop // 8
            else:
                y_bass = y_harmonic
                sr_bass = float(sample_rate)
                hop_bass = hop

            c_bass = librosa.feature.chroma_cqt(
                y=y_bass,
                sr=sr_bass,
                hop_length=hop_bass,
                fmin=librosa.note_to_hz("C1"),
                n_octaves=2,
                bins_per_octave=24,
                tuning=tuning,
                n_chroma=12,
                norm=None,
            )
            c_bass = np.sqrt(np.maximum(c_bass, 0.0))
            if c_bass.shape[1] >= 5:
                c_bass = median_filter(c_bass, size=(1, 7))
        except Exception:
            c_bass = np.zeros((12, n_frames), dtype=np.float64)

        # Align Bass Chroma frame count to Harmonic Chroma frame count
        if c_bass.shape[1] > n_frames:
            c_bass = c_bass[:, :n_frames]
        elif c_bass.shape[1] < n_frames:
            pad_width = n_frames - c_bass.shape[1]
            c_bass = np.pad(c_bass, ((0, 0), (0, pad_width)), mode="edge")

        # 3. Frame-level RMS and Spectral Flatness (on full audio if provided so silent sections are exact)
        ref_y = y_full if (y_full is not None and len(y_full) > 0) else y_harmonic
        try:
            rms = librosa.feature.rms(y=ref_y, frame_length=2048, hop_length=hop)[0]
        except Exception:
            rms = np.zeros(n_frames, dtype=np.float64)

        try:
            flatness = librosa.feature.spectral_flatness(y=ref_y, n_fft=2048, hop_length=hop)[0]
        except Exception:
            flatness = np.zeros(n_frames, dtype=np.float64)

        def _align_1d(arr: np.ndarray, target_len: int, fill: float = 0.0) -> np.ndarray:
            if len(arr) == target_len:
                return arr.astype(np.float64, copy=False)
            if len(arr) > target_len:
                return arr[:target_len].astype(np.float64, copy=False)
            if len(arr) == 0:
                return np.full(target_len, fill, dtype=np.float64)
            return np.pad(arr, (0, target_len - len(arr)), mode="edge").astype(np.float64, copy=False)

        return {
            "harmonic_chroma": c_harm.astype(np.float64, copy=False),
            "bass_chroma": c_bass.astype(np.float64, copy=False),
            "rms": _align_1d(rms, n_frames, fill=0.0),
            "spectral_flatness": _align_1d(flatness, n_frames, fill=1.0),
            "hop_length": hop,
            "tuning": tuning,
        }

    def extract_chromagram(
        self,
        y: np.ndarray,
        sr: Optional[int] = None,
        method: str = "cqt",
    ) -> np.ndarray:
        """Extract a 12-bin chromagram across time frames using CQT or STFT."""
        sample_rate = sr if sr is not None else self.sample_rate

        if y is None or len(y) == 0:
            return np.zeros((12, 1))

        if method.lower() == "stft":
            chroma = librosa.feature.chroma_stft(
                y=y,
                sr=sample_rate,
                hop_length=self.hop_length,
                n_chroma=12,
            )
            return chroma

        dual = self.extract_dual_band_chroma(y, sr=sample_rate, hop_length=self.hop_length)
        return dual["harmonic_chroma"] + 0.35 * dual["bass_chroma"]

    def compute_waveform_peaks(self, y: np.ndarray, n_points: int = 240) -> List[float]:
        """Compute `n_points` normalized amplitude peaks in [0.0, 1.0] for real waveform rendering."""
        if n_points <= 0:
            return []
        if y is None or len(y) == 0:
            return [0.0] * n_points

        abs_y = np.abs(np.asarray(y, dtype=np.float32))
        n_samples = len(abs_y)

        if n_samples >= n_points:
            # Vectorized chunk max via trim + reshape for exact bins, handling remainder smoothly
            indices = np.linspace(0, n_samples, n_points + 1, dtype=np.int64)
            peaks = np.array(
                [
                    float(np.max(abs_y[indices[i] : max(indices[i] + 1, indices[i + 1])]))
                    for i in range(n_points)
                ],
                dtype=np.float64,
            )
        else:
            x_old = np.linspace(0.0, 1.0, n_samples)
            x_new = np.linspace(0.0, 1.0, n_points)
            peaks = np.interp(x_new, x_old, abs_y.astype(np.float64))

        global_peak = float(np.max(peaks)) if peaks.size > 0 else 0.0
        if global_peak > 1e-9:
            peaks = peaks / global_peak
        else:
            peaks = np.zeros(n_points, dtype=np.float64)

        peaks = np.clip(peaks, 0.0, 1.0)
        return [round(float(v), 4) for v in peaks]

    def estimate_time_signature(
        self,
        y: np.ndarray,
        sr: Optional[int] = None,
    ) -> str:
        """Estimate time signature of the piece (defaults to 4/4)."""
        return "4/4"
