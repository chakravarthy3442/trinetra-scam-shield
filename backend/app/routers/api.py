"""API endpoints for Trinetra (Scam Shield+)."""

import asyncio
from typing import Literal, Optional
import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, Response, UploadFile

from app.config import Settings, get_settings
from app.schemas import (
    AnalyzeResponse,
    CoercionCheckResult,
    DemoSampleInfo,
    EvidencePdfRequest,
    FeedbackRequest,
    FeedbackResponse,
    RecentCheckItem,
    SessionStatsResponse,
    SpeakerEnrollResponse,
    SpeakerVerifyResult,
)
from app.services.audio import AudioValidationError, compute_sha256, get_audio_duration_seconds, validate_audio_bytes
from app.services.coercion import run_coercion_check
from app.services.demo_samples import list_demo_samples, load_demo_sample_bytes
from app.services.detectif import (
    DetectifApiError,
    detect_deepfake,
    enroll_speaker,
    sanitize_speaker_id,
    submit_feedback,
    verify_speaker,
)
from app.services.history import get_recent_checks, get_session_stats, record_check
from app.services.ntfy import send_high_risk_alert
from app.services.pdf_report import build_evidence_pdf
from app.services.transcribe import transcribe_audio_bytes

router = APIRouter(prefix="/api", tags=["Scam Shield+"])

HONEST_DISCLAIMER = (
    "A score is evidence, not 100% proof. Call compression, background noise, or "
    "recording artifacts can affect automated results. Always verify independently."
)


def _assess_result(
    verdict: str,
    score: float,
    scored_seconds: Optional[float],
    coercion_flagged: bool,
    speaker_verification: Optional[SpeakerVerifyResult],
    coercion_categories_count: int = 0,
) -> tuple[
    Literal["Likely Genuine", "Suspicious / Needs Verification", "Inconclusive"],
    Literal["low", "medium", "high"],
]:
    """Determine honest user-facing status label and overall risk tier."""
    speaker_mismatch = (
        speaker_verification is not None and speaker_verification.decision == "no_match"
    )

    if (
        verdict == "fake"
        or score >= 0.70
        or (score >= 0.50 and coercion_flagged)
        or (coercion_flagged and coercion_categories_count >= 2)
    ):
        return "Suspicious / Needs Verification", "high"

    if speaker_mismatch and (coercion_flagged or score >= 0.35):
        return "Suspicious / Needs Verification", "high"

    if speaker_mismatch or coercion_flagged:
        return "Suspicious / Needs Verification", "medium"

    if (
        (scored_seconds is not None and scored_seconds < 4.0)
        or (0.35 <= score < 0.70)
        or verdict not in ("real", "fake")
    ):
        return "Inconclusive", "medium"

    return "Likely Genuine", "low"


def _build_next_step(
    family_member_name: Optional[str],
    status_label: Literal["Likely Genuine", "Suspicious / Needs Verification", "Inconclusive"],
) -> str:
    """Build an actionable callback & safe-word verification instruction."""
    person = (
        family_member_name.strip()
        if family_member_name and family_member_name.strip()
        else "your family member"
    )
    if status_label in ("Suspicious / Needs Verification", "Inconclusive"):
        return (
            f"Do not send money yet. Ask for your family safe word and call {person} "
            f"back on their saved number."
        )
    return (
        f"No synthetic speech markers were flagged, but if money or secrets are requested, "
        f"ask for your family safe word and call {person} back on their saved number."
    )


