const WINDOW_SECONDS = 12;
const MIN_ANALYZE_SECONDS = 4.2;

let activeStream = null;
let audioCtx = null;
let sourceNode = null;
let analyserNode = null;
let processorNode = null;
let silentGain = null;
let levelTimerId = null;

let sampleRate = 48000;
let ringCapacity = sampleRate * WINDOW_SECONDS;
let ringBuffer = new Float32Array(ringCapacity);
let ringWriteIdx = 0;
let totalSamplesCaptured = 0;
let samplesSinceLastAuto = 0;

let isRunning = false;
let isAnalyzing = false;
let currentConfig = {
  tabId: null,
  autoRolling: true,
  backendUrl: 'http://localhost:8000',
  transcript: '',
};

function stopPipeline() {
  isRunning = false;
  if (levelTimerId) {
    clearInterval(levelTimerId);
    levelTimerId = null;
  }
  try {
    if (processorNode) processorNode.disconnect();
  } catch {}
  try {
    if (analyserNode) analyserNode.disconnect();
  } catch {}
  try {
    if (sourceNode) sourceNode.disconnect();
  } catch {}
  try {
    if (silentGain) silentGain.disconnect();
  } catch {}

  processorNode = null;
  analyserNode = null;
  sourceNode = null;
  silentGain = null;

  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
  }
  if (activeStream) {
    activeStream.getTracks().forEach((t) => t.stop());
    activeStream = null;
  }
  ringWriteIdx = 0;
  totalSamplesCaptured = 0;
  samplesSinceLastAuto = 0;
}

function appendSamples(input) {
  for (let i = 0; i < input.length; i += 1) {
    ringBuffer[ringWriteIdx] = input[i];
    ringWriteIdx = (ringWriteIdx + 1) % ringCapacity;
  }
  totalSamplesCaptured += input.length;
  samplesSinceLastAuto += input.length;
}

function snapshotLastSeconds(seconds) {
  const maxAvailable = Math.min(totalSamplesCaptured, ringCapacity);
  const desired = Math.min(maxAvailable, Math.floor(sampleRate * seconds));
  const out = new Float32Array(desired);
  if (desired === 0) return out;

  const startIdx = (ringWriteIdx - desired + ringCapacity) % ringCapacity;
  if (startIdx + desired <= ringCapacity) {
    out.set(ringBuffer.subarray(startIdx, startIdx + desired));
  } else {
    const firstPart = ringCapacity - startIdx;
    out.set(ringBuffer.subarray(startIdx), 0);
    out.set(ringBuffer.subarray(0, desired - firstPart), firstPart);
  }
  return out;
}

function encodeMonoWavBlob(samples, rate) {
  const length = samples.length;
  const buffer = new ArrayBuffer(44 + length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, length * 2, true);

  let offset = 44;
  for (let i = 0; i < length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function notifyBg(type, extra = {}) {
  try {
    const res = chrome.runtime.sendMessage({
      type,
      tabId: currentConfig.tabId,
      ...extra,
    });
    if (res && typeof res.catch === 'function') {
      res.catch(() => {});
    }
  } catch {
    // Ignore when service worker is restarting
  }
}

async function runWindowAnalysis(reason) {
  if (!isRunning || isAnalyzing) return;

  const bufferedSeconds = Math.min(totalSamplesCaptured, ringCapacity) / sampleRate;
  if (bufferedSeconds < MIN_ANALYZE_SECONDS) {
    if (reason === 'manual') {
      notifyBg('AMBIENT_RESULT', {
        result: {
          inconclusive_local: true,
          status_label: 'Inconclusive',
          overall_risk: 'medium',
          verdict: 'inconclusive',
          score: null,
          duration_seconds: Number(bufferedSeconds.toFixed(2)),
          segments: [],
          ntfy_alert_sent: false,
          inconclusive_reason: `Only ${bufferedSeconds.toFixed(1)}s buffered so far. Let the meeting play for at least 5 seconds before scanning.`,
          disclaimer: 'Evidence, not 100% proof.',
          next_step: 'Do not send money yet. Ask for your family safe word and call back on their saved number.',
        },
      });
    }
    return;
  }

  isAnalyzing = true;
  samplesSinceLastAuto = 0;
  notifyBg('AMBIENT_ANALYZING');

  try {
    const samples = snapshotLastSeconds(WINDOW_SECONDS);
    const wavBlob = encodeMonoWavBlob(samples, sampleRate);
    const durationSeconds = samples.length / sampleRate;

    const baseUrl = (currentConfig.backendUrl || 'http://localhost:8000').replace(/\/$/, '');
    const formData = new FormData();
    formData.append('file', wavBlob, 'ambient-12s.wav');
    formData.append('source', 'chrome_ambient');
    if (currentConfig.transcript && currentConfig.transcript.trim()) {
      formData.append('transcript', currentConfig.transcript.trim());
    }

    const resp = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      body: formData,
    });

    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      const detail = (data && data.detail) || `Backend returned HTTP ${resp.status}`;
      if (/longer than 4 seconds|too short|noisy|insufficient speech/i.test(detail)) {
        notifyBg('AMBIENT_RESULT', {
          result: {
            inconclusive_local: true,
            status_label: 'Inconclusive',
            overall_risk: 'medium',
            verdict: 'inconclusive',
            score: null,
            duration_seconds: Number(durationSeconds.toFixed(2)),
            segments: [],
            ntfy_alert_sent: false,
            inconclusive_reason: detail,
            disclaimer: 'Evidence, not 100% proof.',
            next_step: 'Do not send money yet. Ask for your family safe word and call back on their saved number.',
          },
        });
        return;
      }
      throw new Error(detail);
    }

    notifyBg('AMBIENT_RESULT', { result: data });
  } catch (err) {
    notifyBg('AMBIENT_ERROR', {
      error: err?.message || 'Failed to analyze ambient audio.',
    });
  } finally {
    isAnalyzing = false;
  }
}

