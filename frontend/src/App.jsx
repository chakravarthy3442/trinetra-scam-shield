import { useEffect, useRef, useState } from 'react';
import { Bell, Loader2, MonitorSpeaker, Shield, Sparkles } from 'lucide-react';
import AudioCaptureCard from './components/AudioCaptureCard';
import LaptopAudioPopup from './components/LaptopAudioPopup';
import SessionHistoryStrip from './components/SessionHistoryStrip';
import TrustedVoicePanel from './components/TrustedVoicePanel';
import VerdictCard from './components/VerdictCard';
import {
  analyzeAudio,
  fetchHealth,
  fetchStats,
} from './utils/api';

const STORAGE_KEY = 'scam_shield_enrolled_voices_v1';
const MAX_SESSION_HISTORY = 10;

function formatHistoryEntry(data, fallbackLabel, file, duration) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const timeLabel = new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  const label = data.family_member_name?.trim() || fallbackLabel || 'Voice Check';
  const scorePart =
    typeof data.score === 'number' ? data.score.toFixed(2) : 'N/A';
  const scoreSummary = data.speaker_verification
    ? `${scorePart} · ${data.speaker_verification.decision === 'match' ? 'Match' : 'No Match'}`
    : scorePart;

  return {
    id,
    timeLabel,
    label,
    statusLabel: data.status_label || 'Inconclusive',
    scoreSummary,
    file: file || null,
    duration: duration ?? null,
    result: data,
  };
}

