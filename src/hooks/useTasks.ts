import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import type { Task, TaskLabel, TaskStatus } from '../types/database';

// Starter labels, created once for a new user. They can rename/recolor/delete them.
export const DEFAULT_LABELS: { name: string; color: string }[] = [
  { name: 'Critical', color: '#ef4444' },
  { name: 'Urgent', color: '#f97316' },
  { name: 'Normal', color: '#3b82f6' },
  { name: 'Low', color: '#64748b' },
];
const SEEDED_KEY = 'taskLabelsSeeded:v1';

export type TaskInput = Partial<Pick<Task,
  'title' | 'notes' | 'status' | 'label_id' | 'scheduled_date' | 'start_time' | 'duration_min' | 'sort_order'
>>;

/** Tasks + labels. Loads everything still open plus recently finished work. */
export function useTasks(userId: string | undefined) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [labels, setLabels] = useState<TaskLabel[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchAll = useCallback(async () => {
    if (!userId) return;
    const since = new Date(Date.now() - 45 * 86_400_000);
    const [tRes, lRes] = await Promise.all([
      supabase
        .from('tasks')
        .select('*')
        .eq('user_id', userId)
        .or(`status.neq.done,completed_at.gte.${since.toISOString()},scheduled_date.gte.${since.toISOString().slice(0, 10)}`)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase.from('task_labels').select('*').eq('user_id', userId).order('sort_order', { ascending: true }),
    ]);
    if (tRes.error) console.error('[tasks] fetch failed:', tRes.error);
    else setTasks(tRes.data ?? []);

    if (lRes.error) {
      console.error('[tasks] labels fetch failed:', lRes.error);
    } else if ((lRes.data ?? []).length === 0 && !localStorage.getItem(SEEDED_KEY)) {
      localStorage.setItem(SEEDED_KEY, '1');
      const { data } = await supabase
        .from('task_labels')
        .insert(DEFAULT_LABELS.map((l, i) => ({ ...l, user_id: userId, sort_order: i })))
        .select();
      setLabels((data ?? []).sort((a, b) => a.sort_order - b.sort_order));
    } else {
      if ((lRes.data ?? []).length) localStorage.setItem(SEEDED_KEY, '1');
      setLabels(lRes.data ?? []);
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const addTask = useCallback(async (input: TaskInput & { title: string }) => {
    if (!userId) return null;
    const row = {
      user_id: userId,
      status: 'todo' as TaskStatus,
      sort_order: Date.now(),
      ...input,
      completed_at: input.status === 'done' ? new Date().toISOString() : null,
    };
    const { data, error } = await supabase.from('tasks').insert(row).select().single();
    if (error) {
      console.error('[tasks] add failed:', error);
      return null;
    }
    setTasks((prev) => [...prev, data]);
    return data as Task;
  }, [userId]);

  const updateTask = useCallback(async (id: string, patch: TaskInput) => {
    const full: Partial<Task> = { ...patch };
    if (patch.status !== undefined) {
      full.completed_at = patch.status === 'done' ? new Date().toISOString() : null;
    }
    let before: Task | undefined;
    setTasks((prev) => prev.map((t) => {
      if (t.id !== id) return t;
      before = t;
      return { ...t, ...full };
    }));
    const { error } = await supabase.from('tasks').update(full).eq('id', id);
    if (error) {
      console.error('[tasks] update failed:', error);
      if (before) setTasks((prev) => prev.map((t) => (t.id === id ? before! : t)));
    }
  }, []);

  const deleteTask = useCallback(async (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    const { error } = await supabase.from('tasks').delete().eq('id', id);
    if (error) {
      console.error('[tasks] delete failed:', error);
      await fetchAll();
    }
  }, [fetchAll]);

  const addLabel = useCallback(async (name: string, color: string) => {
    if (!userId) return;
    const { data, error } = await supabase
      .from('task_labels')
      .insert({ user_id: userId, name, color, sort_order: labels.length })
      .select()
      .single();
    if (error) throw error;
    setLabels((prev) => [...prev, data]);
  }, [userId, labels.length]);

  const updateLabel = useCallback(async (id: string, patch: Partial<Pick<TaskLabel, 'name' | 'color' | 'sort_order'>>) => {
    setLabels((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    const { error } = await supabase.from('task_labels').update(patch).eq('id', id);
    if (error) {
      console.error('[tasks] label update failed:', error);
      await fetchAll();
    }
  }, [fetchAll]);

  const deleteLabel = useCallback(async (id: string) => {
    setLabels((prev) => prev.filter((l) => l.id !== id));
    setTasks((prev) => prev.map((t) => (t.label_id === id ? { ...t, label_id: null } : t)));
    const { error } = await supabase.from('task_labels').delete().eq('id', id);
    if (error) {
      console.error('[tasks] label delete failed:', error);
      await fetchAll();
    }
  }, [fetchAll]);

  return { tasks, labels, loading, addTask, updateTask, deleteTask, addLabel, updateLabel, deleteLabel, refetch: fetchAll };
}
