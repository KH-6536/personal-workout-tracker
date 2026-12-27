import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, X, Trash2, Pin, PinOff, Pencil, Target, CalendarDays, CheckCircle2, RotateCcw, ArrowRight } from 'lucide-react';
import { format } from 'date-fns';
import type { Project, Task, TaskStatus } from '../../types/database';
import type { ProjectInput } from '../../hooks/useTasks';
import { dateForLabel, shiftDate } from '../../lib/scheduleTime';
import { endOfMonth, projectStats, NEXT_STATUS, type ProjectFilter } from './projectUtils';
export type { ProjectFilter };
import { LABEL_COLORS } from './taskUtils';
import { StatusButton } from './Tasks';

const PACE_TEXT = { ahead: 'Ahead of pace', on: 'On pace', behind: 'Behind pace' } as const;

function ProgressTrack({ pct, timePct, color }: { pct: number; timePct: number | null; color: string }) {
  return (
    <div className="proj-track" role="img" aria-label={`${Math.round(pct * 100)}% of tasks done${timePct !== null ? `, ${Math.round(timePct * 100)}% of the time used` : ''}`}>
      <div className="proj-track-fill" style={{ width: `${pct * 100}%`, background: color }} />
      {timePct !== null && <div className="proj-track-time" style={{ left: `${timePct * 100}%` }} title="Where you should be by today" />}
    </div>
  );
}

