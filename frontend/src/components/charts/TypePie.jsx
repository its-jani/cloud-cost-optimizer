import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend } from 'recharts';
import { money } from '../../lib/format.js';

const COLORS = ['#38bdf8', '#10b981', '#f59e0b', '#a78bfa', '#f472b6', '#22d3ee'];

// Pie chart of monthly cost by resource type.
export default function TypePie({ data = [] }) {
  const series = data.map((d, i) => ({ ...d, name: d.type, value: Number(d.cost), color: COLORS[i % COLORS.length] }));
  return (
    <div className="bg-ink-900 border border-zinc-800 rounded-lg p-4 h-72">
      <div className="flex items-baseline justify-between mb-2">
        <h3 className="text-sm font-semibold text-ink-100">Cost by service</h3>
        <span className="text-xs text-ink-500">Share of spend</span>
      </div>
      <ResponsiveContainer width="100%" height="88%">
        <PieChart>
          <Pie data={series} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2} stroke="none" animationDuration={500}>
            {series.map((s, i) => <Cell key={i} fill={s.color} />)}
          </Pie>
          <Tooltip
            contentStyle={{ background: '#111113', border: '1px solid #27272a', borderRadius: 6, fontSize: 12 }}
            formatter={(v, n) => [money(v), n]}
          />
          <Legend wrapperStyle={{ fontSize: 11, color: '#a1a1aa' }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