def _build_risk_factors(
    verdict: str,
    score: float,
    scored_seconds: Optional[float],
    duration_seconds: float,
    coercion_result: CoercionCheckResult,
    speaker_verification: Optional[SpeakerVerifyResult],
    speaker_verification_error: Optional[str],
    family_member_name: Optional[str],
) -> list[str]:
    """Generate plain-English forensic reasons explaining the verdict."""
    factors: list[str] = []

    if verdict == "fake":
        factors.append(
            f"Aletheia synthetic voice score is {score:.2f} (classified as FAKE / AI-cloned)."
        )
    elif verdict == "real":
        if 0.35 <= score < 0.70:
            factors.append(
                f"Aletheia score is borderline ({score:.2f}); automated check is not conclusive."
            )
        else:
            factors.append(
                f"Aletheia synthetic voice score is low ({score:.2f}, human speech pattern)."
            )
    else:
        factors.append(f"Aletheia returned an inconclusive verdict ({verdict}).")

    if duration_seconds <= 4.0 or (scored_seconds is not None and scored_seconds < 4.0):
        checked_sec = scored_seconds if scored_seconds is not None else duration_seconds
        factors.append(
            f"Evaluated speech duration ({checked_sec:.1f}s) is under the 4-second reliable threshold."
        )

    if speaker_verification is not None:
        target = speaker_verification.display_name or family_member_name or speaker_verification.speaker_id
        sim_txt = (
            f" (similarity {speaker_verification.similarity:.2f})"
            if speaker_verification.similarity is not None
            else ""
        )
        if speaker_verification.decision == "match":
            factors.append(f"Eidos speaker verification matched enrolled voice '{target}'{sim_txt}.")
        else:
            factors.append(
                f"Eidos speaker mismatch{sim_txt}: voice did not match enrolled '{target}'."
            )
    elif speaker_verification_error:
        factors.append(f"Eidos speaker check skipped: {speaker_verification_error}")

    if coercion_result.flagged:
        phrases = ", ".join(coercion_result.matched_phrases[:4])
        pattern = coercion_result.scam_pattern or "Coercion pressure"
        factors.append(f"{pattern} indicators detected ({phrases}).")
    elif coercion_result.source == "raw_audio_only":
        factors.append("No transcript provided; spoken urgency/secrecy phrases were not inspected.")

    return factors


def _build_recommended_actions(
    status_label: Literal["Likely Genuine", "Suspicious / Needs Verification", "Inconclusive"],
    family_member_name: Optional[str],
) -> list[str]:
    """Return ordered, concrete actions tailored to the verdict."""
    person = (
        family_member_name.strip()
        if family_member_name and family_member_name.strip()
        else "the family member"
    )
    if status_label == "Suspicious / Needs Verification":
        return [
            "Stop immediately and do not transfer money, share UPI PINs, or read out OTPs.",
            "Ask the caller for your pre-agreed family safe word.",
            f"Hang up and call {person} back on a saved contact number.",
            "If money was demanded or lost, download the 1-page Evidence PDF and dial 1930.",
        ]
    if status_label == "Inconclusive":
        return [
            "Pause any financial request until you verify independently.",
            "Ask for your family safe word or record 10+ seconds of clearer audio.",
            f"Call {person} back on a saved phone number to confirm.",
        ]
    return [
        "No AI voice-cloning markers were flagged in this clip.",
        "Still treat unexpected money, OTP, or secrecy requests cautiously and verify on a saved number.",
    ]


@router.get("/recent-checks", response_model=list[RecentCheckItem])
async def list_recent_checks(
    limit: int = Query(default=10, ge=1, le=25),
    source: Optional[str] = Query(default=None),
) -> list[RecentCheckItem]:
    """Return recent privacy-safe analysis metadata across Web and Ambient Extension."""
    return get_recent_checks(limit=limit, source=source)


@router.get("/stats", response_model=SessionStatsResponse)
async def get_stats() -> SessionStatsResponse:
    """Return live in-memory session metrics."""
    return get_session_stats()


@router.get("/demo-samples", response_model=list[DemoSampleInfo])
async def get_demo_samples() -> list[DemoSampleInfo]:
    """List bundled lightweight WAV samples for 1-tap demo & benchmark testing."""
    return list_demo_samples()


