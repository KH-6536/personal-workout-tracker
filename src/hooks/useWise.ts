import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { WiseBalance, WiseStatus, WiseTransaction } from '../types/database';

async function callWise(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('wise', { body });
  if (error) {
    // The function's JSON error message is more useful than the generic one.
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx) msg = (await ctx.json()).error ?? msg;
    } catch { /* keep generic */ }
    throw new Error(msg);
  }
  return data as { ok?: boolean; error?: string };
}

/** Wise connection status, balances and transactions since `sinceIso`. Syncs on open (at most every 10 min). */
export function useWise(userId: string | undefined, sinceIso: string) {
  const [status, setStatus] = useState<WiseStatus | null>(null);
  const [balances, setBalances] = useState<WiseBalance[]>([]);
  const [transactions, setTransactions] = useState<WiseTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    const [s, b, t] = await Promise.all([
      supabase.rpc('wise_status'),
      supabase.from('wise_balances').select('balance_id, profile_id, balance_type, name, currency, amount, amount_home').eq('user_id', userId),
      supabase.from('wise_transactions').select('*').eq('user_id', userId).gte('occurred_at', sinceIso).order('occurred_at', { ascending: false }).limit(2000),
    ]);
    const st = (s.data as WiseStatus[] | null)?.[0] ?? null;
    setStatus(st);
    setBalances((b.data as WiseBalance[]) ?? []);
    setTransactions((t.data as WiseTransaction[]) ?? []);
    setLoading(false);
    return st;
  }, [userId, sinceIso]);

  const sync = useCallback(async (force = false, days?: number) => {
    setSyncing(true);
    setError(null);
    try {
      await callWise({ action: 'sync', force, days });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    await load();
    setSyncing(false);
  }, [load]);

  useEffect(() => {
    let alive = true;
    load().then((st) => {
      if (alive && st) void sync(false);
    });
    return () => { alive = false; };
  }, [load, sync]);

  const connect = useCallback(async (token: string, homeCurrency: string) => {
    setSyncing(true);
    setError(null);
    try {
      await callWise({ action: 'connect', token, home_currency: homeCurrency });
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setSyncing(false);
    }
  }, [load]);

  const disconnect = useCallback(async () => {
    await callWise({ action: 'disconnect' });
    await load();
  }, [load]);

  const setCurrency = useCallback(async (home: string) => {
    setSyncing(true);
    try {
      await callWise({ action: 'set_currency', home_currency: home });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    await load();
    setSyncing(false);
  }, [load]);

  return { status, balances, transactions, loading, syncing, error, sync, connect, disconnect, setCurrency };
}
