import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { DailyNote } from '../types/database';

const HISTORY_DAYS = 120;

/** Diary entries, newest first. One row per local date. */
export function useDailyNotes(userId: string | undefined) {
  const [notes, setNotes] = useState<DailyNote[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const since = new Date(Date.now() - HISTORY_DAYS * 86400000).toISOString().slice(0, 10);
    supabase
      .from('daily_notes')
      .select('*')
      .eq('user_id', userId)
      .gte('note_date', since)
      .order('note_date', { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) console.error('Error loading daily notes:', error);
        setNotes((data as DailyNote[]) ?? []);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  /** Upsert the entry for a date. An entry with no text and no tags is deleted. */
  const saveNote = useCallback(
    async (date: string, body: string, tags: string[]) => {
      if (!userId) return false;
      const empty = body.trim() === '' && tags.length === 0;
      if (empty) {
        setNotes((prev) => prev.filter((n) => n.note_date !== date));
        const { error } = await supabase.from('daily_notes').delete().eq('user_id', userId).eq('note_date', date);
        if (error) console.error('Error deleting daily note:', error);
        return !error;
      }
      const { data, error } = await supabase
        .from('daily_notes')
        .upsert({ user_id: userId, note_date: date, body, tags }, { onConflict: 'user_id,note_date' })
        .select()
        .single();
      if (error) {
        console.error('Error saving daily note:', error);
        return false;
      }
      const row = data as DailyNote;
      setNotes((prev) =>
        [row, ...prev.filter((n) => n.note_date !== date)].sort((a, b) => b.note_date.localeCompare(a.note_date))
      );
      return true;
    },
    [userId]
  );

  return { notes, loading, saveNote };
}
