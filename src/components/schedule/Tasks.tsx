import { useMemo, useState } from 'react';
import { Plus, X, Trash2, Check, Tag, ChevronDown, ChevronRight, Clock, GripVertical, CalendarX } from 'lucide-react';
import { format } from 'date-fns';
import type { Project, Task, TaskLabel, TaskStatus } from '../../types/database';
import { TASK_STATUSES } from '../../types/database';
import type { ProjectInput, TaskInput } from '../../hooks/useTasks';
import { ProjectBar, ProjectHeader, type ProjectFilter } from './Projects';
import { dateForLabel, fmtMinutes, toMinutes } from '../../lib/scheduleTime';
import { drag } from './dragState';
import { LABEL_COLORS, sortTasks } from './taskUtils';

const NO_LABEL_COLOR = '#475569';
const FILTER_KEY = 'taskLabelFilter';

const NEXT_STATUS: Record<TaskStatus, TaskStatus> = { todo: 'in_progress', in_progress: 'done', done: 'todo' };

// ============================================
// StatusButton — click to cycle Not started → In progress → Done
// ============================================
export function StatusButton({ status, color, onClick, size = 20 }: {
  status: TaskStatus; color: string; onClick: () => void; size?: number;
}) {
  const title = status === 'todo' ? 'Not started (click: start)' : status === 'in_progress' ? 'In progress (click: done)' : 'Done (click: reopen)';
  return (
    <button
      className={`task-status task-status-${status}`}
      style={{ '--task-color': color, width: size, height: size } as React.CSSProperties}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      title={title}
      aria-label={title}
    >
      {status === 'done' && <Check size={size * 0.65} strokeWidth={3.5} />}
    </button>
  );
}