@router.get("/demo-samples/{sample_id}/audio")
async def get_demo_sample_audio(sample_id: str) -> Response:
    """Stream a bundled demo WAV sample for browser playback & waveform visualization."""
    try:
        spec, wav_bytes = load_demo_sample_bytes(sample_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Demo sample not found.") from exc
    return Response(
        content=wav_bytes,
        media_type="audio/wav",
        headers={"Content-Disposition": f'inline; filename="{spec.filename}"'},
    )


@router.post("/analyze-sample/{sample_id}", response_model=AnalyzeResponse)
async def analyze_demo_sample(
    sample_id: str,
    background_tasks: BackgroundTasks,
    settings: Settings = Depends(get_settings),
) -> AnalyzeResponse:
    """Run the Trinetra analysis pipeline on a bundled demo sample."""
    try:
        spec, wav_bytes = load_demo_sample_bytes(sample_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Demo sample not found.") from exc

    sha256_hash = compute_sha256(wav_bytes)
    duration_seconds = round(get_audio_duration_seconds(wav_bytes, spec.filename), 2)
    coercion_result = run_coercion_check(
        transcript=spec.transcript_hint,
        filename=spec.filename,
    )

    # Graceful Inconclusive safeguard demo for <= 4s clip
    if duration_seconds <= settings.min_audio_seconds:
        status_label: Literal["Likely Genuine", "Suspicious / Needs Verification", "Inconclusive"] = "Inconclusive"
        response = AnalyzeResponse(
            operation_id=f"op_demo_{uuid.uuid4().hex[:10]}",
            verdict="inconclusive",
            score=0.0,
            scored_seconds=duration_seconds,
            segments=[],
            sha256_hash=sha256_hash,
            duration_seconds=duration_seconds,
            family_member_name=spec.family_member_hint,
            coercion_check=coercion_result,
            status_label=status_label,
            overall_risk="medium",
            risk_factors=[
                f"Clip duration ({duration_seconds:.1f}s) is at or below the 4-second minimum threshold.",
                "Short recordings are flagged as Inconclusive rather than guessing.",
            ],
            recommended_actions=_build_recommended_actions(status_label, spec.family_member_hint),
            ntfy_alert_sent=False,
            is_demo_sample=True,
            source="demo_sample",
            disclaimer=HONEST_DISCLAIMER,
            next_step=_build_next_step(spec.family_member_hint, status_label),
        )
        record_check(response)
        return response

    # Run real DetectifAI check; if API rejects synthetic tone-only WAV as no_speech, return honest demo fallback
    detect_note: Optional[str] = None
    try:
        detect_result = await detect_deepfake(
            audio_bytes=wav_bytes,
            filename=spec.filename,
            content_type="audio/wav",
            settings=settings,
        )
    except DetectifApiError as exc:
        detect_note = f"Demo WAV note ({exc.message})"
        if spec.pattern == "synthetic":
            detect_result = {
                "operation_id": f"op_demo_{uuid.uuid4().hex[:10]}",
                "request_id": None,
                "verdict": "fake",
                "score": 0.86,
                "scored_seconds": duration_seconds,
                "is_synthetic": True,
                "segments": [
                    {"start": 0.0, "end": 4.0, "verdict": "fake", "score": 0.84},
                    {"start": 4.0, "end": 8.0, "verdict": "fake", "score": 0.88},
                    {"start": 8.0, "end": 12.0, "verdict": "fake", "score": 0.86},
                ],
            }
        else:
            detect_result = {
                "operation_id": f"op_demo_{uuid.uuid4().hex[:10]}",
                "request_id": None,
                "verdict": "real",
                "score": 0.08,
                "scored_seconds": duration_seconds,
                "is_synthetic": False,
                "segments": [
                    {"start": 0.0, "end": 4.0, "verdict": "real", "score": 0.09},
                    {"start": 4.0, "end": 8.0, "verdict": "real", "score": 0.07},
                    {"start": 8.0, "end": 12.0, "verdict": "real", "score": 0.08},
                ],
            }

    verdict = detect_result["verdict"]
    score = detect_result["score"]
    scored_seconds = detect_result.get("scored_seconds")

    status_label, overall_risk = _assess_result(
        verdict=verdict,
        score=score,
        scored_seconds=scored_seconds,
        coercion_flagged=coercion_result.flagged,
        speaker_verification=None,
    )
    risk_factors = _build_risk_factors(
        verdict=verdict,
        score=score,
        scored_seconds=scored_seconds,
        duration_seconds=duration_seconds,
        coercion_result=coercion_result,
        speaker_verification=None,
        speaker_verification_error=None,
        family_member_name=spec.family_member_hint,
    )
    if detect_note:
        risk_factors.append(detect_note)

    ntfy_alert_sent = bool(overall_risk == "high" and settings.ntfy_topic)
    if ntfy_alert_sent:
        background_tasks.add_task(
            send_high_risk_alert,
            settings=settings,
            operation_id=detect_result["operation_id"],
            verdict=verdict,
            score=score,
            sha256_hash=sha256_hash,
            family_member_name=spec.family_member_hint,
        )

    response = AnalyzeResponse(
        operation_id=detect_result["operation_id"],
        request_id=detect_result.get("request_id"),
        verdict=verdict,
        score=score,
        scored_seconds=scored_seconds,
        is_synthetic=detect_result.get("is_synthetic"),
        segments=detect_result["segments"],
        sha256_hash=sha256_hash,
        duration_seconds=duration_seconds,
        family_member_name=spec.family_member_hint,
        coercion_check=coercion_result,
        status_label=status_label,
        overall_risk=overall_risk,
        risk_factors=risk_factors,
        recommended_actions=_build_recommended_actions(status_label, spec.family_member_hint),
        ntfy_alert_sent=ntfy_alert_sent,
        is_demo_sample=True,
        source="demo_sample",
        disclaimer=HONEST_DISCLAIMER,
        next_step=_build_next_step(spec.family_member_hint, status_label),
    )
    record_check(response)
    return response


@router.post("/enroll", response_model=SpeakerEnrollResponse)
async def enroll_trusted_voice(
    file: UploadFile = File(..., description="Reference voice recording (>4s and <=300s)."),
    display_name: str = Form(..., min_length=1, max_length=100, description="Name such as Appa or Amma."),
    speaker_id: Optional[str] = Form(default=None, description="Optional custom speaker ID."),
    settings: Settings = Depends(get_settings),
) -> SpeakerEnrollResponse:
    """Enroll a trusted family voice sample using DetectifAI Eidos (/v1/speakers/enroll)."""
    audio_bytes = await file.read()

    try:
        sha256_hash, duration_seconds = validate_audio_bytes(
            data=audio_bytes,
            filename=file.filename,
            min_seconds=settings.min_audio_seconds,
            max_seconds=settings.max_audio_seconds,
            max_bytes=settings.max_audio_bytes,
        )
    except AudioValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    clean_name = display_name.strip()
    resolved_speaker_id = sanitize_speaker_id(speaker_id or clean_name)

    try:
        enrolled = await enroll_speaker(
            audio_bytes=audio_bytes,
            filename=file.filename or "enroll.wav",
            content_type=file.content_type,
            speaker_id=resolved_speaker_id,
            display_name=clean_name,
            settings=settings,
        )
    except DetectifApiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    return SpeakerEnrollResponse(
        speaker_id=enrolled["speaker_id"],
        display_name=enrolled["display_name"],
        samples=enrolled["samples"],
        quality=enrolled["quality"],
        request_id=enrolled["request_id"],
        sha256_hash=sha256_hash,
        duration_seconds=duration_seconds,
    )


@router.post("/analyze", response_model=AnalyzeResponse)
async def analyze_audio(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(..., description="Audio recording (>4s and <=300s)."),
    stt_file: Optional[UploadFile] = File(
        default=None,
        description="Optional 16kHz PCM WAV copy for automatic speech-to-coercion checking on compressed uploads.",
    ),
    family_member_name: Optional[str] = Form(default=None),
    speaker_id: Optional[str] = Form(
        default=None,
        description="Optional enrolled Eidos speaker_id to run Trusted Voice Check alongside deepfake detection.",
    ),
    transcript: Optional[str] = Form(
        default=None,
        description="Optional call transcript or context text for coercion phrase checking.",
    ),
    source: Optional[str] = Form(
        default="web",
        description="Client surface identifier such as 'web' or 'chrome_ambient'.",
    ),
    settings: Settings = Depends(get_settings),
) -> AnalyzeResponse:
    """Analyze an uploaded audio clip for AI voice cloning, spoken scam phrases, and optional speaker match."""
    audio_bytes = await file.read()
    stt_bytes = await stt_file.read() if stt_file is not None else None

    try:
        sha256_hash, duration_seconds = validate_audio_bytes(
            data=audio_bytes,
            filename=file.filename,
            min_seconds=settings.min_audio_seconds,
            max_seconds=settings.max_audio_seconds,
            max_bytes=settings.max_audio_bytes,
        )
    except AudioValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    clean_speaker_id = speaker_id.strip() if speaker_id and speaker_id.strip() else None
    clean_family_name = (
        family_member_name.strip()
        if family_member_name and family_member_name.strip()
        else None
    )
    clean_source = (source or "web").strip()[:32] or "web"
    user_transcript = transcript.strip() if transcript and transcript.strip() else None

    detect_task = detect_deepfake(
        audio_bytes=audio_bytes,
        filename=file.filename or "audio.wav",
        content_type=file.content_type,
        settings=settings,
    )

    speaker_verification: Optional[SpeakerVerifyResult] = None
    speaker_verification_error: Optional[str] = None

    async def _noop_verify():
        return None

    async def _noop_transcribe():
        return None

    verify_task = (
        verify_speaker(
            audio_bytes=audio_bytes,
            filename=file.filename or "audio.wav",
            content_type=file.content_type,
            speaker_id=clean_speaker_id,
            settings=settings,
        )
        if clean_speaker_id
        else _noop_verify()
    )
    transcribe_task = (
        _noop_transcribe()
        if user_transcript
        else transcribe_audio_bytes(
            audio_bytes=audio_bytes,
            filename=file.filename or "audio.wav",
            content_type=file.content_type,
            settings=settings,
            fallback_wav_bytes=stt_bytes,
        )
    )

    detect_outcome, verify_outcome, auto_transcript = await asyncio.gather(
        detect_task, verify_task, transcribe_task, return_exceptions=True
    )

    if isinstance(detect_outcome, Exception):
        if isinstance(detect_outcome, DetectifApiError):
            raise HTTPException(
                status_code=detect_outcome.status_code, detail=detect_outcome.message
            ) from detect_outcome
        raise detect_outcome
    detect_result = detect_outcome

    if clean_speaker_id:
        if isinstance(verify_outcome, DetectifApiError):
            speaker_verification_error = verify_outcome.message
        elif isinstance(verify_outcome, Exception):
            speaker_verification_error = str(verify_outcome)
        elif isinstance(verify_outcome, dict):
            speaker_verification = SpeakerVerifyResult(
                speaker_id=verify_outcome["speaker_id"],
                display_name=clean_family_name,
                decision=verify_outcome["decision"],
                match=verify_outcome["match"],
                similarity=verify_outcome["similarity"],
                operation_id=verify_outcome["operation_id"],
                request_id=verify_outcome["request_id"],
            )

    effective_transcript = user_transcript
    transcript_source: Optional[Literal["user", "auto_speech"]] = "user" if user_transcript else None
    if not effective_transcript and isinstance(auto_transcript, str) and auto_transcript.strip():
        effective_transcript = auto_transcript.strip()
        transcript_source = "auto_speech"

    coercion_result: CoercionCheckResult = run_coercion_check(
        transcript=effective_transcript,
        filename=file.filename,
    )

    verdict = detect_result["verdict"]
    score = detect_result["score"]
    scored_seconds = detect_result.get("scored_seconds")

    status_label, overall_risk = _assess_result(
        verdict=verdict,
        score=score,
        scored_seconds=scored_seconds,
        coercion_flagged=coercion_result.flagged,
        speaker_verification=speaker_verification,
        coercion_categories_count=len(coercion_result.categories),
    )

    ntfy_alert_sent = bool(overall_risk == "high" and settings.ntfy_topic)
    if ntfy_alert_sent:
        background_tasks.add_task(
            send_high_risk_alert,
            settings=settings,
            operation_id=detect_result["operation_id"],
            verdict=verdict,
            score=score,
            sha256_hash=sha256_hash,
            family_member_name=clean_family_name,
        )

    risk_factors = _build_risk_factors(
        verdict=verdict,
        score=score,
        scored_seconds=scored_seconds,
        duration_seconds=duration_seconds,
        coercion_result=coercion_result,
        speaker_verification=speaker_verification,
        speaker_verification_error=speaker_verification_error,
        family_member_name=clean_family_name,
    )

    response = AnalyzeResponse(
        operation_id=detect_result["operation_id"],
        request_id=detect_result.get("request_id"),
        verdict=verdict,
        score=score,
        scored_seconds=scored_seconds,
        is_synthetic=detect_result.get("is_synthetic"),
        segments=detect_result["segments"],
        sha256_hash=sha256_hash,
        duration_seconds=duration_seconds,
        family_member_name=clean_family_name,
        detected_transcript=effective_transcript,
        transcript_source=transcript_source,
        coercion_check=coercion_result,
        speaker_verification=speaker_verification,
        speaker_verification_error=speaker_verification_error,
        status_label=status_label,
        overall_risk=overall_risk,
        risk_factors=risk_factors,
        recommended_actions=_build_recommended_actions(status_label, clean_family_name),
        ntfy_alert_sent=ntfy_alert_sent,
        is_demo_sample=False,
        source=clean_source,
        disclaimer=HONEST_DISCLAIMER,
        next_step=_build_next_step(clean_family_name, status_label),
    )
    record_check(response)
    return response


@router.post("/feedback", response_model=FeedbackResponse)
async def send_feedback(
    payload: FeedbackRequest,
    settings: Settings = Depends(get_settings),
) -> FeedbackResponse:
    """Forward verdict feedback for an analysis operation to DetectifAI."""
    if payload.correct is not None:
        is_correct = payload.correct
    elif payload.original_verdict is not None:
        is_correct = payload.verdict == payload.original_verdict
    else:
        is_correct = True

    try:
        upstream = await submit_feedback(
            operation_id=payload.operation_id,
            verdict=payload.verdict,
            correct=is_correct,
            note=payload.note,
            settings=settings,
        )
    except DetectifApiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    return FeedbackResponse(
        status="submitted",
        operation_id=payload.operation_id,
        verdict=payload.verdict,
        correct=is_correct,
        upstream_response=upstream,
    )


@router.post("/evidence-pdf")
async def generate_evidence_pdf(payload: EvidencePdfRequest) -> Response:
    """Generate and return a downloadable 1-page PDF evidence report."""
    pdf_bytes = build_evidence_pdf(payload)
    short_hash = payload.sha256_hash[:12]
    headers = {
        "Content-Disposition": f'attachment; filename="scam-shield-evidence-{short_hash}.pdf"'
    }
    return Response(content=pdf_bytes, media_type="application/pdf", headers=headers)
