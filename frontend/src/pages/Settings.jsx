import { Trash2, Clock, Copy, Check, RefreshCw } from 'lucide-react';
import ConnectForm from '../components/ConnectForm.jsx';
import Badge from '../components/Badge.jsx';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAccount } from '../lib/useAccount.jsx';
import { date } from '../lib/format.js';

function genExternalId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export default function Settings() {
  const { accounts, refresh, setCurrent } = useAccount();
  const [err, setErr] = useState(null);
  const [runs, setRuns] = useState({});
  const [externalId, setExternalId] = useState(genExternalId);
  const [scannerAccountId, setScannerAccountId] = useState('111122223333');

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

  const trustPolicy = JSON.stringify({
    Version: '2012-10-17',
    Statement: [{
      Sid: 'AllowScannerAccountAssumeRole',
      Effect: 'Allow',
      Principal: { AWS: `arn:aws:iam::${scannerAccountId || '<SCANNER_ACCOUNT_ID>'}:root` },
      Action: 'sts:AssumeRole',
      Condition: { StringEquals: { 'sts:ExternalId': externalId || '<EXTERNAL_ID>' } },
    }],
  }, null, 2);

  const tfSnippet = `module "cloud_cost_optimizer_read" {
  source             = "../../infra/terraform/target-account-role"
  scanner_account_id = "${scannerAccountId || '<SCANNER_ACCOUNT_ID>'}"
  external_id        = "${externalId || '<EXTERNAL_ID>'}"
  role_name          = "CloudCostOptimizerRead"
}`;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-ink-100">Connected accounts</h1>
        <p className="text-sm text-ink-400 mt-0.5">
          Non-custodial access via <code className="text-ink-200">sts:AssumeRole</code> + External ID.
        </p>
      </header>

      <ErrorBanner message={err} />

      <OnboardingPanel
        scannerAccountId={scannerAccountId}
        setScannerAccountId={setScannerAccountId}
        externalId={externalId}
        regen={() => setExternalId(genExternalId())}
        trustPolicy={trustPolicy}
        tfSnippet={tfSnippet}
      />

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

function OnboardingPanel({ scannerAccountId, setScannerAccountId, externalId, regen, trustPolicy, tfSnippet }) {
  const inputCls = 'bg-ink-950 border border-zinc-800 rounded-md px-2 py-1.5 text-sm text-ink-100 font-mono t-fast ring-focus focus:border-accent w-full';
  const labelCls = 'text-xs uppercase tracking-wider text-ink-500 mb-1 block';
  return (
    <div className="bg-ink-900 border border-zinc-800 rounded-lg p-4 space-y-4">
      <div>
        <div className="text-sm font-semibold text-ink-100">Onboarding helper</div>
        <p className="text-xs text-ink-400 mt-1">
          Create a read-only role in the target AWS account using the Terraform module below (or the equivalent trust policy). Then paste the role ARN + External ID into the form.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Scanner account ID (your AWS account)</label>
          <input className={inputCls} value={scannerAccountId} onChange={(e) => setScannerAccountId(e.target.value.replace(/\D/g, '').slice(0, 12))} placeholder="111122223333" />
        </div>
        <div>
          <label className={labelCls}>External ID (generated)</label>
          <div className="flex gap-2">
            <input className={inputCls} value={externalId} readOnly />
            <button type="button" onClick={regen} title="Regenerate" className="shrink-0 p-2 rounded-md border border-zinc-800 text-ink-300 hover:text-ink-100 hover:border-zinc-700 t-fast ring-focus">
              <RefreshCw size={14} />
            </button>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <CopyBlock title="Terraform module (infra/terraform/target-account-role)" text={tfSnippet} />
        <CopyBlock title="IAM trust policy JSON" text={trustPolicy} />
      </div>
      <p className="text-[11px] text-ink-500">Module path: <code className="text-ink-300">infra/terraform/target-account-role</code>. Keep the External ID secret; it prevents confused-deputy role assumption.</p>
    </div>
  );
}

function CopyBlock({ title, text }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { /* clipboard may be blocked; user can still select manually */ }
  };
  return (
    <div className="border border-zinc-800 rounded-md overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2 bg-ink-950 border-b border-zinc-800">
        <span className="text-[11px] uppercase tracking-wider text-ink-500">{title}</span>
        <button type="button" onClick={copy} className="inline-flex items-center gap-1 text-xs text-ink-300 hover:text-ink-100 t-fast ring-focus">
          {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="p-3 text-xs text-ink-200 overflow-auto max-h-64 leading-relaxed"><code>{text}</code></pre>
    </div>
  );
}
