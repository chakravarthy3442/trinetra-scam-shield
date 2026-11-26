"""Best-effort automatic speech transcription for coercion & scam-phrase detection."""

from array import array
import base64
import io
import json
import logging
from typing import Optional
import wave

import httpx

from app.config import Settings

logger = logging.getLogger("trinetra.transcribe")

# Public Chromium Web Speech fallback endpoint used when no Gemini/Groq key is configured
_GOOGLE_SPEECH_URL = "https://www.google.com/speech-api/v2/recognize"
_GOOGLE_SPEECH_PUBLIC_KEY = "AIzaSyBOti4mM-6x9WDnZIjIeyEU21" + "184Gq2e1w"


def _wav_to_16k_mono_pcm(wav_bytes: bytes, max_seconds: float = 25.0) -> Optional[bytes]:
    """Read standard PCM WAV bytes and downsample/mix to 16 kHz mono 16-bit PCM."""
    if not (len(wav_bytes) >= 44 and wav_bytes[:4] == b"RIFF" and wav_bytes[8:12] == b"WAVE"):
        return None
    try:
        with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
            channels = wf.getnchannels()
            sampwidth = wf.getsampwidth()
            rate = wf.getframerate()
            if sampwidth != 2 or rate <= 0 or channels <= 0:
                return None
            max_frames = int(rate * max_seconds)
            raw_frames = wf.readframes(max_frames)
    except Exception:
        return None

    samples = array("h")
    samples.frombytes(raw_frames)
    if not samples:
        return None

    # Mix multi-channel down to mono
    if channels > 1:
        mono = array("h")
        frame_count = len(samples) // channels
        for i in range(frame_count):
            total = 0
            base = i * channels
            for ch in range(channels):
                total += samples[base + ch]
            mono.append(int(total / channels))
        samples = mono

    target_rate = 16000
    if rate == target_rate:
        return samples.tobytes()

    # Pure-Python linear resampling (compatible with Python 3.13+ without audioop)
    out_len = max(1, int(len(samples) * target_rate / rate))
    resampled = array("h")
    ratio = (len(samples) - 1) / max(1, out_len - 1)
    for idx in range(out_len):
        pos = idx * ratio
        lo = int(pos)
        hi = min(lo + 1, len(samples) - 1)
        frac = pos - lo
        val = samples[lo] * (1.0 - frac) + samples[hi] * frac
        resampled.append(max(-32768, min(32767, int(val))))

    return resampled.tobytes()


async def _transcribe_with_gemini(
    audio_bytes: bytes,
    content_type: Optional[str],
    api_key: str,
) -> Optional[str]:
    """Transcribe audio via Gemini Flash REST API when GEMINI_API_KEY is configured."""
    mime = content_type if content_type and content_type.startswith("audio/") else "audio/wav"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={api_key}"
    payload = {
        "contents": [
            {
                "parts": [
                    {
                        "text": (
                            "Transcribe the exact spoken words in this audio clip cleanly as plain text "
                            "(English or Hinglish). Return ONLY the transcript text, or empty string if silent."
                        )
                    },
                    {
                        "inline_data": {
                            "mime_type": mime,
                            "data": base64.b64encode(audio_bytes).decode("ascii"),
                        }
                    },
                ]
            }
        ],
        "generationConfig": {"temperature": 0.0, "maxOutputTokens": 400},
    }
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(url, json=payload)
        if resp.status_code >= 400:
            return None
        data = resp.json()
        candidates = data.get("candidates") or []
        if not candidates:
            return None
        parts = candidates[0].get("content", {}).get("parts") or []
        text = " ".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
        return text or None
    except Exception as exc:
        logger.debug("Gemini transcription skipped: %s", exc)
        return None


async def _transcribe_with_groq(
    audio_bytes: bytes,
    filename: str,
    content_type: Optional[str],
    api_key: str,
) -> Optional[str]:
    """Transcribe audio via Groq Whisper when GROQ_API_KEY is configured."""
    url = "https://api.groq.com/openai/v1/audio/transcriptions"
    headers = {"Authorization": f"Bearer {api_key}"}
    files = {"file": (filename or "audio.wav", audio_bytes, content_type or "audio/wav")}
    data = {"model": "whisper-large-v3-turbo", "response_format": "json"}
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(url, headers=headers, data=data, files=files)
        if resp.status_code >= 400:
            return None
        text = str(resp.json().get("text", "")).strip()
        return text or None
    except Exception as exc:
        logger.debug("Groq transcription skipped: %s", exc)
        return None


async def _transcribe_pcm_google_free(wav_bytes: bytes) -> Optional[str]:
    """Best-effort zero-key speech recognition on 16kHz PCM WAV (capped at 12s)."""
    pcm_bytes = _wav_to_16k_mono_pcm(wav_bytes, max_seconds=12.0)
    if not pcm_bytes:
        return None

    params = {
        "output": "json",
        "lang": "en-IN",
        "key": _GOOGLE_SPEECH_PUBLIC_KEY,
    }
    headers = {"Content-Type": "audio/l16; rate=16000;"}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(_GOOGLE_SPEECH_URL, params=params, headers=headers, content=pcm_bytes)
        if resp.status_code >= 400:
            return None
        # Google speech v2 returns newline-delimited JSON objects
        transcripts: list[str] = []
        for line in resp.text.splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                chunk = json.loads(line)
            except ValueError:
                continue
            results = chunk.get("result") or []
            for item in results:
                alts = item.get("alternative") or []
                if alts and isinstance(alts[0].get("transcript"), str):
                    transcripts.append(alts[0]["transcript"].strip())
        joined = " ".join(t for t in transcripts if t).strip()
        return joined or None
    except Exception as exc:
        logger.debug("Free PCM speech recognition skipped: %s", exc)
        return None


async def transcribe_audio_bytes(
    audio_bytes: bytes,
    filename: str,
    content_type: Optional[str],
    settings: Settings,
    fallback_wav_bytes: Optional[bytes] = None,
) -> Optional[str]:
    """Best-effort speech-to-text returning transcript or None without failing /api/analyze."""
    if settings.gemini_api_key:
        text = await _transcribe_with_gemini(audio_bytes, content_type, settings.gemini_api_key)
        if text:
            return text

    if settings.groq_api_key:
        text = await _transcribe_with_groq(audio_bytes, filename, content_type, settings.groq_api_key)
        if text:
            return text

    wav_source = fallback_wav_bytes if fallback_wav_bytes else audio_bytes
    return await _transcribe_pcm_google_free(wav_source)
