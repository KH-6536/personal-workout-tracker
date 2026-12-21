import type { ActiveExercise } from '../types/database';

// iOS (and Android) kill backgrounded PWAs to free memory. When that happens the
// app cold-starts at "/" and any in-memory workout is gone. We mirror the active
// workout into localStorage on every change so it can be restored.

const KEY = 'activeWorkoutDraft:v1';
// Drafts older than this are treated as abandoned.
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

export interface WorkoutDraft {
  /** workout_sessions.id this draft saves into (older drafts may lack it). */
  sessionId?: string;
  /** updatedAt of the last version that reached the database. */
  syncedAt?: string | null;
  templateId: string;
  templateName: string | null;
  startedAt: string;
  updatedAt: string;
  exercises: ActiveExercise[];
  completedSetIds: string[];
  collapsedExerciseIds: string[];
}

export function loadWorkoutDraft(): WorkoutDraft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw) as WorkoutDraft;
    if (!draft?.templateId || !Array.isArray(draft.exercises)) return null;
    // Old drafts are dropped only once they're safely in the database.
    const synced = draft.syncedAt != null && draft.syncedAt === draft.updatedAt;
    if (synced && Date.now() - new Date(draft.updatedAt).getTime() > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

export function saveWorkoutDraft(draft: WorkoutDraft) {
  try {
    localStorage.setItem(KEY, JSON.stringify(draft));
  } catch (err) {
    console.error('Failed to persist workout draft:', err);
  }
}

/** Record that the draft as of `updatedAt` is in the database (if it hasn't changed since). */
export function markWorkoutDraftSynced(updatedAt: string) {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const draft = JSON.parse(raw) as WorkoutDraft;
    if (draft.updatedAt !== updatedAt) return;
    localStorage.setItem(KEY, JSON.stringify({ ...draft, syncedAt: updatedAt }));
  } catch {
    // ignore
  }
}

/** Raw read with no expiry, for pushing a leftover draft to the database. */
export function peekWorkoutDraft(): WorkoutDraft | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as WorkoutDraft) : null;
  } catch {
    return null;
  }
}

export function clearWorkoutDraft() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

// ---- Bodyweight unit preference ----

export type WeightUnit = 'kg' | 'lbs';
const UNIT_KEY = 'bodyweightUnit';
export const KG_TO_LBS = 2.20462;

export function getWeightUnit(): WeightUnit {
  try {
    return localStorage.getItem(UNIT_KEY) === 'lbs' ? 'lbs' : 'kg';
  } catch {
    return 'kg';
  }
}

export function setWeightUnit(unit: WeightUnit) {
  try {
    localStorage.setItem(UNIT_KEY, unit);
  } catch {
    // ignore
  }
}
