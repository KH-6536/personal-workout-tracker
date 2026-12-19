import type { Task, TaskLabel } from '../../types/database';

export const LABEL_COLORS = [
  '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6',
  '#3b82f6', '#8b5cf6', '#ec4899', '#64748b',
];
export function sortTasks(tasks: Task[], labels: TaskLabel[]): Task[] {
  const rank = new Map(labels.map((l, i) => [l.id, i]));
  const r = (t: Task) => (t.label_id ? rank.get(t.label_id) ?? 99 : 99);
  return [...tasks].sort((a, b) => r(a) - r(b) || a.sort_order - b.sort_order);
}
