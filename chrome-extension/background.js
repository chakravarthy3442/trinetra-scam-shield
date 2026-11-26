const OFFSCREEN_URL = 'offscreen.html';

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
    justification: 'Capture active tab audio for Scam Shield+ deepfake screening without closing on popup blur.',
  });
}

function setBadge(text, color) {
  chrome.action.setBadgeText({ text });
  if (color) {
    chrome.action.setBadgeBackgroundColor({ color });
  }
}

async function updateState(patch) {
  const current = await chrome.storage.local.get('shieldState');
  const next = { ...(current.shieldState || {}), ...patch };
  await chrome.storage.local.set({ shieldState: next });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'START_TAB_CAPTURE') {
    (async () => {
      try {
        await updateState({
          status: 'listening',
          elapsed: 0,
          autoStopSeconds: message.autoStopSeconds,
          error: '',
          result: null,
          tabTitle: message.tabTitle || 'Active Tab',
        });
        setBadge('REC', '#e11d48');

        await ensureOffscreenDocument();
        await chrome.runtime.sendMessage({
          target: 'offscreen',
          type: 'OFFSCREEN_START',
          payload: {
            streamId: message.streamId,
            autoStopSeconds: message.autoStopSeconds,
            backendUrl: message.backendUrl,
            familyMemberName: message.familyMemberName,
            speakerId: message.speakerId,
          },
        });
        sendResponse({ ok: true });
      } catch (err) {
        const errMsg = err?.message || 'Could not start tab capture.';
        await updateState({ status: 'error', error: errMsg });
        setBadge('ERR', '#e11d48');
        sendResponse({ ok: false, error: errMsg });
      }
    })();
    return true;
  }

  if (message.type === 'STOP_TAB_CAPTURE') {
    (async () => {
      try {
        await updateState({ status: 'analyzing' });
        setBadge('...', '#2563eb');
        await chrome.runtime.sendMessage({
          target: 'offscreen',
          type: 'OFFSCREEN_STOP',
        });
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Stop failed' });
      }
    })();
    return true;
  }

  if (message.type === 'OFFSCREEN_PROGRESS') {
    updateState({
      status: 'listening',
      elapsed: message.elapsed,
    });
    setBadge(`${message.elapsed}s`, '#e11d48');
    return false;
  }

  if (message.type === 'OFFSCREEN_ANALYZING') {
    updateState({ status: 'analyzing' });
    setBadge('...', '#2563eb');
    return false;
  }

  if (message.type === 'OFFSCREEN_RESULT') {
    const res = message.result;
    updateState({
      status: 'done',
      result: res,
      error: '',
    });
    if (res?.status_label === 'Suspicious / Needs Verification') {
      setBadge('RISK', '#e11d48');
    } else if (res?.status_label === 'Inconclusive') {
      setBadge('?', '#d97706');
    } else {
      setBadge('OK', '#16a34a');
    }
    return false;
  }

  if (message.type === 'OFFSCREEN_ERROR') {
    updateState({
      status: 'error',
      error: message.error || 'Analysis failed',
    });
    setBadge('ERR', '#e11d48');
    return false;
  }

  if (message.type === 'RESET_STATE') {
    updateState({
      status: 'idle',
      elapsed: 0,
      error: '',
      result: null,
    });
    setBadge('', '#0f172a');
    sendResponse({ ok: true });
    return true;
  }

  return false;
});
