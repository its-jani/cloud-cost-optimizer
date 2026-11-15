// Generic data table with a fixed header, tabular-nums for cost columns,
// and a per-row expandable detail area (motion: grid-template-rows transition).
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';

export default function DataTable({ columns, rows, renderExpanded, emptyLabel = 'No resources found.' }) {
  const [openId, setOpenId] = useState(null);

  return (
    <div className="overflow-hidden rounded-lg border border-zinc-800 bg-ink-900">
      <table className="w-full text-sm">
        <thead className="bg-ink-850 text-ink-400 text-xs uppercase tracking-wider">
          <tr>
            {renderExpanded && <th className="w-8 px-2" aria-label="expand" />}
            {columns.map((c) => (
              <th
                key={c.key}
                className={`px-4 py-2 text-left font-medium ${c.align === 'right' ? 'text-right' : ''}`}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length + (renderExpanded ? 1 : 0)} className="px-4 py-8 text-center text-ink-500">
                {emptyLabel}
              </td>
            </tr>
          )}
          {rows.map((r, i) => {
            const isOpen = openId === r.id;
            return (
              <>
                <tr
                  key={r.id}
                  onClick={() => renderExpanded && setOpenId(isOpen ? null : r.id)}
                  style={{ '--i': i }}
                  className={`reveal border-t border-zinc-800 t-fast ${
                    renderExpanded ? 'cursor-pointer hover:bg-ink-850' : 'hover:bg-ink-850/60'
                  }`}
                >
                  {renderExpanded && (
                    <td className="px-2 text-ink-500">
                      <ChevronRight size={14} className={`t-fast ${isOpen ? 'rotate-90 text-ink-200' : ''}`} />
                    </td>
                  )}
                  {columns.map((c) => (
                    <td
                      key={c.key}
                      className={`px-4 py-2 ${c.align === 'right' ? 'text-right tabular-nums' : ''} ${c.className || ''}`}
                    >
                      {c.render ? c.render(r) : r[c.key]}
                    </td>
                  ))}
                </tr>
                {renderExpanded && (
                  <tr key={`${r.id}-x`} className="border-t border-zinc-800/50 bg-ink-950">
                    <td colSpan={columns.length + 1} className="p-0">
                      <div className={`expand ${isOpen ? 'is-open' : ''}`}>
                        <div>{isOpen && renderExpanded(r)}</div>
                      </div>
                    </td>
                  </tr>
                )}
              </>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
