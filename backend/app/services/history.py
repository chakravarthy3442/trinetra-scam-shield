"""Thread-safe in-memory ring buffer of recent scans and cumulative session stats."""

from collections import deque
from datetime import datetime, timezone
from threading import Lock
from typing import Optional

from app.schemas import AnalyzeResponse, RecentCheckItem, SessionStatsResponse

_MAX_RECENT = 25
_lock = Lock()
_recent_checks: deque[RecentCheckItem] = deque(maxlen=_MAX_RECENT)
_stats: dict[str, int] = {
    "total_scans": 0,
    "likely_genuine_count": 0,
    "suspicious_count": 0,
    "inconclusive_count": 0,
    "ntfy_alerts_sent": 0,
    "ambient_scans": 0,
    "web_scans": 0,
}


def record_check(response: AnalyzeResponse) -> RecentCheckItem:
    """Store a privacy-safe metadata summary (no audio stored) and update session stats."""
    item = RecentCheckItem(
        operation_id=response.operation_id,
        timestamp=datetime.now(timezone.utc).isoformat(),
        source=response.source,
        status_label=response.status_label,
        overall_risk=response.overall_risk,
        verdict=response.verdict,
        score=response.score,
        duration_seconds=response.duration_seconds,
        family_member_name=response.family_member_name,
        scam_pattern=response.coercion_check.scam_pattern,
        speaker_decision=(
            response.speaker_verification.decision
            if response.speaker_verification
            else None
        ),
        ntfy_alert_sent=response.ntfy_alert_sent,
        sha256_prefix=response.sha256_hash[:12],
    )
    with _lock:
        _recent_checks.appendleft(item)
        _stats["total_scans"] += 1
        if response.status_label == "Likely Genuine":
            _stats["likely_genuine_count"] += 1
        elif response.status_label == "Suspicious / Needs Verification":
            _stats["suspicious_count"] += 1
        else:
            _stats["inconclusive_count"] += 1

        if response.ntfy_alert_sent:
            _stats["ntfy_alerts_sent"] += 1

        if response.source == "chrome_ambient":
            _stats["ambient_scans"] += 1
        else:
            _stats["web_scans"] += 1
    return item


def get_recent_checks(limit: int = 12, source: Optional[str] = None) -> list[RecentCheckItem]:
    """Return most recent analysis metadata summaries."""
    bounded = max(1, min(limit, _MAX_RECENT))
    with _lock:
        items = list(_recent_checks)
    if source:
        items = [item for item in items if item.source == source]
    return items[:bounded]


def get_session_stats() -> SessionStatsResponse:
    """Return current in-memory session metrics."""
    with _lock:
        return SessionStatsResponse(**_stats)
