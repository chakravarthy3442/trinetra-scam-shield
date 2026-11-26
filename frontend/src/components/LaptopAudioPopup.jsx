import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Laptop,
  Loader2,
  MonitorSpeaker,
  Radio,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { formatTimer, recordedBlobToFile } from '../utils/audio';

const AUTO_CAPTURE_SECONDS = 12;

export default function LaptopAudioPopup({
  isOpen,
  onClose,
  onCapturedAndAnalyze,
  analyzing,
}) {
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [autoStop12s, setAutoStop12s] = useState(true);
  const [audioLevel, setAudioLevel] = useState(0);
  const [error, setError] = useState('');

  const fullStreamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const levelRafRef = useRef(null);
  const audioCtxRef = useRef(null);
  const autoStopTriggeredRef = useRef(false);

  const cleanupCapture = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (levelRafRef.current) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (fullStreamRef.current) {
      fullStreamRef.current.getTracks().forEach((track) => track.stop());
      fullStreamRef.current = null;
    }
    setAudioLevel(0);
  };

  useEffect(() => {
    if (!isOpen) {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      cleanupCapture();
      setListening(false);
      setProcessing(false);
      setElapsedSeconds(0);
      setError('');
    }
    return () => {
      cleanupCapture();
    };
  }, [isOpen]);

  const stopAndAnalyze = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      setProcessing(true);
      recorderRef.current.stop();
    }
  };

  const startListening = async () => {
    setError('');
    autoStopTriggeredRef.current = false;

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError(
        'Direct laptop audio capture requires desktop Chrome or Edge. On mobile, use Record from Microphone or Upload Audio.'
      );
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        systemAudio: 'include',
      });

      const audioTracks = displayStream.getAudioTracks();
      if (!audioTracks || audioTracks.length === 0) {
        displayStream.getTracks().forEach((t) => t.stop());
        setError(
          'No audio track detected! Pick a Browser Tab or Entire Screen and turn ON "Share tab audio" or "Share system audio".'
        );
        return;
      }

      fullStreamRef.current = displayStream;

      // Record only the captured audio tracks
      const audioOnlyStream = new MediaStream(audioTracks);

      // Set up live audio level meter so user sees audio flowing
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(audioOnlyStream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);

          const updateLevel = () => {
            analyser.getByteFrequencyData(dataArray);
            let sum = 0;
            for (let i = 0; i < dataArray.length; i += 1) {
              sum += dataArray[i];
            }
            const avg = sum / dataArray.length;
            setAudioLevel(Math.min(100, Math.round((avg / 128) * 100)));
            levelRafRef.current = requestAnimationFrame(updateLevel);
          };
          levelRafRef.current = requestAnimationFrame(updateLevel);
        }
      } catch {
        // Level meter is cosmetic; ignore if blocked
      }

      const mimeCandidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
      ];
      const supportedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
      const recorder = supportedMime
        ? new MediaRecorder(audioOnlyStream, { mimeType: supportedMime })
        : new MediaRecorder(audioOnlyStream);

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      // If the user stops sharing from browser's native bar, process what we captured
      audioTracks[0].onended = () => {
        if (recorder.state !== 'inactive') {
          setProcessing(true);
          recorder.stop();
        }
      };

      const startedAt = Date.now();
      recorder.onstop = async () => {
        const finalElapsed = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        cleanupCapture();
        setListening(false);

        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });

        if (blob.size === 0) {
          setProcessing(false);
          setError('No audio was captured. Make sure audio is actively playing and try again.');
          return;
        }

        try {
          const { file, durationSeconds } = await recordedBlobToFile(blob, 'laptop-live-audio');
          setProcessing(false);
          onClose();
          await onCapturedAndAnalyze(file, durationSeconds ?? finalElapsed);
        } catch (err) {
          setProcessing(false);
          setError(err.message || 'Could not process captured audio.');
        }
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setListening(true);
      setElapsedSeconds(0);

      timerRef.current = setInterval(() => {
        const secs = Math.floor((Date.now() - startedAt) / 1000);
        setElapsedSeconds(secs);
        if (autoStop12s && secs >= AUTO_CAPTURE_SECONDS && !autoStopTriggeredRef.current) {
          autoStopTriggeredRef.current = true;
          stopAndAnalyze();
        }
      }, 250);
    } catch (err) {
      cleanupCapture();
      setListening(false);
      if (err?.name === 'NotAllowedError') {
        setError('Capture cancelled. Click Start Listening and choose a tab or screen with audio shared.');
      } else {
        setError(err?.message || 'Could not start laptop audio capture.');
      }
    }
  };

  if (!isOpen) return null;

  const progressPct = autoStop12s
    ? Math.min(100, Math.round((elapsedSeconds / AUTO_CAPTURE_SECONDS) * 100))
    : Math.min(100, Math.round((elapsedSeconds / 10) * 100));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="laptop-listener-title"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Popup Header */}
        <div className="flex items-center justify-between bg-slate-900 px-4 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600">
              <MonitorSpeaker className="h-4 w-4" />
            </div>
            <div>
              <h2 id="laptop-listener-title" className="text-sm font-bold leading-tight">
                Live Laptop Audio Listener
              </h2>
              <p className="text-[11px] text-slate-300">
                Capture & auto-analyze playing video/calls directly
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={processing}
            onClick={onClose}
            aria-label="Close popup"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          {!listening && !processing && (
            <>
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-3 text-xs text-indigo-950">
                <p className="font-semibold">How it works (no file upload needed):</p>
                <ol className="mt-1.5 list-inside list-decimal space-y-1 text-indigo-900">
                  <li>Play the video, YouTube clip, or call audio on your laptop.</li>
                  <li>
                    Click <strong>Start Listening</strong> below and select that{' '}
                    <strong>Browser Tab</strong> (or <strong>Entire Screen</strong>).
                  </li>
                  <li>
                    Make sure <strong>&ldquo;Also share tab/system audio&rdquo;</strong> is turned{' '}
                    <strong>ON</strong>.
                  </li>
                </ol>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                <div>
                  <span className="font-semibold text-slate-800">
                    Auto-stop & analyze after {AUTO_CAPTURE_SECONDS}s
                  </span>
                  <p className="text-[11px] text-slate-500">
                    Captures 12s of clean speech, then runs DetectifAI automatically
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={autoStop12s}
                  onChange={(e) => setAutoStop12s(e.target.checked)}
                  className="h-4 w-4 accent-indigo-600"
                />
              </label>

              <button
                type="button"
                disabled={analyzing}
                onClick={startListening}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-50"
              >
                <Laptop className="h-4 w-4" />
                Start Listening to Laptop Audio
              </button>
            </>
          )}

          {listening && (
            <div className="rounded-xl border-2 border-indigo-300 bg-indigo-50 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Radio className="h-4 w-4 animate-pulse text-rose-600" />
                  <span className="text-sm font-bold text-slate-900">
                    Listening to Laptop Audio...
                  </span>
                </div>
                <span className="font-mono text-xl font-bold text-indigo-700">
                  {formatTimer(elapsedSeconds)}
                </span>
              </div>

              {/* Live input level meter */}
              <div className="mt-3 space-y-1">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <Volume2 className="h-3.5 w-3.5 text-indigo-600" />
                    Live Audio Level
                  </span>
                  <span>{audioLevel > 5 ? 'Audio detected' : 'Waiting for sound...'}</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-white">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-100"
                    style={{ width: `${Math.max(4, audioLevel)}%` }}
                  />
                </div>
              </div>

              {/* Progress toward 12s / 10s goal */}
              <div className="mt-3">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-indigo-200">
                  <div
                    className="h-full bg-indigo-600 transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-slate-700">
                  {autoStop12s
                    ? `Auto-analyzing in ${Math.max(0, AUTO_CAPTURE_SECONDS - elapsedSeconds)}s — or stop manually once > 4s.`
                    : elapsedSeconds <= 4
                      ? 'Keep playing audio (> 4s minimum, 10s+ recommended)...'
                      : `${elapsedSeconds}s captured — click Stop & Analyze Now whenever ready.`}
                </p>
              </div>

              <button
                type="button"
                onClick={stopAndAnalyze}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-rose-700"
              >
                <Square className="h-4 w-4 fill-current" />
                Stop & Analyze Now
              </button>
            </div>
          )}

          {processing && (
            <div className="flex flex-col items-center justify-center gap-2 py-6 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
              <p className="text-sm font-semibold text-slate-800">
                Preparing captured audio for DetectifAI...
              </p>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
              <Activity className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
