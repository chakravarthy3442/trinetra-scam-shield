import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BarChart3,
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  HelpCircle,
  KeyRound,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import AudioForensicsBar from './AudioForensicsBar';
import { downloadEvidencePdf, submitFeedback } from '../utils/api';

const STATUS_THEMES = {
  'Likely Genuine': {
    border: 'border-emerald-300',
    headerBg: 'bg-emerald-600 text-white',
    badgeBg: 'bg-white/20 text-white ring-1 ring-white/30',
    icon: CheckCircle2,
    summaryDefault:
      'No synthetic voice-cloning markers were detected in this clip.',
  },
  'Suspicious / Needs Verification': {
    border: 'border-rose-300',
    headerBg: 'bg-gradient-to-r from-rose-600 to-amber-600 text-white',
    badgeBg: 'bg-white/20 text-white ring-1 ring-white/30',
    icon: ShieldAlert,
    summaryDefault:
      'Potential impersonation or synthetic voice risk detected. Verify before acting.',
  },
  Inconclusive: {
    border: 'border-slate-300',
    headerBg: 'bg-slate-700 text-white',
    badgeBg: 'bg-sky-400/20 text-sky-100 ring-1 ring-sky-300/40',
    icon: HelpCircle,
    summaryDefault:
      'Audio could not be scored with high confidence (short, noisy, or borderline).',
  },
};

function buildSummaryCopy(result, statusLabel) {
  if (result.inconclusive_reason) {
    return result.inconclusive_reason;
  }
  if (result.verdict === 'real' && result.speaker_verification?.decision === 'no_match') {
    return 'Voice sounds like real human speech (not AI-cloned), but it did not match your enrolled reference voice.';
  }
  if (result.verdict === 'fake') {
    return 'Aletheia detected synthetic or AI-cloned voice patterns in this recording.';
  }
  if (result.coercion_check?.flagged && statusLabel === 'Suspicious / Needs Verification') {
    return `${result.coercion_check.scam_pattern || 'Coercion phrases'} detected. Treat this call as high risk until verified.`;
  }
  if (
    statusLabel === 'Likely Genuine' &&
    result.speaker_verification?.decision === 'match'
  ) {
    return 'Voice appears to be real human speech and matched your enrolled Eidos voiceprint.';
  }
  return (STATUS_THEMES[statusLabel] || STATUS_THEMES.Inconclusive).summaryDefault;
}

