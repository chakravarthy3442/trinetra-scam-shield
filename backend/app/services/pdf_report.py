"""1-page forensic-style evidence PDF generator using fpdf2."""

from datetime import datetime, timezone, timedelta
from typing import Optional

from fpdf import FPDF
from fpdf.enums import XPos, YPos

from app.schemas import EvidencePdfRequest

DEFAULT_DISCLAIMER = (
    "Evidence Notice: AI deepfake detection scores and heuristics provide supporting "
    "evidence rather than 100% proof. Background noise, compression, or call codecs can "
    "affect automated scores. Always verify the caller's identity independently."
)

DEFAULT_NEXT_STEP = (
    "Hang up immediately and call the family member or official institution back using "
    "a previously saved, trusted phone number before sharing information or sending money."
)


def _latin1_safe(value: Optional[str]) -> str:
    """Sanitize text to Latin-1 so core PDF Helvetica fonts never fail."""
    if not value:
        return ""
    replacements = {
        "\u2014": "-",
        "\u2013": "-",
        "\u2018": "'",
        "\u2019": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u2022": "*",
        "\u2026": "...",
    }
    text = value
    for src, dst in replacements.items():
        text = text.replace(src, dst)
    return text.encode("latin-1", errors="replace").decode("latin-1")


def _format_timestamp(timestamp: Optional[str]) -> str:
    """Return a clean UTC + IST timestamp string."""
    if timestamp and timestamp.strip():
        return _latin1_safe(timestamp.strip())
    now_utc = datetime.now(timezone.utc)
    ist = timezone(timedelta(hours=5, minutes=30))
    now_ist = now_utc.astimezone(ist)
    return (
        f"{now_ist.strftime('%Y-%m-%d %H:%M:%S')} IST "
        f"({now_utc.strftime('%Y-%m-%d %H:%M:%S')} UTC)"
    )


