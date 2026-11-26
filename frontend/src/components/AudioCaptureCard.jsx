import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FileAudio,
  MessageSquareWarning,
  Mic,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { formatTimer, probeAudioDuration, recordedBlobToFile } from '../utils/audio';

const ACCEPTED_TYPES = '.wav,.mp3,.m4a,.ogg,.webm,audio/*';
const WAVEFORM_BARS = 18;
const TARGET_SECONDS = 12;

export default function AudioCaptureCard({
  selectedFile,
  audioDuration,
  previewUrl,
  audioElementRef,
  onSelectAudio,
  onClearAudio,
  familyMemberName,
  onFamilyMemberNameChange,
  transcript,
  onTranscriptChange,
  disabled,
}) {
  const fileInputRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const audioCtxRef = useRef(null);
  const waveformRafRef = useRef(null);
  const speechRecRef = useRef(null);

  const [isRecording, setIsRecording] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [waveformLevels, setWaveformLevels] = useState(() =>
    Array(WAVEFORM_BARS).fill(12)
  );
  const [micError, setMicError] = useState('');
  const [showContext, setShowContext] = useState(false);
  const [liveSpeechActive, setLiveSpeechActive] = useState(false);

  const stopWaveformMonitor = () => {
    if (waveformRafRef.current) {
      cancelAnimationFrame(waveformRafRef.current);
      waveformRafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setWaveformLevels(Array(WAVEFORM_BARS).fill(12));
  };

  const stopSpeechRecognition = () => {
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore stop errors
      }
      speechRecRef.current = null;
    }
    setLiveSpeechActive(false);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      stopWaveformMonitor();
      stopSpeechRecognition();
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const loadSelectedFile = async (file) => {
    if (!file) return;
    setMicError('');
    const dur = await probeAudioDuration(file);
    onSelectAudio(file, dur);
  };

  const handleFileChange = async (event) => {
    const file = event.target.files?.[0];
    await loadSelectedFile(file);
    event.target.value = '';
  };

  const handleDrop = async (event) => {
    event.preventDefault();
    setIsDragging(false);
    if (disabled || isRecording) return;
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      await loadSelectedFile(file);
    }
  };

  const startWaveformMonitor = (stream) => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      const bins = new Uint8Array(analyser.frequencyBinCount);
      const updateBars = () => {
        analyser.getByteFrequencyData(bins);
        const step = Math.max(1, Math.floor(bins.length / WAVEFORM_BARS));
        const next = [];
        for (let i = 0; i < WAVEFORM_BARS; i += 1) {
          const raw = bins[Math.min(bins.length - 1, i * step)] || 0;
          next.push(Math.max(12, Math.min(100, Math.round((raw / 220) * 100))));
        }
        setWaveformLevels(next);
        waveformRafRef.current = requestAnimationFrame(updateBars);
      };
      waveformRafRef.current = requestAnimationFrame(updateBars);
    } catch {
      // Optional visual meter
    }
  };

  const startRecording = async () => {
    setMicError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicError(
        'Microphone recording is not supported in this browser. Please upload an audio file instead.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeCandidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const supportedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        stopWaveformMonitor();
        stopSpeechRecognition();
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;

        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        const { file, durationSeconds } = await recordedBlobToFile(blob, 'mic-check');
        onSelectAudio(file, durationSeconds ?? elapsedSeconds);
        setIsRecording(false);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setElapsedSeconds(0);
      startWaveformMonitor(stream);

      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SpeechRec) {
        try {
          const rec = new SpeechRec();
          rec.continuous = true;
          rec.interimResults = false;
          rec.lang = 'en-IN';
          rec.onresult = (evt) => {
            let captured = '';
            for (let i = evt.resultIndex; i < evt.results.length; i += 1) {
              if (evt.results[i].isFinal) {
                captured += `${evt.results[i][0].transcript} `;
              }
            }
            const trimmed = captured.trim();
            if (trimmed) {
              setShowContext(true);
              onTranscriptChange((prev) => (prev ? `${prev} ${trimmed}` : trimmed));
            }
          };
          rec.onerror = () => setLiveSpeechActive(false);
          rec.onend = () => setLiveSpeechActive(false);
          rec.start();
          speechRecRef.current = rec;
          setLiveSpeechActive(true);
        } catch {
          setLiveSpeechActive(false);
        }
      }

      const startedAt = Date.now();
      timerRef.current = setInterval(() => {
        setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
      }, 250);
    } catch (err) {
      stopWaveformMonitor();
      setMicError(
        err?.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow mic access or upload an audio file.'
          : 'Could not access microphone. Please check permissions or upload a file.'
      );
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  // Circular 12s target ring math
  const ringRadius = 22;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringRatio = Math.min(1, elapsedSeconds / TARGET_SECONDS);
  const ringOffset = ringCircumference * (1 - ringRatio);

  return (
    <section
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled && !isRecording) setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={`rounded-2xl border bg-white p-4 shadow-sm transition sm:p-5 ${
        isDragging ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-200/90'
      }`}
    >
      <div className="mb-3.5">
        <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600">
          Step 1 · Capture or Upload
        </span>
        <h2 className="mt-1.5 text-base font-bold text-slate-900">
          Check a Suspicious Voice Call
        </h2>
        <p className="text-xs text-slate-500">
          Record live speech (aim for 12s) or upload a voice note (drag &amp; drop supported).
        </p>
      </div>

      {/* Two oversized tactile primary actions */}
      {!isRecording ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={disabled}
            onClick={startRecording}
            className="flex min-h-[72px] items-center justify-center gap-3 rounded-2xl border-2 border-blue-600 bg-blue-600 px-4 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700 active:scale-[0.99] disabled:opacity-50"
          >
            <Mic className="h-6 w-6 shrink-0" />
            <div className="text-left">
              <div className="text-sm leading-tight">Record Voice Check</div>
              <div className="mt-0.5 text-[11px] font-normal text-blue-100">
                12s target · Live waveform
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[72px] items-center justify-center gap-3 rounded-2xl border-2 border-slate-300 bg-slate-50 px-4 py-3.5 text-sm font-bold text-slate-900 transition hover:border-slate-400 hover:bg-slate-100 active:scale-[0.99] disabled:opacity-50"
          >
            <Upload className="h-6 w-6 shrink-0 text-slate-700" />
            <div className="text-left">
              <div className="text-sm leading-tight">Upload Voice Note</div>
              <div className="mt-0.5 text-[11px] font-normal text-slate-500">
                WAV, MP3, M4A, OGG, WebM
              </div>
            </div>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_TYPES}
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
      ) : (
        <div className="rounded-2xl border-2 border-rose-300 bg-rose-50/90 p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {/* 12s Target Ring */}
              <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
                <svg className="h-14 w-14 -rotate-90" viewBox="0 0 56 56">
                  <circle
                    cx="28"
                    cy="28"
                    r={ringRadius}
                    fill="none"
                    stroke="#fecdd3"
                    strokeWidth="5"
                  />
                  <circle
                    cx="28"
                    cy="28"
                    r={ringRadius}
                    fill="none"
                    stroke={elapsedSeconds >= TARGET_SECONDS ? '#059669' : '#e11d48'}
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    className="transition-all duration-300"
                  />
                </svg>
                <span className="absolute font-mono text-xs font-extrabold text-slate-900">
                  {elapsedSeconds}s
                </span>
              </div>

              <div>
                <div className="flex items-center gap-2">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-500 opacity-75" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-600" />
                  </span>
                  <span className="text-sm font-bold text-rose-950">Recording Voice Check</span>
                </div>
                <p className="mt-0.5 text-xs font-medium text-rose-900">
                  {elapsedSeconds <= 4
                    ? 'Speak clearly — clips <= 4s are Inconclusive'
                    : elapsedSeconds < TARGET_SECONDS
                      ? `Keep going to ${TARGET_SECONDS}s for best confidence`
                      : '12s target reached — stop whenever ready!'}
                </p>
              </div>
            </div>

            <span className="font-mono text-lg font-bold text-rose-700">
              {formatTimer(elapsedSeconds)}
            </span>
          </div>

          {/* Live animated audio waveform meter */}
          <div
            className="mt-3 flex h-11 items-end justify-between gap-1 rounded-xl bg-white/85 px-2.5 py-2"
            aria-label="Live microphone waveform"
          >
            {waveformLevels.map((level, idx) => (
              <span
                key={idx}
                className="w-full rounded-full bg-rose-500 transition-[height] duration-75"
                style={{ height: `${level}%` }}
              />
            ))}
          </div>

          {liveSpeechActive && (
            <p className="mt-2 text-[11px] font-medium text-indigo-700">
              Live speech check active — spoken urgency/scam phrases are captured automatically.
            </p>
          )}

          <button
            type="button"
            onClick={stopRecording}
            className="mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-rose-700 active:scale-[0.99]"
          >
            <Square className="h-4 w-4 fill-current" />
            Stop &amp; Use Recording
          </button>
        </div>
      )}

      {micError && (
        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {micError}
        </p>
      )}

      {/* Selected file preview */}
      {selectedFile && !isRecording && (
        <div className="mt-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                <FileAudio className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-800">{selectedFile.name}</p>
                <p className="text-xs text-slate-500">
                  {(selectedFile.size / 1024).toFixed(1)} KB
                  {typeof audioDuration === 'number' && (
                    <span
                      className={`ml-2 font-medium ${
                        audioDuration <= 4 ? 'text-slate-600' : 'text-emerald-700'
                      }`}
                    >
                      • {audioDuration.toFixed(1)}s
                      {audioDuration <= 4 ? ' (short — will score Inconclusive)' : ''}
                    </span>
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={onClearAudio}
              aria-label="Remove audio"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {previewUrl && (
            <audio ref={audioElementRef} controls src={previewUrl} className="mt-2.5 h-9 w-full" />
          )}
        </div>
      )}

      {/* Caller / Family member name + optional coercion text */}
      <div className="mt-4 space-y-3 border-t border-slate-100 pt-3.5">
        <div>
          <label
            htmlFor="family-member-name"
            className="mb-1 block text-xs font-semibold text-slate-700"
          >
            Who do they claim to be? <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input
            id="family-member-name"
            type="text"
            value={familyMemberName}
            onChange={(e) => onFamilyMemberNameChange(e.target.value)}
            placeholder="e.g., Appa, Amma, Cousin Rahul"
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowContext((v) => !v)}
            className="flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <MessageSquareWarning className="h-3.5 w-3.5 text-amber-600" />
            Add what the caller said (optional coercion check)
            {showContext ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {showContext && (
            <textarea
              rows={2}
              value={transcript}
              onChange={(e) => onTranscriptChange(e.target.value)}
              placeholder='e.g., "I am in an accident, send UPI urgently and do not tell anyone"'
              className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          )}
        </div>
      </div>
    </section>
  );
}
