let activeStream = null;
let audioCtx = null;
let recorder = null;
let chunks = [];
let timerId = null;
let currentConfig = null;

function stopHardware() {
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
  }
  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
  }
  if (activeStream) {
    activeStream.getTracks().forEach((t) => t.stop());
    activeStream = null;
  }
}

function audioBufferToWavBlob(audioBuffer) {
  const numChannels = 1;
  const sampleRate = audioBuffer.sampleRate;
  const length = audioBuffer.length;
  const buffer = new ArrayBuffer(44 + length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  const ch0 = audioBuffer.getChannelData(0);
  let mono = ch0;
  if (audioBuffer.numberOfChannels > 1) {
    const ch1 = audioBuffer.getChannelData(1);
    mono = new Float32Array(length);
    for (let i = 0; i < length; i += 1) {
      mono[i] = (ch0[i] + ch1[i]) * 0.5;
    }
  }

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, length * 2, true);

  let offset = 44;
  for (let i = 0; i < length; i += 1) {
    const s = Math.max(-1, Math.min(1, mono[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

async function convertBlobToWav(blob) {
  const Ctx = AudioContext || webkitAudioContext;
  const ctx = new Ctx();
  try {
    const buf = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(buf);
    return {
      wavBlob: audioBufferToWavBlob(decoded),
      durationSeconds: decoded.duration,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function analyzeCapturedBlob(rawBlob, elapsedSeconds) {
  chrome.runtime.sendMessage({ type: 'OFFSCREEN_ANALYZING' });

  let uploadBlob = rawBlob;
  let filename = 'tab-capture.webm';
  let durationSeconds = elapsedSeconds;

  try {
    const converted = await convertBlobToWav(rawBlob);
    uploadBlob = converted.wavBlob;
    filename = 'tab-capture.wav';
    durationSeconds = converted.durationSeconds;
  } catch {
    // Fallback to raw WebM if decode fails
  }

  if (durationSeconds <= 4.0) {
    chrome.runtime.sendMessage({
      type: 'OFFSCREEN_RESULT',
      result: {
        inconclusive_local: true,
        status_label: 'Inconclusive',
        overall_risk: 'medium',
        verdict: 'inconclusive',
        score: null,
        duration_seconds: Number(durationSeconds.toFixed(2)),
        segments: [],
        ntfy_alert_sent: false,
        inconclusive_reason: `Captured clip was ${durationSeconds.toFixed(1)}s (4s or shorter). Listen for 10+ seconds of speech.`,
        disclaimer: 'A score is evidence, not 100% proof.',
        next_step: 'Do not send money yet. Ask for your family safe word and call back on their saved number.',
      },
    });
    return;
  }

  const baseUrl = (currentConfig?.backendUrl || 'http://localhost:8000').replace(/\/$/, '');
  const formData = new FormData();
  formData.append('file', uploadBlob, filename);
  if (currentConfig?.familyMemberName) {
    formData.append('family_member_name', currentConfig.familyMemberName);
  }
  if (currentConfig?.speakerId) {
    formData.append('speaker_id', currentConfig.speakerId);
  }

  const resp = await fetch(`${baseUrl}/api/analyze`, {
    method: 'POST',
    body: formData,
  });

  const data = await resp.json().catch(() => null);
  if (!resp.ok) {
    const detail = (data && data.detail) || `Backend returned HTTP ${resp.status}`;
    if (/longer than 4 seconds|too short|noisy|insufficient speech/i.test(detail)) {
      chrome.runtime.sendMessage({
        type: 'OFFSCREEN_RESULT',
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
          disclaimer: 'A score is evidence, not 100% proof.',
          next_step: 'Do not send money yet. Ask for your family safe word and call back on their saved number.',
        },
      });
      return;
    }
    throw new Error(detail);
  }

  chrome.runtime.sendMessage({ type: 'OFFSCREEN_RESULT', result: data });
}

async function startCapture(payload) {
  stopHardware();
  currentConfig = payload;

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

  // Keep tab audio audible to the user while capturing
  const Ctx = AudioContext || webkitAudioContext;
  audioCtx = new Ctx();
  const source = audioCtx.createMediaStreamSource(stream);
  source.connect(audioCtx.destination);

  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus'
    : 'audio/webm';
  recorder = new MediaRecorder(stream, { mimeType: mime });
  chunks = [];

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const startedAt = Date.now();
  recorder.onstop = async () => {
    const elapsed = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    stopHardware();
    const rawBlob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
    if (rawBlob.size === 0) {
      chrome.runtime.sendMessage({
        type: 'OFFSCREEN_ERROR',
        error: 'No audio captured from the tab. Make sure audio is playing.',
      });
      return;
    }
    try {
      await analyzeCapturedBlob(rawBlob, elapsed);
    } catch (err) {
      chrome.runtime.sendMessage({
        type: 'OFFSCREEN_ERROR',
        error: err?.message || 'Failed to analyze captured tab audio.',
      });
    }
  };

  recorder.start(250);

  const autoSecs = Number(payload.autoStopSeconds || 0);
  timerId = setInterval(() => {
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    chrome.runtime.sendMessage({ type: 'OFFSCREEN_PROGRESS', elapsed });
    if (autoSecs > 0 && elapsed >= autoSecs && recorder && recorder.state === 'recording') {
      recorder.stop();
    }
  }, 400);
}

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.target !== 'offscreen') return false;

  if (msg.type === 'OFFSCREEN_START') {
    startCapture(msg.payload).catch((err) => {
      stopHardware();
      chrome.runtime.sendMessage({
        type: 'OFFSCREEN_ERROR',
        error: err?.message || 'Tab audio capture failed.',
      });
    });
  } else if (msg.type === 'OFFSCREEN_STOP') {
    if (recorder && recorder.state === 'recording') {
      recorder.stop();
    } else {
      stopHardware();
    }
  }
  return false;
});
