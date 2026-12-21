import { supabase } from './supabase';
import type { ActiveExercise } from '../types/database';

export interface WorkoutSnapshot {
  sessionId: string;
  userId: string;
  templateId: string | null;
  templateName: string | null;
  startedAt: string;
  exercises: ActiveExercise[];
}

function setRows(snap: WorkoutSnapshot) {
  return snap.exercises.flatMap((ex) =>
    ex.sets
      .filter((s) => s.reps || s.weight)
      .map((s) => ({
        session_id: snap.sessionId,
        exercise_id: s.exercise_id,
        exercise_name: s.exercise_name,
        set_number: s.set_number,
        reps: s.reps ? parseInt(s.reps) : null,
        weight: s.weight ? parseFloat(s.weight) : null,
      }))
  );
}

/**
 * Write the workout as it stands right now: the session row plus every set with
 * reps or weight. Safe to call repeatedly; each call replaces the session's sets.
 * A workout with nothing logged is not saved (and is removed if it was saved before).
 */
export async function saveWorkoutToDb(snap: WorkoutSnapshot): Promise<boolean> {
  const rows = setRows(snap);

  if (rows.length === 0) {
    // Nothing logged (or everything cleared): make sure no empty workout lingers in history.
    const { error } = await supabase.from('workout_sessions').delete().eq('id', snap.sessionId);
    if (error) console.error('Error removing empty workout:', error);
    return !error;
  }

  const { error: sErr } = await supabase.from('workout_sessions').upsert({
    id: snap.sessionId,
    user_id: snap.userId,
    template_id: snap.templateId,
    template_name: snap.templateName || 'Custom Workout',
    started_at: snap.startedAt,
    completed_at: new Date().toISOString(),
  });
  if (sErr) {
    console.error('Error saving workout session:', sErr);
    return false;
  }

  const { error: dErr } = await supabase.from('workout_sets').delete().eq('session_id', snap.sessionId);
  if (dErr) {
    console.error('Error replacing workout sets:', dErr);
    return false;
  }
  const { error: iErr } = await supabase.from('workout_sets').insert(rows);
  if (iErr) {
    console.error('Error saving workout sets:', iErr);
    return false;
  }
  return true;
}

// One save at a time across the whole app, so two saves can't interleave their
// delete + insert and double up sets.
let chain: Promise<unknown> = Promise.resolve();

export function queueWorkoutSave(snap: WorkoutSnapshot): Promise<boolean> {
  const run = chain.then(() => saveWorkoutToDb(snap));
  chain = run.catch(() => false);
  return run;
}
