import { useEffect, useMemo, useState } from 'react';
import { Search, Download } from 'lucide-react';
import DataTable from '../components/DataTable.jsx';
import Badge from '../components/Badge.jsx';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { api, downloadCsv } from '../lib/api.js';
import { useAccount } from '../lib/useAccount.jsx';
import { money2, date, bytes } from '../lib/format.js';

const TYPES = ['', 'EC2_INSTANCE', 'EBS_VOLUME', 'EIP', 'S3_BUCKET', 'IAM_USER'];

export default function Inventory() {
  const { current } = useAccount();
  const [rows, setRows] = useState([]);
  const [regions, setRegions] = useState([]);
  const [filters, setFilters] = useState({ type: '', region: '', q: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    if (!current) return;
    setBusy(true); setErr(null);
    try {
      const params = { accountId: current.id, limit: 500, type: filters.type, region: filters.region };
      const [{ resources }, { regions }] = await Promise.all([
        api.resources(params),
        api.regions({ accountId: current.id }),
      ]);
      setRows(resources);
      setRegions(regions.map((r) => r.regionCode));
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  };

  useEffect(() => { load(); }, [current?.id, filters.type, filters.region]);

  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.resourceId.toLowerCase().includes(q));
  }, [rows, filters.q]);

  const columns = [
    { key: 'resourceId', label: 'Resource', render: (r) => (
      <div className="flex items-center gap-2">
        <span className="font-mono text-ink-100">{r.resourceId}</span>
      </div>
    ) },
    { key: 'type', label: 'Type', render: (r) => <Badge tone="info">{r.type.replace('_', ' ')}</Badge> },
    { key: 'regionCode', label: 'Region', render: (r) => <span className="text-ink-300">{r.regionCode}</span> },
    { key: 'detail', label: 'Key attribute', render: (r) => <span className="text-ink-300 text-xs">{detailFor(r)}</span> },
    { key: 'state', label: 'State', render: (r) => <StatePill r={r} /> },
    { key: 'launchTime', label: 'Launched', render: (r) => <span className="text-ink-400 text-xs">{date(r.launchTime)}</span> },
    { key: 'monthlyCost', label: 'Monthly', align: 'right', render: (r) => <span className="text-ink-100">{money2(r.monthlyCost)}</span> },
  ];

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-ink-100">Inventory</h1>
          <p className="text-sm text-ink-400 mt-0.5">Cross-region compute, storage, network, and identity resources.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <select
            value={filters.type}
            onChange={(e) => setFilters({ ...filters, type: e.target.value })}
            className="bg-ink-900 border border-zinc-800 rounded-md px-2 py-1.5 text-sm text-ink-200 t-fast ring-focus"
          >
            {TYPES.map((t) => <option key={t} value={t}>{t ? t.replace('_', ' ') : 'All types'}</option>)}
          </select>
          <select
            value={filters.region}
            onChange={(e) => setFilters({ ...filters, region: e.target.value })}
            className="bg-ink-900 border border-zinc-800 rounded-md px-2 py-1.5 text-sm text-ink-200 t-fast ring-focus"
          >
            <option value="">All regions</option>
            {regions.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <div className="relative">
            <Search size={14} className="absolute left-2 top-2.5 text-ink-500 pointer-events-none" />
            <input
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              placeholder="id / name"
              className="w-56 bg-ink-900 border border-zinc-800 rounded-md pl-7 pr-2 py-1.5 text-sm text-ink-100 placeholder-ink-500 t-fast ring-focus"
            />
          </div>
          <button
            onClick={() => current && downloadCsv(api.exportInventoryUrl({ accountId: current.id }), 'inventory.csv')}
            disabled={!current}
            className="inline-flex items-center gap-2 rounded-md border border-zinc-800 hover:border-zinc-700 bg-ink-900 px-3 py-1.5 text-sm text-ink-200 disabled:opacity-50 t-fast ring-focus"
          >
            <Download size={14} /> Export CSV
          </button>
        </div>
      </header>

      <ErrorBanner message={err} onRetry={load} />
      <DataTable
        columns={columns}
        rows={filtered}
        emptyLabel={busy ? 'Loading…' : 'No resources. Run a scan from the Overview page.'}
        renderExpanded={(r) => <ExpandedResource r={r} />}
      />
    </div>
  );
}