// ============================================
// TaskCard
// ============================================
export function TaskCard({ task, label, project, today, onOpen, onUpdate, draggable }: {
  task: Task;
  label: TaskLabel | undefined;
  project?: Project;
  today: string;
  onOpen: () => void;
  onUpdate: (patch: TaskInput) => void;
  draggable: boolean;
}) {
  const color = label?.color ?? NO_LABEL_COLOR;
  const planned = task.scheduled_date && task.start_time;
  const when = planned
    ? `${task.scheduled_date === today ? 'Today' : format(dateForLabel(task.scheduled_date!), 'EEE MMM d')} · ${fmtMinutes(toMinutes(task.start_time!))}`
    : null;
  return (
    <div
      className={`task-card is-${task.status}`}
      style={{ '--task-color': color } as React.CSSProperties}
      draggable={draggable}
      onDragStart={(e) => {
        drag.taskId = task.id;
        drag.offsetMin = 0;
        drag.duration = task.duration_min;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', task.title);
        document.body.classList.add('is-dragging-task');
      }}
      onDragEnd={() => {
        drag.taskId = null;
        document.body.classList.remove('is-dragging-task');
      }}
      onClick={onOpen}
    >
      {draggable && <GripVertical size={14} className="task-card-grip" />}
      <StatusButton status={task.status} color={color} onClick={() => onUpdate({ status: NEXT_STATUS[task.status] })} />
      <div className="task-card-body">
        <div className="task-card-title">{task.title}</div>
        {(label || when || project) && (
          <div className="task-card-meta">
            {project && <span className="task-project-pill" style={{ '--proj-color': project.color } as React.CSSProperties}>{project.name}</span>}
            {label && <span className="task-label-pill" style={{ '--task-color': color } as React.CSSProperties}>{label.name}</span>}
            {when && <span className="task-when"><Clock size={11} /> {when}</span>}
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================
// StatusSection — one status group; also a drop target to change status
// ============================================
function StatusSection({ status, title, tasks, labelsById, projectsById, today, collapsed, onToggleCollapsed, onOpen, onUpdate, draggable, board }: {
  status: TaskStatus;
  title: string;
  tasks: Task[];
  labelsById: Map<string, TaskLabel>;
  projectsById: Map<string, Project> | null;
  today: string;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onOpen: (t: Task) => void;
  onUpdate: (id: string, patch: TaskInput) => void;
  draggable: boolean;
  board?: boolean;
}) {
  const [over, setOver] = useState(false);
  return (
    <section
      className={`task-section task-section-${status} ${over ? 'is-over' : ''} ${board ? 'is-board' : ''}`}
      onDragOver={(e) => {
        if (!drag.taskId) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (!over) setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (drag.taskId) onUpdate(drag.taskId, { status });
      }}
    >
      <button className="task-section-head" onClick={onToggleCollapsed}>
        {board ? null : collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        <span className={`task-section-dot task-section-dot-${status}`} />
        {title}
        <span className="task-section-count">{tasks.length}</span>
      </button>
      {!collapsed && (
        <div className="task-section-list">
          {tasks.map((t) => (
            <TaskCard
              key={t.id}
              task={t}
              label={t.label_id ? labelsById.get(t.label_id) : undefined}
              project={projectsById && t.project_id ? projectsById.get(t.project_id) : undefined}
              today={today}
              onOpen={() => onOpen(t)}
              onUpdate={(patch) => onUpdate(t.id, patch)}
              draggable={draggable}
            />
          ))}
          {tasks.length === 0 && <div className="task-section-empty">{draggable ? 'Drop tasks here' : 'Nothing here'}</div>}
        </div>
      )}
    </section>
  );
}

// ============================================
// TaskPanel — quick add, label filter, and status groups (list or board)
// ============================================
export function TaskPanel({
  tasks, labels, projects, projectFilter, onProjectFilter, onNewProject, onEditProject, onUpdateProject,
  today, onAdd, onUpdate, onOpen, onManageLabels, draggable, board,
}: {
  tasks: Task[];
  labels: TaskLabel[];
  projects: Project[];
  projectFilter: ProjectFilter;
  onProjectFilter: (f: ProjectFilter) => void;
  onNewProject: () => void;
  onEditProject: (p: Project) => void;
  onUpdateProject: (id: string, patch: ProjectInput) => void;
  today: string;
  onAdd: (title: string, labelId: string | null, projectId: string | null) => void;
  onUpdate: (id: string, patch: TaskInput) => void;
  onOpen: (t: Task) => void;
  onManageLabels: () => void;
  draggable: boolean;
  board?: boolean;
}) {
  const labelsById = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);
  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const selectedProject = projectFilter !== 'all' && projectFilter !== 'none' ? projectsById.get(projectFilter) : undefined;
  const inProject = projectFilter === 'all'
    ? tasks
    : tasks.filter((t) => (projectFilter === 'none' ? !t.project_id : t.project_id === projectFilter));
  const [filter, setFilter] = useState<string | null>(() => localStorage.getItem(FILTER_KEY));
  const [draft, setDraft] = useState('');
  const defaultLabel = labels.find((l) => l.name.toLowerCase() === 'normal')?.id ?? null;
  const [newLabel, setNewLabel] = useState<string | null | undefined>(undefined);
  const chosenLabel = newLabel === undefined ? (filter ?? defaultLabel) : newLabel;
  const [doneCutoff] = useState(() => Date.now() - 14 * 86_400_000);
  const [collapsed, setCollapsed] = useState<Record<TaskStatus, boolean>>({ todo: false, in_progress: false, done: true });

  const setFilterSaved = (id: string | null) => {
    setFilter(id);
    if (id) localStorage.setItem(FILTER_KEY, id);
    else localStorage.removeItem(FILTER_KEY);
  };

  const visible = sortTasks(filter ? inProject.filter((t) => t.label_id === filter) : inProject, labels);
  const byStatus = (s: TaskStatus) => {
    const list = visible.filter((t) => t.status === s);
    // Most recently finished first, and only the last 2 weeks in the list.
    if (s === 'done') {
      return list
        // Inside a project, show all of its finished tasks; elsewhere only the last 2 weeks.
        .filter((t) => selectedProject || !t.completed_at || new Date(t.completed_at).getTime() > doneCutoff)
        .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''));
    }
    return list;
  };

  const submit = () => {
    const title = draft.trim();
    if (!title) return;
    onAdd(title, chosenLabel, selectedProject?.id ?? null);
    setDraft('');
    setNewLabel(undefined);
  };

  const order: TaskStatus[] = board ? ['todo', 'in_progress', 'done'] : ['in_progress', 'todo', 'done'];

  return (
    <div className={`task-panel ${board ? 'is-board' : ''}`}>
      <ProjectBar projects={projects} tasks={tasks} filter={projectFilter} onFilter={onProjectFilter} onNew={onNewProject} />
      {selectedProject && (
        <ProjectHeader
          project={selectedProject}
          tasks={tasks}
          today={today}
          onEdit={() => onEditProject(selectedProject)}
          onUpdate={(patch) => onUpdateProject(selectedProject.id, patch)}
        />
      )}
      <div className="task-add">
        <input
          className="task-add-input"
          placeholder={selectedProject ? `Add a task to ${selectedProject.name}` : 'Add a task, press Enter'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
        />
        <div className="task-add-row">
          <div className="task-add-labels">
            {labels.map((l) => (
              <button
                key={l.id}
                className={`task-label-choice ${chosenLabel === l.id ? 'on' : ''}`}
                style={{ '--task-color': l.color } as React.CSSProperties}
                onClick={() => setNewLabel(chosenLabel === l.id ? null : l.id)}
                title={l.name}
              >
                {l.name}
              </button>
            ))}
          </div>
          <button className="task-add-btn" onClick={submit} disabled={!draft.trim()} aria-label="Add task">
            <Plus size={16} />
          </button>
        </div>
      </div>

      <div className="task-filter">
        <button className={`task-filter-chip ${filter === null ? 'on' : ''}`} onClick={() => setFilterSaved(null)}>All</button>
        {labels.map((l) => (
          <button
            key={l.id}
            className={`task-filter-chip ${filter === l.id ? 'on' : ''}`}
            style={{ '--task-color': l.color } as React.CSSProperties}
            onClick={() => setFilterSaved(filter === l.id ? null : l.id)}
          >
            <span className="task-filter-dot" />{l.name}
            <span className="task-filter-n">{inProject.filter((t) => t.label_id === l.id && t.status !== 'done').length}</span>
          </button>
        ))}
        <button className="task-filter-chip task-filter-manage" onClick={onManageLabels} title="Edit labels">
          <Tag size={12} /> Labels
        </button>
      </div>

      <div className="task-sections">
        {order.map((s) => (
          <StatusSection
            key={s}
            status={s}
            title={TASK_STATUSES.find((x) => x.status === s)!.label}
            tasks={byStatus(s)}
            labelsById={labelsById}
            projectsById={projectFilter === 'all' ? projectsById : null}
            today={today}
            collapsed={board ? false : collapsed[s]}
            onToggleCollapsed={() => setCollapsed((c) => ({ ...c, [s]: !c[s] }))}
            onOpen={onOpen}
            onUpdate={onUpdate}
            draggable={draggable}
            board={board}
          />
        ))}
      </div>
    </div>
  );
}

// ============================================
// TaskModal — edit everything, including planning it onto a day (mobile path)
// ============================================
const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];

export function TaskModal({ task, labels, projects, defaultDate, onClose, onSave, onDelete }: {
  task: Task;
  labels: TaskLabel[];
  projects: Project[];
  defaultDate: string;
  onClose: () => void;
  onSave: (patch: TaskInput) => void;
  onDelete: () => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes ?? '');
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const [labelId, setLabelId] = useState<string | null>(task.label_id);
  const [projectId, setProjectId] = useState<string | null>(task.project_id);
  const [date, setDate] = useState(task.scheduled_date ?? '');
  const [start, setStart] = useState(task.start_time?.slice(0, 5) ?? '');
  const [duration, setDuration] = useState(task.duration_min);

  const save = () => {
    if (!title.trim()) return;
    const planned = date && start;
    onSave({
      title: title.trim(),
      notes: notes.trim() || null,
      status,
      label_id: labelId,
      project_id: projectId,
      scheduled_date: planned ? date : null,
      start_time: planned ? `${start}:00` : null,
      duration_min: duration,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Task</h3>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <input
            className="input task-modal-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
            autoFocus
          />
          <div className="form-label">
            Status
            <div className="task-seg">
              {TASK_STATUSES.map((s) => (
                <button
                  key={s.status}
                  className={`task-seg-btn ${status === s.status ? 'on' : ''} task-seg-${s.status}`}
                  onClick={() => setStatus(s.status)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <label className="form-label">
            Project
            <select className="input" value={projectId ?? ''} onChange={(e) => setProjectId(e.target.value || null)}>
              <option value="">No project</option>
              {projects.filter((p) => p.status === 'active' || p.id === projectId).map((p) => (
                <option key={p.id} value={p.id}>{p.name}{p.status !== 'active' ? ' (finished)' : ''}</option>
              ))}
            </select>
          </label>
          <div className="form-label">
            Label
            <div className="task-add-labels">
              {labels.map((l) => (
                <button
                  key={l.id}
                  className={`task-label-choice ${labelId === l.id ? 'on' : ''}`}
                  style={{ '--task-color': l.color } as React.CSSProperties}
                  onClick={() => setLabelId(labelId === l.id ? null : l.id)}
                >
                  {l.name}
                </button>
              ))}
            </div>
          </div>
          <div className="form-label">
            <span>Plan it <span className="form-hint">on desktop you can also drag it onto the planner</span></span>
            <div className="sched-modal-row">
              <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ flex: 1.3 }} />
              <input className="input" type="time" value={start} step={900}
                onChange={(e) => { setStart(e.target.value); if (!date) setDate(defaultDate); }} style={{ flex: 1 }} />
              <select className="input" value={duration} onChange={(e) => setDuration(Number(e.target.value))} style={{ flex: 0.9 }}>
                {[...new Set([...DURATIONS, duration])].sort((a, b) => a - b).map((d) => (
                  <option key={d} value={d}>{d < 60 ? `${d}m` : `${d / 60}h`}</option>
                ))}
              </select>
            </div>
            {(date || start) && (
              <button className="task-unplan" onClick={() => { setDate(''); setStart(''); }}>
                <CalendarX size={13} /> Remove from planner
              </button>
            )}
          </div>
          <label className="form-label">
            Notes
            <textarea className="input" rows={3} placeholder="Optional" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        </div>
        <div className="modal-foot">
          <button className="btn-danger-outline" onClick={onDelete}><Trash2 size={14} /> Delete</button>
          <div className="modal-foot-right">
            <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" onClick={save} disabled={!title.trim()}>Save</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================
// LabelsModal — create / rename / recolor / delete labels
// ============================================
export function LabelsModal({ labels, onClose, onAdd, onUpdate, onDelete }: {
  labels: TaskLabel[];
  onClose: () => void;
  onAdd: (name: string, color: string) => Promise<void>;
  onUpdate: (id: string, patch: { name?: string; color?: string }) => void;
  onDelete: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(LABEL_COLORS[4]);
  const [picking, setPicking] = useState<string | null>(null);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Labels</h3>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div className="label-list">
            {labels.map((l) => (
              <div key={l.id} className="label-row">
                <button
                  className="label-row-swatch"
                  style={{ background: l.color }}
                  onClick={() => setPicking(picking === l.id ? null : l.id)}
                  aria-label="Change color"
                />
                <input
                  className="input label-row-name"
                  defaultValue={l.name}
                  onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== l.name) onUpdate(l.id, { name: v }); }}
                />
                <button
                  className="btn btn-ghost"
                  onClick={() => { if (window.confirm(`Delete "${l.name}"? Tasks keep existing, just without this label.`)) onDelete(l.id); }}
                  aria-label={`Delete ${l.name}`}
                >
                  <Trash2 size={14} />
                </button>
                {picking === l.id && (
                  <div className="sched-swatches label-row-picker">
                    {LABEL_COLORS.map((c) => (
                      <button key={c} className={`sched-swatch ${c === l.color ? 'is-selected' : ''}`} style={{ background: c }}
                        onClick={() => { onUpdate(l.id, { color: c }); setPicking(null); }} aria-label={c} />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="form-label">
            New label
            <div className="sched-modal-row">
              <input className="input" placeholder="e.g. Business, Sales, Health" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} />
              <button className="btn btn-primary" disabled={!name.trim()}
                onClick={async () => { await onAdd(name.trim(), color); setName(''); }}>
                <Plus size={16} /> Add
              </button>
            </div>
            <div className="sched-swatches">
              {LABEL_COLORS.map((c) => (
                <button key={c} className={`sched-swatch ${c === color ? 'is-selected' : ''}`} style={{ background: c }}
                  onClick={() => setColor(c)} aria-label={c} />
              ))}
            </div>
          </div>
        </div>
        <div className="modal-foot">
          <span />
          <div className="modal-foot-right">
            <button className="btn btn-primary" onClick={onClose}>Done</button>
          </div>
        </div>
      </div>
    </div>
  );
}
