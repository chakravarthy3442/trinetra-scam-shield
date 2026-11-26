"""Bundled lightweight WAV demo clips for 1-tap judge & presenter testing."""

from dataclasses import dataclass
import math
from pathlib import Path
import struct
from typing import Optional
import wave

from app.schemas import DemoSampleInfo

DEMO_DIR = Path(__file__).resolve().parent.parent.parent / "demo_samples"


@dataclass(frozen=True)
class DemoSampleSpec:
    id: str
    filename: str
    title: str
    badge: str
    description: str
    duration_seconds: float
    transcript_hint: Optional[str]
    family_member_hint: Optional[str]
    pattern: str  # "short" | "clean" | "synthetic"


DEMO_SPECS: dict[str, DemoSampleSpec] = {
    "short_clip_2s": DemoSampleSpec(
        id="short_clip_2s",
        filename="short_clip_2s.wav",
        title="2s Too-Short Clip",
        badge="Inconclusive Guardrail",
        description="Demonstrates Trinetra's safe Inconclusive fallback when audio is <= 4 seconds.",
        duration_seconds=2.0,
        transcript_hint=None,
        family_member_hint="Appa",
        pattern="short",
    ),
    "clean_speech_12s": DemoSampleSpec(
        id="clean_speech_12s",
        filename="clean_speech_12s.wav",
        title="12s Normal Check-In",
        badge="12s Test WAV",
        description="12-second modulated vocal-range test clip with calm check-in context.",
        duration_seconds=12.0,
        transcript_hint="Hey, just checking if you reached home safely. Call me back when free.",
        family_member_hint="Amma",
        pattern="clean",
    ),
    "synthetic_pattern_12s": DemoSampleSpec(
        id="synthetic_pattern_12s",
        filename="synthetic_pattern_12s.wav",
        title="12s Scam + Urgent Coercion",
        badge="High-Risk Triage",
        description="12-second synthetic test WAV paired with Digital Arrest / urgent UPI coercion cues.",
        duration_seconds=12.0,
        transcript_hint="This is CBI officer, you are under digital arrest. Transfer money via UPI right now and do not tell anyone.",
        family_member_hint="Caller (Unknown)",
        pattern="synthetic",
    ),
}


def _synthesize_wav(path: Path, seconds: float, pattern: str, sample_rate: int = 8000) -> None:
    """Create a clean 16-bit mono PCM WAV test clip with modulated vocal-range harmonics."""
    total_frames = int(sample_rate * seconds)
    frames = bytearray()

    for i in range(total_frames):
        t = i / float(sample_rate)
        # Syllabic amplitude envelope (~3 Hz cadence) so waveform looks natural
        syllable_env = 0.45 + 0.55 * max(0.0, math.sin(2.0 * math.pi * 2.8 * t))
        if pattern == "synthetic":
            # Slightly robotic stepped pitch modulation
            f0 = 165.0 if int(t * 2) % 2 == 0 else 198.0
            val = (
                0.50 * math.sin(2.0 * math.pi * f0 * t)
                + 0.25 * math.sin(2.0 * math.pi * (2.0 * f0) * t)
                + 0.15 * math.sin(2.0 * math.pi * (3.0 * f0) * t)
            )
        elif pattern == "short":
            f0 = 150.0 + 18.0 * math.sin(2.0 * math.pi * 1.5 * t)
            val = 0.55 * math.sin(2.0 * math.pi * f0 * t)
        else:
            # Smooth prosody drift
            f0 = 138.0 + 22.0 * math.sin(2.0 * math.pi * 0.7 * t)
            val = (
                0.55 * math.sin(2.0 * math.pi * f0 * t)
                + 0.22 * math.sin(2.0 * math.pi * (2.0 * f0) * t)
            )

        sample = max(-0.95, min(0.95, val * syllable_env * 0.65))
        frames.extend(struct.pack("<h", int(sample * 32767)))

    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(bytes(frames))


def ensure_demo_samples() -> None:
    """Ensure all bundled demo WAV files exist on disk."""
    DEMO_DIR.mkdir(parents=True, exist_ok=True)
    for spec in DEMO_SPECS.values():
        file_path = DEMO_DIR / spec.filename
        if not file_path.is_file() or file_path.stat().st_size == 0:
            _synthesize_wav(file_path, spec.duration_seconds, spec.pattern)


def list_demo_samples() -> list[DemoSampleInfo]:
    """Return metadata for all available demo WAV clips."""
    ensure_demo_samples()
    items: list[DemoSampleInfo] = []
    for spec in DEMO_SPECS.values():
        file_path = DEMO_DIR / spec.filename
        items.append(
            DemoSampleInfo(
                id=spec.id,
                title=spec.title,
                badge=spec.badge,
                description=spec.description,
                duration_seconds=spec.duration_seconds,
                transcript_hint=spec.transcript_hint,
                family_member_hint=spec.family_member_hint,
                file_size_bytes=file_path.stat().st_size,
                audio_url=f"/api/demo-samples/{spec.id}/audio",
            )
        )
    return items


def load_demo_sample_bytes(sample_id: str) -> tuple[DemoSampleSpec, bytes]:
    """Return (spec, wav_bytes) for a valid demo sample ID."""
    spec = DEMO_SPECS.get(sample_id)
    if spec is None:
        raise KeyError(sample_id)
    ensure_demo_samples()
    file_path = DEMO_DIR / spec.filename
    return spec, file_path.read_bytes()
