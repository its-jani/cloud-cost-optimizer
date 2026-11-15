import { useEffect, useState } from 'react';
import { Check, X, RotateCcw } from 'lucide-react';
import Badge from '../components/Badge.jsx';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { api } from '../lib/api.js';
import { useAccount } from '../lib/useAccount.jsx';
import { money2 } from '../lib/format.js';

const TABS = ['OPEN', 'APPLIED', 'DISMISSED'];

export default function Recommendations() {
  const { current } = useAccount();
  const [tab, setTab] = useState('OPEN');
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState(null);

  const load = async () => {
    if (!current) return;
    setErr(null);
    try {
      const { recommendations } = await api.recommendations({ accountId: current.id, status: tab, sort: 'saving' });
      setRows(recommendations);
    } catch (e) { setErr(e.message); }
  };

  useEffect(() => { load(); }, [current?.id, tab]);

  const patch = async (id, status) => {
    try { await api.updateRec(id, status); await load(); } catch (e) { setErr(e.message); }
  };

  const total = rows.reduce((s, r) => s + Number(r.estimatedMonthlySaving), 0);

  return (
    <div className="space-y-4">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-ink-100">Opportunities</h1>
          <p className="text-sm text-ink-400 mt-0.5">
            {money2(total)} recoverable · {rows.length} {tab.toLowerCase()} items
          </p>
        </div>
        <div className="inline-flex rounded-md border border-zinc-800 bg-ink-900 p-0.5">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3 py-1 text-xs uppercase tracking-wider rounded t-fast ${
                tab === t ? 'bg-ink-700 text-ink-100' : 'text-ink-400 hover:text-ink-100'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </header>

      <ErrorBanner message={err} onRetry={load} />

      <ul className="grid grid-cols-1 gap-2">
        {rows.length === 0 && (
          <li className="bg-ink-900 border border-zinc-800 rounded-lg p-8 text-center text-ink-500 text-sm">
            Nothing here.
          </li>
        )}
        {rows.map((r, i) => (
          <li
            key={r.id}
            style={{ '--i': i }}
            className="reveal bg-ink-900 border border-zinc-800 rounded-lg p-3 flex items-start gap-3 hover:border-zinc-700 t-fast"
          >
            <div className="flex items-center gap-2 shrink-0 pt-0.5">
              <Badge tone={r.severity}>{r.issueCode.replace(/_/g, ' ')}</Badge>
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm text-ink-100">{r.title}</div>
              <div className="text-xs text-ink-400 mt-0.5">{r.detail}</div>
              <div className="mt-2 text-[10px] uppercase tracking-wider text-ink-500">
                {r.resource?.type?.replace('_', ' ')} · {r.resource?.resourceId} · {r.resource?.regionCode}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-sm font-semibold tabular-nums text-emerald-400">
                {money2(r.estimatedMonthlySaving)}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-ink-500">monthly</div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {r.status === 'OPEN' ? (
                <>
                  <button
                    onClick={() => patch(r.id, 'APPLIED')}
                    title="Mark as applied"
                    className="p-1.5 rounded-md border border-zinc-800 text-emerald-400 hover:bg-emerald-500/10 hover:border-emerald-500/40 t-fast ring-focus"
                  >
                    <Check size={14} />
                  </button>
                  <button
                    onClick={() => patch(r.id, 'DISMISSED')}
                    title="Dismiss"
                    className="p-1.5 rounded-md border border-zinc-800 text-ink-400 hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/40 t-fast ring-focus"
                  >
                    <X size={14} />
                  </button>
                </>
              ) : (
                <button
                  onClick={() => patch(r.id, 'OPEN')}
                  title="Reopen"
                  className="p-1.5 rounded-md border border-zinc-800 text-ink-400 hover:text-ink-100 hover:border-zinc-700 t-fast ring-focus"
                >
                  <RotateCcw size={14} />
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
