"""Async client for DetectifAI Aletheia, Eidos speaker verification, and operation feedback APIs."""

import re
from typing import Any, Optional
import uuid

import httpx

from app.config import Settings


class DetectifApiError(Exception):
    """Raised when DetectifAI configuration or upstream API calls fail."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _require_api_key(settings: Settings, context: str) -> None:
    """Ensure DETECTIF_API_KEY is configured before calling DetectifAI."""
    if not settings.detectif_api_key or settings.detectif_api_key == "your_detectif_api_key_here":
        raise DetectifApiError(
            f"DETECTIF_API_KEY is not configured. Set it in backend/.env before calling {context}.",
            status_code=500,
        )


def sanitize_speaker_id(raw: str) -> str:
    """Convert a label or ID into a DetectifAI-safe speaker_id (1..64 chars of [A-Za-z0-9_.:-])."""
    cleaned = re.sub(r"[^A-Za-z0-9_.:-]+", "-", raw.strip().lower()).strip("-")
    if not cleaned:
        cleaned = f"speaker-{uuid.uuid4().hex[:8]}"
    return cleaned[:64]


def _normalize_detect_response(payload: dict[str, Any], fallback_op_id: str) -> dict[str, Any]:
    """Normalize DetectifAI /v1/deepfake/detect response across nested or flat shapes."""
    result_block = payload.get("result")
    source = result_block if isinstance(result_block, dict) else payload

    operation_id = (
        payload.get("operation_id")
        or payload.get("request_id")
        or payload.get("id")
        or fallback_op_id
    )
    request_id = payload.get("request_id")

    verdict = source.get("verdict")
    if not verdict:
        label = str(source.get("label", "")).lower()
        if label in ("synthetic", "fake"):
            verdict = "fake"
        elif label in ("genuine", "real"):
            verdict = "real"
        elif source.get("is_synthetic") is True:
            verdict = "fake"
        elif source.get("is_synthetic") is False:
            verdict = "real"
        else:
            verdict = "unknown"
    verdict = str(verdict).lower()

    raw_score = source.get("score")
    if raw_score is None:
        raw_score = source.get("confidence", 0.0)
    try:
        score = float(raw_score)
    except (TypeError, ValueError):
        score = 0.0
    if score > 1.0:
        score = min(score / 100.0, 1.0)
    score = max(0.0, min(1.0, round(score, 4)))

    scored_seconds_raw = source.get("scored_seconds")
    scored_seconds: Optional[float] = None
    if isinstance(scored_seconds_raw, (int, float)):
        scored_seconds = round(float(scored_seconds_raw), 2)

    is_synthetic = source.get("is_synthetic")
    if not isinstance(is_synthetic, bool):
        is_synthetic = True if verdict == "fake" else (False if verdict == "real" else None)

    segments = source.get("segments")
    if not isinstance(segments, list):
        segments = payload.get("segments") if isinstance(payload.get("segments"), list) else []

    return {
        "operation_id": str(operation_id),
        "request_id": str(request_id) if request_id else None,
        "verdict": verdict,
        "score": score,
        "scored_seconds": scored_seconds,
        "is_synthetic": is_synthetic,
        "segments": segments,
    }


def _extract_error_detail(response: httpx.Response) -> str:
    """Extract a readable error message from an upstream HTTP error response."""
    try:
        data = response.json()
        if isinstance(data, dict):
            for key in ("detail", "message", "error"):
                val = data.get(key)
                if isinstance(val, str) and val.strip():
                    return val.strip()
                if isinstance(val, dict) and isinstance(val.get("message"), str):
                    return val["message"].strip()
    except Exception:
        pass
    text = response.text.strip()
    return text[:300] if text else f"HTTP {response.status_code}"


async def detect_deepfake(
    audio_bytes: bytes,
    filename: str,
    content_type: Optional[str],
    settings: Settings,
) -> dict[str, Any]:
    """Send audio to DetectifAI POST /v1/deepfake/detect and return normalized result."""
    _require_api_key(settings, "/api/analyze")

    url = f"{settings.detectif_base_url}/v1/deepfake/detect"
    idempotency_key = str(uuid.uuid4())
    headers = {
        "Authorization": f"Bearer {settings.detectif_api_key}",
        "Idempotency-Key": idempotency_key,
    }
    files = {
        "file": (
            filename or "audio.wav",
            audio_bytes,
            content_type or "application/octet-stream",
        )
    }

    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            response = await client.post(url, headers=headers, files=files)
    except httpx.TimeoutException as exc:
        raise DetectifApiError(
            "DetectifAI request timed out while analyzing the audio.", status_code=504
        ) from exc
    except httpx.RequestError as exc:
        raise DetectifApiError(
            f"Could not reach DetectifAI API: {exc}", status_code=502
        ) from exc

    if response.status_code >= 400:
        detail = _extract_error_detail(response)
        status = response.status_code if response.status_code in (400, 401, 402, 403, 422, 429) else 502
        raise DetectifApiError(f"DetectifAI API error ({response.status_code}): {detail}", status_code=status)

    try:
        payload = response.json()
    except ValueError as exc:
        raise DetectifApiError("DetectifAI returned invalid JSON.", status_code=502) from exc

    if not isinstance(payload, dict):
        raise DetectifApiError("DetectifAI returned an unexpected response shape.", status_code=502)

    return _normalize_detect_response(payload, fallback_op_id=idempotency_key)


async def enroll_speaker(
    audio_bytes: bytes,
    filename: str,
    content_type: Optional[str],
    speaker_id: str,
    display_name: str,
    settings: Settings,
) -> dict[str, Any]:
    """Enroll a reference voice via DetectifAI POST /v1/speakers/enroll (Eidos)."""
    _require_api_key(settings, "/api/enroll")

    url = f"{settings.detectif_base_url}/v1/speakers/enroll"
    headers = {
        "Authorization": f"Bearer {settings.detectif_api_key}",
        "Idempotency-Key": str(uuid.uuid4()),
    }
    data = {
        "speaker_id": speaker_id,
        "display_name": display_name[:100],
    }
    files = {
        "file": (
            filename or "enroll.wav",
            audio_bytes,
            content_type or "application/octet-stream",
        )
    }

    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            response = await client.post(url, headers=headers, data=data, files=files)
    except httpx.TimeoutException as exc:
        raise DetectifApiError(
            "DetectifAI speaker enrollment request timed out.", status_code=504
        ) from exc
    except httpx.RequestError as exc:
        raise DetectifApiError(
            f"Could not reach DetectifAI API: {exc}", status_code=502
        ) from exc

    if response.status_code >= 400:
        detail = _extract_error_detail(response)
        status = response.status_code if response.status_code in (400, 401, 402, 403, 422, 429) else 502
        raise DetectifApiError(
            f"DetectifAI Eidos enroll error ({response.status_code}): {detail}",
            status_code=status,
        )

    try:
        payload = response.json()
    except ValueError as exc:
        raise DetectifApiError("DetectifAI returned invalid JSON on enroll.", status_code=502) from exc

    if not isinstance(payload, dict):
        raise DetectifApiError("DetectifAI returned an unexpected enroll response.", status_code=502)

    return {
        "speaker_id": str(payload.get("speaker_id") or speaker_id),
        "display_name": str(payload.get("display_name") or display_name),
        "samples": payload.get("samples") if isinstance(payload.get("samples"), int) else None,
        "quality": payload.get("quality") if isinstance(payload.get("quality"), dict) else {},
        "request_id": str(payload["request_id"]) if payload.get("request_id") else None,
    }


async def verify_speaker(
    audio_bytes: bytes,
    filename: str,
    content_type: Optional[str],
    speaker_id: str,
    settings: Settings,
) -> dict[str, Any]:
    """Verify audio against an enrolled speaker via DetectifAI POST /v1/speakers/verify (Eidos)."""
    _require_api_key(settings, "/api/analyze")

    url = f"{settings.detectif_base_url}/v1/speakers/verify"
    headers = {
        "Authorization": f"Bearer {settings.detectif_api_key}",
        "Idempotency-Key": str(uuid.uuid4()),
    }
    data = {"speaker_id": speaker_id}
    files = {
        "file": (
            filename or "verify.wav",
            audio_bytes,
            content_type or "application/octet-stream",
        )
    }

    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            response = await client.post(url, headers=headers, data=data, files=files)
    except httpx.TimeoutException as exc:
        raise DetectifApiError(
            "DetectifAI speaker verification request timed out.", status_code=504
        ) from exc
    except httpx.RequestError as exc:
        raise DetectifApiError(
            f"Could not reach DetectifAI API: {exc}", status_code=502
        ) from exc

    if response.status_code >= 400:
        detail = _extract_error_detail(response)
        status = response.status_code if response.status_code in (400, 401, 402, 403, 404, 422, 429) else 502
        raise DetectifApiError(
            f"DetectifAI Eidos verify error ({response.status_code}): {detail}",
            status_code=status,
        )

    try:
        payload = response.json()
    except ValueError as exc:
        raise DetectifApiError("DetectifAI returned invalid JSON on verify.", status_code=502) from exc

    if not isinstance(payload, dict):
        raise DetectifApiError("DetectifAI returned an unexpected verify response.", status_code=502)

    result_block = payload.get("result")
    source = result_block if isinstance(result_block, dict) else payload

    decision = source.get("decision")
    if not decision and isinstance(source.get("match"), bool):
        decision = "match" if source["match"] else "no_match"
    decision = str(decision or "unknown").lower()

    match_flag = source.get("match")
    if not isinstance(match_flag, bool):
        if decision == "match":
            match_flag = True
        elif decision == "no_match":
            match_flag = False
        else:
            match_flag = None

    raw_sim = source.get("similarity")
    if raw_sim is None:
        raw_sim = source.get("score")
    similarity: Optional[float] = None
    if raw_sim is not None:
        try:
            similarity = round(float(raw_sim), 4)
        except (TypeError, ValueError):
            similarity = None

    return {
        "speaker_id": str(payload.get("speaker_id") or speaker_id),
        "decision": decision,
        "match": match_flag,
        "similarity": similarity,
        "operation_id": str(payload["operation_id"]) if payload.get("operation_id") else None,
        "request_id": str(payload["request_id"]) if payload.get("request_id") else None,
    }


async def submit_feedback(
    operation_id: str,
    verdict: str,
    correct: bool,
    note: Optional[str],
    settings: Settings,
) -> dict[str, Any]:
    """Send ground-truth feedback to DetectifAI POST /v1/operations/{operation_id}/feedback."""
    _require_api_key(settings, "/api/feedback")

    safe_op_id = operation_id.strip()
    if not safe_op_id or "/" in safe_op_id or ".." in safe_op_id:
        raise DetectifApiError("Invalid operation_id format.", status_code=400)

    url = f"{settings.detectif_base_url}/v1/operations/{safe_op_id}/feedback"
    headers = {
        "Authorization": f"Bearer {settings.detectif_api_key}",
        "Content-Type": "application/json",
    }
    body: dict[str, Any] = {
        "correct": correct,
        "verdict": verdict,
    }
    if note and note.strip():
        body["note"] = note.strip()

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(url, headers=headers, json=body)
    except httpx.TimeoutException as exc:
        raise DetectifApiError("DetectifAI feedback request timed out.", status_code=504) from exc
    except httpx.RequestError as exc:
        raise DetectifApiError(f"Could not reach DetectifAI API: {exc}", status_code=502) from exc

    if response.status_code >= 400:
        detail = _extract_error_detail(response)
        status = response.status_code if response.status_code in (400, 401, 403, 404, 422, 429) else 502
        raise DetectifApiError(f"DetectifAI feedback error ({response.status_code}): {detail}", status_code=status)

    try:
        data = response.json()
        return data if isinstance(data, dict) else {"raw": data}
    except ValueError:
        return {"raw": response.text}
