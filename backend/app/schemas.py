"""Pydantic request and response schemas for Trinetra (Scam Shield+)."""

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


class CoercionCheckResult(BaseModel):
    """Result of heuristic coercion/urgency phrase analysis."""

    checked: bool = Field(
        ...,
        description="True if transcript text or filename cues were analyzed; False if only raw audio without clues was sent.",
    )
    flagged: bool = Field(
        default=False,
        description="True if urgent money, secrecy, or emergency phrases were detected.",
    )
    scam_pattern: Optional[str] = Field(
        default=None,
        description="Detected scam archetype such as 'Digital Arrest / Authority Impersonation'.",
    )
    matched_phrases: list[str] = Field(default_factory=list)
    categories: list[str] = Field(default_factory=list)
    source: Literal["transcript", "filename", "transcript_and_filename", "raw_audio_only"] = "raw_audio_only"
    note: str


class SpeakerEnrollResponse(BaseModel):
    """Response returned by POST /api/enroll (DetectifAI Eidos)."""

    speaker_id: str
    display_name: str
    samples: Optional[int] = None
    quality: dict[str, Any] = Field(default_factory=dict)
    request_id: Optional[str] = None
    sha256_hash: str
    duration_seconds: float


class SpeakerVerifyResult(BaseModel):
    """Normalized Eidos speaker verification outcome attached to /api/analyze."""

    speaker_id: str
    display_name: Optional[str] = None
    decision: str
    match: Optional[bool] = None
    similarity: Optional[float] = None
    operation_id: Optional[str] = None
    request_id: Optional[str] = None


class AnalyzeResponse(BaseModel):
    """Response returned by POST /api/analyze and POST /api/analyze-sample/{sample_id}."""

    operation_id: str
    request_id: Optional[str] = None
    verdict: str
    score: float
    scored_seconds: Optional[float] = None
    is_synthetic: Optional[bool] = None
    segments: list[dict[str, Any]] = Field(default_factory=list)
    sha256_hash: str
    duration_seconds: float
    family_member_name: Optional[str] = None
    detected_transcript: Optional[str] = None
    transcript_source: Optional[Literal["user", "auto_speech"]] = None
    coercion_check: CoercionCheckResult
    speaker_verification: Optional[SpeakerVerifyResult] = None
    speaker_verification_error: Optional[str] = None
    status_label: Literal[
        "Likely Genuine",
        "Suspicious / Needs Verification",
        "Inconclusive",
    ]
    overall_risk: Literal["low", "medium", "high"]
    risk_factors: list[str] = Field(default_factory=list)
    recommended_actions: list[str] = Field(default_factory=list)
    ntfy_alert_sent: bool = False
    is_demo_sample: bool = False
    source: str = "web"
    disclaimer: str
    next_step: str


class RecentCheckItem(BaseModel):
    """Privacy-safe metadata summary for recent scans across Web & Ambient Extension."""

    operation_id: str
    timestamp: str
    source: str
    status_label: Literal[
        "Likely Genuine",
        "Suspicious / Needs Verification",
        "Inconclusive",
    ]
    overall_risk: Literal["low", "medium", "high"]
    verdict: str
    score: float
    duration_seconds: float
    family_member_name: Optional[str] = None
    scam_pattern: Optional[str] = None
    speaker_decision: Optional[str] = None
    ntfy_alert_sent: bool = False
    sha256_prefix: str


class SessionStatsResponse(BaseModel):
    """In-memory live session metrics returned by GET /api/stats."""

    total_scans: int = 0
    likely_genuine_count: int = 0
    suspicious_count: int = 0
    inconclusive_count: int = 0
    ntfy_alerts_sent: int = 0
    ambient_scans: int = 0
    web_scans: int = 0


class DemoSampleInfo(BaseModel):
    """Metadata for a bundled judge/presenter demo WAV sample."""

    id: str
    title: str
    badge: str
    description: str
    duration_seconds: float
    transcript_hint: Optional[str] = None
    family_member_hint: Optional[str] = None
    file_size_bytes: int
    audio_url: str


class FeedbackRequest(BaseModel):
    """Request payload for POST /api/feedback."""

    operation_id: str = Field(..., min_length=1, description="DetectifAI operation ID.")
    verdict: Literal["real", "fake"] = Field(
        ..., description="True ground-truth verdict ('real' or 'fake')."
    )
    correct: Optional[bool] = Field(
        default=None,
        description="Whether DetectifAI's original verdict was correct. Computed if original_verdict is provided; defaults to True if omitted.",
    )
    original_verdict: Optional[Literal["real", "fake"]] = Field(
        default=None,
        description="Optional original verdict from /api/analyze to automatically compute 'correct'.",
    )
    note: Optional[str] = Field(
        default=None,
        max_length=500,
        description="Optional short note explaining the feedback.",
    )


class FeedbackResponse(BaseModel):
    """Response returned by POST /api/feedback."""

    status: str = "submitted"
    operation_id: str
    verdict: str
    correct: bool
    upstream_response: dict[str, Any] = Field(default_factory=dict)


class EvidencePdfRequest(BaseModel):
    """Request payload for POST /api/evidence-pdf."""

    operation_id: str = Field(..., min_length=1)
    sha256_hash: str = Field(..., min_length=16)
    verdict: str = Field(..., min_length=1)
    score: float = Field(..., ge=0.0, le=1.0)
    overall_risk: Literal["low", "medium", "high"]
    status_label: Optional[str] = None
    family_member_name: Optional[str] = None
    duration_seconds: Optional[float] = None
    coercion_check: Optional[CoercionCheckResult] = None
    speaker_verification: Optional[SpeakerVerifyResult] = None
    segments: list[dict[str, Any]] = Field(default_factory=list)
    timestamp: Optional[str] = None
    disclaimer: Optional[str] = None
    next_step: Optional[str] = None