async function startAmbientCapture(payload) {
  stopPipeline();
  currentConfig = { ...currentConfig, ...payload };

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: payload.streamId,
      },
    },
    video: false,
  });

  activeStream = stream;
  const Ctx = AudioContext || webkitAudioContext;
  audioCtx = new Ctx();
  sampleRate = audioCtx.sampleRate || 48000;
  ringCapacity = sampleRate * WINDOW_SECONDS;
  ringBuffer = new Float32Array(ringCapacity);
  ringWriteIdx = 0;
  totalSamplesCaptured = 0;
  samplesSinceLastAuto = 0;

  sourceNode = audioCtx.createMediaStreamSource(stream);
  // Pass-through so user continues hearing Google Meet / Zoom / tab audio normally
  sourceNode.connect(audioCtx.destination);

  analyserNode = audioCtx.createAnalyser();
  analyserNode.fftSize = 256;
  sourceNode.connect(analyserNode);

  processorNode = audioCtx.createScriptProcessor(4096, 1, 1);
  silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;

  processorNode.onaudioprocess = (event) => {
    if (!isRunning) return;
    const channelData = event.inputBuffer.getChannelData(0);
    appendSamples(channelData);

    if (
      currentConfig.autoRolling &&
      !isAnalyzing &&
      samplesSinceLastAuto >= sampleRate * WINDOW_SECONDS
    ) {
      runWindowAnalysis('auto');
    }
  };

  sourceNode.connect(processorNode);
  processorNode.connect(silentGain);
  silentGain.connect(audioCtx.destination);

  isRunning = true;
  isAnalyzing = false;

  const freqData = new Uint8Array(analyserNode.frequencyBinCount);
  levelTimerId = setInterval(() => {
    if (!isRunning || !analyserNode) return;
    analyserNode.getByteFrequencyData(freqData);
    let sum = 0;
    for (let i = 0; i < freqData.length; i += 1) {
      sum += freqData[i];
    }
    const level = Math.min(100, Math.round(((sum / freqData.length) / 110) * 100));
    const bufferedSeconds = Math.min(
      WINDOW_SECONDS,
      Number((Math.min(totalSamplesCaptured, ringCapacity) / sampleRate).toFixed(1))
    );
    notifyBg('AMBIENT_TELEMETRY', { level, bufferedSeconds, isAnalyzing });
  }, 180);

  stream.getAudioTracks().forEach((track) => {
    track.onended = () => {
      stopPipeline();
      notifyBg('AMBIENT_STOPPED');
    };
  });

  notifyBg('AMBIENT_STARTED');
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen') return false;

  if (msg.type === 'OFFSCREEN_START_AMBIENT') {
    startAmbientCapture(msg.payload)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => {
        stopPipeline();
        const errMsg = err?.message || 'Could not start tab audio capture.';
        notifyBg('AMBIENT_ERROR', { error: errMsg });
        sendResponse({ ok: false, error: errMsg });
      });
    return true;
  }
  if (msg.type === 'OFFSCREEN_UPDATE_CONFIG') {
    currentConfig = { ...currentConfig, ...(msg.payload || {}) };
    sendResponse({ ok: true });
    return false;
  }
  if (msg.type === 'OFFSCREEN_SCAN_NOW') {
    runWindowAnalysis('manual');
    sendResponse({ ok: true });
    return false;
  }
  if (msg.type === 'OFFSCREEN_STOP_AMBIENT') {
    stopPipeline();
    notifyBg('AMBIENT_STOPPED');
    sendResponse({ ok: true });
    return false;
  }
  return false;
});
