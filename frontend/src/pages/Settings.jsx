import { Trash2, Clock } from 'lucide-react';
import ConnectForm from '../components/ConnectForm.jsx';
import Badge from '../components/Badge.jsx';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAccount } from '../lib/useAccount.jsx';
import { date } from '../lib/format.js';

export default function Settings() {
  const { accounts, refresh, setCurrent } = useAccount();
  const [err, setErr] = useState(null);
  const [runs, setRuns] = useState({});

  const loadRuns = async () => {
    const out = {};
    for (const a of accounts) {
      try { const { runs } = await api.scanRuns(a.id); out[a.id] = runs.slice(0, 3); }
      catch { out[a.id] = []; }
    }
    setRuns(out);
  };
  useEffect(() => { loadRuns(); }, [accounts.length]);

  const remove = async (id) => {
    if (!confirm('Disconnect this account? Historical scans will be removed.')) return;
    setErr(null);
    try { await api.removeAccount(id); await refresh(); } catch (e) { setErr(e.message); }
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-ink-100">Connected accounts</h1>
        <p className="text-sm text-ink-400 mt-0.5">
          Non-custodial access via <code className="text-ink-200">sts:AssumeRole</code> + External ID.
        </p>
      </header>

      <ErrorBanner message={err} />

      <ConnectForm />

      <div className="grid grid-cols-2 gap-4">
        {accounts.map((a, i) => (
          <div
            key={a.id}
            style={{ '--i': i }}
            className="reveal bg-ink-900 border border-zinc-800 rounded-lg p-4 hover:border-zinc-700 t-fast"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-ink-100">{a.accountAlias}</div>
                <div className="text-xs text-ink-400 font-mono mt-0.5">{a.roleArn}</div>
                <div className="text-xs text-ink-500 mt-1">AWS account <span className="font-mono text-ink-300">{a.accountId}</span> · added {date(a.createdAt)}</div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => { setCurrent(a.id); location.href = '/'; }}
                  className="text-xs rounded-md border border-zinc-800 hover:border-zinc-700 text-ink-200 px-2 py-1 t-fast ring-focus"
                >
                  Use
                </button>
                <button
                  onClick={() => remove(a.id)}
                  className="p-1.5 rounded-md border border-zinc-800 text-ink-400 hover:text-red-400 hover:border-red-500/40 t-fast ring-focus"
                  title="Disconnect"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            <div className="mt-3">
              <div className="text-xs uppercase tracking-wider text-ink-500 mb-1.5">Recent scans</div>
              {(!runs[a.id] || runs[a.id].length === 0) ? (
                <div className="text-xs text-ink-500">No scans yet.</div>
              ) : (
                <ul className="space-y-1">
                  {runs[a.id].map((r) => (
                    <li key={r.id} className="text-xs flex items-center justify-between">
                      <span className="text-ink-300 flex items-center gap-1">
                        <Clock size={12} className="text-ink-500" /> {date(r.startedAt)}
                      </span>
                      <span className="text-ink-400">{r.resourcesSeen} resources</span>
                      <Badge tone={r.status === 'COMPLETED' ? 'ok' : r.status === 'FAILED' ? 'danger' : 'info'}>
                        {r.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ))}
        {accounts.length === 0 && (
          <div className="col-span-2 bg-ink-900 border border-dashed border-zinc-800 rounded-lg p-8 text-center text-sm text-ink-500">
            No accounts yet. Connect one above.
          </div>
        )}
      </div>
    </div>
  );
}
