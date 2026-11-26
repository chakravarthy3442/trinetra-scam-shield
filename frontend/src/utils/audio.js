/**
 * Format elapsed seconds as MM:SS for the microphone timer.
 */
export function formatTimer(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Convert an AudioBuffer into a mono 16-bit PCM WAV Blob.
 */
function audioBufferToWavBlob(audioBuffer) {
  const numChannels = 1;
  const sampleRate = audioBuffer.sampleRate;
  const length = audioBuffer.length;
  const buffer = new ArrayBuffer(44 + length * 2);
  const view = new DataView(buffer);

  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // Mix down to mono if stereo
  const channelData = audioBuffer.getChannelData(0);
  let mixed = channelData;
  if (audioBuffer.numberOfChannels > 1) {
    const ch1 = audioBuffer.getChannelData(1);
    mixed = new Float32Array(length);
    for (let i = 0; i < length; i += 1) {
      mixed[i] = (channelData[i] + ch1[i]) * 0.5;
    }
  }

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, length * 2, true);

  let offset = 44;
  for (let i = 0; i < length; i += 1) {
    const sample = Math.max(-1, Math.min(1, mixed[i]));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Convert a recorded browser Blob (WebM/MP4/OGG) to a clean PCM WAV File.
 * Falls back to the original Blob if Web Audio decoding is unsupported.
 */
export async function recordedBlobToFile(blob, baseName = 'recording') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      try {
        const arrayBuf = await blob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrayBuf);
        const wavBlob = audioBufferToWavBlob(decoded);
        return {
          file: new File([wavBlob], `${baseName}.wav`, { type: 'audio/wav' }),
          durationSeconds: decoded.duration,
        };
      } finally {
        await ctx.close().catch(() => {});
      }
    }
  } catch {
    // Fall back to original recorded blob
  }

  const ext = blob.type.includes('mp4')
    ? 'm4a'
    : blob.type.includes('ogg')
      ? 'ogg'
      : 'webm';
  return {
    file: new File([blob], `${baseName}.${ext}`, {
      type: blob.type || 'audio/webm',
    }),
    durationSeconds: null,
  };
}

/**
 * Best-effort client-side duration check for uploaded files.
 */
export function probeAudioDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const cleanup = () => URL.revokeObjectURL(url);

    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : null;
      cleanup();
      resolve(dur);
    };
    audio.onerror = () => {
      cleanup();
      resolve(null);
    };
    audio.src = url;
  });
}

/**
 * Extract normalized amplitude peaks (0.12..1.0) for interactive waveform visualization.
 */
export async function extractWaveformPeaks(file, barCount = 48) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx || !file) return null;
    const ctx = new AudioCtx();
    try {
      const arrayBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      const samples = decoded.getChannelData(0);
      const blockSize = Math.max(1, Math.floor(samples.length / barCount));
      const rawPeaks = [];
      let maxPeak = 0.001;

      for (let i = 0; i < barCount; i += 1) {
        const start = i * blockSize;
        const end = Math.min(samples.length, start + blockSize);
        let peak = 0;
        for (let j = start; j < end; j += 1) {
          const v = Math.abs(samples[j]);
          if (v > peak) peak = v;
        }
        rawPeaks.push(peak);
        if (peak > maxPeak) maxPeak = peak;
      }

      return {
        duration: decoded.duration,
        peaks: rawPeaks.map((p) => Math.max(0.14, Math.min(1, p / maxPeak))),
      };
    } finally {
      await ctx.close().catch(() => {});
    }
  } catch {
    return null;
  }
}

/**
 * Downsample any browser-decodable audio file (MP3/M4A/OGG/WebM) to a lightweight
 * 16 kHz mono WAV File (up to 25s) so backend speech-to-coercion works without ffmpeg.
 */
export async function encodeFileTo16kWav(file, maxSeconds = 25) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!AudioCtx || !OfflineCtx || !file) return null;

    const ctx = new AudioCtx();
    try {
      const arrayBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      const targetDur = Math.min(decoded.duration, maxSeconds);
      const targetFrames = Math.max(1, Math.floor(targetDur * 16000));
      const offline = new OfflineCtx(1, targetFrames, 16000);
      const src = offline.createBufferSource();
      src.buffer = decoded;
      src.connect(offline.destination);
      src.start(0);
      const rendered = await offline.startRendering();
      const wavBlob = audioBufferToWavBlob(rendered);
      return new File([wavBlob], 'stt-16k.wav', { type: 'audio/wav' });
    } finally {
      await ctx.close().catch(() => {});
    }
  } catch {
    return null;
  }
}
