import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';

// Global "current account" context. Simple enough that we don't need Redux.
const Ctx = createContext({ accounts: [], current: null, setCurrent: () => {}, refresh: async () => {} });

export function AccountProvider({ children }) {
  const [accounts, setAccounts] = useState([]);
  const [currentId, setCurrentId] = useState(() => Number(localStorage.getItem('currentAccountId')) || null);

  const refresh = async () => {
    try {
      const { accounts } = await api.accounts();
      setAccounts(accounts);
      if (!accounts.find((a) => a.id === currentId) && accounts[0]) setCurrentId(accounts[0].id);
    } catch { /* offline is fine — the settings page surfaces the error */ }
  };

  useEffect(() => { refresh(); }, []);
  useEffect(() => { if (currentId) localStorage.setItem('currentAccountId', String(currentId)); }, [currentId]);

  const value = useMemo(() => ({
    accounts,
    current: accounts.find((a) => a.id === currentId) || accounts[0] || null,
    setCurrent: setCurrentId,
    refresh,
  }), [accounts, currentId]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAccount() {
  // Wrap with fallback so the provider becomes optional in the tree (defensive).
  try { return useContext(Ctx); } catch { return { accounts: [], current: null, setCurrent: () => {}, refresh: async () => {} }; }
}
