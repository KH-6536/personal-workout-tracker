import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, X, CalendarClock, ListTodo, Monitor } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CATEGORY_COLOR, CATEGORY_LABEL, CATEGORY_ORDER, fmtDuration, type ScreenSlot } from '../../lib/screenTime';
import type { CalendarFeed, Task, TaskLabel, TimeBlockWithCategory } from '../../types/database';
import type { TaskInput } from '../../hooks/useTasks';
import { blockColor } from '../../hooks/useTimeBlocks';
import { fmtMinutes, toMinutes } from '../../lib/scheduleTime';
import { StatusButton } from './Tasks';
import { drag } from './dragState';

const PPM = 1.25;   // pixels per minute (75px per hour)
const SNAP = 15;    // minutes

interface Span { id: string; start: number; end: number }

/** Side-by-side columns for overlapping items (like any calendar app). */
function layoutOverlaps(items: Span[]): Map<string, { col: number; cols: number }> {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out = new Map<string, { col: number; cols: number }>();
  let cluster: Span[] = [];
  let colEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const it of cluster) out.get(it.id)!.cols = colEnds.length;
    cluster = [];
    colEnds = [];
  };
  for (const it of sorted) {
    if (it.start >= clusterEnd) flush();
    let col = colEnds.findIndex((end) => end <= it.start);
    if (col === -1) { col = colEnds.length; colEnds.push(it.end); } else colEnds[col] = it.end;
    out.set(it.id, { col, cols: 1 });
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.end);
  }
  flush();
  return out;
}

