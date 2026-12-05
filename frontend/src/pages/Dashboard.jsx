import { useEffect, useRef, useState } from 'react';
import { RefreshCw, Boxes, Lightbulb } from 'lucide-react';
import MetricCard from '../components/MetricCard.jsx';
import SpendArea from '../components/charts/SpendArea.jsx';
import RegionBar from '../components/charts/RegionBar.jsx';
import TypePie from '../components/charts/TypePie.jsx';
import Badge from '../components/Badge.jsx';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { api } from '../lib/api.js';
import { useAccount } from '../lib/useAccount.jsx';
import { money2 } from '../lib/format.js';

// Dashboard: totals, charts, and top savings opportunities.
export default function Dashboard() {
  const { current, accounts } = useAccount();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [scanStatus, setScanStatus] = useState(null); // RUNNING | COMPLETED | FAILED | null
  const pollRef = useRef(null);

  const stopPoll = () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };

  const load = async () => {
    if (!current) { setData(null); return; }
    setBusy(true); setErr(null);
    try { setData(await api.summary({ accountId: current.id })); }
    catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  };

  useEffect(() => { load(); return stopPoll; }, [current?.id]);

  const runScan = async () => {
    if (!current) return;
    stopPoll();
    setBusy(true); setErr(null); setScanStatus('RUNNING');
    try {
      const res = await api.runScan(current.id);
      const id = res?.scanRunId;
      if (!id) { await load(); setScanStatus(null); return; }
      pollRef.current = setInterval(async () => {
        try {
          const s = await api.getScanStatus(id);
          if (s.status === 'RUNNING') { setScanStatus('RUNNING'); return; }
          stopPoll();
          setScanStatus(s.status);
          if (s.status === 'FAILED') setErr(s.error || 'Scan failed');
          await load();
          setBusy(false);
        } catch (e) { stopPoll(); setScanStatus('FAILED'); setErr(e.message); setBusy(false); }
      }, 2000);
    } catch (e) { setErr(e.message); setScanStatus('FAILED'); setBusy(false); }
  };

  if (!accounts.length) {
    return (
      <div className="text-center py-16">
        <div className="text-2xl font-semibold text-ink-100 mb-2">No accounts connected</div>
        <p className="text-ink-400 mb-6 max-w-md mx-auto">
          Head to <a href="/settings" className="text-accent underline hover:text-accent-focus t-fast">Accounts</a> to connect an AWS account via STS.
        </p>
      </div>
    );
  }

  const t = data?.totals || {};

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-ink-100">Overview</h1>
          <p className="text-sm text-ink-400 mt-0.5">
            {current?.accountAlias} · {t.resources || 0} resources · cross-region scan
          </p>
          {scanStatus === 'RUNNING' && (
            <p className="text-xs text-accent mt-1 inline-flex items-center gap-2">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />
              Scan running… refreshing when complete.
            </p>
          )}
          {scanStatus === 'COMPLETED' && !busy && (
            <p className="text-xs text-emerald-400 mt-1">Scan completed.</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={load}
            className="inline-flex items-center gap-2 rounded-md border border-zinc-800 hover:border-zinc-700 bg-ink-900 px-3 py-1.5 text-sm text-ink-200 t-fast ring-focus"
          >
            <RefreshCw size={14} className={busy ? 'animate-spin' : ''} /> Refresh
          </button>
          <button
            onClick={runScan}
            disabled={scanStatus === 'RUNNING' || !current}
            className="inline-flex items-center gap-2 rounded-md bg-accent hover:bg-accent-focus disabled:opacity-50 text-ink-950 font-medium px-3 py-1.5 text-sm t-fast ring-focus"
          >
            <RefreshCw size={14} className={scanStatus === 'RUNNING' ? 'animate-spin' : ''} />
            {scanStatus === 'RUNNING' ? 'Scanning…' : 'Run scan'}
          </button>
        </div>
      </header>

      <ErrorBanner message={err} onRetry={load} />

      <section className="grid grid-cols-4 gap-4">
        <MetricCard label="Current spend"  value={money2(t.currentMonthlySpend || 0)}  hint="monthly, all regions" tone="neutral" />
        <MetricCard label="Est. waste"     value={money2(t.estimatedMonthlyWaste || 0)} hint="recoverable via actions below" tone="bad" />
        <MetricCard label="Open items"     value={t.openRecommendations || 0}           hint="actionable recommendations" tone="warn" />
        <MetricCard label="Resources"      value={t.resources || 0}                      hint="discovered last scan" tone="neutral" />
      </section>

      <section className="grid grid-cols-3 gap-4">
        <div className="col-span-2"><SpendArea data={data?.monthlyTrend || []} /></div>
        <TypePie data={data?.typeBreakdown || []} />
      </section>

      <section className="grid grid-cols-3 gap-4">
        <div className="col-span-2">
          <TopOpportunities recs={data?.topOpportunities || []} />
        </div>
        <RegionBar data={(data?.regionBreakdown || []).slice(0, 6)} />
      </section>
    </div>
  );
}

function TopOpportunities({ recs }) {
  if (!recs.length) return (
    <div className="bg-ink-900 border border-zinc-800 rounded-lg p-4 h-full">
      <div className="flex items-center gap-2 mb-3">
        <Lightbulb size={16} className="text-accent" />
        <h3 className="text-sm font-semibold text-ink-100">Top savings opportunities</h3>
      </div>
      <div className="text-sm text-ink-500 py-8 text-center">
        <Boxes size={32} className="mx-auto opacity-40 mb-2" />
        No open recommendations yet. Run a scan.
      </div>
    </div>
  );
  return (
    <div className="bg-ink-900 border border-zinc-800 rounded-lg p-4">
      <div className="flex items-center gap-2 mb-3">
        <Lightbulb size={16} className="text-accent" />
        <h3 className="text-sm font-semibold text-ink-100">Top savings opportunities</h3>
      </div>
      <ul className="divide-y divide-zinc-800">
        {recs.map((r, i) => (
          <li key={r.id} style={{ '--i': i }} className="reveal py-2 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Badge tone={r.severity}>{r.issueCode.replace(/_/g, ' ')}</Badge>
                <span className="text-sm text-ink-100 truncate">{r.title}</span>
              </div>
              <p className="text-xs text-ink-400 mt-1 line-clamp-1">{r.detail}</p>
            </div>
            <div className="shrink-0 text-right">
              <div className="text-sm font-semibold tabular-nums text-emerald-400">
                {money2(r.estimatedMonthlySaving)}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-ink-500">monthly</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
