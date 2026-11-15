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

export const api = {
  // Auth
  connect: (body) => req('/auth/connect', { method: 'POST', body }),
  accounts: () => req('/auth/accounts'),
  removeAccount: (id) => req(`/auth/accounts/${id}`, { method: 'DELETE' }),

  // Scan
  runScan: (accountId) => req(`/scan/${accountId}`, { method: 'POST' }),
  scanRuns: (accountId) => req(`/scan/${accountId}/runs`),

  // Inventory
  resources: (params = {}) => req(`/resources?${new URLSearchParams(params)}`),
  regions: (params = {}) => req(`/resources/regions?${new URLSearchParams(params)}`),

  // Recommendations
  recommendations: (params = {}) => req(`/recommendations?${new URLSearchParams(params)}`),
  updateRec: (id, status) => req(`/recommendations/${id}`, { method: 'PATCH', body: { status } }),

  // Summary
  summary: (params = {}) => req(`/summary?${new URLSearchParams(params)}`),
};
