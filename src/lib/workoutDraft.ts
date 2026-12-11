import type { ActiveExercise } from '../types/database';

// iOS (and Android) kill backgrounded PWAs to free memory. When that happens the
// app cold-starts at "/" and any in-memory workout is gone. We mirror the active
// workout into localStorage on every change so it can be restored.

const KEY = 'activeWorkoutDraft:v1';
// Drafts older than this are treated as abandoned.
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

export interface WorkoutDraft {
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
    if (Date.now() - new Date(draft.updatedAt).getTime() > MAX_AGE_MS) {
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
