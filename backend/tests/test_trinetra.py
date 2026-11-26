"""Unit tests for Trinetra / Scam Shield+ core services, risk fusion, demo samples, and stats."""

import io
import unittest
import wave

from app.routers.api import _assess_result, _build_recommended_actions, _build_risk_factors
from app.schemas import AnalyzeResponse, EvidencePdfRequest, SpeakerVerifyResult
from app.services.audio import AudioValidationError, validate_audio_bytes
from app.services.coercion import run_coercion_check
from app.services.demo_samples import list_demo_samples, load_demo_sample_bytes
from app.services.history import get_recent_checks, get_session_stats, record_check
from app.services.pdf_report import build_evidence_pdf
from app.services.rate_limit import SlidingWindowRateLimiter
from app.services.transcribe import _wav_to_16k_mono_pcm


def _make_wav(seconds: float, rate: int = 8000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        wf.writeframes(b"\x00\x00" * int(rate * seconds))
    return buf.getvalue()


class TestTrinetraBackend(unittest.TestCase):
    def test_audio_validation_rejects_empty_and_short(self) -> None:
        with self.assertRaises(AudioValidationError):
            validate_audio_bytes(b"", "empty.wav")
        with self.assertRaises(AudioValidationError):
            validate_audio_bytes(_make_wav(4.0), "four_sec.wav")
        with self.assertRaises(AudioValidationError):
            validate_audio_bytes(_make_wav(301.0), "too_long.wav")

    def test_audio_validation_accepts_valid_wav(self) -> None:
        sha, dur = validate_audio_bytes(_make_wav(8.0), "valid.wav")
        self.assertEqual(len(sha), 64)
        self.assertEqual(dur, 8.0)

    def test_coercion_detects_digital_arrest_and_family_scams(self) -> None:
        res1 = run_coercion_check(
            "This is CBI officer, you are under digital arrest, do not hang up",
            "call.wav",
        )
        self.assertTrue(res1.flagged)
        self.assertEqual(res1.scam_pattern, "Digital Arrest / Authority Impersonation")

        res2 = run_coercion_check(
            "I had an accident, send UPI money urgently and do not tell anyone",
            "audio.wav",
        )
        self.assertTrue(res2.flagged)
        self.assertEqual(res2.scam_pattern, "Family Emergency Impersonation")

        res3 = run_coercion_check(None, "recording_01.wav")
        self.assertFalse(res3.flagged)
        self.assertFalse(res3.checked)
        self.assertIsNone(res3.scam_pattern)

    def test_risk_assessment_and_forensic_factors(self) -> None:
        self.assertEqual(
            _assess_result("fake", 0.91, 8.0, False, None),
            ("Suspicious / Needs Verification", "high"),
        )
        self.assertEqual(
            _assess_result("real", 0.48, 8.0, False, None),
            ("Inconclusive", "medium"),
        )
        self.assertEqual(
            _assess_result("real", 0.12, 3.0, False, None),
            ("Inconclusive", "medium"),
        )
        sv = SpeakerVerifyResult(
            speaker_id="appa",
            display_name="Appa",
            decision="no_match",
            similarity=0.31,
        )
        self.assertEqual(
            _assess_result("real", 0.06, 10.0, False, sv),
            ("Suspicious / Needs Verification", "medium"),
        )
        coercion = run_coercion_check("Transfer UPI money secretly", "c.wav")
        factors = _build_risk_factors("real", 0.06, 10.0, 10.0, coercion, sv, None, "Appa")
        self.assertTrue(any("mismatch" in f.lower() for f in factors))
        self.assertTrue(any("appa" in f.lower() for f in factors))

        actions = _build_recommended_actions("Suspicious / Needs Verification", "Appa")
        self.assertGreaterEqual(len(actions), 3)

    def test_demo_samples_generate_and_load(self) -> None:
        samples = list_demo_samples()
        self.assertEqual(len(samples), 3)
        ids = {s.id for s in samples}
        self.assertEqual(ids, {"short_clip_2s", "clean_speech_12s", "synthetic_pattern_12s"})

        spec, raw = load_demo_sample_bytes("short_clip_2s")
        self.assertEqual(spec.duration_seconds, 2.0)
        self.assertTrue(raw.startswith(b"RIFF"))

    def test_pdf_history_and_stats(self) -> None:
        coercion = run_coercion_check("Transfer money via UPI now", "clip.wav")
        pdf = build_evidence_pdf(
            EvidencePdfRequest(
                operation_id="op_test_1",
                sha256_hash="a" * 64,
                verdict="fake",
                score=0.88,
                overall_risk="high",
                family_member_name="Appa",
                coercion_check=coercion,
                speaker_verification=SpeakerVerifyResult(
                    speaker_id="appa", decision="no_match", similarity=0.25
                ),
                segments=[{"start": 0.0, "end": 4.0, "verdict": "fake", "score": 0.92}],
            )
        )
        self.assertTrue(pdf.startswith(b"%PDF"))
        self.assertGreater(len(pdf), 1000)

        before = get_session_stats().total_scans
        sample = AnalyzeResponse(
            operation_id="op_hist_1",
            verdict="real",
            score=0.08,
            sha256_hash="b" * 64,
            duration_seconds=12.0,
            coercion_check=coercion,
            status_label="Suspicious / Needs Verification",
            overall_risk="medium",
            ntfy_alert_sent=False,
            source="chrome_ambient",
            disclaimer="Evidence, not 100% proof.",
            next_step="Verify via callback.",
        )
        record_check(sample)
        after = get_session_stats()
        self.assertEqual(after.total_scans, before + 1)
        items = get_recent_checks(limit=5, source="chrome_ambient")
        self.assertGreaterEqual(len(items), 1)
        self.assertEqual(items[0].operation_id, "op_hist_1")

    def test_rate_limiter_enforces_limit(self) -> None:
        limiter = SlidingWindowRateLimiter(requests_per_minute=2)
        self.assertEqual(limiter.allow("127.0.0.1")[0], True)
        self.assertEqual(limiter.allow("127.0.0.1")[0], True)
        allowed, retry_after = limiter.allow("127.0.0.1")
        self.assertFalse(allowed)
        self.assertGreaterEqual(retry_after, 1)
        self.assertEqual(limiter.allow("10.0.0.2")[0], True)

    def test_wav_resampler_and_multi_category_coercion_elevation(self) -> None:
        pcm = _wav_to_16k_mono_pcm(_make_wav(5.0, rate=48000))
        self.assertIsNotNone(pcm)
        # 5 seconds at 16kHz * 2 bytes = 160000 bytes (approx)
        self.assertGreater(len(pcm), 150000)

        # Even if voice is REAL human (score 0.05), 2+ coercion categories must elevate to HIGH Suspicious
        label, risk = _assess_result("real", 0.05, 10.0, True, None, coercion_categories_count=2)
        self.assertEqual(label, "Suspicious / Needs Verification")
        self.assertEqual(risk, "high")


if __name__ == "__main__":
    unittest.main()
