"""Audio hashing, validation, and pure-Python duration extraction."""

import hashlib
import io
import struct
from typing import Optional
import wave

from mutagen import File as MutagenFile


class AudioValidationError(Exception):
    """Raised when an uploaded audio file fails validation."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def compute_sha256(data: bytes) -> str:
    """Compute lowercase hexadecimal SHA-256 digest of audio bytes."""
    return hashlib.sha256(data).hexdigest()


def _read_ebml_vint(buf: bytes, offset: int, keep_marker: bool = False) -> tuple[int, int]:
    """Read an EBML variable-size integer starting at offset."""
    if offset >= len(buf):
        raise ValueError("Unexpected EOF reading EBML VINT")
    first = buf[offset]
    if first == 0:
        raise ValueError("Invalid EBML VINT leading zero")
    length = 1
    mask = 0x80
    while (first & mask) == 0:
        mask >>= 1
        length += 1
        if length > 8:
            raise ValueError("Invalid EBML VINT length")
    if offset + length > len(buf):
        raise ValueError("Truncated EBML VINT")
    value = first if keep_marker else (first & (mask - 1))
    for i in range(1, length):
        value = (value << 8) | buf[offset + i]
    return value, offset + length


def _extract_webm_duration(data: bytes) -> Optional[float]:
    """Extract duration in seconds from a WebM/Matroska EBML stream, if present."""
    if not data.startswith(b"\x1a\x45\xdf\xa3"):
        return None

    limit = min(len(data), 1_048_576)
    pos = 0
    timecode_scale_ns = 1_000_000  # Matroska default: 1 ms per tick
    duration_ticks: Optional[float] = None
    last_cluster_timecode: Optional[int] = None

    # Container elements whose children we want to descend into
    containers = {0x1A45DFA3, 0x18538067, 0x1549A966, 0x1F43B675}  # EBML, Segment, Info, Cluster

    while pos < limit:
        try:
            elem_id, next_pos = _read_ebml_vint(data, pos, keep_marker=True)
            elem_size, data_pos = _read_ebml_vint(data, next_pos, keep_marker=False)
        except ValueError:
            break

        if elem_id in containers:
            pos = data_pos
            continue

        if elem_id == 0x2AD7B1 and 1 <= elem_size <= 8 and data_pos + elem_size <= len(data):
            timecode_scale_ns = int.from_bytes(data[data_pos : data_pos + elem_size], "big")
        elif elem_id == 0x4489 and elem_size in (4, 8) and data_pos + elem_size <= len(data):
            raw = data[data_pos : data_pos + elem_size]
            duration_ticks = (
                struct.unpack(">f", raw)[0]
                if elem_size == 4
                else struct.unpack(">d", raw)[0]
            )
            break
        elif elem_id == 0xE7 and 1 <= elem_size <= 8 and data_pos + elem_size <= len(data):
            last_cluster_timecode = int.from_bytes(data[data_pos : data_pos + elem_size], "big")

        # Guard against unknown-size EBML elements
        if elem_size <= 0 or data_pos + elem_size > len(data):
            break
        pos = data_pos + elem_size

    if duration_ticks is not None and duration_ticks > 0:
        return (duration_ticks * timecode_scale_ns) / 1_000_000_000.0
    if last_cluster_timecode is not None and last_cluster_timecode > 0:
        return (last_cluster_timecode * timecode_scale_ns) / 1_000_000_000.0
    return None


def _extract_wav_duration(data: bytes) -> Optional[float]:
    """Extract duration in seconds from standard PCM WAV bytes."""
    if not (len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE"):
        return None
    try:
        with wave.open(io.BytesIO(data), "rb") as wf:
            frames = wf.getnframes()
            rate = wf.getframerate()
            if rate > 0:
                return frames / float(rate)
    except wave.Error:
        return None
    return None


def get_audio_duration_seconds(data: bytes, filename: Optional[str] = None) -> float:
    """Determine audio duration in seconds without requiring external ffmpeg."""
    # 1. Standard WAV via stdlib wave
    wav_duration = _extract_wav_duration(data)
    if wav_duration is not None:
        return wav_duration

    # 2. Mutagen (handles MP3, M4A/MP4, FLAC, OGG, Opus, AIFF, ASF, WAV variants)
    try:
        audio = MutagenFile(io.BytesIO(data))
        if audio is not None and getattr(audio, "info", None) is not None:
            length = getattr(audio.info, "length", None)
            if isinstance(length, (int, float)) and length > 0:
                return float(length)
    except Exception:
        pass

    # 3. Pure-Python WebM / Matroska EBML header parser
    webm_duration = _extract_webm_duration(data)
    if webm_duration is not None:
        return webm_duration

    ext_hint = f" ({filename})" if filename else ""
    raise AudioValidationError(
        f"Could not read audio duration{ext_hint}. Please upload a valid WAV, MP3, M4A, FLAC, OGG, or WebM audio file with duration metadata."
    )


def validate_audio_bytes(
    data: bytes,
    filename: Optional[str],
    min_seconds: float = 4.0,
    max_seconds: float = 300.0,
    max_bytes: int = 100 * 1024 * 1024,
) -> tuple[str, float]:
    """Validate audio is non-empty, within size/duration limits, and return (sha256, duration)."""
    if not data:
        raise AudioValidationError("Uploaded audio file is empty.")

    if len(data) > max_bytes:
        raise AudioValidationError(
            f"Audio file exceeds the maximum allowed size of {max_bytes // (1024 * 1024)} MB."
        )

    sha256_hash = compute_sha256(data)
    duration = get_audio_duration_seconds(data, filename=filename)

    if duration <= min_seconds:
        raise AudioValidationError(
            f"Audio duration is {duration:.2f}s. Audio must be longer than {int(min_seconds)} seconds for reliable analysis."
        )

    if duration > max_seconds:
        raise AudioValidationError(
            f"Audio duration is {duration:.2f}s. Maximum allowed audio duration is {int(max_seconds)} seconds."
        )

    return sha256_hash, round(duration, 2)
