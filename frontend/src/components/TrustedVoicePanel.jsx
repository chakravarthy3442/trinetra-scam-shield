import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Mic,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { enrollTrustedVoice } from '../utils/api';
import { formatTimer, recordedBlobToFile } from '../utils/audio';

export default function TrustedVoicePanel({
  enrolledVoices,
  selectedSpeakerId,
  onSelectSpeaker,
  onVoiceEnrolled,
  onRemoveVoice,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [sampleFile, setSampleFile] = useState(null);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollStatus, setEnrollStatus] = useState(null);
  const [error, setError] = useState('');

  const fileRef = useRef(null);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const chunksRef = useRef([]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const startSampleRecording = async () => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Microphone recording not supported in this browser. Upload a voice clip instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const { file } = await recordedBlobToFile(blob, 'trusted-voice-sample');
        setSampleFile(file);
        setIsRecording(false);
      };
      recorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setElapsed(0);
      const started = Date.now();
      timerRef.current = setInterval(() => {
        setElapsed(Math.floor((Date.now() - started) / 1000));
      }, 250);
    } catch {
      setError('Could not access microphone for enrollment.');
    }
  };

  const stopSampleRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleEnroll = async (e) => {
    e.preventDefault();
    setError('');
    setEnrollStatus(null);

    if (!displayName.trim()) {
      setError('Enter a name for this trusted person (e.g., Appa).');
      return;
    }
    if (!sampleFile) {
      setError('Upload or record a reference voice sample (10+ seconds recommended).');
      return;
    }

    setEnrolling(true);
    try {
      const res = await enrollTrustedVoice({
        file: sampleFile,
        displayName: displayName.trim(),
      });
      onVoiceEnrolled(res);
      setEnrollStatus(
        `Enrolled "${res.display_name}" (${res.speaker_id})${
          res.samples ? ` • ${res.samples} sample(s)` : ''
        }`
      );
      setDisplayName('');
      setSampleFile(null);
    } catch (err) {
      setError(err.message || 'Voice enrollment failed.');
    } finally {
      setEnrolling(false);
    }
  };

  const selectedVoice = enrolledVoices.find((v) => v.speaker_id === selectedSpeakerId);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left sm:px-5"
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-900">
                Trusted Voice Check (Eidos)
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                Optional
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {selectedVoice
                ? `Matching against: ${selectedVoice.display_name}`
                : 'Enroll or select a family member voiceprint to verify caller identity'}
            </p>
          </div>
        </div>
        {isOpen ? (
          <ChevronUp className="h-5 w-5 shrink-0 text-slate-400" />
        ) : (
          <ChevronDown className="h-5 w-5 shrink-0 text-slate-400" />
        )}
      </button>

      {isOpen && (
        <div className="border-t border-slate-100 px-4 pb-4 pt-3 sm:px-5">
          {/* Select existing enrolled voice */}
          <div className="mb-4">
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Compare incoming audio against enrolled voice
            </label>
            {enrolledVoices.length === 0 ? (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                No trusted voices enrolled yet. Enroll a reference voice below (e.g., &ldquo;Appa&rdquo;).
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onSelectSpeaker('', '')}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    !selectedSpeakerId
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  None (Deepfake check only)
                </button>
                {enrolledVoices.map((voice) => {
                  const active = selectedSpeakerId === voice.speaker_id;
                  return (
                    <div
                      key={voice.speaker_id}
                      className={`inline-flex items-center gap-1 rounded-full border pl-3 pr-1.5 py-1 text-xs font-semibold transition ${
                        active
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-slate-200 bg-indigo-50/50 text-slate-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectSpeaker(voice.speaker_id, voice.display_name)}
                      >
                        {voice.display_name}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveVoice(voice.speaker_id)}
                        aria-label={`Remove ${voice.display_name}`}
                        className={`rounded-full p-0.5 ${
                          active ? 'hover:bg-indigo-500 text-indigo-100' : 'hover:bg-slate-200 text-slate-400'
                        }`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Enroll new reference voice */}
          <form onSubmit={handleEnroll} className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <UserPlus className="h-4 w-4 text-indigo-600" />
              Enroll a New Trusted Voice
            </div>

            <div className="space-y-2.5">
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder='Person name (e.g., "Appa")'
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />

              {!isRecording ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload Sample
                  </button>
                  <button
                    type="button"
                    onClick={startSampleRecording}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    Record Sample
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".wav,.mp3,.m4a,.ogg,.webm,audio/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setSampleFile(f);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-xl border border-rose-300 bg-rose-50 px-3 py-2">
                  <span className="text-xs font-semibold text-rose-800">
                    Recording sample... {formatTimer(elapsed)} (aim 10s+)
                  </span>
                  <button
                    type="button"
                    onClick={stopSampleRecording}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    Stop
                  </button>
                </div>
              )}

              {sampleFile && !isRecording && (
                <p className="truncate text-xs font-medium text-slate-600">
                  Sample ready: <span className="text-slate-900">{sampleFile.name}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={enrolling || isRecording}
                className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
              >
                {enrolling ? 'Enrolling Voiceprint...' : 'Enroll Voice (POST /api/enroll)'}
              </button>
            </div>

            {error && (
              <p className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
                {error}
              </p>
            )}
            {enrollStatus && (
              <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                {enrollStatus}
              </p>
            )}
          </form>
        </div>
      )}
    </section>
  );
}
