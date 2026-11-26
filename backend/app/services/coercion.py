"""Heuristic coercion and Indian cyber-scam behavioral pattern intelligence."""

from pathlib import Path
import re
from typing import Optional

from app.schemas import CoercionCheckResult

COERCION_CATEGORIES: dict[str, tuple[str, ...]] = {
    "digital_arrest": (
        "digital arrest",
        "cbi",
        "ncb",
        "narcotics",
        "enforcement directorate",
        "customs",
        "fedex",
        "parcel",
        "money laundering",
        "arrest warrant",
        "warrant",
        "trai",
        "aadhaar",
        "pan card",
        "mumbai police",
        "cyber police",
        "skype",
        "stay on video",
    ),
    "remote_access": (
        "anydesk",
        "teamviewer",
        "rustdesk",
        "quicksupport",
        "screen share",
        "share screen",
        "remote access",
        "install app",
        "apk",
    ),
    "urgent_money": (
        "send money",
        "send me money",
        "send some money",
        "send the money",
        "give me money",
        "need money",
        "money urgently",
        "emergency money",
        "loan me",
        "pay me",
        "transfer money",
        "urgent payment",
        "pay immediately",
        "immediately pay",
        "wire transfer",
        "bank transfer",
        "bank account",
        "safe account",
        "freeze account",
        "upi",
        "paytm",
        "gpay",
        "phonepe",
        "neft",
        "rtgs",
        "imps",
        "gift card",
        "crypto",
        "bitcoin",
        "ransom",
        "bail money",
        "bail",
        "otp",
        "cvv",
        "atm pin",
        "send cash",
        "pay fine",
        "transfer",
        "wire",
    ),
    "secrecy": (
        "don't tell",
        "do not tell",
        "keep this secret",
        "keep it secret",
        "secret",
        "nobody knows",
        "don't call anyone",
        "do not call anyone",
        "do not hang up",
        "don't hang up",
        "stay on the line",
        "stay on call",
        "between us",
        "confidential",
        "tell no one",
    ),
    "emergency": (
        "emergency",
        "accident",
        "hospital",
        "icu",
        "arrested",
        "police",
        "court",
        "kidnapped",
        "jail",
        "right now",
        "hurry",
        "urgent",
        "in trouble",
    ),
}


def _normalize_text(text: str) -> str:
    """Normalize text and filename separators for whole-phrase matching."""
    cleaned = re.sub(r"[_/\\.-]+", " ", text.lower())
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned.strip()


def _scan_text(text: str) -> tuple[list[str], list[str]]:
    """Return (matched_phrases, matched_categories) found in normalized text."""
    normalized = _normalize_text(text)
    if not normalized:
        return [], []

    matched_phrases: list[str] = []
    matched_categories: list[str] = []

    for category, phrases in COERCION_CATEGORIES.items():
        category_hit = False
        for phrase in phrases:
            pattern = r"\b" + re.escape(phrase) + r"\b"
            if re.search(pattern, normalized):
                if phrase not in matched_phrases:
                    matched_phrases.append(phrase)
                category_hit = True
        if category_hit:
            matched_categories.append(category)

    return matched_phrases, matched_categories


def _classify_scam_pattern(categories: list[str]) -> Optional[str]:
    """Map matched coercion categories to a human-readable scam pattern."""
    if not categories:
        return None
    cat_set = set(categories)
    if "digital_arrest" in cat_set:
        return "Digital Arrest / Authority Impersonation"
    if "remote_access" in cat_set:
        return "Remote Access / Screen-Share Scam"
    if "emergency" in cat_set and ("urgent_money" in cat_set or "secrecy" in cat_set):
        return "Family Emergency Impersonation"
    if "urgent_money" in cat_set and "secrecy" in cat_set:
        return "Urgent Payment & Secrecy Pressure"
    if "urgent_money" in cat_set:
        return "Urgent Financial / OTP Demand"
    if "secrecy" in cat_set:
        return "Caller Isolation / Secrecy Pressure"
    return "High-Urgency Emergency Claim"


def run_coercion_check(
    transcript: Optional[str] = None,
    filename: Optional[str] = None,
) -> CoercionCheckResult:
    """Flag urgent money, secrecy, digital arrest, or emergency phrases."""
    clean_transcript = (transcript or "").strip()
    filename_stem = Path(filename).stem if filename else ""

    transcript_phrases, transcript_cats = (
        _scan_text(clean_transcript) if clean_transcript else ([], [])
    )
    filename_phrases, filename_cats = (
        _scan_text(filename_stem) if filename_stem else ([], [])
    )

    combined_phrases = list(dict.fromkeys(transcript_phrases + filename_phrases))
    combined_categories = list(dict.fromkeys(transcript_cats + filename_cats))

    if clean_transcript and filename_phrases:
        source = "transcript_and_filename"
    elif clean_transcript:
        source = "transcript"
    elif filename_phrases:
        source = "filename"
    else:
        source = "raw_audio_only"

    if combined_phrases:
        flagged_list = ", ".join(combined_phrases[:6])
        scam_pattern = _classify_scam_pattern(combined_categories)
        return CoercionCheckResult(
            checked=True,
            flagged=True,
            scam_pattern=scam_pattern,
            matched_phrases=combined_phrases,
            categories=combined_categories,
            source=source,
            note=(
                f"{scam_pattern}: detected indicators ({flagged_list}). "
                "Scammers frequently pair urgency or secrecy with impersonated voices."
            ),
        )

    if clean_transcript:
        return CoercionCheckResult(
            checked=True,
            flagged=False,
            scam_pattern=None,
            matched_phrases=[],
            categories=[],
            source="transcript",
            note="No common urgent money, secrecy, or digital-arrest phrases were detected in the provided text.",
        )

    return CoercionCheckResult(
        checked=False,
        flagged=False,
        scam_pattern=None,
        matched_phrases=[],
        categories=[],
        source="raw_audio_only",
        note=(
            "Only raw audio was provided without a transcript; spoken coercion phrases could not be inspected. "
            "Stay alert for demands for secrecy, urgency, OTPs, or immediate money transfers."
        ),
    )
