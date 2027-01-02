"""Chord detection engine upgraded to 'Chord AI' standard.

Features:
- 14 chord qualities x 12 roots + 'N' (No-Chord) = 169 HMM states:
  maj, min, 7, maj7, m7, sus2, sus4, dim, dim7, m7b5, aug, 5, 6, add9, N
- Dual-band harmonic + bass chroma scoring with overtone-weighted templates,
  non-chord tone penalty, complexity prior, and diatonic key prior
- Silence / non-tonal frame detection -> 'N' via RMS energy and spectral flatness
- Sub-beat (~half-beat) grid + vectorized log-Viterbi HMM sequence decoding
- Beat-snapping (< 120ms) and Bass-Chroma Slash Chord resolution (e.g. D/F#, C/E, G/B)
- Margin + posterior calibrated confidence in [0.0, 1.0] and beat_index/bar_number metadata
"""

from typing import Any, Dict, List, Optional, Tuple
import re
import numpy as np
import librosa


class ChordDetector:
    """Detects timestamped chords using dual-band CQT features, overtone-weighted scoring,
    diatonic key priors, HMM/Viterbi sequence decoding, and slash-chord bass resolution.
    """

    PITCH_CLASSES: List[str] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

    ENHARMONIC_MAP: Dict[str, str] = {
        "DB": "C#",
        "EB": "D#",
        "GB": "F#",
        "AB": "G#",
        "BB": "A#",
        "CB": "B",
        "FB": "E",
        "E#": "F",
        "B#": "C",
    }

    # 14 qualities x 12 roots (+ 'N' = 169 states):
    # (quality_name, interval_semitones, symbol_suffix, complexity_penalty)
    CHORD_TYPES: List[Tuple[str, List[int], str, float]] = [
        ("maj", [0, 4, 7], "", 0.00),
        ("min", [0, 3, 7], "m", 0.00),
        ("7", [0, 4, 7, 10], "7", 0.095),
        ("maj7", [0, 4, 7, 11], "maj7", 0.095),
        ("m7", [0, 3, 7, 10], "m7", 0.095),
        ("sus2", [0, 2, 7], "sus2", 0.068),
        ("sus4", [0, 5, 7], "sus4", 0.068),
        ("dim", [0, 3, 6], "dim", 0.03),
        ("dim7", [0, 3, 6, 9], "dim7", 0.110),
        ("m7b5", [0, 3, 6, 10], "m7b5", 0.110),
        ("aug", [0, 4, 8], "aug", 0.04),
        ("5", [0, 7], "5", 0.095),
        ("6", [0, 4, 7, 9], "6", 0.110),
        ("add9", [0, 4, 7, 2], "add9", 0.110),
    ]

    # Major and natural/harmonic minor scale degrees for diatonic key prior
    MAJOR_SCALE_INTERVALS = {0, 2, 4, 5, 7, 9, 11}
    MINOR_SCALE_INTERVALS = {0, 2, 3, 5, 7, 8, 10, 11}  # natural + raised 7th (V7/viidim)

    # Canonical diatonic (degree, quality) pairs for gentle harmonic prior
    MAJOR_DIATONIC_CHORDS = {
        (0, "maj"), (0, "maj7"), (0, "add9"), (0, "6"), (0, "sus2"), (0, "sus4"),
        (2, "min"), (2, "m7"),
        (4, "min"), (4, "m7"),
        (5, "maj"), (5, "maj7"), (5, "add9"), (5, "6"),
        (7, "maj"), (7, "7"), (7, "sus4"),
        (9, "min"), (9, "m7"),
        (11, "dim"), (11, "m7b5"),
    }
    MINOR_DIATONIC_CHORDS = {
        (0, "min"), (0, "m7"),
        (2, "dim"), (2, "m7b5"),
        (3, "maj"), (3, "maj7"),
        (5, "min"), (5, "m7"),
        (7, "min"), (7, "m7"), (7, "maj"), (7, "7"),
        (8, "maj"), (8, "maj7"),
        (10, "maj"), (10, "7"),
        (11, "dim"), (11, "dim7"),
    }

    def __init__(
        self,
        sample_rate: int = 22050,
        hop_length: int = 512,
        min_segment_duration: float = 0.75,
        stay_probability: float = 0.95,
        snap_tolerance_seconds: float = 0.12,
    ):
        self.sample_rate = sample_rate
        self.hop_length = hop_length
        self.min_segment_duration = min_segment_duration
        self.stay_probability = stay_probability
        self.snap_tolerance_seconds = snap_tolerance_seconds

        (
            self.templates,
            self.chord_masks,
            self.template_names,
            self.state_roots,
            self.state_qualities,
            self.state_intervals,
            self.complexity_priors,
        ) = self._generate_templates()

        self.no_chord_idx = len(self.template_names) - 1
        self.num_states = len(self.template_names)
        self.log_transition_matrix = self._build_log_transition_matrix()

    def _generate_templates(
        self,
    ) -> Tuple[
        np.ndarray,
        np.ndarray,
        List[str],
        List[Optional[int]],
        List[str],
        List[Tuple[int, ...]],
        np.ndarray,
    ]:
        """Pre-compute harmonic overtone-weighted L2-normalized 12-bin templates for all 168 chords + 'N'."""
        templates_list: List[np.ndarray] = []
        masks_list: List[np.ndarray] = []
        names_list: List[str] = []
        roots_list: List[Optional[int]] = []
        qualities_list: List[str] = []
        intervals_list: List[Tuple[int, ...]] = []
        priors_list: List[float] = []

        for root_idx, root_name in enumerate(self.PITCH_CLASSES):
            for quality, intervals, suffix, complexity_penalty in self.CHORD_TYPES:
                vec = np.zeros(12, dtype=np.float64)
                mask = np.zeros(12, dtype=np.float64)

                for pos, interval in enumerate(intervals):
                    pitch_idx = (root_idx + interval) % 12
                    mask[pitch_idx] = 1.0
                    # Harmonic overtone-aware weighting: root strongest, then 5th (reinforced by 3rd harmonic),
                    # then 3rd/sus/altered-5th, then 7th/6th/9th color tones
                    if interval == 0:
                        weight = 1.00
                    elif interval == 7:
                        weight = 0.88
                    elif pos < 3:
                        weight = 0.86
                    else:
                        weight = 0.74
                    vec[pitch_idx] = max(vec[pitch_idx], weight)

                # Subtle acoustic 3rd-harmonic overtone reinforcement (+7 semitones) ONLY on tones already
                # compatible with the chord, preserving discrimination for dim/aug/minor triads
                norm = np.linalg.norm(vec)
                if norm > 0:
                    vec = vec / norm

                templates_list.append(vec)
                masks_list.append(mask)
                names_list.append(f"{root_name}{suffix}")
                roots_list.append(root_idx)
                qualities_list.append(quality)
                intervals_list.append(tuple(intervals))
                priors_list.append(complexity_penalty)

        # Append final state: 'N' (No-Chord)
        templates_list.append(np.zeros(12, dtype=np.float64))
        masks_list.append(np.zeros(12, dtype=np.float64))
        names_list.append("N")
        roots_list.append(None)
        qualities_list.append("N")
        intervals_list.append(())
        priors_list.append(0.0)

        return (
            np.array(templates_list, dtype=np.float64),
            np.array(masks_list, dtype=np.float64),
            names_list,
            roots_list,
            qualities_list,
            intervals_list,
            np.array(priors_list, dtype=np.float64),
        )

    def _build_log_transition_matrix(self) -> np.ndarray:
        """Build 169x169 musical HMM log-transition matrix with high self-transition and circle-of-fifths affinity."""
        n = self.num_states
        trans = np.ones((n, n), dtype=np.float64)

        for i in range(n):
            r_i = self.state_roots[i]
            q_i = self.state_qualities[i]
            for j in range(n):
                if i == j:
                    continue
                r_j = self.state_roots[j]
                q_j = self.state_qualities[j]
                if r_i is None or r_j is None:
                    trans[i, j] = 1.0
                    continue

                diff = (r_j - r_i) % 12
                if diff in (5, 7):  # Circle of fourths / fifths (e.g. C->F, C->G, G->C, Dm->G7)
                    w = 2.4
                elif (
                    (diff == 9 and q_i in ("maj", "maj7") and q_j in ("min", "m7"))
                    or (diff == 3 and q_i in ("min", "m7") and q_j in ("maj", "maj7"))
                ):  # Relative major <-> minor (e.g. C <-> Am, G <-> Em)
                    w = 2.5
                elif diff in (2, 10, 3, 4, 8, 9):  # Common diatonic root motion
                    w = 1.4
                elif diff == 0:  # Same root quality change (e.g. Gsus4 -> G, C -> Cmaj7)
                    w = 1.6
                else:
                    w = 0.8

                # Mild preference for core triads/7ths over exotic transitions unless acoustic evidence is strong
                if q_j in ("maj", "min"):
                    w *= 1.15
                trans[i, j] = w

        # Scale off-diagonals relative to row max instead of dividing across 168 states
        # so log_stay - max_off_diag = ln(p_stay / (1 - p_stay)) (~2.94 nats for 0.95)
        p_stay = float(np.clip(self.stay_probability, 0.5, 0.985))
        for i in range(n):
            trans[i, i] = 0.0
            row_max = float(np.max(trans[i]))
            # Allow exiting 'N' (No-Chord) more readily when real harmony enters
            row_stay = min(p_stay, 0.88) if i == self.no_chord_idx else p_stay
            if row_max > 0:
                trans[i] *= (1.0 - row_stay) / row_max
            trans[i, i] = row_stay

        return np.log(np.maximum(trans, 1e-12))

    def _parse_key_prior(self, key: Optional[str]) -> np.ndarray:
        """Compute a 169-element diatonic key prior vector for the detected musical key."""
        prior = np.zeros(self.num_states, dtype=np.float64)
        if not key or not isinstance(key, str):
            return prior

        cleaned = key.strip()
        match = re.match(r"^([A-Ga-g][#bB]?)\s*(major|minor|maj|min|m)?", cleaned, re.IGNORECASE)
        if not match:
            return prior

        raw_tonic = match.group(1).upper()
        tonic_name = self.ENHARMONIC_MAP.get(raw_tonic, raw_tonic)
        if tonic_name not in self.PITCH_CLASSES:
            return prior

        tonic_idx = self.PITCH_CLASSES.index(tonic_name)
        mode_raw = (match.group(2) or "major").lower()
        is_minor = mode_raw in ("minor", "min", "m")

        scale_intervals = self.MINOR_SCALE_INTERVALS if is_minor else self.MAJOR_SCALE_INTERVALS
        diatonic_pairs = self.MINOR_DIATONIC_CHORDS if is_minor else self.MAJOR_DIATONIC_CHORDS
        scale_pcs = {(tonic_idx + iv) % 12 for iv in scale_intervals}

        for idx in range(self.no_chord_idx):
            r_idx = self.state_roots[idx]
            qual = self.state_qualities[idx]
            if r_idx is None:
                continue
            rel_degree = (r_idx - tonic_idx) % 12
            if (rel_degree, qual) in diatonic_pairs:
                prior[idx] = 0.045
            else:
                chord_pcs = {(r_idx + iv) % 12 for iv in self.state_intervals[idx]}
                if chord_pcs.issubset(scale_pcs):
                    prior[idx] = 0.02

        return prior

    def _score_frame(
        self,
        harm_vec: np.ndarray,
        bass_vec: Optional[np.ndarray],
        is_silent: bool,
        key_prior: np.ndarray,
    ) -> np.ndarray:
        """Compute raw chord scores (length 169) for a single frame/sub-beat."""
        scores = np.full(self.num_states, -0.5, dtype=np.float64)

        if is_silent:
            scores[:] = 0.05
            scores[self.no_chord_idx] = 1.05
            return scores

        # Combine harmonic chroma with bass support so low roots always inform chord identity
        if bass_vec is not None and np.sum(bass_vec) > 1e-6:
            combined = harm_vec + 0.35 * bass_vec
        else:
            combined = harm_vec

        l2_norm = float(np.linalg.norm(combined))
        l1_norm = float(np.sum(np.maximum(combined, 0.0)))
        if l2_norm <= 1e-6 or l1_norm <= 1e-6:
            scores[:] = 0.05
            scores[self.no_chord_idx] = 1.05
            return scores

        c_l2 = combined / l2_norm
        c_l1 = np.maximum(combined, 0.0) / l1_norm

        # 1. Overtone-weighted cosine similarity
        chord_templates = self.templates[: self.no_chord_idx]
        chord_masks = self.chord_masks[: self.no_chord_idx]
        base_sim = chord_templates @ c_l2  # shape (168,)

        # 2. Non-chord tone penalty: fraction of L1 pitch-class energy outside chord tones
        covered = chord_masks @ c_l1
        uncovered = np.clip(1.0 - covered, 0.0, 1.0)
        non_chord_penalty = 0.36 * uncovered

        # 3. Missing chord-tone penalty (prevents 4-note chords like G7 beating 3-note Bdim when G is absent)
        # Check minimum chroma strength among required chord tones
        n_tones = np.sum(chord_masks, axis=1)  # 2, 3, or 4
        # Expected minimum share per present tone ~ 0.085 to filter vocal/overtone bleed
        tone_present = (c_l1[None, :] >= 0.085).astype(np.float64)
        missing_tones = np.maximum(0.0, n_tones - (chord_masks @ tone_present[0]))
        missing_penalty = 0.14 * (missing_tones / np.maximum(n_tones, 1.0))

        # 4. Complexity prior (Occam's razor favoring simpler triads unless extensions are clearly present)
        complexity_pen = self.complexity_priors[: self.no_chord_idx]

        # 5. Bass chroma root / inversion bonus
        bass_bonus = np.zeros(self.no_chord_idx, dtype=np.float64)
        if bass_vec is not None:
            bass_pos = np.maximum(bass_vec, 0.0)
            bass_sum = float(np.sum(bass_pos))
            if bass_sum > 1e-5:
                b_l1 = bass_pos / bass_sum
                top_bass_pc = int(np.argmax(b_l1))
                top_bass_share = float(b_l1[top_bass_pc])
                if top_bass_share >= 0.22:
                    for idx in range(self.no_chord_idx):
                        r_idx = self.state_roots[idx]
                        if r_idx == top_bass_pc:
                            bass_bonus[idx] = 0.11 * top_bass_share
                        elif chord_masks[idx, top_bass_pc] > 0.5:
                            # Valid inversion / slash chord bass tone (3rd, 5th, 7th)
                            bass_bonus[idx] = 0.055 * top_bass_share

        chord_scores = (
            base_sim
            - non_chord_penalty
            - missing_penalty
            - complexity_pen
            + bass_bonus
            + key_prior[: self.no_chord_idx]
        )

        scores[: self.no_chord_idx] = chord_scores
        # Low baseline for 'N' on tonal frames so silent/atonal frames still switch cleanly
        scores[self.no_chord_idx] = 0.22
        return scores

    def _match_chroma_vector(self, chroma_vector: np.ndarray) -> Tuple[str, float]:
        """Match a single 12-dimensional chroma vector against templates (backward-compatible helper)."""
        norm = float(np.linalg.norm(chroma_vector))
        if norm <= 1e-6:
            return "N", 0.95

        key_prior = np.zeros(self.num_states, dtype=np.float64)
        scores = self._score_frame(chroma_vector, None, is_silent=False, key_prior=key_prior)
        shifted = (scores - np.max(scores)) * 12.0
        probs = np.exp(shifted)
        probs /= np.sum(probs)

        best_idx = int(np.argmax(scores))
        top_k = np.sort(scores)[-6:]
        top_k_probs = np.exp((top_k - np.max(top_k)) * 18.0)
        top_k_probs /= np.sum(top_k_probs)
        topk_post = float(top_k_probs[-1])
        margin = float(top_k[-1] - top_k[-2]) if len(top_k) >= 2 else 0.0
        fit = float(np.clip(scores[best_idx], 0.0, 1.0))
        conf = 0.45 * fit + 0.35 * topk_post + 0.20 * float(np.clip(margin / 0.12, 0.0, 1.0))
        return self.template_names[best_idx], round(float(np.clip(conf, 0.0, 1.0)), 2)

    def _viterbi_decode(self, log_emissions: np.ndarray) -> np.ndarray:
        """Vectorized log-domain Viterbi decoding over (num_states, n_steps)."""
        n_states, n_steps = log_emissions.shape
        if n_steps == 0:
            return np.array([], dtype=np.int64)
        if n_steps == 1:
            return np.array([int(np.argmax(log_emissions[:, 0]))], dtype=np.int64)

        dp = np.empty((n_states, n_steps), dtype=np.float64)
        backptr = np.empty((n_states, n_steps), dtype=np.int32)

        # Uniform initial state prior
        dp[:, 0] = log_emissions[:, 0] - np.log(n_states)
        backptr[:, 0] = 0

        log_trans = self.log_transition_matrix
        for t in range(1, n_steps):
            # trans_scores[i, j] = dp[i, t-1] + log_trans[i, j]
            trans_scores = dp[:, t - 1][:, None] + log_trans
            best_prev = np.argmax(trans_scores, axis=0)
            backptr[:, t] = best_prev
            dp[:, t] = trans_scores[best_prev, np.arange(n_states)] + log_emissions[:, t]

        path = np.empty(n_steps, dtype=np.int64)
        path[-1] = int(np.argmax(dp[:, -1]))
        for t in range(n_steps - 2, -1, -1):
            path[t] = backptr[path[t + 1], t + 1]
        return path

    def _build_sub_beat_grid(
        self,
        duration: float,
        beat_times: Optional[np.ndarray],
    ) -> List[float]:
        """Build a sub-beat (~half-beat) segmentation grid spanning [0.0, duration]."""
        grid: List[float] = [0.0]

        if beat_times is not None and len(beat_times) >= 2:
            bt = np.asarray(beat_times, dtype=np.float64)
            bt = np.unique(bt[(bt > 0.02) & (bt < duration - 0.02)])
            anchors = [0.0] + [float(x) for x in bt] + [duration]

            for a, b in zip(anchors[:-1], anchors[1:]):
                gap = b - a
                if gap <= 0.04:
                    continue
                if gap > 0.70:
                    # Subdivide large gaps into ~0.25s steps
                    n_div = max(2, int(round(gap / 0.25)))
                    for k in range(1, n_div):
                        grid.append(a + gap * k / n_div)
                elif gap >= 0.24:
                    # Standard half-beat subdivision
                    grid.append(0.5 * (a + b))
                if b < duration:
                    grid.append(b)
        else:
            step = 0.25
            curr = step
            while curr < duration - 0.04:
                grid.append(curr)
                curr += step

        grid.append(duration)
        grid = sorted(grid)

        # Deduplicate boundaries closer than 40ms
        deduped: List[float] = [0.0]
        for t_val in grid[1:]:
            if t_val - deduped[-1] >= 0.04:
                deduped.append(t_val)
        if abs(deduped[-1] - duration) > 1e-3:
            if duration - deduped[-1] < 0.04 and len(deduped) > 1:
                deduped[-1] = duration
            else:
                deduped.append(duration)
        return deduped

    def _resolve_slash_bass(
        self,
        state_idx: int,
        seg_bass: Optional[np.ndarray],
        seg_harm: np.ndarray,
    ) -> Optional[str]:
        """Detect a distinct bass note from Bass Chroma (C1-B2) for slash chords (e.g. D/F#, C/E, G/B)."""
        if state_idx == self.no_chord_idx or seg_bass is None:
            return None

        root_idx = self.state_roots[state_idx]
        if root_idx is None:
            return None

        bass_pos = np.maximum(seg_bass, 0.0)
        bass_total = float(np.sum(bass_pos))
        harm_total = float(np.sum(np.maximum(seg_harm, 0.0)))
        if bass_total <= 1e-4:
            return None

        # Require actual bass register presence relative to harmonic band
        if harm_total > 1e-5 and float(np.max(bass_pos)) < 0.25 * float(np.max(seg_harm)):
            return None

        b_l1 = bass_pos / bass_total
        top_bass_pc = int(np.argmax(b_l1))
        if top_bass_pc == root_idx:
            return None

        top_share = float(b_l1[top_bass_pc])
        root_share = float(b_l1[root_idx])

        # Bass note must strongly dominate the bass register over the chord root
        if top_share < 0.36 or top_share < 1.5 * max(root_share, 0.05):
            return None

        interval = (top_bass_pc - root_idx) % 12
        chord_intervals = set(self.state_intervals[state_idx])

        # Accept chord-tone inversions (e.g. D/F#, C/E, C/G, G/B) with moderate threshold,
        # or strong non-chord bass pedal/passing tones (e.g. Am/G, F/G) with stricter threshold
        if interval in chord_intervals:
            return self.PITCH_CLASSES[top_bass_pc]
        if interval in (2, 3, 4, 5, 7, 9, 10, 11) and top_share >= 0.46 and top_share >= 2.0 * max(root_share, 0.05):
            return self.PITCH_CLASSES[top_bass_pc]

        return None

    def _compute_beat_and_bar(
        self,
        start_time: float,
        beat_times: Optional[np.ndarray],
        downbeats: Optional[np.ndarray],
        beats_per_bar: int = 4,
    ) -> Tuple[Optional[int], Optional[int]]:
        """Map a chord onset timestamp to its 0-based beat_index and 1-based bar_number."""
        if beat_times is None or len(beat_times) == 0:
            return 0, 1

        bt = np.asarray(beat_times, dtype=np.float64)
        beat_idx = int(np.argmin(np.abs(bt - start_time)))

        if downbeats is not None and len(downbeats) > 0:
            db = np.asarray(downbeats, dtype=np.float64)
            bar_num = int(np.sum(db <= start_time + 0.08))
            bar_num = max(1, bar_num)
        else:
            bar_num = (beat_idx // max(1, beats_per_bar)) + 1

        return beat_idx, bar_num

    def detect_chords(
        self,
        chromagram: np.ndarray,
        duration: float,
        beat_times: Optional[np.ndarray] = None,
        bass_chroma: Optional[np.ndarray] = None,
        rms: Optional[np.ndarray] = None,
        spectral_flatness: Optional[np.ndarray] = None,
        key: Optional[str] = None,
        downbeats: Optional[np.ndarray] = None,
        hop_length: Optional[int] = None,
        time_signature: str = "4/4",
    ) -> List[Dict[str, Any]]:
        """Segment chromagram across a sub-beat grid and decode chords via HMM/Viterbi.

        Args:
            chromagram: 12xT harmonic chromagram array.
            duration: Total audio duration in seconds.
            beat_times: Optional array of beat timestamps in seconds.
            bass_chroma: Optional 12xT bass-register chromagram (C1-B2) for root & slash chords.
            rms: Optional length-T frame RMS energy array for silence detection ('N').
            spectral_flatness: Optional length-T spectral flatness array for non-tonal detection ('N').
            key: Optional detected musical key string (e.g. 'C Major', 'A Minor') for diatonic prior.
            downbeats: Optional array of downbeat (bar start) timestamps in seconds.
            hop_length: Hop length used to compute chromagram (defaults to self.hop_length).
            time_signature: Musical meter (defaults to '4/4').

        Returns:
            List of dicts containing chord, start_time, end_time, confidence,
            root, quality, bass, beat_index, and bar_number.
        """
        if chromagram is None or chromagram.ndim != 2 or chromagram.shape[1] == 0 or duration <= 0:
            return []

        _, n_frames = chromagram.shape
        active_hop = int(hop_length) if hop_length is not None else self.hop_length
        frame_times = librosa.frames_to_time(
            np.arange(n_frames),
            sr=self.sample_rate,
            hop_length=active_hop,
        )

        # Align optional bass_chroma to chromagram shape
        aligned_bass: Optional[np.ndarray] = None
        if bass_chroma is not None and bass_chroma.ndim == 2 and bass_chroma.shape[0] == 12:
            if bass_chroma.shape[1] >= n_frames:
                aligned_bass = bass_chroma[:, :n_frames]
            elif bass_chroma.shape[1] > 0:
                aligned_bass = np.pad(
                    bass_chroma, ((0, 0), (0, n_frames - bass_chroma.shape[1])), mode="edge"
                )

        # Compute RMS threshold for silence -> 'N' detection
        peak_rms = float(np.max(rms)) if (rms is not None and len(rms) > 0) else 0.0
        rms_threshold = max(1e-4, 0.05 * peak_rms)

        # Build sub-beat (~half-beat) grid
        boundaries = self._build_sub_beat_grid(duration, beat_times)
        n_steps = len(boundaries) - 1
        if n_steps <= 0:
            return []

        key_prior = self._parse_key_prior(key)
        scores_matrix = np.zeros((self.num_states, n_steps), dtype=np.float64)
        probs_matrix = np.zeros((self.num_states, n_steps), dtype=np.float64)
        step_harm_vecs: List[np.ndarray] = []
        step_bass_vecs: List[Optional[np.ndarray]] = []
        step_spans: List[Tuple[float, float]] = []

        for s_idx in range(n_steps):
            t_start = boundaries[s_idx]
            t_end = boundaries[s_idx + 1]
            step_spans.append((t_start, t_end))

            mask = (frame_times >= t_start) & (frame_times <= t_end)
            if not np.any(mask):
                mid_t = 0.5 * (t_start + t_end)
                f_idx = int(np.clip(np.argmin(np.abs(frame_times - mid_t)), 0, n_frames - 1))
                harm_vec = chromagram[:, f_idx]
                bass_vec = aligned_bass[:, f_idx] if aligned_bass is not None else None
                seg_rms = float(rms[f_idx]) if (rms is not None and f_idx < len(rms)) else None
                seg_flat = (
                    float(spectral_flatness[f_idx])
                    if (spectral_flatness is not None and f_idx < len(spectral_flatness))
                    else None
                )
            else:
                harm_vec = np.median(chromagram[:, mask], axis=1)
                bass_vec = (
                    np.median(aligned_bass[:, mask], axis=1) if aligned_bass is not None else None
                )
                seg_rms = float(np.mean(rms[mask])) if (rms is not None and len(rms) == n_frames) else None
                seg_flat = (
                    float(np.mean(spectral_flatness[mask]))
                    if (spectral_flatness is not None and len(spectral_flatness) == n_frames)
                    else None
                )

            step_harm_vecs.append(harm_vec)
            step_bass_vecs.append(bass_vec)

            # Determine silence / non-tonal condition
            is_silent = False
            if seg_rms is not None and (peak_rms <= 1e-5 or seg_rms < rms_threshold):
                is_silent = True
            elif seg_flat is not None and seg_flat > 0.55:
                is_silent = True
            elif float(np.linalg.norm(harm_vec)) <= 1e-6 and (
                bass_vec is None or float(np.linalg.norm(bass_vec)) <= 1e-6
            ):
                is_silent = True

            frame_scores = self._score_frame(harm_vec, bass_vec, is_silent, key_prior)
            scores_matrix[:, s_idx] = frame_scores

            # Temperature-scaled softmax for calibrated emission probabilities
            beta = 16.0
            scaled = (frame_scores - np.max(frame_scores)) * beta
            exp_s = np.exp(scaled)
            probs_matrix[:, s_idx] = exp_s / np.sum(exp_s)

        # HMM Viterbi decoding
        log_emissions = np.log(np.maximum(probs_matrix, 1e-12))
        state_path = self._viterbi_decode(log_emissions)

        # Merge consecutive identical HMM states
        merged_runs: List[Dict[str, Any]] = []
        run_state = int(state_path[0])
        run_indices: List[int] = [0]

        for idx in range(1, n_steps):
            st = int(state_path[idx])
            if st == run_state:
                run_indices.append(idx)
            else:
                merged_runs.append(
                    {
                        "state": run_state,
                        "start_time": step_spans[run_indices[0]][0],
                        "end_time": step_spans[run_indices[-1]][1],
                        "indices": list(run_indices),
                    }
                )
                run_state = st
                run_indices = [idx]

        merged_runs.append(
            {
                "state": run_state,
                "start_time": step_spans[run_indices[0]][0],
                "end_time": step_spans[run_indices[-1]][1],
                "indices": list(run_indices),
            }
        )

        # Suppress ultra-short flicker runs (< min_segment_duration) surrounded by neighbors
        cleaned_runs: List[Dict[str, Any]] = []
        for idx, run in enumerate(merged_runs):
            seg_dur = run["end_time"] - run["start_time"]
            if (
                seg_dur < self.min_segment_duration
                and len(cleaned_runs) > 0
                and idx < len(merged_runs) - 1
            ):
                cleaned_runs[-1]["end_time"] = run["end_time"]
                cleaned_runs[-1]["indices"].extend(run["indices"])
            else:
                cleaned_runs.append(run)

        # Re-merge adjacent identical states after flicker suppression
        consolidated: List[Dict[str, Any]] = []
        for run in cleaned_runs:
            if consolidated and consolidated[-1]["state"] == run["state"]:
                consolidated[-1]["end_time"] = run["end_time"]
                consolidated[-1]["indices"].extend(run["indices"])
            else:
                consolidated.append(run)

        # Absorb short same-root sus/color flickers (e.g. F#sus2 -> F#m, Asus4 -> A)
        # while preserving distinct major vs minor qualities and genuine >=1.15s holds.
        def _family_compatible(st_a: int, st_b: int) -> bool:
            if st_a == self.no_chord_idx or st_b == self.no_chord_idx:
                return False
            if self.state_roots[st_a] != self.state_roots[st_b]:
                return False
            qa = self.state_qualities[st_a]
            qb = self.state_qualities[st_b]
            sus_set = {"sus2", "sus4"}
            if qa in sus_set or qb in sus_set:
                return True
            maj_family = {"maj", "maj7", "add9", "6", "7", "5"}
            min_family = {"min", "m7"}
            return (qa in maj_family and qb in maj_family) or (qa in min_family and qb in min_family)

        folded: List[Dict[str, Any]] = []
        for idx, run in enumerate(consolidated):
            seg_dur = run["end_time"] - run["start_time"]
            absorbed = False
            if seg_dur < 1.15:
                prev_run = folded[-1] if folded else None
                next_run = consolidated[idx + 1] if idx + 1 < len(consolidated) else None
                prev_ok = (
                    prev_run is not None
                    and _family_compatible(run["state"], prev_run["state"])
                    and (prev_run["end_time"] - prev_run["start_time"]) > seg_dur
                )
                next_ok = (
                    next_run is not None
                    and _family_compatible(run["state"], next_run["state"])
                    and (next_run["end_time"] - next_run["start_time"]) > seg_dur
                )
                if prev_ok and (
                    not next_ok
                    or (prev_run["end_time"] - prev_run["start_time"])
                    >= (next_run["end_time"] - next_run["start_time"])
                ):
                    prev_run["end_time"] = run["end_time"]
                    prev_run["indices"].extend(run["indices"])
                    absorbed = True
                elif next_ok and next_run is not None:
                    next_run["start_time"] = run["start_time"]
                    next_run["indices"] = list(run["indices"]) + next_run["indices"]
                    absorbed = True
            if not absorbed:
                if folded and folded[-1]["state"] == run["state"]:
                    folded[-1]["end_time"] = run["end_time"]
                    folded[-1]["indices"].extend(run["indices"])
                else:
                    folded.append(run)
        consolidated = folded

        # Snap interior chord transitions to the nearest beat if within snap_tolerance_seconds (< 120ms)
        if beat_times is not None and len(beat_times) >= 2 and len(consolidated) > 1:
            bt = np.asarray(beat_times, dtype=np.float64)
            for idx in range(len(consolidated) - 1):
                boundary = consolidated[idx]["end_time"]
                nearest_beat = float(bt[int(np.argmin(np.abs(bt - boundary)))])
                if abs(nearest_beat - boundary) < self.snap_tolerance_seconds:
                    left_dur = nearest_beat - consolidated[idx]["start_time"]
                    right_dur = consolidated[idx + 1]["end_time"] - nearest_beat
                    if left_dur >= 0.12 and right_dur >= 0.12:
                        consolidated[idx]["end_time"] = nearest_beat
                        consolidated[idx + 1]["start_time"] = nearest_beat

        if consolidated:
            consolidated[0]["start_time"] = 0.0
            consolidated[-1]["end_time"] = duration

        beats_per_bar = 3 if time_signature.startswith("3/") else 4
        results: List[Dict[str, Any]] = []

        for run in consolidated:
            st = int(run["state"])
            idxs = run["indices"]
            t_start = round(float(run["start_time"]), 2)
            t_end = round(float(run["end_time"]), 2)
            if t_end <= t_start:
                continue

            # Calibrated confidence using posterior probability + top-1 vs top-2 margin
            seg_probs = probs_matrix[st, idxs]
            mean_post = float(np.mean(seg_probs))

            if st == self.no_chord_idx:
                confidence = round(float(np.clip(mean_post, 0.0, 1.0)), 2)
                root_str: Optional[str] = None
                quality_str = "N"
                bass_str: Optional[str] = None
                chord_label = "N"
            else:
                margins: List[float] = []
                topk_posts: List[float] = []
                fits: List[float] = []
                for step_i in idxs:
                    col = scores_matrix[:, step_i]
                    chosen_score = float(col[st])
                    fits.append(float(np.clip(chosen_score, 0.0, 1.0)))
                    competitors = np.delete(col, st)
                    top5_comp = np.sort(competitors)[-5:]
                    margin = max(0.0, chosen_score - float(top5_comp[-1]))
                    margins.append(margin)
                    local_scores = np.append(top5_comp, chosen_score)
                    local_exp = np.exp((local_scores - np.max(local_scores)) * 18.0)
                    topk_posts.append(float(local_exp[-1] / np.sum(local_exp)))

                mean_margin = float(np.mean(margins)) if margins else 0.0
                mean_topk_post = float(np.mean(topk_posts)) if topk_posts else mean_post
                mean_fit = float(np.mean(fits)) if fits else 0.0

                conf_raw = (
                    0.45 * mean_fit
                    + 0.35 * mean_topk_post
                    + 0.20 * float(np.clip(mean_margin / 0.12, 0.0, 1.0))
                )
                confidence = round(float(np.clip(conf_raw, 0.0, 1.0)), 2)

                root_idx = self.state_roots[st]
                root_str = self.PITCH_CLASSES[root_idx] if root_idx is not None else None
                quality_str = self.state_qualities[st]
                base_symbol = self.template_names[st]

                # Aggregate segment harmonic & bass chroma for Slash Chord detection
                seg_harm = np.median(np.stack([step_harm_vecs[i] for i in idxs], axis=1), axis=1)
                bass_slices = [step_bass_vecs[i] for i in idxs if step_bass_vecs[i] is not None]
                seg_bass = (
                    np.median(np.stack(bass_slices, axis=1), axis=1) if bass_slices else None
                )
                bass_str = self._resolve_slash_bass(st, seg_bass, seg_harm)
                chord_label = f"{base_symbol}/{bass_str}" if bass_str else base_symbol

            beat_idx, bar_num = self._compute_beat_and_bar(
                t_start, beat_times, downbeats, beats_per_bar=beats_per_bar
            )

            results.append(
                {
                    "chord": chord_label,
                    "start_time": t_start,
                    "end_time": t_end,
                    "confidence": confidence,
                    "root": root_str,
                    "quality": quality_str,
                    "bass": bass_str,
                    "beat_index": beat_idx,
                    "bar_number": bar_num,
                }
            )

        # Final merge pass in case slash-chord resolution produced adjacent identical labels
        final_results: List[Dict[str, Any]] = []
        for item in results:
            if final_results and final_results[-1]["chord"] == item["chord"]:
                prev = final_results[-1]
                prev_dur = max(0.01, prev["end_time"] - prev["start_time"])
                cur_dur = max(0.01, item["end_time"] - item["start_time"])
                prev["end_time"] = item["end_time"]
                prev["confidence"] = round(
                    (prev["confidence"] * prev_dur + item["confidence"] * cur_dur)
                    / (prev_dur + cur_dur),
                    2,
                )
            else:
                final_results.append(item)

        if final_results:
            final_results[0]["start_time"] = 0.0
            final_results[-1]["end_time"] = round(float(duration), 2)

        return final_results
