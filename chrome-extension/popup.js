const DEFAULT_BACKEND_URL = 'http://localhost:8000';

const els = {
  apiBadge: document.getElementById('apiBadge'),
  familyName: document.getElementById('familyName'),
  speakerId: document.getElementById('speakerId'),
  captureSeconds: document.getElementById('captureSeconds'),
  backendUrl: document.getElementById('backendUrl'),
  idleActions: document.getElementById('idleActions'),
  listeningBox: document.getElementById('listeningBox'),
  analyzingBox: document.getElementById('analyzingBox'),
  timerText: document.getElementById('timerText'),
  progressBar: document.getElementById('progressBar'),
  startBtn: document.getElementById('startBtn'),
  stopBtn: document.getElementById('stopBtn'),
  errorBox: document.getElementById('errorBox'),
  verdictCard: document.getElementById('verdictCard'),
  verdictBadge: document.getElementById('verdictBadge'),
  clipDuration: document.getElementById('clipDuration'),
  nextStepBox: document.getElementById('nextStepBox'),
  aletheiaScore: document.getElementById('aletheiaScore'),
  aletheiaSub: document.getElementById('aletheiaSub'),
  eidosMatch: document.getElementById('eidosMatch'),
  eidosSub: document.getElementById('eidosSub'),
  segmentsWrap: document.getElementById('segmentsWrap'),
  segmentsList: document.getElementById('segmentsList'),
  speechBox: document.getElementById('speechBox'),
  ntfyStatus: document.getElementById('ntfyStatus'),
  pdfBtn: document.getElementById('pdfBtn'),
  resetBtn: document.getElementById('resetBtn'),
};

let latestResult = null;

function formatTimer(secs) {
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getBackendUrl() {
  return (els.backendUrl?.value || DEFAULT_BACKEND_URL).trim().replace(/\/$/, '') || DEFAULT_BACKEND_URL;
}

async function checkHealth() {
  try {
    const res = await fetch(`${getBackendUrl()}/health`);
    const data = await res.json();
    if (data.detectif_configured) {
      els.apiBadge.textContent = 'API Ready';
      els.apiBadge.className = 'pill pill-ok';
    } else {
      els.apiBadge.textContent = 'Key Missing';
      els.apiBadge.className = 'pill pill-warn';
    }
  } catch {
    els.apiBadge.textContent = 'Backend Off';
    els.apiBadge.className = 'pill pill-warn';
  }
}

function renderVerdict(result) {
  latestResult = result;
  if (!result) {
    els.verdictCard.classList.add('hidden');
    return;
  }

  els.verdictCard.classList.remove('hidden', 'risk-suspicious', 'risk-genuine', 'risk-inconclusive');
  const label = result.status_label || 'Inconclusive';
  els.verdictBadge.textContent = label;

  if (label === 'Suspicious / Needs Verification') {
    els.verdictCard.classList.add('risk-suspicious');
    els.verdictBadge.className = 'badge badge-suspicious';
    els.nextStepBox.className = 'next-step';
    els.nextStepBox.textContent =
      'Do not send money yet. Ask for your family safe word and call back on their saved number.';
  } else if (label === 'Inconclusive') {
    els.verdictCard.classList.add('risk-inconclusive');
    els.verdictBadge.className = 'badge badge-inconclusive';
    els.nextStepBox.className = 'next-step';
    els.nextStepBox.textContent =
      result.inconclusive_reason ||
      'Do not send money yet. Ask for your family safe word and call back on their saved number.';
  } else {
    els.verdictCard.classList.add('risk-genuine');
    els.verdictBadge.className = 'badge badge-genuine';
    els.nextStepBox.className = 'next-step safe';
    els.nextStepBox.textContent = result.next_step || 'No synthetic speech markers flagged.';
  }

  els.clipDuration.textContent =
    result.duration_seconds != null ? `${result.duration_seconds}s` : '';

  els.aletheiaScore.textContent =
    typeof result.score === 'number' ? result.score.toFixed(4) : 'N/A';
  const verdictHint =
    result.verdict === 'real'
      ? 'REAL (Human speech)'
      : result.verdict === 'fake'
        ? 'FAKE (AI-cloned)'
        : String(result.verdict || 'unknown').toUpperCase();
  els.aletheiaSub.textContent = verdictHint;

  if (result.speaker_verification) {
    const sv = result.speaker_verification;
    els.eidosMatch.textContent = sv.decision === 'match' ? 'Match' : 'No Match';
    els.eidosSub.textContent =
      sv.similarity != null ? `Similarity: ${sv.similarity.toFixed(3)}` : sv.speaker_id;
  } else {
    els.eidosMatch.textContent = 'Not Run';
    els.eidosSub.textContent = result.speaker_verification_error || 'No speaker ID set';
  }

  if (Array.isArray(result.segments) && result.segments.length > 0) {
    els.segmentsWrap.classList.remove('hidden');
    els.segmentsList.innerHTML = result.segments
      .slice(0, 5)
      .map((seg) => {
        const s = seg.start ?? '?';
        const e = seg.end ?? '?';
        const v = String(seg.verdict || '').toUpperCase();
        const sc = typeof seg.score === 'number' ? seg.score.toFixed(2) : '';
        return `<div class="seg-item"><span>${s}s - ${e}s</span><span>score ${sc} · <strong>${v}</strong></span></div>`;
      })
      .join('');
  } else {
    els.segmentsWrap.classList.add('hidden');
  }

  if (result.detected_transcript || result.coercion_check?.flagged) {
    els.speechBox.classList.remove('hidden');
    const phrases = (result.coercion_check?.matched_phrases || []).join(', ');
    const snippet = result.detected_transcript ? `"${result.detected_transcript}"` : '';
    if (result.coercion_check?.flagged) {
      els.speechBox.className = 'next-step';
      els.speechBox.textContent = `⚠️ Scam words detected (${phrases}): ${snippet}`;
    } else {
      els.speechBox.className = 'next-step safe';
      els.speechBox.textContent = `Heard: ${snippet}`;
    }
  } else {
    els.speechBox.classList.add('hidden');
  }

  els.ntfyStatus.textContent = result.ntfy_alert_sent
    ? '🔔 Family check-in alert sent via ntfy.sh'
    : 'ntfy.sh family alert not triggered.';

  els.pdfBtn.classList.toggle('hidden', Boolean(result.inconclusive_local || !result.sha256_hash));
}

function renderState(state) {
  const s = state || { status: 'idle' };

  els.idleActions.classList.toggle('hidden', s.status === 'listening' || s.status === 'analyzing');
  els.listeningBox.classList.toggle('hidden', s.status !== 'listening');
  els.analyzingBox.classList.toggle('hidden', s.status !== 'analyzing');

  if (s.status === 'listening') {
    const elapsed = s.elapsed || 0;
    const target = Number(s.autoStopSeconds || 12) || 10;
    els.timerText.textContent = formatTimer(elapsed);
    els.progressBar.style.width = `${Math.min(100, Math.round((elapsed / target) * 100))}%`;
  }

  if (s.error) {
    els.errorBox.textContent = s.error;
    els.errorBox.classList.remove('hidden');
  } else {
    els.errorBox.classList.add('hidden');
  }

  renderVerdict(s.result || null);
}

els.startBtn.addEventListener('click', async () => {
  els.errorBox.classList.add('hidden');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      throw new Error('No active browser tab found.');
    }

    const streamId = await new Promise((resolve, reject) => {
      chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id }, (id) => {
        if (chrome.runtime.lastError || !id) {
          reject(new Error(chrome.runtime.lastError?.message || 'Could not access tab audio.'));
        } else {
          resolve(id);
        }
      });
    });

    await chrome.storage.local.set({
      shieldPrefs: {
        familyName: els.familyName.value.trim(),
        speakerId: els.speakerId.value.trim(),
        captureSeconds: els.captureSeconds.value,
        backendUrl: getBackendUrl(),
      },
    });

    await chrome.runtime.sendMessage({
      type: 'START_TAB_CAPTURE',
      streamId,
      tabTitle: tab.title,
      autoStopSeconds: Number(els.captureSeconds.value),
      backendUrl: getBackendUrl(),
      familyMemberName: els.familyName.value.trim(),
      speakerId: els.speakerId.value.trim(),
    });
  } catch (err) {
    els.errorBox.textContent = err.message || 'Failed to start listening.';
    els.errorBox.classList.remove('hidden');
  }
});

