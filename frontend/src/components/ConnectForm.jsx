import { useState } from 'react';
import { Plus, Shield } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAccount } from '../lib/useAccount.jsx';

// Cross-account onboarding form (STS AssumeRole + External ID).
// Not custodial: the app never sees long-lived IAM user keys.
export default function ConnectForm() {
  const { refresh } = useAccount();
  const [form, setForm] = useState({ accountAlias: '', roleArn: '', externalId: '', regionFilter: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [ok, setOk] = useState(null);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(null); setOk(null);
    try {
      const regionFilter = form.regionFilter.split(',').map((s) => s.trim()).filter(Boolean);
      const { identity } = await api.connect({
        accountAlias: form.accountAlias,
        roleArn: form.roleArn,
        externalId: form.externalId,
        regionFilter,
      });
      setOk(`Trusted ${identity.Arn} in account ${identity.AccountId || identity.Account}`);
      await refresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const inputCls = 'w-full bg-ink-950 border border-zinc-800 rounded-md px-3 py-2 text-sm text-ink-100 placeholder-ink-500 t-fast ring-focus focus:border-accent';
  const labelCls  = 'text-xs uppercase tracking-wider text-ink-500 mb-1 block';

  return (
    <form onSubmit={submit} className="bg-ink-900 border border-zinc-800 rounded-lg p-4 space-y-3">
      <div className="flex items-center gap-2 text-ink-100 font-semibold">
        <Shield size={16} className="text-accent" />
        Connect an AWS account
      </div>
      <p className="text-xs text-ink-400 leading-relaxed">
        We assume a role in your account via STS with an External ID. No long-lived
        credentials ever leave your AWS account. The role should trust this
        application's AWS principal and grant <code className="text-ink-200">ec2:Describe*</code>,
        <code className="text-ink-200">s3:List*</code>,
        <code className="text-ink-200">cloudwatch:GetMetricStatistics</code>,
        <code className="text-ink-200">iam:List*</code>, and
        <code className="text-ink-200">ce:GetCostAndUsage</code>.
      </p>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Account alias</label>
          <input className={inputCls} value={form.accountAlias} onChange={set('accountAlias')} placeholder="prod-eng" required />
        </div>
        <div>
          <label className={labelCls}>Region filter (optional, comma-separated)</label>
          <input className={inputCls} value={form.regionFilter} onChange={set('regionFilter')} placeholder="us-east-1, eu-west-1" />
        </div>
      </div>

      <div>
        <label className={labelCls}>IAM Role ARN</label>
        <input className={`${inputCls} font-mono`} value={form.roleArn} onChange={set('roleArn')} placeholder="arn:aws:iam::123456789012:role/CloudCostOptimizerRead" required />
      </div>

      <div>
        <label className={labelCls}>External ID</label>
        <input className={`${inputCls} font-mono`} value={form.externalId} onChange={set('externalId')} placeholder="a1b2c3d4-shared-secret" required />
      </div>

      <div className="flex items-center justify-between gap-3">
        {err && <span className="text-xs text-red-400 truncate">{err}</span>}
        {ok && <span className="text-xs text-emerald-400 truncate">{ok}</span>}
        {!err && !ok && <span />}
        <button
          type="submit" disabled={busy}
          className="inline-flex items-center gap-2 rounded-md bg-accent hover:bg-accent-focus disabled:opacity-50 text-ink-950 font-medium text-sm px-3 py-2 t-fast ring-focus"
        >
          <Plus size={14} />
          {busy ? 'Verifying…' : 'Verify & connect'}
        </button>
      </div>
    </form>
  );
}