// ============================================
// ProjectBar — choose which project the task list shows (and new tasks go into)
// ============================================
export function ProjectBar({ projects, tasks, filter, onFilter, onNew }: {
  projects: Project[];
  tasks: Task[];
  filter: ProjectFilter;
  onFilter: (f: ProjectFilter) => void;
  onNew: () => void;
}) {
  const active = projects.filter((p) => p.status === 'active').sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.sort_order - b.sort_order);
  const finished = projects.filter((p) => p.status !== 'active');
  const openCount = (id: string | null) => tasks.filter((t) => t.project_id === id && t.status !== 'done').length;
  const selectedFinished = finished.find((p) => p.id === filter);
  return (
    <div className="proj-bar">
      <button className={`proj-chip ${filter === 'all' ? 'on' : ''}`} onClick={() => onFilter('all')}>All tasks</button>
      {active.map((p) => (
        <button
          key={p.id}
          className={`proj-chip ${filter === p.id ? 'on' : ''}`}
          style={{ '--proj-color': p.color } as React.CSSProperties}
          onClick={() => onFilter(p.id)}
          title={p.objective ?? p.name}
        >
          {p.pinned ? <Pin size={11} className="proj-chip-pin" /> : <span className="proj-chip-dot" />}
          {p.name}
          <span className="proj-chip-n">{openCount(p.id)}</span>
        </button>
      ))}
      {selectedFinished && (
        <button className="proj-chip on" style={{ '--proj-color': selectedFinished.color } as React.CSSProperties}>
          <CheckCircle2 size={11} /> {selectedFinished.name}
        </button>
      )}
      <button className={`proj-chip ${filter === 'none' ? 'on' : ''}`} onClick={() => onFilter('none')}>
        No project <span className="proj-chip-n">{openCount(null)}</span>
      </button>
      {finished.length > 0 && !selectedFinished && (
        <select
          className="proj-chip proj-chip-select"
          value=""
          onChange={(e) => e.target.value && onFilter(e.target.value)}
          aria-label="Finished projects"
        >
          <option value="">Finished ({finished.length})</option>
          {finished.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      <button className="proj-chip proj-chip-new" onClick={onNew}><Plus size={12} /> Project</button>
    </div>
  );
}

// ============================================
// ProjectHeader — the selected project's goal, deadline and progress, above its tasks
// ============================================
export function ProjectHeader({ project, tasks, today, onEdit, onUpdate }: {
  project: Project;
  tasks: Task[];
  today: string;
  onEdit: () => void;
  onUpdate: (patch: ProjectInput) => void;
}) {
  const s = projectStats(project, tasks, today);
  const done = project.status !== 'active';
  return (
    <div className={`proj-head ${done ? 'is-done' : ''}`} style={{ '--proj-color': project.color } as React.CSSProperties}>
      <div className="proj-head-top">
        <div className="proj-head-name">{project.name}</div>
        <div className="proj-head-actions">
          {!done && (
            <button className="btn-icon-small" onClick={() => onUpdate({ pinned: !project.pinned })} title={project.pinned ? 'Unpin' : 'Pin to dashboard and schedule'}>
              {project.pinned ? <PinOff size={15} /> : <Pin size={15} />}
            </button>
          )}
          <button className="btn-icon-small" onClick={onEdit} title="Edit project"><Pencil size={15} /></button>
        </div>
      </div>
      {project.objective && <div className="proj-head-goal"><Target size={13} /> {project.objective}</div>}
      <div className="proj-head-meta">
        {project.deadline && (
          <span className={s.daysLeft !== null && s.daysLeft < 0 && !done ? 'proj-overdue' : ''}>
            <CalendarDays size={12} /> {format(dateForLabel(project.deadline), 'MMM d')}{!done && ` · ${s.deadlineText}`}
          </span>
        )}
        <span>{s.done}/{s.total} tasks done</span>
        {s.pace && <span className={`proj-pace proj-pace-${s.pace}`}>{PACE_TEXT[s.pace]}</span>}
      </div>
      <ProgressTrack pct={s.pct} timePct={done ? null : s.timePct} color={project.color} />
      {done ? (
        <button className="proj-head-complete" onClick={() => onUpdate({ status: 'active' })}><RotateCcw size={13} /> Reopen project</button>
      ) : s.total > 0 && s.done === s.total ? (
        <button className="proj-head-complete is-ready" onClick={() => onUpdate({ status: 'done' })}><CheckCircle2 size={13} /> All tasks done. Mark the project complete</button>
      ) : null}
    </div>
  );
}

// ============================================
// PinnedProject — the focus card on the dashboard and the schedule
// ============================================
export function PinnedProject({ project, tasks, today, onUpdateTask, compact, onOpen }: {
  project: Project | undefined;
  tasks: Task[];
  today: string;
  onUpdateTask: (id: string, patch: { status: TaskStatus }) => void;
  compact?: boolean;
  onOpen?: () => void;
}) {
  const navigate = useNavigate();
  const open = onOpen ?? (() => navigate(project ? `/schedule?tasks=1&project=${project.id}` : '/schedule?tasks=1&newProject=1'));
  if (!project) {
    return (
      <button className="proj-pin proj-pin-empty" onClick={open}>
        <Target size={18} />
        <div>
          <div className="proj-pin-name">No focus project set</div>
          <div className="proj-pin-goal">Pick one goal for this month and pin it here.</div>
        </div>
        <ArrowRight size={16} />
      </button>
    );
  }
  const s = projectStats(project, tasks, today);
  const next = s.open.slice(0, compact ? 2 : 3);
  return (
    <div className={`proj-pin ${compact ? 'is-compact' : ''}`} style={{ '--proj-color': project.color } as React.CSSProperties}>
      <button className="proj-pin-main" onClick={open}>
        <div className="proj-pin-eyebrow"><Pin size={11} /> Focus{project.deadline && <> · {s.deadlineText}</>}</div>
        <div className="proj-pin-name">{project.name}</div>
        {project.objective && <div className="proj-pin-goal">{project.objective}</div>}
        <div className="proj-pin-progress">
          <ProgressTrack pct={s.pct} timePct={s.timePct} color={project.color} />
          <span>{s.done}/{s.total}</span>
          {s.pace && <span className={`proj-pace proj-pace-${s.pace}`}>{PACE_TEXT[s.pace]}</span>}
        </div>
      </button>
      {next.length > 0 ? (
        <div className="proj-pin-next">
          {next.map((t) => (
            <div key={t.id} className="proj-pin-task">
              <StatusButton status={t.status} color={project.color} size={18} onClick={() => onUpdateTask(t.id, { status: NEXT_STATUS[t.status] })} />
              <span>{t.title}</span>
            </div>
          ))}
          {s.open.length > next.length && <div className="proj-pin-more">+{s.open.length - next.length} more</div>}
        </div>
      ) : (
        <div className="proj-pin-next proj-pin-hint">{s.total ? 'Every task is done.' : 'No tasks yet. Break the goal into steps.'}</div>
      )}
    </div>
  );
}

// ============================================
// ProjectModal — create / edit
// ============================================
export function ProjectModal({ project, today, hasPinned, onClose, onSave, onDelete }: {
  project: Project | null;
  today: string;
  hasPinned: boolean;
  onClose: () => void;
  onSave: (input: ProjectInput & { name: string }) => void;
  onDelete?: (withTasks: boolean) => void;
}) {
  const [name, setName] = useState(project?.name ?? '');
  const [objective, setObjective] = useState(project?.objective ?? '');
  const [deadline, setDeadline] = useState(project?.deadline ?? endOfMonth(today));
  const [color, setColor] = useState(project?.color ?? LABEL_COLORS[5]);
  const [pinned, setPinned] = useState(project ? project.pinned : !hasPinned);
  const done = project && project.status !== 'active';

  const save = () => {
    if (!name.trim()) return;
    onSave({ name: name.trim(), objective: objective.trim() || null, deadline: deadline || null, color, pinned: done ? false : pinned });
  };

  const quick = [
    { label: 'End of month', value: endOfMonth(today) },
    { label: '2 weeks', value: shiftDate(today, 14) },
    { label: '30 days', value: shiftDate(today, 30) },
    { label: '90 days', value: shiftDate(today, 90) },
  ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{project ? 'Project' : 'New project'}</h3>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <label className="form-label">
            Name
            <input className="input" placeholder="e.g. Launch the AI agency offer" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </label>
          <label className="form-label">
            <span>Objective <span className="form-hint">what's true when it's done? Make it measurable</span></span>
            <textarea className="input" rows={2} placeholder="e.g. 3 paying clients signed at $2k/mo" value={objective} onChange={(e) => setObjective(e.target.value)} />
          </label>
          <div className="form-label">
            Deadline
            <input className="input" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            <div className="proj-quick">
              {quick.map((q) => (
                <button key={q.label} className={`proj-quick-btn ${deadline === q.value ? 'on' : ''}`} onClick={() => setDeadline(q.value)}>{q.label}</button>
              ))}
              {deadline && <button className="proj-quick-btn" onClick={() => setDeadline('')}>No deadline</button>}
            </div>
          </div>
          <div className="form-label">
            Color
            <div className="sched-swatches">
              {LABEL_COLORS.map((c) => (
                <button key={c} className={`sched-swatch ${c === color ? 'is-selected' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
              ))}
            </div>
          </div>
          {!done && (
            <label className="proj-pin-toggle">
              <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
              <span>
                <span className="proj-pin-toggle-title"><Pin size={13} /> Pin as my focus</span>
                <span className="form-hint">shows first on the dashboard and schedule{hasPinned && !project?.pinned ? '. Replaces the current pin' : ''}</span>
              </span>
            </label>
          )}
        </div>
        <div className="modal-foot">
          {project && onDelete ? (
            <button
              className="btn-danger-outline"
              onClick={() => {
                if (!window.confirm(`Delete "${project.name}"?`)) return;
                const withTasks = window.confirm('Also delete its tasks?\n\nOK = delete the tasks too\nCancel = keep them, without a project');
                onDelete(withTasks);
              }}
            >
              <Trash2 size={14} /> Delete
            </button>
          ) : <span />}
          <div className="modal-foot-right">
            <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" onClick={save} disabled={!name.trim()}>{project ? 'Save' : 'Create'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
