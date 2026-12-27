import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { newSyncKey } from '../lib/screenTime';
import type { ScreenTimeHour } from '../types/database';

export interface SyncKeyInfo {
  created_at: string;
  last_seen_at: string | null;
}

/** Hourly screen time rows between two instants, plus the sync key's status. */
export function useScreenTime(userId: string | undefined, from: Date, to: Date) {
  const [hours, setHours] = useState<ScreenTimeHour[]>([]);
  const [keyInfo, setKeyInfo] = useState<SyncKeyInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const fromIso = from.toISOString();
  const toIso = to.toISOString();

  const load = useCallback(async () => {
    if (!userId) return;
    const [h, k] = await Promise.all([
      supabase
        .from('screen_time_hours')
        .select('*')
        .eq('user_id', userId)
        .gte('hour_start', fromIso)
        .lt('hour_start', toIso)
        .order('hour_start'),
      supabase.from('screen_time_keys').select('created_at, last_seen_at').eq('user_id', userId).maybeSingle(),
    ]);
    if (h.error) console.error('Error loading screen time:', h.error);
    setHours((h.data as ScreenTimeHour[]) ?? []);
    setKeyInfo((k.data as SyncKeyInfo | null) ?? null);
    setLoading(false);
  }, [userId, fromIso, toIso]);

  useEffect(() => {
    load();
    // New data arrives every 5 minutes from the Mac.
    const id = window.setInterval(load, 2 * 60_000);
    return () => clearInterval(id);
  }, [load]);

  /** Make a new sync key (replacing any old one). Returns the plain key, shown once. */
  const createKey = useCallback(async () => {
    if (!userId) return null;
    const { key, hash } = await newSyncKey();
    const { error } = await supabase
      .from('screen_time_keys')
      .upsert({ user_id: userId, key_hash: hash, created_at: new Date().toISOString(), last_seen_at: null }, { onConflict: 'user_id' });
    if (error) {
      console.error('Error creating sync key:', error);
      return null;
    }
    setKeyInfo({ created_at: new Date().toISOString(), last_seen_at: null });
    return key;
  }, [userId]);

  const disconnect = useCallback(async () => {
    if (!userId) return;
    await supabase.from('screen_time_keys').delete().eq('user_id', userId);
    setKeyInfo(null);
  }, [userId]);

  return { hours, keyInfo, loading, reload: load, createKey, disconnect };
}
