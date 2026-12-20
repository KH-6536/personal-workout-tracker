import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import type { SplitTemplate, TemplateExercise } from '../types/database';

export function useTemplates(userId: string | undefined) {
  const [templates, setTemplates] = useState<SplitTemplate[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchTemplates = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('split_templates')
      .select('*')
      .eq('user_id', userId)
      .order('name');
    if (error) console.error('Error fetching templates:', error);
    else setTemplates(data ?? []);
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    fetchTemplates();
  }, [fetchTemplates]);

  const createTemplate = useCallback(
    async (name: string) => {
      if (!userId) return null;
      const { data, error } = await supabase
        .from('split_templates')
        .insert({ user_id: userId, name })
        .select()
        .single();
      if (error) throw error;
      setTemplates((prev) => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
      return data;
    },
    [userId]
  );

  const updateTemplate = useCallback(async (id: string, name: string) => {
    const { error } = await supabase
      .from('split_templates')
      .update({ name, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw error;
    setTemplates((prev) =>
      prev.map((t) => (t.id === id ? { ...t, name } : t))
    );
  }, []);

  const deleteTemplate = useCallback(async (id: string) => {
    const { error } = await supabase.from('split_templates').delete().eq('id', id);
    if (error) throw error;
    setTemplates((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return { templates, loading, createTemplate, updateTemplate, deleteTemplate, refetch: fetchTemplates };
}

export function useTemplateExercises(templateId: string | undefined) {
  const [templateExercises, setTemplateExercises] = useState<TemplateExercise[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchTemplateExercises = useCallback(async () => {
    if (!templateId) {
      setTemplateExercises([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from('template_exercises')
      .select('*, exercise:exercises(*)')
      .eq('template_id', templateId)
      .order('sort_order');
    if (error) console.error('Error fetching template exercises:', error);
    else setTemplateExercises(data ?? []);
    setLoading(false);
  }, [templateId]);

  useEffect(() => {
    fetchTemplateExercises();
  }, [fetchTemplateExercises]);

  const addExerciseToTemplate = useCallback(
    async (exerciseId: string, sortOrder: number, defaultSets: number = 3) => {
      if (!templateId) return;
      const { data, error } = await supabase
        .from('template_exercises')
        .insert({
          template_id: templateId,
          exercise_id: exerciseId,
          sort_order: sortOrder,
          default_sets: defaultSets,
        })
        .select('*, exercise:exercises(*)')
        .single();
      if (error) throw error;
      setTemplateExercises((prev) => [...prev, data].sort((a, b) => a.sort_order - b.sort_order));
    },
    [templateId]
  );

  const removeExerciseFromTemplate = useCallback(async (id: string) => {
    const { error } = await supabase.from('template_exercises').delete().eq('id', id);
    if (error) throw error;
    setTemplateExercises((prev) => prev.filter((te) => te.id !== id));
  }, []);

  const updateSortOrder = useCallback(async (id: string, sortOrder: number) => {
    const { error } = await supabase
      .from('template_exercises')
      .update({ sort_order: sortOrder })
      .eq('id', id);
    if (error) throw error;
    setTemplateExercises((prev) =>
      prev
        .map((te) => (te.id === id ? { ...te, sort_order: sortOrder } : te))
        .sort((a, b) => a.sort_order - b.sort_order)
    );
  }, []);

  const updateDefaultSets = useCallback(async (id: string, defaultSets: number) => {
    if (defaultSets < 1) return;
    const { error } = await supabase
      .from('template_exercises')
      .update({ default_sets: defaultSets })
      .eq('id', id);
    if (error) throw error;
    setTemplateExercises((prev) =>
      prev.map((te) => (te.id === id ? { ...te, default_sets: defaultSets } : te))
    );
  }, []);

  /**
   * Move an exercise one slot up or down. Renumbers the whole list 0..n-1 so
   * duplicate or gapped sort_order values (left by older adds/deletes) can't block a move.
   */
  const moveExercise = useCallback(
    async (index: number, dir: -1 | 1) => {
      const target = index + dir;
      if (index < 0 || target < 0 || index >= templateExercises.length || target >= templateExercises.length) return;
      const next = [...templateExercises];
      [next[index], next[target]] = [next[target], next[index]];
      const renumbered = next.map((te, i) => ({ ...te, sort_order: i }));
      const changed = renumbered.filter((te) => templateExercises.find((o) => o.id === te.id)?.sort_order !== te.sort_order);
      setTemplateExercises(renumbered);
      const results = await Promise.all(
        changed.map((te) => supabase.from('template_exercises').update({ sort_order: te.sort_order }).eq('id', te.id))
      );
      const failed = results.find((r) => r.error);
      if (failed) {
        console.error('Error reordering exercises:', failed.error);
        fetchTemplateExercises();
      }
    },
    [templateExercises, fetchTemplateExercises]
  );

  return {
    templateExercises,
    loading,
    addExerciseToTemplate,
    removeExerciseFromTemplate,
    updateSortOrder,
    updateDefaultSets,
    moveExercise,
    refetch: fetchTemplateExercises,
  };
}
