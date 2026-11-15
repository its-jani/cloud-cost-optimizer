import { useEffect, useRef } from 'react';

// Dense KPI tile. Uses tabular figures for numeric alignment.
// Value animates with a subtle count-pulse on change (respects reduced-motion via CSS).
export default function MetricCard({ label, value, hint, delta, tone = 'neutral' }) {
  const prev = useRef(value);
  useEffect(() => { prev.current = value; }, [value]);
  const changed = prev.current !== value;

  const toneMap = {
    neutral: 'text-ink-100',
    good:    'text-emerald-400',
    bad:     'text-red-400',
    warn:    'text-amber-400',
  };

  return (
    <div
      className={`bg-ink-900 border border-zinc-800 rounded-lg p-4 flex flex-col gap-1 t-fast hover:border-zinc-700`}
    >
      <div className="text-xs uppercase tracking-wider text-ink-500">{label}</div>
      <div className={`text-2xl font-semibold tabular-nums ${toneMap[tone]} ${changed ? 'count-pulse' : ''}`}>
        {value}
      </div>
      <div className="flex items-center gap-2 text-xs">
        {hint && <span className="text-ink-400">{hint}</span>}
        {delta != null && (
          <span className={delta >= 0 ? 'text-emerald-400' : 'text-red-400'}>
            {delta >= 0 ? '▲' : '▼'} {Math.abs(delta).toFixed(1)}%
          </span>
        )}
      </div>
    </div>
  );
}
