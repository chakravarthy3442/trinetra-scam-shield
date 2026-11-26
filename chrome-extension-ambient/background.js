const OFFSCREEN_URL = 'offscreen.html';

const DEFAULT_PREFS = {
  autoRolling: true,
  backendUrl: 'http://localhost:8000',
  transcript: '',
};

let runtimeState = {
  activeTabId: null,
  pendingStartTabId: null,
  status: 'idle', // idle | listening | analyzing | done | error
  verdictState: 'idle', // idle | listening | analyzing | genuine | suspicious | inconclusive
  level: 0,
  bufferedSeconds: 0,
  result: null,
  rollingTimeline: [],
  error: '',
  needsToolbarAuth: false,
};

async function getPrefs() {
  const stored = await chrome.storage.local.get('trinetraPrefs');
  return { ...DEFAULT_PREFS, ...(stored.trinetraPrefs || {}) };
}

async function savePrefs(patch) {
  const next = { ...(await getPrefs()), ...patch };
  await chrome.storage.local.set({ trinetraPrefs: next });
  return next;
}

function setBadge(text, color) {
  chrome.action.setBadgeText({ text });
  if (color) {
    chrome.action.setBadgeBackgroundColor({ color });
  }
}

async function ensureOffscreenDocument() {
  if (chrome.offscreen && chrome.offscreen.hasDocument) {
    const exists = await chrome.offscreen.hasDocument();
    if (exists) return;
  } else {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
    });
    if (contexts.length > 0) return;
  }

  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ['USER_MEDIA', 'AUDIO_PLAYBACK'],
    justification:
      'Capture active meeting tab audio for Trinetra Ambient live voice deepfake screening.',
  });
}

async function ensureContentScript(tabId) {
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { type: 'TRINETRA_PING' });
    if (pong && pong.ok) return true;
  } catch {
    // Not injected yet
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js'],
  });
  return true;
}

async function pushStateToTab(tabId, extra = {}) {
  if (!tabId) return;
  const prefs = await getPrefs();
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'TRINETRA_STATE',
      state: {
        ...runtimeState,
        isArmedForThisTab: runtimeState.activeTabId === tabId && runtimeState.status !== 'idle',
      },
      prefs,
      ...extra,
    });
  } catch {
    // Tab may have navigated or closed
  }
}

async function startCaptureForTab(tabId) {
  const prefs = await getPrefs();

  // Ensure any previous capture stream in offscreen is released before requesting a new streamId
  try {
    await chrome.runtime.sendMessage({
      target: 'offscreen',
      type: 'OFFSCREEN_STOP_AMBIENT',
    });
  } catch {
    // Offscreen not active yet
  }

  const streamId = await new Promise((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (id) => {
      if (chrome.runtime.lastError || !id) {
        reject(
          new Error(
            chrome.runtime.lastError?.message ||
              'Click the Trinetra Ambient toolbar icon once to grant tab audio permission.'
          )
        );
      } else {
        resolve(id);
      }
    });
  });

  await ensureOffscreenDocument();

  runtimeState = {
    ...runtimeState,
    activeTabId: tabId,
    status: 'listening',
    verdictState: 'listening',
    error: '',
    needsToolbarAuth: false,
    bufferedSeconds: 0,
  };
  setBadge('ON', '#4f46e5');

  const startResp = await chrome.runtime.sendMessage({
    target: 'offscreen',
    type: 'OFFSCREEN_START_AMBIENT',
    payload: {
      tabId,
      streamId,
      autoRolling: prefs.autoRolling,
      backendUrl: prefs.backendUrl,
      transcript: prefs.transcript || '',
    },
  });

  if (startResp && startResp.ok === false) {
    throw new Error(startResp.error || 'Could not start tab audio capture.');
  }

  await pushStateToTab(tabId, { openPopover: true });
}

async function stopCapture() {
  const prevTabId = runtimeState.activeTabId;
  try {
    await chrome.runtime.sendMessage({
      target: 'offscreen',
      type: 'OFFSCREEN_STOP_AMBIENT',
    });
  } catch {
    // Offscreen may not exist
  }
  runtimeState = {
    ...runtimeState,
    activeTabId: null,
    status: 'idle',
    verdictState: runtimeState.result
      ? verdictStateFromResult(runtimeState.result)
      : 'idle',
    level: 0,
    bufferedSeconds: 0,
  };
  setBadge('', '#0f172a');
  if (prevTabId) {
    await pushStateToTab(prevTabId);
  }
}

