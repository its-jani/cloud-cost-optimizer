// Display formatters. Native Intl API — no date-fns / numeral needed.
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateFmt = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: '2-digit' });
const monthFmt = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short' });

export const money   = (n) => usd.format(Number(n) || 0);
export const money2  = (n) => usd2.format(Number(n) || 0);
export const date    = (d) => d ? dateFmt.format(new Date(d)) : '—';
export const monthLabel = (ym) => {
  // 'YYYY-MM' → 'Sep 2026'
  const [y, m] = String(ym).split('-').map(Number);
  return monthFmt.format(new Date(y, (m || 1) - 1, 1));
};
export const bytes = (n) => {
  const gb = Number(n) / 1024 ** 3;
  if (gb >= 1024) return `${(gb / 1024).toFixed(1)} TB`;
  if (gb >= 1)    return `${gb.toFixed(1)} GB`;
  return `${(Number(n) / 1024 ** 2).toFixed(1)} MB`;
};
