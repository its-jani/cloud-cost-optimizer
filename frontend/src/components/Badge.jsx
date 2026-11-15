// Compact status/severity badge. Uses semantic colors only, no gradients.
const TONES = {
  high:     'bg-red-500/10 text-red-400 border-red-500/30',
  medium:   'bg-amber-500/10 text-amber-400 border-amber-500/30',
  low:      'bg-sky-500/10 text-sky-400 border-sky-500/30',
  info:     'bg-zinc-500/10 text-zinc-300 border-zinc-500/30',
  ok:       'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
  danger:   'bg-red-500/10 text-red-400 border-red-500/30',
  warn:     'bg-amber-500/10 text-amber-400 border-amber-500/30',
};

export default function Badge({ tone = 'info', children, className = '' }) {
  const toneClass = TONES[tone] || TONES.info;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium uppercase tracking-wider border ${toneClass} ${className}`}
    >
      {children}
    </span>
  );
}
