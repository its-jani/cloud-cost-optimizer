import { NavLink } from 'react-router-dom';
import { LayoutDashboard, Boxes, Lightbulb, Settings, Cloud } from 'lucide-react';
import { useAccount } from '../lib/useAccount.jsx';

// Dense, left-rail navigation. Not decorative — every item maps to a workflow step.
const NAV = [
  { to: '/',          label: 'Overview',      icon: LayoutDashboard },
  { to: '/inventory', label: 'Inventory',     icon: Boxes },
  { to: '/recommendations', label: 'Opportunities', icon: Lightbulb },
  { to: '/settings',  label: 'Accounts',      icon: Settings },
];

export default function Layout({ children }) {
  const { accounts, current, setCurrent } = useAccount();

  return (
    <div className="min-h-screen flex bg-ink-950 text-ink-200">
      <aside className="w-60 shrink-0 border-r border-zinc-800 bg-ink-900 flex flex-col">
        <div className="h-14 px-4 flex items-center gap-2 border-b border-zinc-800">
          <Cloud size={18} className="text-accent" />
          <div className="text-sm font-semibold tracking-tight text-ink-100">Cloud Cost Optimizer</div>
        </div>
        <nav className="p-2 flex flex-col gap-0.5">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `group flex items-center gap-3 px-3 py-2 rounded-md text-sm t-fast ring-focus ` +
                (isActive
                  ? 'bg-ink-800 text-ink-100'
                  : 'text-ink-400 hover:text-ink-100 hover:bg-ink-850')
              }
            >
              <Icon size={16} className="t-fast group-hover:text-accent" />
              {label}
            </NavLink>
          ))}
        </nav>

        {accounts.length > 0 && (
          <div className="mt-auto p-3 border-t border-zinc-800">
            <div className="text-xs uppercase tracking-wider text-ink-500 mb-2">Active account</div>
            <select
              value={current?.id ?? ''}
              onChange={(e) => setCurrent(Number(e.target.value))}
              className="w-full bg-ink-850 border border-zinc-800 rounded-md px-2 py-1.5 text-sm text-ink-200 t-fast ring-focus hover:border-zinc-700"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.accountAlias}</option>
              ))}
            </select>
          </div>
        )}
      </aside>

      <main className="flex-1 min-w-0">
        <div className="max-w-[1400px] mx-auto p-6">{children}</div>
      </main>
    </div>
  );
}
