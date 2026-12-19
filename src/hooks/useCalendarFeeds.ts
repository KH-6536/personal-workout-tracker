import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import type { CalendarFeed } from '../types/database';

export interface FeedSyncResult {
  calendar_id: string;
  name: string;
  added: number;
  updated: number;
  removed: number;
  event_count: number;
  error: string | null;
}

/** All of the user's connected calendars (Work, Personal, ...), plus sync. */
export function useCalendarFeeds(userId: string | undefined) {
  const [feeds, setFeeds] = useState<CalendarFeed[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchFeeds = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase
      .from('calendar_feeds')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true });
    if (error) console.error('[calendars] fetch failed:', error);
    else setFeeds(data ?? []);
    setLoading(false);
  }, [userId]);

  useEffect(() => { fetchFeeds(); }, [fetchFeeds]);

  /** Sync every calendar (or one) for a day. Returns per-calendar results. */
  const sync = useCallback(async (date: string, calendarId?: string, tz?: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Not authenticated');
    const timezone = tz || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const res = await fetch('/api/gcal/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ date, timezone, calendar_id: calendarId }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `Sync failed (${res.status})`);
    await fetchFeeds();
    return (body.calendars ?? []) as FeedSyncResult[];
  }, [fetchFeeds]);

  const addFeed = useCallback(async (values: { name: string; color: string; ical_url: string }) => {
    if (!userId) throw new Error('Not signed in');
    const { data, error } = await supabase
      .from('calendar_feeds')
      .insert({ user_id: userId, ...values })
      .select()
      .single();
    if (error) throw error;
    setFeeds((prev) => [...prev, data as CalendarFeed]);
    return data as CalendarFeed;
  }, [userId]);

  const updateFeed = useCallback(async (id: string, patch: Partial<Pick<CalendarFeed, 'name' | 'color' | 'ical_url'>>) => {
    const { error } = await supabase.from('calendar_feeds').update(patch).eq('id', id);
    if (error) throw error;
    setFeeds((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  }, []);

  /** Removing a calendar also removes the events it synced (FK cascade). */
  const removeFeed = useCallback(async (id: string) => {
    const { error } = await supabase.from('calendar_feeds').delete().eq('id', id);
    if (error) throw error;
    setFeeds((prev) => prev.filter((f) => f.id !== id));
  }, []);

  return { feeds, loading, sync, addFeed, updateFeed, removeFeed, refetch: fetchFeeds };
}
