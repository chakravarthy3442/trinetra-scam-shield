import { useEffect, useState } from 'react';
import { AudioWaveform, Play } from 'lucide-react';
import { extractWaveformPeaks } from '../utils/audio';

function getSegmentForTime(segments, timeSec) {
  if (!Array.isArray(segments) || segments.length === 0) return null;
  // Prefer fake segment if overlapping windows exist
  let matched = null;
  for (const seg of segments) {
    const start = Number(seg.start ?? seg.start_time ?? -1);
    const end = Number(seg.end ?? seg.end_time ?? -1);
    if (start >= 0 && end >= start && timeSec >= start && timeSec <= end) {
      const v = String(seg.verdict || seg.label || '').toLowerCase();
      if (v === 'fake' || v === 'synthetic') return seg;
      matched = seg;
    }
  }
  return matched;
}

export default function AudioForensicsBar({
  file,
  durationSeconds,
  segments,
  onSeekToSeconds,
}) {
  const [waveform, setWaveform] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (!file) {
      setWaveform(null);
      return undefined;
    }
    extractWaveformPeaks(file, 44).then((res) => {
      if (!cancelled) setWaveform(res);
    });
    return () => {
      cancelled = true;
    };
  }, [file]);

  if (!waveform || !waveform.peaks?.length) return null;

  const totalDur = waveform.duration || durationSeconds || 10;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-700">
          <AudioWaveform className="h-3.5 w-3.5 text-blue-600" />
          Audio Forensics Timeline
        </div>
        <span className="text-[10px] font-medium text-slate-500">
          Tap any bar or segment to play
        </span>
      </div>

      <div className="flex h-14 items-end gap-[3px] rounded-lg bg-white px-2 py-2 border border-slate-200">
        {waveform.peaks.map((peak, idx) => {
          const barTime = (idx / waveform.peaks.length) * totalDur;
          const seg = getSegmentForTime(segments, barTime);
          const verdict = seg
            ? String(seg.verdict || seg.label || '').toLowerCase()
            : '';
          const isFake = verdict === 'fake' || verdict === 'synthetic';
          const isReal = verdict === 'real' || verdict === 'genuine';

          const barColor = isFake
            ? 'bg-rose-500 hover:bg-rose-600'
            : isReal
              ? 'bg-emerald-500 hover:bg-emerald-600'
              : 'bg-slate-400 hover:bg-blue-600';

          return (
            <button
              key={idx}
              type="button"
              onClick={() => onSeekToSeconds?.(barTime)}
              title={`Jump to ${barTime.toFixed(1)}s${seg ? ` (${verdict.toUpperCase()})` : ''}`}
              className={`flex-1 rounded-full transition-all ${barColor}`}
              style={{ height: `${Math.round(peak * 100)}%` }}
            />
          );
        })}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Human speech window
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            Synthetic / cloned window
          </span>
        </div>
        <button
          type="button"
          onClick={() => onSeekToSeconds?.(0)}
          className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-800"
        >
          <Play className="h-3 w-3 fill-current" />
          Play from start
        </button>
      </div>
    </div>
  );
}
