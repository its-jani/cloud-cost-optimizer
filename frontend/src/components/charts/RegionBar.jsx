import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { money } from '../../lib/format.js';

// Horizontal bar chart of cost by region (top offenders first).
export default function RegionBar({ data = [] }) {
  return (
    <div className="bg-ink-900 border border-zinc-800 rounded-lg p-4 h-72">
      <div className="flex items-baseline justify-between mb-2">
        <h3 className="text-sm font-semibold text-ink-100">Cost by region</h3>
        <span className="text-xs text-ink-500">USD / month</span>
      </div>
      <ResponsiveContainer width="100%" height="88%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, left: 24, bottom: 0 }}>
          <CartesianGrid stroke="#27272a" strokeDasharray="2 4" horizontal={false} />
          <XAxis type="number" stroke="#71717a" fontSize={11} tickFormatter={(v) => money(v)} />
          <YAxis type="category" dataKey="region" stroke="#a1a1aa" fontSize={11} width={100} />
          <Tooltip
            contentStyle={{ background: '#111113', border: '1px solid #27272a', borderRadius: 6, fontSize: 12 }}
            formatter={(v) => [money(v), 'Monthly']}
            cursor={{ fill: '#1c1c1f' }}
          />
          <Bar dataKey="cost" fill="#38bdf8" radius={[0, 4, 4, 0]} animationDuration={500} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
