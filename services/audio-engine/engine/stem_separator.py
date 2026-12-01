"""Demucs stem source separation engine for Arpegia audio processing pipeline.

Prefers an in-process cached HTDemucs model (reusing `apps/api/app/services/stem_service.py`
when running inside the API process) before falling back to CLI subprocess execution.
"""

from typing import Dict, Any, Optional, Tuple
import os
import sys
import shutil
import tempfile
import subprocess
import importlib.util
import numpy as np
import librosa
import soundfile as sf

from .audio_processor import AudioProcessor


class DemucsStemSeparator:
    """Demucs source separation runner with in-process cached model preference and graceful fallback.

    Extracts guitar/other and bass stems and builds a weighted harmonic mix for Key & Chord detection.
    """

    _created_temp_dirs: set[str] = set()
    _cached_models: Dict[str, Any] = {}

    def __init__(self, model_name: str = "htdemucs", device: Optional[str] = None):
        self.model_name = model_name
        self.device = device or "cpu"

    @classmethod
    def is_available(cls) -> bool:
        """Check whether Demucs is enabled and installed in the current environment."""
        enabled = os.getenv("ARPEGIA_ENABLE_DEMUCS", "true").lower() == "true"
        if not enabled:
            return False

        has_binary = bool(shutil.which("demucs"))
        has_module = importlib.util.find_spec("demucs") is not None
        return has_binary or has_module

    def _get_in_process_model(self) -> Tuple[Any, str]:
        """Return a cached in-process HTDemucs model, reusing app.services.stem_service when available."""
        import torch

        # 1. Reuse cached singleton from apps/api stem_service if already loaded or importable
        try:
            stem_mod = sys.modules.get("app.services.stem_service")
            if stem_mod is None and importlib.util.find_spec("app.services.stem_service") is not None:
                import app.services.stem_service as stem_mod  # type: ignore
            if stem_mod is not None and hasattr(stem_mod, "stem_service"):
                svc = stem_mod.stem_service
                model = svc.get_model()
                return model, str(getattr(svc, "device", self.device))
        except Exception:
            pass

        # 2. Fallback to class-level cached model
        import demucs.pretrained

        device = "cuda" if torch.cuda.is_available() else self.device
        cache_key = f"{self.model_name}:{device}"
        if cache_key not in self._cached_models:
            model = demucs.pretrained.get_model(self.model_name)
            model.to(device)
            model.eval()
            self._cached_models[cache_key] = model
        return self._cached_models[cache_key], device

    def _separate_in_process(self, audio_path: str, temp_dir: str) -> Optional[Dict[str, Any]]:
        """Run HTDemucs in-process using cached weights (no cold subprocess spawn)."""
        import torch
        from demucs.apply import apply_model

        model, device = self._get_in_process_model()
        processor = AudioProcessor(sample_rate=int(model.samplerate))
        y, sr = processor.load_audio(audio_path, target_sr=int(model.samplerate), mono=False)

        if y.ndim == 1:
            wav = torch.from_numpy(np.stack([y, y], axis=0)).float()
        elif y.shape[0] == 1:
            wav = torch.from_numpy(np.repeat(y, 2, axis=0)).float()
        else:
            wav = torch.from_numpy(y[:2]).float()

        ref = wav.mean(0)
        ref_std = ref.std() + 1e-8
        wav_norm = (wav - ref.mean()) / ref_std

        with torch.no_grad():
            sources = apply_model(
                model,
                wav_norm[None].to(device),
                device=device,
                shifts=0,
                split=True,
                overlap=0.25,
                progress=False,
            )

        sources = (sources * ref_std + ref.mean())[0].cpu().numpy()  # (n_sources, 2, samples)
        source_names = list(getattr(model, "sources", []))

        def _mono_stem(name: str) -> Optional[np.ndarray]:
            if name not in source_names:
                return None
            idx = source_names.index(name)
            return np.mean(sources[idx], axis=0).astype(np.float32)

        guitar_arr = _mono_stem("guitar")
        other_arr = _mono_stem("other")
        piano_arr = _mono_stem("piano")
        bass_arr = _mono_stem("bass")

        primary_guitar = guitar_arr if guitar_arr is not None else other_arr
        if primary_guitar is None:
            return None

        guitar_path = os.path.join(temp_dir, "other.wav")
        sf.write(guitar_path, primary_guitar, sr, subtype="PCM_16")

        if bass_arr is not None:
            bass_path = os.path.join(temp_dir, "bass.wav")
            sf.write(bass_path, bass_arr, sr, subtype="PCM_16")
        else:
            bass_path = audio_path

        # Build weighted harmonic mix (guitar + piano + other + bass, excluding drums/vocals)
        harm_parts = []
        for arr, w in [(guitar_arr, 0.45), (piano_arr, 0.25), (other_arr, 0.25), (bass_arr, 0.35)]:
            if arr is not None:
                harm_parts.append(arr * w)
        if harm_parts:
            min_len = min(len(p) for p in harm_parts)
            y_harm = sum(p[:min_len] for p in harm_parts)
            peak = float(np.max(np.abs(y_harm))) if len(y_harm) > 0 else 0.0
            if peak > 1.0:
                y_harm = y_harm / peak
            harmonic_path = os.path.join(temp_dir, "harmonic_mix.wav")
            sf.write(harmonic_path, y_harm, sr, subtype="PCM_16")
        else:
            harmonic_path = guitar_path

        return {
            "guitar_stem": guitar_path,
            "harmonic_mix": harmonic_path,
            "bass_stem": bass_path,
            "stem_dir": temp_dir,
            "is_separated": True,
        }

    def separate(self, audio_path: str) -> Dict[str, Any]:
        """Separate audio into stems using cached in-process HTDemucs (with CLI fallback)."""
        fallback: Dict[str, Any] = {
            "guitar_stem": audio_path,
            "harmonic_mix": audio_path,
            "bass_stem": audio_path,
            "stem_dir": None,
            "is_separated": False,
        }

        if not audio_path or not os.path.exists(audio_path):
            return fallback

        if not self.is_available():
            return fallback

        temp_dir = tempfile.mkdtemp(prefix="arpegia_demucs_")
        self._created_temp_dirs.add(temp_dir)

        # 1. Prefer in-process cached HTDemucs model (avoids cold subprocess spawn & supports .m4a via AudioProcessor)
        try:
            in_proc = self._separate_in_process(audio_path, temp_dir)
            if in_proc is not None:
                return in_proc
        except Exception:
            pass

        # 2. Fallback to CLI subprocess if in-process execution failed
        try:
            if shutil.which("demucs"):
                cmd = [
                    "demucs",
                    "-n",
                    self.model_name,
                    "-d",
                    self.device,
                    "-o",
                    temp_dir,
                    audio_path,
                ]
            else:
                cmd = [
                    sys.executable,
                    "-m",
                    "demucs.separate",
                    "-n",
                    self.model_name,
                    "-d",
                    self.device,
                    "-o",
                    temp_dir,
                    audio_path,
                ]

            subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                check=True,
                timeout=60,
            )

            other_path: Optional[str] = None
            bass_path: Optional[str] = None

            for root, _, files in os.walk(temp_dir):
                for f in files:
                    f_lower = f.lower()
                    full_p = os.path.join(root, f)
                    if f_lower.startswith("other."):
                        other_path = full_p
                    elif f_lower.startswith("bass."):
                        bass_path = full_p

            if not other_path or not os.path.exists(other_path):
                shutil.rmtree(temp_dir, ignore_errors=True)
                return fallback

            if bass_path and os.path.exists(bass_path):
                y_other, sr_other = librosa.load(other_path, sr=None, mono=True)
                y_bass, _ = librosa.load(bass_path, sr=sr_other, mono=True)

                min_len = min(len(y_other), len(y_bass))
                if min_len > 0:
                    y_harm = 0.65 * y_other[:min_len] + 0.35 * y_bass[:min_len]
                else:
                    y_harm = y_other if len(y_other) > 0 else y_bass

                peak = float(np.max(np.abs(y_harm))) if len(y_harm) > 0 else 0.0
                if peak > 1.0:
                    y_harm = y_harm / peak

                harmonic_path = os.path.join(os.path.dirname(other_path), "harmonic_mix.wav")
                sf.write(harmonic_path, y_harm, sr_other)
            else:
                harmonic_path = other_path
                bass_path = audio_path

            return {
                "guitar_stem": other_path,
                "harmonic_mix": harmonic_path,
                "bass_stem": bass_path,
                "stem_dir": temp_dir,
                "is_separated": True,
            }

        except Exception:
            if temp_dir and os.path.exists(temp_dir):
                shutil.rmtree(temp_dir, ignore_errors=True)
            return fallback

    @classmethod
    def cleanup(cls, stem_dir: Optional[str]) -> None:
        """Safely remove temporary stem directory."""
        if stem_dir:
            cls._created_temp_dirs.discard(stem_dir)
            if os.path.exists(stem_dir):
                try:
                    shutil.rmtree(stem_dir, ignore_errors=True)
                except Exception:
                    pass

    @classmethod
    def cleanup_all(cls) -> None:
        """Safely remove all tracked active temporary stem directories."""
        for d in list(cls._created_temp_dirs):
            cls.cleanup(d)