function fmtDur(mins: number) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export default function DayGrid({
  date, axisStart, nowMin, tasks, labelsById, blocks, feedById,
  onDropTask, onCreateTask, onUpdateTask, onOpenTask, onOpenBlock, onToggleBlock, tzLabel, screen,
}: {
  date: string;
  axisStart: number;          // minutes from midnight where the day begins
  nowMin: number | null;      // current minute if viewing today
  tasks: Task[];              // planned onto this date
  labelsById: Map<string, TaskLabel>;
  blocks: TimeBlockWithCategory[];
  feedById: Map<string, CalendarFeed>;
  onDropTask: (id: string, start: number, duration: number) => void;
  /** Create a new task planned at this time (drag or click on empty time in the plan column). */
  onCreateTask?: (title: string, start: number, duration: number) => Promise<unknown> | void;
  onUpdateTask: (id: string, patch: TaskInput) => void;
  onOpenTask: (t: Task) => void;
  onOpenBlock: (b: TimeBlockWithCategory) => void;
  onToggleBlock: (b: TimeBlockWithCategory) => void;
  tzLabel: string;
  /** Hourly screen time for the day; null hides the column (not connected). */
  screen?: ScreenSlot[] | null;
}) {
  const axisEnd = 24 * 60;
  const height = (axisEnd - axisStart) * PPM;
  const y = (min: number) => (min - axisStart) * PPM;

  const scrollRef = useRef<HTMLDivElement>(null);
  const planRef = useRef<HTMLDivElement>(null);
  const [ghost, setGhost] = useState<{ start: number; duration: number } | null>(null);
  const [resizing, setResizing] = useState<{ id: string; duration: number } | null>(null);
  // A block being drawn on empty time, then named.
  const [draft, setDraft] = useState<{ start: number; end: number; naming: boolean } | null>(null);
  const [draftTitle, setDraftTitle] = useState('');

  // Open the day scrolled to "now" (or the first thing on it).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const firstItem = Math.min(
      ...blocks.map((b) => toMinutes(b.start_time)),
      ...tasks.map((t) => toMinutes(t.start_time!)),
      axisEnd,
    );
    const target = nowMin ?? (firstItem < axisEnd ? firstItem : axisStart + 6 * 60);
    el.scrollTop = Math.max(0, y(target) - 140);
    // only when the day changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  // Clear drag highlighting however a drag ends (drop, Esc, dropped outside).
  useEffect(() => {
    const clear = () => {
      document.body.classList.remove('is-dragging-task');
      setGhost(null);
    };
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
    return () => {
      window.removeEventListener('dragend', clear);
      window.removeEventListener('drop', clear);
    };
  }, []);

  const hours = useMemo(() => {
    const out: number[] = [];
    for (let m = Math.ceil(axisStart / 60) * 60; m < axisEnd; m += 60) out.push(m);
    return out;
  }, [axisStart, axisEnd]);

  const blockSpans = blocks.map((b) => ({
    b,
    start: Math.max(axisStart, toMinutes(b.start_time)),
    end: Math.max(toMinutes(b.end_time), toMinutes(b.start_time) + 15),
  }));
  const blockLayout = layoutOverlaps(blockSpans.map((s) => ({ id: s.b.id, start: s.start, end: s.end })));

  const taskSpans = tasks.map((t) => {
    const start = toMinutes(t.start_time!);
    const dur = resizing?.id === t.id ? resizing.duration : t.duration_min;
    return { t, start, end: Math.min(axisEnd, start + dur), dur };
  });
  const taskLayout = layoutOverlaps(taskSpans.map((s) => ({ id: s.t.id, start: s.start, end: s.end })));

  const minuteAt = (clientY: number) => {
    const rect = planRef.current!.getBoundingClientRect();
    const raw = axisStart + (clientY - rect.top) / PPM - drag.offsetMin;
    const snapped = Math.round(raw / SNAP) * SNAP;
    return Math.max(axisStart, Math.min(axisEnd - SNAP, snapped));
  };

  /** Minute under the pointer, snapped, with no drag offset. */
  const rawMinute = (clientY: number, round: 'floor' | 'ceil' | 'round' = 'floor') => {
    const rect = planRef.current!.getBoundingClientRect();
    const raw = axisStart + (clientY - rect.top) / PPM;
    const snapped = Math[round](raw / SNAP) * SNAP;
    return Math.max(axisStart, Math.min(axisEnd, snapped));
  };

  const startDraw = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onCreateTask || e.button !== 0 || e.pointerType === 'touch') return;
    if ((e.target as HTMLElement).closest('.grid-task, .grid-draft, button, input')) return;
    e.preventDefault();
    const anchor = Math.min(rawMinute(e.clientY, 'floor'), axisEnd - SNAP);
    const startY = e.clientY;
    let moved = false;
    let range = { start: anchor, end: anchor + SNAP };
    setDraftTitle('');
    setDraft({ ...range, naming: false });
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientY - startY) > 4) moved = true;
      if (!moved) return;
      const m = rawMinute(ev.clientY, ev.clientY >= startY ? 'ceil' : 'floor');
      range = m > anchor ? { start: anchor, end: Math.max(anchor + SNAP, m) } : { start: Math.min(m, anchor), end: anchor + SNAP };
      setDraft({ ...range, naming: false });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      // A plain click makes a 30 minute block.
      if (!moved) range = { start: anchor, end: Math.min(axisEnd, anchor + 30) };
      setDraft({ ...range, naming: true });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const commitDraft = () => {
    const title = draftTitle.trim();
    if (draft && title && onCreateTask) void onCreateTask(title, draft.start, draft.end - draft.start);
    setDraft(null);
    setDraftTitle('');
  };

  const startResize = (e: React.PointerEvent, t: Task) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const startDur = t.duration_min;
    const startMin = toMinutes(t.start_time!);
    let current = startDur;
    const move = (ev: PointerEvent) => {
      const d = Math.round((startDur + (ev.clientY - startY) / PPM) / SNAP) * SNAP;
      current = Math.max(SNAP, Math.min(axisEnd - startMin, d));
      setResizing({ id: t.id, duration: current });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setResizing(null);
      if (current !== startDur) onUpdateTask(t.id, { duration_min: current });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const pos = (layout: { col: number; cols: number } | undefined) => {
    const cols = layout?.cols ?? 1;
    const col = layout?.col ?? 0;
    return { left: `calc(${(col / cols) * 100}% + 3px)`, width: `calc(${100 / cols}% - 6px)` };
  };

  return (
    <div className={`grid-wrap ${screen ? 'has-screen' : ''}`}>
      <div className="grid-head">
        <div className="grid-head-gutter">{tzLabel}</div>
        <div className="grid-head-col"><ListTodo size={14} /> Task plan <span>drag to create or drop tasks in</span></div>
        <div className="grid-head-col"><CalendarClock size={14} /> Calendar</div>
        {screen && (
          <Link to="/screen" className="grid-head-col grid-head-screen" title="Computer activity from ActivityWatch. Open Screen time">
            <Monitor size={14} /> Screen
          </Link>
        )}
      </div>
      <div className="grid-scroll" ref={scrollRef}>
        <div className="grid-body" style={{ height }}>
          {/* Hour gutter + lines */}
          <div className="grid-gutter">
            <div className="grid-hour-label is-start" style={{ top: 0 }}>{fmtMinutes(axisStart, true)}</div>
            {hours.map((m) => (
              <div key={m} className="grid-hour-label" style={{ top: y(m) }}>{fmtMinutes(m, true)}</div>
            ))}
          </div>
          <div className="grid-lines">
            {hours.map((m) => <div key={m} className="grid-line" style={{ top: y(m) }} />)}
            {hours.map((m) => <div key={`h${m}`} className="grid-line half" style={{ top: y(m + 30) }} />)}
          </div>

          {/* Plan lane: tasks you've dragged in */}
          <div
            className={`grid-lane grid-lane-plan ${ghost ? 'is-over' : ''}`}
            ref={planRef}
            onPointerDown={startDraw}
            onDragOver={(e) => {
              if (!drag.taskId) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              const start = minuteAt(e.clientY);
              if (!ghost || ghost.start !== start) setGhost({ start, duration: drag.duration });
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setGhost(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const id = drag.taskId;
              const start = minuteAt(e.clientY);
              setGhost(null);
              if (id) onDropTask(id, start, Math.min(drag.duration, axisEnd - start));
            }}
          >
            {/* faint shadows of calendar events, so free time is obvious */}
            {blockSpans.map(({ b, start, end }) => (
              <div key={`s${b.id}`} className="grid-shadow" style={{ top: y(start), height: (end - start) * PPM }} />
            ))}

            {tasks.length === 0 && !ghost && !draft && (
              <div className="grid-plan-hint" style={{ top: nowMin != null ? y(nowMin) + 24 : 40 }}>
                {onCreateTask ? 'Drag on empty time to create a task, or drag one in' : 'Drag a task here to give it a time'}
              </div>
            )}

            {taskSpans.map(({ t, start, end, dur }) => {
              const label = t.label_id ? labelsById.get(t.label_id) : undefined;
              const color = label?.color ?? '#475569';
              const h = Math.max(22, (end - start) * PPM - 2);
              const tiny = h < 40;
              return (
                <div
                  key={t.id}
                  className={`grid-task is-${t.status} ${tiny ? 'is-tiny' : ''}`}
                  style={{ top: y(start) + 1, height: h, ...pos(taskLayout.get(t.id)), '--task-color': color } as React.CSSProperties}
                  draggable
                  onDragStart={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    drag.taskId = t.id;
                    drag.offsetMin = Math.round((e.clientY - rect.top) / PPM / SNAP) * SNAP;
                    drag.duration = t.duration_min;
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', t.title);
                    document.body.classList.add('is-dragging-task');
                  }}
                  onDragEnd={() => {
                    drag.taskId = null;
                    drag.offsetMin = 0;
                    setGhost(null);
                    document.body.classList.remove('is-dragging-task');
                  }}
                  onClick={() => onOpenTask(t)}
                >
                  <StatusButton
                    status={t.status}
                    color={color}
                    size={tiny ? 14 : 18}
                    onClick={() => onUpdateTask(t.id, { status: t.status === 'done' ? 'todo' : 'done' })}
                  />
                  <div className="grid-task-body">
                    <div className="grid-task-title">{t.title}</div>
                    {!tiny && (
                      <div className="grid-task-time">
                        {fmtMinutes(start)} to {fmtMinutes(start + dur)} · {fmtDur(dur)}{label ? ` · ${label.name}` : ''}
                      </div>
                    )}
                  </div>
                  <button
                    className="grid-task-unplan"
                    title="Take off the planner (keeps the task)"
                    onClick={(e) => { e.stopPropagation(); onUpdateTask(t.id, { scheduled_date: null, start_time: null }); }}
                  >
                    <X size={12} />
                  </button>
                  <div className="grid-task-resize" onPointerDown={(e) => startResize(e, t)} onMouseDown={(e) => e.preventDefault()} />
                </div>
              );
            })}

            {draft && (
              <div className={`grid-draft ${draft.naming ? 'is-naming' : ''}`}
                style={{ top: y(draft.start) + 1, height: Math.max(26, (draft.end - draft.start) * PPM - 2) }}>
                <div className="grid-draft-time">{fmtMinutes(draft.start)} to {fmtMinutes(draft.end)} · {fmtDur(draft.end - draft.start)}</div>
                {draft.naming && (
                  <input
                    className="grid-draft-input"
                    autoFocus
                    placeholder="What are you doing? Enter to save"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); commitDraft(); }
                      if (e.key === 'Escape') { setDraft(null); setDraftTitle(''); }
                    }}
                    onBlur={commitDraft}
                  />
                )}
              </div>
            )}

            {ghost && (
              <div className="grid-ghost" style={{ top: y(ghost.start), height: Math.max(20, ghost.duration * PPM) }}>
                {fmtMinutes(ghost.start)} to {fmtMinutes(Math.min(axisEnd, ghost.start + ghost.duration))}
              </div>
            )}
          </div>

          {/* Calendar lane: synced Google events + your own blocks */}
          <div className="grid-lane grid-lane-cal">
            {blockSpans.map(({ b, start, end }) => {
              const cal = b.calendar_id ? feedById.get(b.calendar_id) : undefined;
              const color = blockColor(b, cal);
              const h = Math.max(22, (end - start) * PPM - 2);
              const tiny = h < 40;
              const done = !!b.completed_at;
              return (
                <div
                  key={b.id}
                  className={`grid-block ${done ? 'is-done' : ''} ${tiny ? 'is-tiny' : ''}`}
                  style={{ top: y(start) + 1, height: h, ...pos(blockLayout.get(b.id)), '--block-color': color } as React.CSSProperties}
                  onClick={() => onOpenBlock(b)}
                >
                  <div className="grid-block-body">
                    <div className="grid-block-title">{b.title}</div>
                    {!tiny && (
                      <div className="grid-block-time">
                        {fmtMinutes(toMinutes(b.start_time))} to {fmtMinutes(toMinutes(b.end_time))}{cal ? ` · ${cal.name}` : ''}
                      </div>
                    )}
                  </div>
                  <button
                    className={`grid-block-check ${done ? 'checked' : ''}`}
                    onClick={(e) => { e.stopPropagation(); onToggleBlock(b); }}
                    aria-label={done ? 'Mark not done' : 'Mark done'}
                  >
                    {done && <Check size={12} strokeWidth={3} />}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Screen lane: what you were actually doing on the computer, per hour */}
          {screen && (
            <div className="grid-lane grid-lane-screen">
              {screen.map((sl) => {
                if (sl.startMin + 60 <= axisStart) return null;
                const top = Math.max(axisStart, sl.startMin);
                const slotH = (sl.startMin + 60 - top) * PPM;
                const barH = Math.max(3, Math.min(1, sl.active / 3600) * slotH - 3);
                const tip = `${fmtMinutes(sl.startMin)}: ${fmtDuration(sl.active)} active`
                  + (sl.top ? `, mostly ${sl.top.name} (${fmtDuration(sl.top.secs)})` : '')
                  + '\n' + CATEGORY_ORDER.filter((c) => sl.split[c] > 0).map((c) => `${CATEGORY_LABEL[c]} ${fmtDuration(sl.split[c])}`).join(' · ');
                return (
                  <div key={sl.startMin} className="grid-screen" style={{ top: y(top), height: slotH }} title={tip}>
                    <div className="grid-screen-bar" style={{ height: barH }}>
                      {[...CATEGORY_ORDER].reverse().map((c) =>
                        sl.split[c] > 0 ? <span key={c} style={{ flexGrow: sl.split[c], background: CATEGORY_COLOR[c] }} /> : null,
                      )}
                    </div>
                    {slotH >= 30 && (
                      <div className="grid-screen-text">
                        <span className="grid-screen-top">{sl.top?.name ?? 'Active'}</span>
                        <span className="grid-screen-min">{fmtDuration(sl.active)}</span>
                      </div>
                    )}
                  </div>
                );
              })}
              {screen.length === 0 && <div className="grid-screen-empty">No activity yet</div>}
            </div>
          )}

          {/* Now line across both lanes */}
          {nowMin != null && nowMin >= axisStart && (
            <div className="grid-now" style={{ top: y(nowMin) }}>
              <span className="grid-now-label">{fmtMinutes(nowMin)}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
