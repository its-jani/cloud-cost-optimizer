// Thin fetch wrapper — one place to change the base URL, add auth headers, etc.
// Uses native fetch API (Ponytail principle: no axios unless we need its features).
const BASE = '/api';

async function req(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text();
    let detail; try { detail = JSON.parse(text); } catch { detail = { message: text }; }
    throw new Error(detail.message || detail.error || `HTTP ${res.status}`);
  }
  return res.status === 204 ? null : res.json();
}

function qs(params = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null));
  const s = new URLSearchParams(clean).toString();
  return s ? `?${s}` : '';
}

export const api = {
  // Auth
  connect: (body) => req('/auth/connect', { method: 'POST', body }),
  accounts: () => req('/auth/accounts'),
  removeAccount: (id) => req(`/auth/accounts/${id}`, { method: 'DELETE' }),

  // Scan
  runScan: (accountId) => req(`/scan/${accountId}`, { method: 'POST' }),
  scanRuns: (accountId) => req(`/scan/${accountId}/runs`),
  getScanStatus: (scanRunId) => req(`/scan/${scanRunId}/status`),

  // Inventory
  resources: (params = {}) => req(`/resources${qs(params)}`),
  regions: (params = {}) => req(`/resources/regions${qs(params)}`),

  // Recommendations
  recommendations: (params = {}) => req(`/recommendations${qs(params)}`),
  updateRec: (id, status) => req(`/recommendations/${id}`, { method: 'PATCH', body: { status } }),

  // Summary
  summary: (params = {}) => req(`/summary${qs(params)}`),

  // Exports (CSV download URLs)
  exportInventoryUrl: (params = {}) => `${BASE}/export/inventory.csv${qs(params)}`,
  exportRecommendationsUrl: (params = {}) => `${BASE}/export/recommendations.csv${qs(params)}`,
};

export function downloadCsv(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
