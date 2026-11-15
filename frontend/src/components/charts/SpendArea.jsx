import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import { monthLabel, money } from '../../lib/format.js';

// Monthly spend trend (Cost Explorer real or estimated aggregate).
export default function SpendArea({ data = [] }) {
  const series = data.map((d) => ({ ...d, label: monthLabel(d.month) }));
  return (
    <div className="bg-ink-900 border border-zinc-800 rounded-lg p-4 h-72">
      <div className="flex items-baseline justify-between mb-2">
        <h3 className="text-sm font-semibold text-ink-100">Monthly spend</h3>
        <span className="text-xs text-ink-500">USD</span>
      </div>
      <ResponsiveContainer width="100%" height="88%">
        <AreaChart data={series} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
          <defs>
            <linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor="#0ea5e9" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#0ea5e9" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#27272a" strokeDasharray="2 4" vertical={false} />
          <XAxis dataKey="label" stroke="#71717a" fontSize={11} tickLine={false} axisLine={{ stroke: '#27272a' }} />
          <YAxis stroke="#71717a" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => money(v)} />
          <Tooltip
            contentStyle={{ background: '#111113', border: '1px solid #27272a', borderRadius: 6, fontSize: 12 }}
            labelStyle={{ color: '#e4e4e7' }}
            formatter={(v) => [money(v), 'Spend']}
          />
          <Area
            type="monotone" dataKey="amount" stroke="#0ea5e9" strokeWidth={2}
            fill="url(#spendFill)" animationDuration={500}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
