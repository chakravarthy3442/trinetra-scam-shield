import { Clock } from 'lucide-react';

const CHIP_STYLES = {
  'Likely Genuine': {
    dot: 'bg-emerald-500',
    shortLabel: 'Genuine',
  },
  'Suspicious / Needs Verification': {
    dot: 'bg-rose-500',
    shortLabel: 'Suspicious',
  },
  Inconclusive: {
    dot: 'bg-sky-600',
    shortLabel: 'Inconclusive',
  },
};

export default function SessionHistoryStrip({
  history,
  activeHistoryId,
  onSelectEntry,
}) {
  if (!history || history.length === 0) return null;

  return (
    <section className="rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
          <Clock className="h-3.5 w-3.5 text-slate-400" />
          Recent Session Checks
        </div>
        <span className="text-[11px] font-medium text-slate-400">
          Tap to inspect ({history.length})
        </span>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {history.map((entry) => {
          const style = CHIP_STYLES[entry.statusLabel] || CHIP_STYLES.Inconclusive;
          const isActive = entry.id === activeHistoryId;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => onSelectEntry(entry)}
              className={`shrink-0 rounded-xl border px-3 py-2 text-left transition ${
                isActive
                  ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                  : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold">
                  <span className={`h-2 w-2 rounded-full ${style.dot}`} />
                  {style.shortLabel}
                </span>
                <span
                  className={`font-mono text-[10px] ${
                    isActive ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  {entry.scoreSummary}
                </span>
              </div>
              <p
                className={`mt-0.5 max-w-[140px] truncate text-xs font-semibold ${
                  isActive ? 'text-white' : 'text-slate-800'
                }`}
              >
                {entry.label}
              </p>
              <p
                className={`text-[10px] ${
                  isActive ? 'text-slate-300' : 'text-slate-400'
                }`}
              >
                {entry.timeLabel}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}