def build_evidence_pdf(payload: EvidencePdfRequest) -> bytes:
    """Generate a strictly 1-page A4 PDF evidence report and return its raw bytes."""
    pdf = FPDF(orientation="P", unit="mm", format="A4")
    pdf.set_auto_page_break(auto=False)
    pdf.set_margins(left=15, top=14, right=15)
    pdf.add_page()

    page_w = 180  # 210mm A4 - 30mm margins

    # Header banner
    pdf.set_fill_color(18, 38, 63)
    pdf.rect(15, 14, page_w, 22, style="F")
    pdf.set_xy(19, 17)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "B", 16)
    pdf.cell(0, 7, "TRINETRA (Scam Shield+) | Audio Evidence Report", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_x(19)
    pdf.set_font("Helvetica", "", 9.5)
    pdf.set_text_color(205, 220, 238)
    pdf.cell(
        0,
        5,
        "Voice Deepfake Screening & Cybercrime Incident Summary",
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )

    pdf.set_y(41)

    # Risk banner
    risk_upper = payload.overall_risk.upper()
    if payload.overall_risk == "high":
        fill_rgb, text_rgb = (254, 226, 226), (153, 27, 27)
    elif payload.overall_risk == "medium":
        fill_rgb, text_rgb = (254, 243, 199), (146, 64, 14)
    else:
        fill_rgb, text_rgb = (220, 252, 231), (22, 101, 52)

    pdf.set_fill_color(*fill_rgb)
    pdf.set_text_color(*text_rgb)
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(
        page_w,
        9,
        f"  OVERALL RISK LEVEL: {risk_upper}   |   DETECTIFAI VERDICT: {_latin1_safe(payload.verdict.upper())} (Score: {payload.score:.2f})",
        border=0,
        fill=True,
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )

    pdf.ln(4)

    # Case & Forensic Metadata
    pdf.set_text_color(18, 38, 63)
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 6, "1. Incident & Integrity Metadata", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_draw_color(200, 210, 222)
    pdf.line(15, pdf.get_y(), 195, pdf.get_y())
    pdf.ln(2.5)

    rows = [
        ("Report Timestamp", _format_timestamp(payload.timestamp)),
        ("Operation ID", _latin1_safe(payload.operation_id)),
        (
            "Family Member / Target",
            _latin1_safe(payload.family_member_name) if payload.family_member_name else "Not specified",
        ),
        (
            "Audio Duration",
            f"{payload.duration_seconds:.2f} seconds"
            if payload.duration_seconds is not None
            else "Not provided",
        ),
        ("Audio SHA-256 Hash", _latin1_safe(payload.sha256_hash)),
    ]

    for label, value in rows:
        pdf.set_font("Helvetica", "B", 9.5)
        pdf.set_text_color(60, 72, 88)
        pdf.cell(48, 6, f"{label}:")
        pdf.set_font("Helvetica", "", 9.5)
        pdf.set_text_color(20, 20, 20)
        pdf.multi_cell(page_w - 48, 6, value, new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    pdf.ln(3)

    # Detection & Coercion Findings
    pdf.set_text_color(18, 38, 63)
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 6, "2. DetectifAI & Coercion Screening Summary", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.line(15, pdf.get_y(), 195, pdf.get_y())
    pdf.ln(2.5)

    pdf.set_font("Helvetica", "", 9.5)
    pdf.set_text_color(20, 20, 20)
    pdf.multi_cell(
        page_w,
        5.5,
        f"DetectifAI Verdict: {_latin1_safe(payload.verdict)} | Synthetic Confidence Score: {payload.score:.4f} (0.00 = likely genuine, 1.00 = likely synthetic/cloned).",
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )

    if payload.segments:
        seg_summaries: list[str] = []
        for idx, seg in enumerate(payload.segments[:4], start=1):
            start = seg.get("start", seg.get("start_time", "?"))
            end = seg.get("end", seg.get("end_time", "?"))
            seg_verdict = seg.get("verdict", seg.get("label", "unknown"))
            seg_score = seg.get("score", "")
            score_txt = f" ({seg_score:.2f})" if isinstance(seg_score, (int, float)) else ""
            seg_summaries.append(f"#{idx} [{start}s-{end}s]: {seg_verdict}{score_txt}")
        pdf.ln(1)
        pdf.multi_cell(
            page_w,
            5.5,
            _latin1_safe("Segment Breakdown: " + " | ".join(seg_summaries)),
            new_x=XPos.LMARGIN,
            new_y=YPos.NEXT,
        )

    if payload.speaker_verification is not None:
        sv = payload.speaker_verification
        sim_txt = f" (Similarity: {sv.similarity:.3f})" if sv.similarity is not None else ""
        decision_txt = "MATCH" if sv.decision == "match" else sv.decision.replace("_", " ").upper()
        pdf.ln(1)
        pdf.multi_cell(
            page_w,
            5.5,
            _latin1_safe(
                f"Eidos Speaker Verification ({sv.speaker_id}): {decision_txt}{sim_txt}."
            ),
            new_x=XPos.LMARGIN,
            new_y=YPos.NEXT,
        )

    if payload.coercion_check is not None:
        pdf.ln(1)
        phrases = (
            ", ".join(payload.coercion_check.matched_phrases[:6])
            if payload.coercion_check.matched_phrases
            else "None"
        )
        pdf.multi_cell(
            page_w,
            5.5,
            _latin1_safe(
                f"Coercion Phrase Check ({payload.coercion_check.source}): "
                f"{'FLAGGED' if payload.coercion_check.flagged else 'Not Flagged'} "
                f"(Matched: {phrases}). {payload.coercion_check.note}"
            ),
            new_x=XPos.LMARGIN,
            new_y=YPos.NEXT,
        )

    pdf.ln(3)

    # Recommended Action
    pdf.set_text_color(18, 38, 63)
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 6, "3. Recommended Immediate Action", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.line(15, pdf.get_y(), 195, pdf.get_y())
    pdf.ln(2.5)
    pdf.set_font("Helvetica", "", 9.5)
    pdf.set_text_color(20, 20, 20)
    pdf.multi_cell(
        page_w,
        5.5,
        _latin1_safe(payload.next_step or DEFAULT_NEXT_STEP),
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )

    pdf.ln(3)

    # Indian Cybercrime Reporting Box
    box_y = pdf.get_y()
    pdf.set_fill_color(241, 245, 249)
    pdf.set_draw_color(148, 163, 184)
    pdf.rect(15, box_y, page_w, 34, style="DF")
    pdf.set_xy(19, box_y + 3)
    pdf.set_font("Helvetica", "B", 10.5)
    pdf.set_text_color(18, 38, 63)
    pdf.cell(
        0,
        6,
        "4. Report Cyber Fraud in India (National Cybercrime Helpline)",
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    pdf.set_x(19)
    pdf.set_font("Helvetica", "B", 9.5)
    pdf.set_text_color(185, 28, 28)
    pdf.cell(
        0,
        5.5,
        "Helpline: Dial 1930 (24x7 Toll-Free)   |   Portal: https://cybercrime.gov.in",
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    pdf.set_x(19)
    pdf.set_font("Helvetica", "", 9)
    pdf.set_text_color(30, 41, 59)
    pdf.multi_cell(
        page_w - 8,
        5,
        "If money was transferred or demanded, call 1930 immediately to freeze suspect transactions "
        "and file a complaint on cybercrime.gov.in. Preserve the original unmodified audio file "
        "(matching the SHA-256 hash above), caller phone number, call timestamp, and payment UTR/transaction IDs.",
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )

    # Disclaimer pinned near bottom of page 1
    pdf.set_xy(15, 256)
    pdf.set_draw_color(203, 213, 225)
    pdf.line(15, 254, 195, 254)
    pdf.set_font("Helvetica", "I", 8.5)
    pdf.set_text_color(80, 90, 105)
    pdf.multi_cell(
        page_w,
        4.5,
        _latin1_safe(payload.disclaimer or DEFAULT_DISCLAIMER),
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )

    pdf.set_xy(15, 278)
    pdf.set_font("Helvetica", "", 8)
    pdf.set_text_color(120, 130, 145)
    pdf.cell(
        0,
        4,
        "Generated by Trinetra (Scam Shield+) | Powered by DetectifAI Audio Verification",
        align="C",
    )

    return bytes(pdf.output())