function detailFor(r) {
  switch (r.type) {
    case 'EC2_INSTANCE': return `${r.ec2?.instanceType} · ${r.ec2?.cpuAvgPercent ?? 0}% cpu`;
    case 'EBS_VOLUME':   return `${r.ebs?.sizeGb}GB ${r.ebs?.volumeType}${r.ebs?.attachedTo ? ' → ' + r.ebs.attachedTo : ''}`;
    case 'EIP':          return r.eip?.publicIp || '';
    case 'S3_BUCKET':    return `${bytes(r.s3?.sizeBytes || 0)} · ${r.s3?.storageClass}`;
    case 'IAM_USER':     return `${r.iam?.accessKeyAgeDays || 0}d key age · ${r.iam?.keyCount || 0} keys`;
    default: return '';
  }
}

function StatePill({ r }) {
  let s, tone;
  if (r.type === 'EC2_INSTANCE') { s = r.ec2?.state; tone = s === 'running' ? 'ok' : s === 'stopped' ? 'warn' : 'info'; }
  else if (r.type === 'EBS_VOLUME') { s = r.ebs?.state; tone = s === 'available' ? 'warn' : 'ok'; }
  else if (r.type === 'EIP') { s = r.eip?.associated ? 'associated' : 'unassociated'; tone = s === 'associated' ? 'ok' : 'warn'; }
  else if (r.type === 'S3_BUCKET') { s = r.s3?.hasLifecycle ? 'lifecycle' : 'no lifecycle'; tone = r.s3?.hasLifecycle ? 'ok' : 'warn'; }
  else if (r.type === 'IAM_USER') { s = (r.iam?.accessKeyAgeDays || 0) >= 90 ? 'stale' : 'fresh'; tone = s === 'stale' ? 'warn' : 'ok'; }
  else { s = '—'; tone = 'info'; }
  return <Badge tone={tone}>{s}</Badge>;
}

function ExpandedResource({ r }) {
  const grid = (rows) => (
    <dl className="grid grid-cols-4 gap-x-6 gap-y-1 text-xs p-3">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-500 uppercase tracking-wider">{k}</dt>
          <dd className="text-ink-200 col-span-3 font-mono">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
  if (r.type === 'EC2_INSTANCE') return grid([
    ['instance id', r.resourceId], ['type', r.ec2?.instanceType], ['state', r.ec2?.state],
    ['cpu (7d avg)', `${r.ec2?.cpuAvgPercent}%`], ['monitoring', r.ec2?.monitoringAvailable ? 'enabled' : 'unavailable'],
    ['launch', date(r.launchTime)], ['monthly cost', money2(r.monthlyCost)], ['region', r.regionCode],
  ]);
  if (r.type === 'EBS_VOLUME') return grid([
    ['volume id', r.resourceId], ['size', `${r.ebs?.sizeGb} GB`], ['type', r.ebs?.volumeType],
    ['state', r.ebs?.state], ['attached to', r.ebs?.attachedTo], ['monthly cost', money2(r.monthlyCost)],
  ]);
  if (r.type === 'EIP') return grid([
    ['allocation', r.resourceId], ['public IP', r.eip?.publicIp],
    ['associated', r.eip?.associated ? 'yes' : 'no'], ['monthly cost', money2(r.monthlyCost)],
  ]);
  if (r.type === 'S3_BUCKET') return grid([
    ['bucket', r.resourceId], ['region', r.regionCode],
    ['storage class', r.s3?.storageClass], ['size', bytes(r.s3?.sizeBytes || 0)],
    ['objects', String(r.s3?.objectCount || 0)], ['lifecycle', r.s3?.hasLifecycle ? 'configured' : 'none'],
    ['created', date(r.launchTime)], ['monthly cost', money2(r.monthlyCost)],
  ]);
  if (r.type === 'IAM_USER') return grid([
    ['user', r.iam?.userName], ['keys', r.iam?.keyCount], ['oldest key age', `${r.iam?.accessKeyAgeDays || 0} days`],
    ['created', date(r.launchTime)],
  ]);
  return null;
}
