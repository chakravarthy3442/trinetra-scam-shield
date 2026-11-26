"""Non-blocking ntfy.sh alert notifications for high-risk detections."""

import logging
from typing import Optional

import httpx

from app.config import Settings

logger = logging.getLogger("scam_shield.ntfy")


async def send_high_risk_alert(
    settings: Settings,
    operation_id: str,
    verdict: str,
    score: float,
    sha256_hash: str,
    family_member_name: Optional[str] = None,
) -> None:
    """Send a best-effort alert to ntfy.sh without blocking or raising to callers."""
    topic = settings.ntfy_topic.strip()
    if not topic:
        return

    url = f"{settings.ntfy_base_url}/{topic.lstrip('/')}"
    target_label = family_member_name.strip() if family_member_name else "Family Member"
    message = (
        f"HIGH RISK voice scam alert for {target_label}!\n"
        f"DetectifAI Verdict: {verdict.upper()} (score: {score:.2f})\n"
        f"Action: Hang up and verify via callback on a saved phone number.\n"
        f"Operation ID: {operation_id}\n"
        f"SHA-256: {sha256_hash[:16]}..."
    )
    headers = {
        "Title": "Scam Shield+ High Risk Alert",
        "Priority": "urgent",
        "Tags": "rotating_light,warning",
    }

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.post(url, content=message.encode("utf-8"), headers=headers)
            if response.status_code >= 400:
                logger.warning(
                    "ntfy.sh alert returned HTTP %s for topic %s",
                    response.status_code,
                    topic,
                )
    except Exception as exc:
        logger.warning("Failed to send ntfy.sh alert: %s", exc)
