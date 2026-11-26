import { encodeFileTo16kWav } from './audio';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

const INCONCLUSIVE_PATTERN =
  /longer than 4 seconds|too short|duration is [0-3]\.|noisy|insufficient speech|no speech|could not read audio duration/i;

async function parseJsonSafe(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchHealth() {
  const res = await fetch(`${API_BASE}/health`);
  if (!res.ok) {
    throw new Error('Backend health check failed');
  }
  return res.json();
}

export async function fetchRecentChecks(limit = 6) {
  const res = await fetch(`${API_BASE}/api/recent-checks?limit=${limit}`);
  if (!res.ok) {
    return [];
  }
  return res.json();
}

export async function fetchStats() {
  const res = await fetch(`${API_BASE}/api/stats`);
  if (!res.ok) {
    return null;
  }
  return res.json();
}

/**
 * Analyze an audio file via POST /api/analyze.
 * Converts short/noisy audio validation rejections into an honest Inconclusive verdict object
 * so the UI always renders a clear, actionable Verdict Card.
 */
export async function analyzeAudio({
  file,
  familyMemberName,
  speakerId,
  transcript,
  clientDurationSeconds,
}) {
  // If we already know locally the recording is <= 4s, still keep UX honest
  if (typeof clientDurationSeconds === 'number' && clientDurationSeconds <= 4.0) {
    return {
      inconclusive_local: true,
      status_label: 'Inconclusive',
      overall_risk: 'medium',
      verdict: 'inconclusive',
      score: null,
      scored_seconds: Number(clientDurationSeconds.toFixed(2)),
      duration_seconds: Number(clientDurationSeconds.toFixed(2)),
      segments: [],
      ntfy_alert_sent: false,
      family_member_name: familyMemberName || null,
      coercion_check: null,
      speaker_verification: null,
      inconclusive_reason: `Clip is ${clientDurationSeconds.toFixed(1)}s (4s or shorter). Record or upload 10+ seconds of clear speech for reliable analysis.`,
      disclaimer: 'A score is evidence, not 100% proof.',
      next_step:
        'Do not send money yet. Ask for your family safe word and call back on their saved number.',
    };
  }

  const formData = new FormData();
  formData.append('file', file);
  if (familyMemberName && familyMemberName.trim()) {
    formData.append('family_member_name', familyMemberName.trim());
  }
  if (speakerId && speakerId.trim()) {
    formData.append('speaker_id', speakerId.trim());
  }
  if (transcript && transcript.trim()) {
    formData.append('transcript', transcript.trim());
  } else if (
    file.type !== 'audio/wav' &&
    !String(file.name || '').toLowerCase().endsWith('.wav')
  ) {
    const sttWav = await encodeFileTo16kWav(file);
    if (sttWav) {
      formData.append('stt_file', sttWav);
    }
  }

  const res = await fetch(`${API_BASE}/api/analyze`, {
    method: 'POST',
    body: formData,
  });

  const data = await parseJsonSafe(res);

  if (!res.ok) {
    const detail =
      (data && typeof data.detail === 'string' && data.detail) ||
      `Analysis failed (HTTP ${res.status})`;

    if (res.status === 400 || res.status === 422 || INCONCLUSIVE_PATTERN.test(detail)) {
      if (INCONCLUSIVE_PATTERN.test(detail)) {
        return {
          inconclusive_local: true,
          status_label: 'Inconclusive',
          overall_risk: 'medium',
          verdict: 'inconclusive',
          score: null,
          scored_seconds: null,
          duration_seconds: clientDurationSeconds ?? null,
          segments: [],
          ntfy_alert_sent: false,
          family_member_name: familyMemberName || null,
          coercion_check: null,
          speaker_verification: null,
          inconclusive_reason: detail,
          disclaimer: 'A score is evidence, not 100% proof.',
          next_step:
            'Do not send money yet. Ask for your family safe word and call back on their saved number.',
        };
      }
    }

    throw new Error(detail);
  }

  return data;
}

export async function enrollTrustedVoice({ file, displayName, speakerId }) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('display_name', displayName.trim());
  if (speakerId && speakerId.trim()) {
    formData.append('speaker_id', speakerId.trim());
  }

  const res = await fetch(`${API_BASE}/api/enroll`, {
    method: 'POST',
    body: formData,
  });

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const detail =
      (data && typeof data.detail === 'string' && data.detail) ||
      `Enrollment failed (HTTP ${res.status})`;
    throw new Error(detail);
  }
  return data;
}

export async function submitFeedback({ operationId, verdict, originalVerdict, note }) {
  const res = await fetch(`${API_BASE}/api/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      operation_id: operationId,
      verdict,
      original_verdict: originalVerdict === 'real' || originalVerdict === 'fake' ? originalVerdict : undefined,
      note: note || undefined,
    }),
  });

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const detail =
      (data && typeof data.detail === 'string' && data.detail) ||
      `Feedback submission failed (HTTP ${res.status})`;
    throw new Error(detail);
  }
  return data;
}

export async function downloadEvidencePdf(analysisResult) {
  const payload = {
    operation_id: analysisResult.operation_id,
    sha256_hash: analysisResult.sha256_hash,
    verdict: analysisResult.verdict,
    score: analysisResult.score ?? 0,
    overall_risk: analysisResult.overall_risk || 'medium',
    status_label: analysisResult.status_label || null,
    family_member_name: analysisResult.family_member_name || null,
    duration_seconds: analysisResult.duration_seconds || null,
    coercion_check: analysisResult.coercion_check || null,
    speaker_verification: analysisResult.speaker_verification || null,
    segments: analysisResult.segments || [],
    disclaimer: analysisResult.disclaimer,
    next_step: analysisResult.next_step,
  };

  const res = await fetch(`${API_BASE}/api/evidence-pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const data = await parseJsonSafe(res);
    throw new Error((data && data.detail) || 'Failed to generate PDF report');
  }

  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match ? match[1] : `scam-shield-evidence-${payload.sha256_hash.slice(0, 12)}.pdf`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