function verdictStateFromResult(res) {
  const label = res?.status_label;
  if (label === 'Likely Genuine') return 'genuine';
  if (label === 'Suspicious / Needs Verification') return 'suspicious';
  return 'inconclusive';
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

// Toolbar icon click: inject content.js if needed and open popover (stays OFF until user turns ON)
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;
  if (!tab.url || /^(chrome|edge|about|chrome-extension):/i.test(tab.url)) {
    setBadge('TAB', '#64748b');
    return;
  }
  try {
    await ensureContentScript(tab.id);

    // Only auto-start if the user explicitly toggled ON and was prompted to grant toolbar permission
    if (runtimeState.pendingStartTabId === tab.id) {
      runtimeState = { ...runtimeState, pendingStartTabId: null, needsToolbarAuth: false };
      await startCaptureForTab(tab.id);
      return;
    }

    await chrome.tabs.sendMessage(tab.id, { type: 'TRINETRA_TOGGLE_POPOVER' });
    await pushStateToTab(tab.id);
  } catch (err) {
    runtimeState = {
      ...runtimeState,
      status: 'error',
      error: err?.message || 'Unable to initialize Trinetra Ambient on this tab.',
    };
    setBadge('ERR', '#e11d48');
    await pushStateToTab(tab.id, { openPopover: true });
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (runtimeState.activeTabId === tabId) {
    stopCapture();
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  // Messages from content.js
  if (message.type === 'UI_GET_STATE') {
    (async () => {
      const tabId = sender.tab?.id || null;
      const prefs = await getPrefs();
      sendResponse({
        ok: true,
        state: {
          ...runtimeState,
          isArmedForThisTab:
            Boolean(tabId) &&
            runtimeState.activeTabId === tabId &&
            runtimeState.status !== 'idle',
        },
        prefs,
      });
    })();
    return true;
  }

  if (message.type === 'UI_SET_GUARD') {
    (async () => {
      const tabId = sender.tab?.id;
      if (!tabId) {
        sendResponse({ ok: false, error: 'Missing active tab ID.' });
        return;
      }
      if (!message.enabled) {
        await stopCapture();
        sendResponse({ ok: true });
        return;
      }

      try {
        runtimeState = { ...runtimeState, pendingStartTabId: null };
        await startCaptureForTab(tabId);
        sendResponse({ ok: true });
      } catch (err) {
        runtimeState = {
          ...runtimeState,
          pendingStartTabId: tabId,
          needsToolbarAuth: true,
          error:
            'Click the Trinetra Ambient icon in Chrome’s top-right toolbar once to grant tab audio access.',
        };
        await pushStateToTab(tabId);
        sendResponse({
          ok: false,
          needsToolbarAuth: true,
          error: runtimeState.error,
        });
      }
    })();
    return true;
  }

  if (message.type === 'UI_SCAN_NOW') {
    (async () => {
      const tabId = sender.tab?.id;
      if (!tabId || runtimeState.activeTabId !== tabId) {
        runtimeState = {
          ...runtimeState,
          needsToolbarAuth: true,
          error:
            'Turn Ambient Guard ON (click the Trinetra toolbar icon once if needed) before scanning.',
        };
        if (tabId) await pushStateToTab(tabId);
        sendResponse({ ok: false, needsToolbarAuth: true });
        return;
      }
      try {
        await chrome.runtime.sendMessage({
          target: 'offscreen',
          type: 'OFFSCREEN_SCAN_NOW',
        });
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Scan failed.' });
      }
    })();
    return true;
  }

  if (message.type === 'UI_UPDATE_PREFS') {
    (async () => {
      const next = await savePrefs(message.prefs || {});
      try {
        await chrome.runtime.sendMessage({
          target: 'offscreen',
          type: 'OFFSCREEN_UPDATE_CONFIG',
          payload: next,
        });
      } catch {
        // Offscreen not active yet
      }
      sendResponse({ ok: true, prefs: next });
    })();
    return true;
  }

  if (message.type === 'UI_CHECK_HEALTH') {
    (async () => {
      const prefs = await getPrefs();
      const baseUrl = (prefs.backendUrl || 'http://localhost:8000').replace(/\/$/, '');
      try {
        const res = await fetch(`${baseUrl}/health`);
        const data = await res.json();
        sendResponse({ ok: res.ok, health: data });
      } catch {
        sendResponse({ ok: false, health: null });
      }
    })();
    return true;
  }

  if (message.type === 'UI_DOWNLOAD_PDF') {
    (async () => {
      const prefs = await getPrefs();
      const baseUrl = (prefs.backendUrl || 'http://localhost:8000').replace(/\/$/, '');
      const r = message.result;
      if (!r || !r.sha256_hash) {
        sendResponse({ ok: false, error: 'No verifiable evidence hash for this result.' });
        return;
      }
      try {
        const res = await fetch(`${baseUrl}/api/evidence-pdf`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            operation_id: r.operation_id,
            sha256_hash: r.sha256_hash,
            verdict: r.verdict,
            score: r.score ?? 0,
            overall_risk: r.overall_risk || 'medium',
            status_label: r.status_label || null,
            family_member_name: r.family_member_name || null,
            duration_seconds: r.duration_seconds || null,
            coercion_check: r.coercion_check || null,
            speaker_verification: r.speaker_verification || null,
            segments: r.segments || [],
            disclaimer: r.disclaimer,
            next_step: r.next_step,
          }),
        });
        if (!res.ok) {
          throw new Error(`PDF generation failed (HTTP ${res.status})`);
        }
        const buf = await res.arrayBuffer();
        const base64 = arrayBufferToBase64(buf);
        const filename = `trinetra-evidence-${r.sha256_hash.slice(0, 12)}.pdf`;
        sendResponse({ ok: true, base64, filename });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'PDF download failed.' });
      }
    })();
    return true;
  }

  // Messages from offscreen.js
  if (message.type === 'AMBIENT_STARTED') {
    runtimeState = {
      ...runtimeState,
      status: 'listening',
      verdictState: 'listening',
      error: '',
      needsToolbarAuth: false,
    };
    setBadge('ON', '#4f46e5');
    pushStateToTab(message.tabId || runtimeState.activeTabId);
    return false;
  }

  if (message.type === 'AMBIENT_TELEMETRY') {
    runtimeState = {
      ...runtimeState,
      level: message.level ?? 0,
      bufferedSeconds: message.bufferedSeconds ?? 0,
      status: message.isAnalyzing ? 'analyzing' : 'listening',
    };
    pushStateToTab(message.tabId || runtimeState.activeTabId);
    return false;
  }

  if (message.type === 'AMBIENT_ANALYZING') {
    runtimeState = {
      ...runtimeState,
      status: 'analyzing',
      verdictState: 'analyzing',
      error: '',
    };
    setBadge('...', '#2563eb');
    pushStateToTab(message.tabId || runtimeState.activeTabId);
    return false;
  }

  if (message.type === 'AMBIENT_RESULT') {
    const res = message.result;
    const vState = verdictStateFromResult(res);
    const chip = {
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      vState,
      score: typeof res?.score === 'number' ? res.score.toFixed(2) : 'N/A',
    };
    const nextTimeline = [chip, ...(runtimeState.rollingTimeline || [])].slice(0, 5);
    runtimeState = {
      ...runtimeState,
      status: 'listening',
      verdictState: vState,
      result: res,
      rollingTimeline: nextTimeline,
      error: '',
    };
    if (vState === 'suspicious') setBadge('RISK', '#e11d48');
    else if (vState === 'inconclusive') setBadge('?', '#d97706');
    else setBadge('OK', '#16a34a');

    pushStateToTab(message.tabId || runtimeState.activeTabId);
    return false;
  }

  if (message.type === 'AMBIENT_ERROR') {
    runtimeState = {
      ...runtimeState,
      status: runtimeState.activeTabId ? 'listening' : 'error',
      error: message.error || 'Ambient check failed.',
    };
    setBadge('ERR', '#e11d48');
    pushStateToTab(message.tabId || runtimeState.activeTabId);
    return false;
  }

  if (message.type === 'AMBIENT_STOPPED') {
    const prevTabId = message.tabId || runtimeState.activeTabId;
    runtimeState = {
      ...runtimeState,
      activeTabId: null,
      status: 'idle',
      verdictState: runtimeState.result
        ? verdictStateFromResult(runtimeState.result)
        : 'idle',
      level: 0,
      bufferedSeconds: 0,
    };
    setBadge('', '#0f172a');
    pushStateToTab(prevTabId);
    return false;
  }

  return false;
});
