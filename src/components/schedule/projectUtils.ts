import type { Project, Task, TaskStatus } from '../../types/database';
import { dateForLabel } from '../../lib/scheduleTime';

/** 'all' = every task, 'none' = tasks without a project, else a project id. */
export type ProjectFilter = 'all' | 'none' | string;

const DAY = 86_400_000;
export const NEXT_STATUS: Record<TaskStatus, TaskStatus> = { todo: 'in_progress', in_progress: 'done', done: 'todo' };

export function endOfMonth(today: string): string {
  const [y, m] = today.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
}

function daysBetween(a: string, b: string) {
  return Math.round((dateForLabel(b).getTime() - dateForLabel(a).getTime()) / DAY);
}

export function projectStats(project: Project, tasks: Task[], today: string) {
  const mine = tasks.filter((t) => t.project_id === project.id);
  const done = mine.filter((t) => t.status === 'done').length;
  const total = mine.length;
  const pct = total ? done / total : 0;

  let deadlineText: string | null = null;
  let daysLeft: number | null = null;
  let timePct: number | null = null;
  if (project.deadline) {
    daysLeft = daysBetween(today, project.deadline);
    deadlineText = daysLeft > 1 ? `${daysLeft} days left` : daysLeft === 1 ? 'Due tomorrow' : daysLeft === 0 ? 'Due today' : `${-daysLeft} days overdue`;
    const start = project.created_at.slice(0, 10);
    const span = Math.max(1, daysBetween(start, project.deadline));
    timePct = Math.min(1, Math.max(0, daysBetween(start, today) / span));
  }
  // Pace: share of tasks done vs share of the time used up.
  let pace: 'ahead' | 'on' | 'behind' | null = null;
  if (timePct !== null && total > 0 && project.status === 'active') {
    const diff = pct - timePct;
    pace = diff >= 0.1 ? 'ahead' : diff <= -0.1 ? 'behind' : 'on';
  }
  const open = mine
    .filter((t) => t.status !== 'done')
    .sort((a, b) => (a.status === b.status ? a.sort_order - b.sort_order : a.status === 'in_progress' ? -1 : 1));
  return { done, total, pct, deadlineText, daysLeft, timePct, pace, open };
}