els.stopBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'STOP_TAB_CAPTURE' });
});

els.resetBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'RESET_STATE' });
});

els.pdfBtn.addEventListener('click', async () => {
  if (!latestResult || !latestResult.sha256_hash) return;
  els.pdfBtn.disabled = true;
  els.pdfBtn.textContent = 'Generating PDF...';
  try {
    const res = await fetch(`${getBackendUrl()}/api/evidence-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation_id: latestResult.operation_id,
        sha256_hash: latestResult.sha256_hash,
        verdict: latestResult.verdict,
        score: latestResult.score ?? 0,
        overall_risk: latestResult.overall_risk || 'medium',
        status_label: latestResult.status_label || null,
        family_member_name: latestResult.family_member_name || null,
        duration_seconds: latestResult.duration_seconds || null,
        coercion_check: latestResult.coercion_check || null,
        speaker_verification: latestResult.speaker_verification || null,
        segments: latestResult.segments || [],
        disclaimer: latestResult.disclaimer,
        next_step: latestResult.next_step,
      }),
    });
    if (!res.ok) throw new Error('PDF download failed');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `scam-shield-evidence-${latestResult.sha256_hash.slice(0, 12)}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    els.errorBox.textContent = err.message || 'Could not download PDF.';
    els.errorBox.classList.remove('hidden');
  } finally {
    els.pdfBtn.disabled = false;
    els.pdfBtn.textContent = '📄 Download 1-Page PDF';
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.shieldState) {
    renderState(changes.shieldState.newValue);
  }
});

els.backendUrl.addEventListener('change', async () => {
  const stored = await chrome.storage.local.get('shieldPrefs');
  await chrome.storage.local.set({
    shieldPrefs: { ...(stored.shieldPrefs || {}), backendUrl: getBackendUrl() },
  });
  checkHealth();
});

(async () => {
  const stored = await chrome.storage.local.get(['shieldState', 'shieldPrefs']);
  if (stored.shieldPrefs) {
    els.familyName.value = stored.shieldPrefs.familyName || '';
    els.speakerId.value = stored.shieldPrefs.speakerId || '';
    if (stored.shieldPrefs.captureSeconds != null) {
      els.captureSeconds.value = stored.shieldPrefs.captureSeconds;
    }
    if (stored.shieldPrefs.backendUrl) {
      els.backendUrl.value = stored.shieldPrefs.backendUrl;
    }
  }
  checkHealth();
  renderState(stored.shieldState);
})();