export default function App() {
  const [health, setHealth] = useState(null);
  const [stats, setStats] = useState(null);

  const [selectedFile, setSelectedFile] = useState(null);
  const [audioDuration, setAudioDuration] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [familyMemberName, setFamilyMemberName] = useState('');
  const [transcript, setTranscript] = useState('');

  const [enrolledVoices, setEnrolledVoices] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [selectedSpeakerId, setSelectedSpeakerId] = useState('');

  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [sessionHistory, setSessionHistory] = useState([]);
  const [activeHistoryId, setActiveHistoryId] = useState(null);
  const [popupOpen, setPopupOpen] = useState(false);
  const audioElementRef = useRef(null);

  const refreshTelemetry = () => {
    fetchStats()
      .then((s) => {
        if (s) setStats(s);
      })
      .catch(() => {});
  };

  useEffect(() => {
    fetchHealth()
      .then(setHealth)
      .catch(() => setHealth(null));
    refreshTelemetry();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(enrolledVoices));
    } catch {
      // ignore storage errors
    }
  }, [enrolledVoices]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleSelectAudio = (file, duration) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setAudioDuration(duration);
    setPreviewUrl(URL.createObjectURL(file));
    setError('');
    setResult(null);
    setActiveHistoryId(null);
  };

  const handleClearAudio = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setAudioDuration(null);
    setPreviewUrl('');
    setError('');
  };

  const handleVoiceEnrolled = (enrolled) => {
    setEnrolledVoices((prev) => {
      const filtered = prev.filter((v) => v.speaker_id !== enrolled.speaker_id);
      return [
        {
          speaker_id: enrolled.speaker_id,
          display_name: enrolled.display_name,
        },
        ...filtered,
      ];
    });
    setSelectedSpeakerId(enrolled.speaker_id);
    if (!familyMemberName.trim()) {
      setFamilyMemberName(enrolled.display_name);
    }
  };

  const handleSelectSpeaker = (speakerId, displayName) => {
    setSelectedSpeakerId(speakerId);
    if (displayName && !familyMemberName.trim()) {
      setFamilyMemberName(displayName);
    }
  };

  const handleRemoveVoice = (speakerId) => {
    setEnrolledVoices((prev) => prev.filter((v) => v.speaker_id !== speakerId));
    if (selectedSpeakerId === speakerId) {
      setSelectedSpeakerId('');
    }
  };

  const pushHistory = (data, label, file, duration) => {
    const entry = formatHistoryEntry(data, label, file, duration);
    setSessionHistory((prev) => [entry, ...prev].slice(0, MAX_SESSION_HISTORY));
    setActiveHistoryId(entry.id);
  };

  const runAnalysis = async (fileToAnalyze, durationToAnalyze) => {
    if (!fileToAnalyze) return;
    setAnalyzing(true);
    setError('');
    setResult(null);
    setActiveHistoryId(null);

    try {
      const data = await analyzeAudio({
        file: fileToAnalyze,
        familyMemberName,
        speakerId: selectedSpeakerId,
        transcript,
        clientDurationSeconds: durationToAnalyze,
      });
      setResult(data);
      pushHistory(data, fileToAnalyze.name, fileToAnalyze, durationToAnalyze);
      refreshTelemetry();
    } catch (err) {
      setError(err.message || 'Analysis failed. Please check that the backend is running.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAnalyze = () => runAnalysis(selectedFile, audioDuration);

  const handleLaptopCaptureAndAnalyze = async (capturedFile, capturedDuration) => {
    handleSelectAudio(capturedFile, capturedDuration);
    await runAnalysis(capturedFile, capturedDuration);
  };

  const handleSelectHistoryEntry = (entry) => {
    setError('');
    if (entry.file) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setSelectedFile(entry.file);
      setAudioDuration(entry.duration);
      setPreviewUrl(URL.createObjectURL(entry.file));
    }
    setResult(entry.result);
    setActiveHistoryId(entry.id);
  };

  const handleSeekToSeconds = (sec) => {
    const el = audioElementRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, sec);
    el.play().catch(() => {});
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-20">
      {/* Calm, trustworthy mobile-first header */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-900/95 text-white backdrop-blur-xs">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight tracking-tight">Trinetra</h1>
              <p className="text-[11px] text-slate-300">
                Calm Family Voice &amp; Scam Triage
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {health?.ntfy_configured && (
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-blue-500/20 px-2.5 py-1 text-[10px] font-semibold text-blue-200">
                <Bell className="h-3 w-3" />
                Family Guard Ready
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                health
                  ? health.detectif_configured
                    ? 'bg-emerald-500/20 text-emerald-200'
                    : 'bg-amber-500/20 text-amber-200'
                  : 'bg-rose-500/20 text-rose-200'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  health
                    ? health.detectif_configured
                      ? 'bg-emerald-400'
                      : 'bg-amber-400'
                    : 'bg-rose-400'
                }`}
              />
              {health
                ? health.detectif_configured
                  ? 'Backend Connected'
                  : 'Key Missing'
                : 'Offline'}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-lg space-y-4 px-4 pt-4">
        {/* Recent checks strip for quick demo comparison */}
        <SessionHistoryStrip
          history={sessionHistory}
          activeHistoryId={activeHistoryId}
          onSelectEntry={handleSelectHistoryEntry}
        />

        {/* Primary Flow: Capture / Upload */}
        <AudioCaptureCard
          selectedFile={selectedFile}
          audioDuration={audioDuration}
          previewUrl={previewUrl}
          audioElementRef={audioElementRef}
          onSelectAudio={handleSelectAudio}
          onClearAudio={handleClearAudio}
          familyMemberName={familyMemberName}
          onFamilyMemberNameChange={setFamilyMemberName}
          transcript={transcript}
          onTranscriptChange={setTranscript}
          disabled={analyzing}
        />

        {/* Collapsible Trusted Family Voice (Eidos) */}
        <TrustedVoicePanel
          enrolledVoices={enrolledVoices}
          selectedSpeakerId={selectedSpeakerId}
          onSelectSpeaker={handleSelectSpeaker}
          onVoiceEnrolled={handleVoiceEnrolled}
          onRemoveVoice={handleRemoveVoice}
        />

        {/* Analyze CTA */}
        <button
          type="button"
          disabled={!selectedFile || analyzing}
          onClick={handleAnalyze}
          className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-5 py-3.5 text-base font-bold text-white shadow-sm transition hover:bg-blue-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
        >
          {analyzing ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              Analyzing Voice with DetectifAI...
            </>
          ) : (
            <>
              <Sparkles className="h-5 w-5" />
              Analyze Voice Check
            </>
          )}
        </button>

        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
            {error}
          </div>
        )}

        {/* Executive Verdict Card & Panic Breaker */}
        <VerdictCard
          result={result}
          audioFile={selectedFile}
          previewUrl={previewUrl}
          onSeekToSeconds={handleSeekToSeconds}
          ntfyConfigured={Boolean(health?.ntfy_configured)}
          stats={stats}
        />

        <footer className="pt-2 text-center text-[11px] text-slate-400">
          India Cybercrime Helpline: <strong className="text-slate-600">1930</strong> •{' '}
          <span className="underline">cybercrime.gov.in</span>
        </footer>
      </main>

      {/* Floating Quick-Listen Popup Launcher */}
      <button
        type="button"
        disabled={analyzing}
        onClick={() => setPopupOpen(true)}
        className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-3 text-xs font-bold text-white shadow-lg ring-2 ring-white transition hover:bg-indigo-700 active:scale-95 disabled:opacity-50"
      >
        <MonitorSpeaker className="h-4 w-4" />
        Listen to Laptop Audio
      </button>

      <LaptopAudioPopup
        isOpen={popupOpen}
        onClose={() => setPopupOpen(false)}
        onCapturedAndAnalyze={handleLaptopCaptureAndAnalyze}
        analyzing={analyzing}
      />
    </div>
  );
}