export default function VerdictCard({
  result,
  audioFile,
  previewUrl,
  onSeekToSeconds,
  ntfyConfigured,
  stats,
}) {
  const [techOpen, setTechOpen] = useState(false);
  const [safeWordRevealed, setSafeWordRevealed] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [feedbackState, setFeedbackState] = useState({ status: 'idle', message: '' });

  useEffect(() => {
    setPdfError('');
    setCopiedPrompt(false);
    setSafeWordRevealed(false);
    setFeedbackState({ status: 'idle', message: '' });
    setTechOpen(false);
  }, [result]);

  if (!result) return null;

  const statusLabel = result.status_label || 'Inconclusive';
  const theme = STATUS_THEMES[statusLabel] || STATUS_THEMES.Inconclusive;
  const StatusIcon = theme.icon;
  const isActionUrgent =
    statusLabel === 'Suspicious / Needs Verification' || statusLabel === 'Inconclusive';
  const callerLabel = result.family_member_name?.trim() || 'your family member';
  const summaryCopy = buildSummaryCopy(result, statusLabel);
  const scamPattern = result.coercion_check?.scam_pattern;
  const riskFactors = Array.isArray(result.risk_factors) ? result.risk_factors : [];

  const safeWordPromptText = `Before I send any money or share details, tell me our family safe word. I am hanging up and calling ${callerLabel} back on my saved contact number.`;

  const handleCopySafeWordPrompt = async () => {
    try {
      await navigator.clipboard.writeText(safeWordPromptText);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadPdf = async () => {
    setPdfError('');
    setPdfLoading(true);
    try {
      await downloadEvidencePdf(result);
    } catch (err) {
      setPdfError(err.message || 'Could not generate PDF');
    } finally {
      setPdfLoading(false);
    }
  };

  const handleFeedback = async (reportedVerdict) => {
    if (!result.operation_id) return;
    setFeedbackState({ status: 'submitting', message: '' });
    try {
      await submitFeedback({
        operationId: result.operation_id,
        verdict: reportedVerdict,
        originalVerdict: result.verdict,
      });
      setFeedbackState({
        status: 'done',
        message: `Feedback saved (${reportedVerdict}). Thank you!`,
      });
    } catch (err) {
      setFeedbackState({
        status: 'error',
        message: err.message || 'Could not send feedback.',
      });
    }
  };

  const scorePreview =
    typeof result.score === 'number' ? `Score ${result.score.toFixed(2)}` : 'No score';
  const segCount = Array.isArray(result.segments) ? result.segments.length : 0;
  const scorePct =
    typeof result.score === 'number' ? Math.round(result.score * 100) : null;

  return (
    <section
      className={`overflow-hidden rounded-2xl border-2 ${theme.border} bg-white shadow-md`}
    >
      {/* Calm High-Contrast Status Header */}
      <div className={`${theme.headerBg} px-4 py-4 sm:px-5`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <StatusIcon className="h-6 w-6 shrink-0" />
            <span
              className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-wide ${theme.badgeBg}`}
            >
              {statusLabel}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {result.is_demo_sample && (
              <span className="rounded-full bg-black/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">
                Demo Sample
              </span>
            )}
            {result.duration_seconds != null && (
              <span className="rounded-full bg-black/15 px-2.5 py-0.5 text-xs font-semibold">
                {result.duration_seconds}s
              </span>
            )}
          </div>
        </div>
        <p className="mt-2.5 text-sm font-medium leading-snug text-white/95">{summaryCopy}</p>
        {scamPattern && (
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-black/20 px-2.5 py-1 text-[11px] font-bold">
            <AlertTriangle className="h-3.5 w-3.5" />
            Pattern: {scamPattern}
          </div>
        )}
      </div>

      <div className="space-y-3.5 p-4 sm:p-5">
        {/* 3-Step Panic Breaker Card on Suspicious / Inconclusive */}
        {isActionUrgent ? (
          <div
            className={`rounded-xl border p-3.5 ${
              statusLabel === 'Inconclusive'
                ? 'border-sky-200 bg-sky-50/70 text-slate-900'
                : 'border-rose-200 bg-rose-50/90 text-rose-950'
            }`}
          >
            <p
              className={`text-xs font-extrabold uppercase tracking-wide ${
                statusLabel === 'Inconclusive' ? 'text-slate-700' : 'text-rose-800'
              }`}
            >
              3-Step Panic Breaker
            </p>
            <ol className="mt-2.5 space-y-2.5 text-sm font-semibold">
              <li className="flex items-start gap-2.5">
                <Ban
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    statusLabel === 'Inconclusive' ? 'text-slate-700' : 'text-rose-600'
                  }`}
                />
                <span>1. Stop &amp; Do Not Transfer Money or share OTPs.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <KeyRound
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    statusLabel === 'Inconclusive' ? 'text-slate-700' : 'text-rose-600'
                  }`}
                />
                <div className="flex-1">
                  <span>2. Ask Your Family Safe Word.</span>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setSafeWordRevealed((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:bg-slate-100"
                    >
                      <Eye className="h-3 w-3" />
                      {safeWordRevealed ? 'Hide Script' : 'Reveal What to Say'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopySafeWordPrompt}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:bg-slate-100"
                    >
                      {copiedPrompt ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy Prompt
                        </>
                      )}
                    </button>
                  </div>
                  {safeWordRevealed && (
                    <p className="mt-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700">
                      &ldquo;{safeWordPromptText}&rdquo;
                    </p>
                  )}
                </div>
              </li>
              <li className="flex items-start gap-2.5">
                <PhoneCall
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    statusLabel === 'Inconclusive' ? 'text-slate-700' : 'text-rose-600'
                  }`}
                />
                <span>3. Call Back on Saved Number ({callerLabel}).</span>
              </li>
            </ol>

            <div className="mt-3 flex flex-wrap gap-2 border-t border-black/10 pt-2.5">
              <a
                href="tel:1930"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-slate-800"
              >
                <PhoneCall className="h-3.5 w-3.5" />
                Dial 1930 Helpline
              </a>
              <a
                href="https://cybercrime.gov.in"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                cybercrime.gov.in
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-emerald-950">
            <PhoneCall className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                Recommended Action
              </p>
              <p className="mt-0.5 text-sm font-medium leading-snug">{result.next_step}</p>
            </div>
          </div>
        )}

        {/* Family Check-In Alert (ntfy.sh) Confirmation Badge */}
        <div
          className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
            result.ntfy_alert_sent
              ? 'border-blue-200 bg-blue-50 text-blue-950'
              : 'border-slate-200 bg-slate-50 text-slate-600'
          }`}
        >
          {result.ntfy_alert_sent ? (
            <>
              <Bell className="h-4 w-4 shrink-0 text-blue-600" />
              <span>
                <strong>Family check-in alert sent!</strong> Notification buzzed subscribers on{' '}
                <code className="font-mono">ntfy.sh</code>.
              </span>
            </>
          ) : (
            <>
              <BellOff className="h-4 w-4 shrink-0 text-slate-400" />
              <span>
                {ntfyConfigured
                  ? 'Family check-in alert (ntfy.sh) not triggered (risk was not High).'
                  : 'Optional ntfy.sh family check-in alert not triggered (no NTFY_TOPIC configured).'}
              </span>
            </>
          )}
        </div>

        {/* Spoken Words & Scam Phrases Detected */}
        {(result.detected_transcript || result.coercion_check?.flagged) && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              result.coercion_check?.flagged
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <p className="font-bold uppercase tracking-wide text-[10px]">
              {result.coercion_check?.flagged
                ? 'Suspicious Speech Phrases Detected'
                : 'Speech Transcript Checked'}
            </p>
            {result.detected_transcript && (
              <p className="mt-1 italic text-slate-800">
                &ldquo;{result.detected_transcript}&rdquo;
              </p>
            )}
            {Array.isArray(result.coercion_check?.matched_phrases) &&
              result.coercion_check.matched_phrases.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {result.coercion_check.matched_phrases.map((phrase) => (
                    <span
                      key={phrase}
                      className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-950"
                    >
                      {phrase}
                    </span>
                  ))}
                </div>
              )}
          </div>
        )}

        {/* Interactive Audio Segment Timeline directly visible when audio + segments are present */}
        {(audioFile || segCount > 0) && (
          <div className="space-y-2">
            {audioFile && (
              <AudioForensicsBar
                file={audioFile}
                durationSeconds={result.duration_seconds}
                segments={result.segments}
                onSeekToSeconds={onSeekToSeconds}
              />
            )}
            {!audioFile && previewUrl && segCount > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                {segCount} segment window(s) analyzed — inspect timestamps below.
              </div>
            )}
          </div>
        )}

        {/* Always-visible Honest AI Disclaimer */}
        <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p>
            <strong className="text-slate-900">A score is evidence, not 100% proof.</strong>{' '}
            Call compression, background noise, or short clips can affect automated results.
          </p>
        </div>

        {/* Collapsible Forensic & Judge Inspector Drawer */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70">
          <button
            type="button"
            onClick={() => setTechOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left transition hover:bg-slate-100"
          >
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-slate-600" />
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Forensic &amp; Judge Inspector
                </p>
                <p className="text-[11px] text-slate-500">
                  {scorePreview}
                  {result.speaker_verification
                    ? ` · Eidos ${result.speaker_verification.decision === 'match' ? 'Match' : 'No Match'}`
                    : ''}
                  {segCount > 0 ? ` · ${segCount} segment${segCount === 1 ? '' : 's'}` : ''}
                  {!result.inconclusive_local && result.sha256_hash ? ' · PDF, Hash & Stats' : ''}
                </p>
              </div>
            </div>
            {techOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
            )}
          </button>

          {techOpen && (
            <div className="space-y-3 border-t border-slate-200 bg-white p-3.5">
              {/* Plain-English Risk Factors */}
              {riskFactors.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                    Forensic Risk Factors
                  </p>
                  <ul className="list-inside list-disc space-y-1 text-xs text-slate-700">
                    {riskFactors.map((factor, idx) => (
                      <li key={idx}>{factor}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Raw Aletheia + Eidos Scores */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Aletheia Deepfake Score
                    </p>
                    <span className="font-mono text-xs font-bold text-slate-900">
                      {scorePct != null ? `${scorePct}% synthetic` : 'N/A'}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full transition-all ${
                        (result.score ?? 0) >= 0.7
                          ? 'bg-rose-600'
                          : (result.score ?? 0) >= 0.35
                            ? 'bg-amber-500'
                            : 'bg-emerald-600'
                      }`}
                      style={{ width: `${Math.max(4, scorePct ?? 0)}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600">
                    Raw verdict:{' '}
                    <span className="font-semibold uppercase">
                      {result.verdict || 'unknown'}
                    </span>
                    {result.verdict === 'real' && ' (Human speech)'}
                    {result.verdict === 'fake' && ' (AI-cloned)'}
                    {typeof result.scored_seconds === 'number' && (
                      <span> • {result.scored_seconds}s scored</span>
                    )}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Eidos Speaker Match
                    </p>
                    <ShieldCheck className="h-4 w-4 text-indigo-600" />
                  </div>
                  {result.speaker_verification ? (
                    <>
                      <p
                        className={`mt-1 text-lg font-bold ${
                          result.speaker_verification.decision === 'match'
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {result.speaker_verification.decision === 'match'
                          ? 'Match'
                          : 'No Match'}
                      </p>
                      <p className="text-xs text-slate-600">
                        {result.speaker_verification.similarity != null
                          ? `Similarity: ${result.speaker_verification.similarity.toFixed(3)}`
                          : result.speaker_verification.speaker_id}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="mt-1 text-sm font-semibold text-slate-700">Not Run</p>
                      <p className="text-xs text-slate-500">
                        {result.speaker_verification_error
                          ? result.speaker_verification_error
                          : 'No reference voice selected'}
                      </p>
                    </>
                  )}
                </div>
              </div>

              {/* Segment Timestamps */}
              {segCount > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                    <Clock className="h-3.5 w-3.5 text-slate-500" />
                    Aletheia Segment Timestamps
                  </div>
                  <div className="space-y-1.5">
                    {result.segments.map((seg, idx) => {
                      const start = seg.start ?? seg.start_time ?? '?';
                      const end = seg.end ?? seg.end_time ?? '?';
                      const segVerdict = String(
                        seg.verdict || seg.label || 'unknown'
                      ).toLowerCase();
                      const isFakeSeg =
                        segVerdict === 'fake' || segVerdict === 'synthetic';
                      return (
                        <button
                          key={`${start}-${end}-${idx}`}
                          type="button"
                          onClick={() => {
                            if (typeof start === 'number') onSeekToSeconds?.(start);
                          }}
                          className="flex w-full items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs transition hover:bg-slate-100"
                        >
                          <span className="font-mono font-semibold text-slate-700">
                            {start}s – {end}s
                          </span>
                          <div className="flex items-center gap-2">
                            {typeof seg.score === 'number' && (
                              <span className="font-mono text-slate-600">
                                score {seg.score.toFixed(2)}
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                isFakeSeg
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {segVerdict}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Coercion Keyword Matches */}
              {result.coercion_check && (
                <div
                  className={`rounded-xl border px-3 py-2.5 text-xs ${
                    result.coercion_check.flagged
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-slate-50 text-slate-600'
                  }`}
                >
                  <span className="font-semibold">Coercion Check: </span>
                  {result.coercion_check.note}
                </div>
              )}

              {/* Live Session Metrics (GET /api/stats) */}
              {stats && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                    <BarChart3 className="h-3.5 w-3.5 text-blue-600" />
                    Live Session Telemetry
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-lg bg-white p-2 border border-slate-200">
                      <div className="text-sm font-bold text-slate-900">{stats.total_scans}</div>
                      <div className="text-[10px] text-slate-500">Total</div>
                    </div>
                    <div className="rounded-lg bg-white p-2 border border-slate-200">
                      <div className="text-sm font-bold text-rose-700">{stats.suspicious_count}</div>
                      <div className="text-[10px] text-slate-500">Suspicious</div>
                    </div>
                    <div className="rounded-lg bg-white p-2 border border-slate-200">
                      <div className="text-sm font-bold text-slate-700">{stats.inconclusive_count}</div>
                      <div className="text-[10px] text-slate-500">Inconclusive</div>
                    </div>
                    <div className="rounded-lg bg-white p-2 border border-slate-200">
                      <div className="text-sm font-bold text-blue-700">{stats.ntfy_alerts_sent}</div>
                      <div className="text-[10px] text-slate-500">Alerts</div>
                    </div>
                  </div>
                </div>
              )}

              {/* PDF Download + Feedback + SHA-256 */}
              {!result.inconclusive_local && result.sha256_hash && (
                <div className="space-y-3 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    disabled={pdfLoading}
                    onClick={handleDownloadPdf}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    {pdfLoading
                      ? 'Generating 1-Page PDF...'
                      : 'Download 1-Page Cybercrime Evidence PDF (1930)'}
                  </button>

                  {pdfError && <p className="text-xs text-rose-600">{pdfError}</p>}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span>Help improve detection:</span>
                    {feedbackState.status === 'done' ? (
                      <span className="font-medium text-emerald-700">
                        {feedbackState.message}
                      </span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={feedbackState.status === 'submitting'}
                          onClick={() => handleFeedback('real')}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <ThumbsUp className="h-3.5 w-3.5 text-emerald-600" />
                          Actually Real
                        </button>
                        <button
                          type="button"
                          disabled={feedbackState.status === 'submitting'}
                          onClick={() => handleFeedback('fake')}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <ThumbsDown className="h-3.5 w-3.5 text-rose-600" />
                          Actually Fake
                        </button>
                      </div>
                    )}
                  </div>
                  {feedbackState.status === 'error' && (
                    <p className="text-xs text-rose-600">{feedbackState.message}</p>
                  )}

                  <div className="rounded-lg bg-slate-50 px-2.5 py-2 font-mono text-[10px] break-all text-slate-500">
                    <div>SHA-256: {result.sha256_hash}</div>
                    <div>Operation ID: {result.operation_id}</div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
