import { useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore } from 'react';
import {
  ChevronLeft, ChevronRight, Plus, X, Check, Trash2, Palette, Circle,
  Dumbbell, Brain, Phone, Utensils, Moon, BookOpen, Footprints, Coffee, Mail, NotebookPen,
  CalendarSync, RefreshCw, AlertTriangle, Pencil, Eye, EyeOff, Settings2, LayoutGrid, CalendarRange, CalendarDays,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useTimeBlocks, iconForTitle, blockColor } from '../hooks/useTimeBlocks';
import { useCalendarFeeds } from '../hooks/useCalendarFeeds';
import { useTasks } from '../hooks/useTasks';
import { AppHeader } from '../components/Layout';
import LoadingSpinner from '../components/LoadingSpinner';
import DayGrid from '../components/schedule/DayGrid';
import { TaskPanel, TaskModal, LabelsModal, StatusButton } from '../components/schedule/Tasks';
import { PinnedProject, ProjectModal, type ProjectFilter } from '../components/schedule/Projects';
import { useSearchParams } from 'react-router-dom';
import { useScreenTime } from '../hooks/useScreenTime';
import { hourTop, loadRules, splitHour, type ScreenSlot } from '../lib/screenTime';
import type { TimeBlockWithCategory, BlockCategory, CalendarFeed, Task, Project } from '../types/database';
import { format, formatDistanceToNow } from 'date-fns';
import {
  loadScheduleSettings, saveScheduleSettings, scheduleToday, zonedNow, shiftDate, dateForLabel,
  toMinutes, toTime, fmtMinutes, tzShortName, wallToInstant, convertBlockTimes, serverNow, syncServerClock, deviceClockInfo, lastClockCheck, type ScheduleSettings,
} from '../lib/scheduleTime';

// Map the icon-name strings we persist to actual lucide components.
const ICON_MAP: Record<string, LucideIcon> = {
  Dumbbell, Brain, Phone, Utensils, Moon, BookOpen, Footprints, Coffee, Mail, NotebookPen, Circle,
};

const ICON_CHOICES: string[] = [
  'Dumbbell', 'Brain', 'Phone', 'Utensils', 'Moon',
  'BookOpen', 'Footprints', 'Coffee', 'Mail', 'NotebookPen', 'Circle',
];

const COLOR_CHOICES: string[] = [
  '#22c55e', '#3b82f6', '#a855f7', '#f97316',
  '#ec4899', '#14b8a6', '#eab308', '#ef4444',
  '#8b5cf6', '#06b6d4', '#f59e0b', '#64748b',
];

// Calendar colors: distinct from each other so Work vs Personal is obvious at a glance.
const CAL_COLORS = ['#3b82f6', '#22c55e', '#f97316', '#a855f7', '#ec4899', '#14b8a6', '#eab308', '#ef4444'];
const MINE = 'mine'; // filter key for blocks you created yourself
const HIDDEN_KEY = 'scheduleHiddenCalendars';
const DESK_VIEW_KEY = 'scheduleDeskView';
const PROJECT_FILTER_KEY = 'taskProjectFilter';
const SYNC_EVERY_MS = 3 * 60_000;

function loadHidden(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
  );
}

// "13:45:00" -> "1:45 PM"
function fmtTime(t: string): string {
  return fmtMinutes(toMinutes(t));
}

// Duration in minutes between two HH:MM:SS strings.
function durationMinutes(start: string, end: string): number {
  return toMinutes(end) - toMinutes(start);
}

function fmtDuration(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export default function SchedulePage() {
  const { user } = useAuth();
  const isDesktop = useMediaQuery('(min-width: 1100px)');
  const [settings, setSettings] = useState<ScheduleSettings>(loadScheduleSettings);

  // Clock tick so the now-line moves and "today" rolls over at the day-start hour.
  const [clock, setClock] = useState(() => serverNow());
  const [clockSkew, setClockSkew] = useState(0);
  const zonesKey = [...TZ_CHOICES.map((c) => c.tz), settings.timezone, Intl.DateTimeFormat().resolvedOptions().timeZone].join(',');
  const initialToday = useRef<string | null>(null);
  useEffect(() => {
    let alive = true;
    void syncServerClock(zonesKey.split(',')).then((skew) => {
      if (!alive) return;
      setClockSkew(skew);
      const nowMs = serverNow();
      setClock(nowMs);
      // "Today" may have been worked out before the server's zone data arrived.
      const fresh = scheduleToday(settings, new Date(nowMs));
      setDateStr((d) => (d === initialToday.current ? fresh : d));
      initialToday.current = fresh;
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zonesKey]);
  useEffect(() => {
    // Browsers pause timers while the tab/app is in the background or the
    // computer sleeps, so also refresh the moment the page is visible again.
    const tick = () => setClock(serverNow());
    const resync = () => {
      void syncServerClock(zonesKeyRef.current.split(',')).then((skew) => { setClockSkew(skew); setClock(serverNow()); });
    };
    const id = window.setInterval(tick, 30_000);
    const onVisible = () => { if (document.visibilityState === 'visible') { tick(); resync(); } };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', tick);
    window.addEventListener('pageshow', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', tick);
      window.removeEventListener('pageshow', tick);
    };
  }, []);
  const zonesKeyRef = useRef(zonesKey);
  useEffect(() => { zonesKeyRef.current = zonesKey; }, [zonesKey]);
  const today = scheduleToday(settings, new Date(clock));
  const [dateStr, setDateStr] = useState(today);
  if (initialToday.current === null) initialToday.current = today;
  const isToday = dateStr === today;
  const nowZoned = zonedNow(settings.timezone, new Date(clock));
  const nowMin = isToday && nowZoned.date === dateStr ? nowZoned.minutes : null;
  const dayStartMin = toMinutes(settings.dayStart);

  const {
    blocks, categories, loading,
    createBlock, updateBlock, deleteBlock, toggleComplete, updateCategory, ensureCategory,
    refetch,
  } = useTimeBlocks(user?.id, dateStr);
  /** Color every event with this block's name. null = go back to the calendar's color. */
  const setNameColor = async (b: TimeBlockWithCategory, color: string | null) => {
    const c = b.category ?? (await ensureCategory(b.category_name || b.title));
    if (!c) return;
    await updateCategory(c.id, color ? { color, override_calendar_color: true } : { override_calendar_color: false });
  };
  const openCategoryFor = async (b: TimeBlockWithCategory) => {
    const c = b.category ?? (await ensureCategory(b.category_name || b.title));
    if (c) setEditingCategory(c);
  };
  const cal = useCalendarFeeds(user?.id);
  const tk = useTasks(user?.id);

  const [showAdd, setShowAdd] = useState(false);
  const [editingBlock, setEditingBlock] = useState<TimeBlockWithCategory | null>(null);
  const [editingCategory, setEditingCategory] = useState<BlockCategory | null>(null);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [showLabels, setShowLabels] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showCalendars, setShowCalendars] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(loadHidden);
  const [deskView, setDeskView] = useState<'plan' | 'board'>(
    () => (localStorage.getItem(DESK_VIEW_KEY) === 'board' ? 'board' : 'plan'),
  );
  // Links from the dashboard: /schedule?tasks=1&project=<id> or &newProject=1
  const [searchParams, setSearchParams] = useSearchParams();
  const [mobileTab, setMobileTab] = useState<'timeline' | 'tasks'>(() => (searchParams.get('tasks') ? 'tasks' : 'timeline'));
  const [projectFilter, setProjectFilterState] = useState<ProjectFilter>(
    () => searchParams.get('project') ?? localStorage.getItem(PROJECT_FILTER_KEY) ?? 'all',
  );
  const [editingProject, setEditingProject] = useState<Project | 'new' | null>(() => (searchParams.get('newProject') ? 'new' : null));
  useEffect(() => {
    if (searchParams.toString()) setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);
  const setProjectFilter = (f: ProjectFilter) => {
    setProjectFilterState(f);
    localStorage.setItem(PROJECT_FILTER_KEY, f);
  };
  // Track the id of a block that was JUST completed so we can show the reward burst.
  const [celebratingId, setCelebratingId] = useState<string | null>(null);

  // Which calendar a block belongs to ('mine' = blocks you added yourself).
  const sourceKey = (b: TimeBlockWithCategory) => b.calendar_id ?? MINE;
  const feedById = useMemo(() => new Map(cal.feeds.map((f) => [f.id, f])), [cal.feeds]);
  const labelsById = useMemo(() => new Map(tk.labels.map((l) => [l.id, l])), [tk.labels]);
  // Synced events are stored in the zone of whichever device synced them last.
  // Show them in this device's zone so the red line and events always agree.
  const zonedBlocks = useMemo(() => blocks.flatMap((b) => {
    if (!b.tz || b.tz === settings.timezone) return [b];
    const t = convertBlockTimes(b.block_date, b.start_time, b.end_time, b.tz, settings.timezone);
    return t ? [{ ...b, ...t }] : [];
  }), [blocks, settings.timezone]);
  const needsResync = blocks.some((b) => b.source === 'gcal' && b.tz !== settings.timezone);
  const visibleBlocks = zonedBlocks.filter((b) => !hidden.has(sourceKey(b)));
  const plannedTasks = tk.tasks
    .filter((t) => t.scheduled_date === dateStr && t.start_time)
    .sort((a, b) => a.start_time!.localeCompare(b.start_time!));

  // The day runs from the day-start hour, but never hides something earlier.
  const axisStart = Math.min(
    dayStartMin,
    ...visibleBlocks.map((b) => Math.floor(toMinutes(b.start_time) / 30) * 30),
    ...plannedTasks.map((t) => Math.floor(toMinutes(t.start_time!) / 30) * 30),
  );

  const doneCount = visibleBlocks.filter((b) => b.completed_at).length + plannedTasks.filter((t) => t.status === 'done').length;
  const totalCount = visibleBlocks.length + plannedTasks.length;

  // Screen time (ActivityWatch) for this day, as a third column on the desktop grid.
  const screen = useScreenTime(
    isDesktop ? user?.id : undefined,
    wallToInstant(dateStr, '00:00:00', settings.timezone),
    wallToInstant(shiftDate(dateStr, 1), '00:00:00', settings.timezone),
  );
  const [screenRules] = useState(loadRules);
  const screenSlots = useMemo<ScreenSlot[] | null>(() => {
    if (!screen.keyInfo && screen.hours.length === 0) return null;
    const out: ScreenSlot[] = [];
    for (const h of screen.hours) {
      const z = zonedNow(settings.timezone, new Date(h.hour_start));
      if (z.date !== dateStr) continue;
      out.push({ startMin: z.minutes, active: h.active_seconds, split: splitHour(h, screenRules), top: hourTop(h) });
    }
    return out;
    // offsets come from the server clock sync; `clock` re-runs this once they're in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen.hours, screen.keyInfo, settings.timezone, dateStr, screenRules, clock]);

  const handleToggle = (block: TimeBlockWithCategory) => {
    const wasCompleted = !!block.completed_at;
    toggleComplete(block.id);
    if (!wasCompleted) {
      setCelebratingId(block.id);
      window.setTimeout(() => setCelebratingId((id) => (id === block.id ? null : id)), 900);
    }
  };

  const toggleHidden = (key: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
      return next;
    });
  };

  // ---- Keep calendars in sync without a button press ----
  // Syncs the day you're looking at when you open Schedule, change day, come
  // back to the app, and every few minutes while it's open.
  const lastSynced = useRef<Record<string, number>>({});
  const runSync = useCallback(async (date: string, opts: { force?: boolean; quiet?: boolean } = {}) => {
    if (cal.feeds.length === 0) return;
    const key = `${date}|${settings.timezone}`;
    if (!opts.force && Date.now() - (lastSynced.current[key] ?? 0) < 45_000) return;
    lastSynced.current[key] = Date.now();
    setSyncing(true);
    if (!opts.quiet) setSyncMessage(null);
    try {
      const results = await cal.sync(date, undefined, settings.timezone);
      const failed = results.filter((r) => r.error);
      const changed = results.reduce((n, r) => n + r.added + r.updated + r.removed, 0);
      if (changed > 0) await refetch();
      if (!opts.quiet || failed.length) {
        setSyncMessage(
          failed.length
            ? `${failed.map((f) => f.name).join(', ')} couldn't sync`
            : changed > 0 ? `Updated ${changed} event${changed === 1 ? '' : 's'}` : 'Up to date',
        );
        window.setTimeout(() => setSyncMessage(null), 4000);
      }
    } catch (err) {
      setSyncMessage((err as Error).message);
      window.setTimeout(() => setSyncMessage(null), 4000);
    } finally {
      setSyncing(false);
    }
  }, [cal, refetch, settings.timezone]);

  // Events were written in another zone (other device, or the zone just
  // changed): re-sync right away so they're stored in this one.
  const resyncedFor = useRef('');
  useEffect(() => {
    const key = `${dateStr}|${settings.timezone}`;
    if (!needsResync || resyncedFor.current === key) return;
    resyncedFor.current = key;
    void runSync(dateStr, { force: true, quiet: true });
  }, [needsResync, dateStr, settings.timezone, runSync]);

  const feedCount = cal.feeds.length;
  useEffect(() => {
    if (feedCount > 0) void runSync(dateStr, { quiet: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateStr, feedCount, settings.timezone]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void runSync(dateStr, { quiet: true });
    };
    document.addEventListener('visibilitychange', onVisible);
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void runSync(dateStr, { quiet: true, force: true });
    }, SYNC_EVERY_MS);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(id);
    };
  }, [dateStr, runSync]);

  const addTask = (title: string, labelId: string | null, projectId: string | null) => {
    void tk.addTask({ title, label_id: labelId, project_id: projectId });
  };

  // A filter pointing at a deleted project falls back to all tasks.
  const effectiveFilter: ProjectFilter =
    projectFilter === 'all' || projectFilter === 'none' || tk.loading || tk.projects.some((p) => p.id === projectFilter)
      ? projectFilter : 'all';
  const pinnedProject = tk.projects.find((p) => p.pinned && p.status === 'active');
  const taskPanelProps = {
    tasks: tk.tasks,
    labels: tk.labels,
    projects: tk.projects,
    projectFilter: effectiveFilter,
    onProjectFilter: setProjectFilter,
    onNewProject: () => setEditingProject('new'),
    onEditProject: (p: Project) => setEditingProject(p),
    onUpdateProject: (id: string, patch: Parameters<typeof tk.updateProject>[1]) => { void tk.updateProject(id, patch); },
    today,
    onAdd: addTask,
    onUpdate: tk.updateTask,
    onOpen: setEditingTask,
    onManageLabels: () => setShowLabels(true),
  };
  const pinnedCard = !tk.loading && (
    <PinnedProject
      project={pinnedProject}
      tasks={tk.tasks}
      today={today}
      compact
      onUpdateTask={(id, patch) => { void tk.updateTask(id, patch); }}
      onOpen={() => {
        if (pinnedProject) setProjectFilter(pinnedProject.id);
        else setEditingProject('new');
        if (!isDesktop) setMobileTab('tasks');
      }}
    />
  );

  const dropTask = (id: string, start: number, duration: number) => {
    void tk.updateTask(id, {
      scheduled_date: dateStr,
      start_time: toTime(start),
      duration_min: Math.max(15, duration),
    });
  };

  /** Drawn on the plan column: a new task, already time-blocked. Goes into the project you're filtering by. */
  const createPlannedTask = (title: string, start: number, duration: number) =>
    tk.addTask({
      title,
      scheduled_date: dateStr,
      start_time: toTime(start),
      duration_min: Math.max(15, duration),
      project_id: effectiveFilter !== 'all' && effectiveFilter !== 'none' ? effectiveFilter : null,
    });

  const dateNav = (
    <div className="sched-datebar">
      <button className="sched-datebar-btn" onClick={() => setDateStr((d) => shiftDate(d, -1))} aria-label="Previous day">
        <ChevronLeft size={18} />
      </button>
      <button className="sched-datebar-label" onClick={() => setDateStr(today)} title="Jump to today">
        <span className="sched-datebar-day">{format(dateForLabel(dateStr), 'EEEE')}</span>
        <span className="sched-datebar-date">
          {isToday ? 'Today · ' : ''}{format(dateForLabel(dateStr), 'MMM d')}
        </span>
      </button>
      <button className="sched-datebar-btn" onClick={() => setDateStr((d) => shiftDate(d, 1))} aria-label="Next day">
        <ChevronRight size={18} />
      </button>
    </div>
  );

  const calendarBar = (
    <CalendarBar
      feeds={cal.feeds}
      loading={cal.loading}
      hidden={hidden}
      syncing={syncing}
      syncMessage={syncMessage}
      onToggle={toggleHidden}
      onSync={() => runSync(dateStr, { force: true })}
      onManage={() => setShowCalendars(true)}
      inline={isDesktop}
    />
  );

  const tzLabel = tzShortName(settings.timezone);

  return (
    <div className={`page ${isDesktop ? 'sched-desk-page' : ''}`}>
      {isDesktop ? (
        <>
          <div className="sched-desk-top">
            <div className="sched-desk-title">
              <h1>Schedule</h1>
              <button className="sched-desk-tz" onClick={() => setShowSettings(true)} title="Time zone and day start">
                {tzLabel} · day starts {fmtMinutes(dayStartMin)} <Settings2 size={12} />
              </button>
            </div>
            {dateNav}
            {Math.abs(clockSkew) > 120_000 && <ClockWarning skew={clockSkew} />}
            <div className="sched-desk-progress">
              <ProgressRing done={doneCount} total={totalCount} size={40} stroke={5} />
              <div>
                <strong>{doneCount}</strong>/{totalCount}
                <span>{totalCount - doneCount > 0 ? `${totalCount - doneCount} to go` : totalCount ? 'All done' : 'Nothing planned'}</span>
              </div>
            </div>
            <div className="sched-view-toggle">
              <button className={deskView === 'plan' ? 'on' : ''} onClick={() => { setDeskView('plan'); localStorage.setItem(DESK_VIEW_KEY, 'plan'); }}>
                <CalendarRange size={14} /> Plan
              </button>
              <button className={deskView === 'board' ? 'on' : ''} onClick={() => { setDeskView('board'); localStorage.setItem(DESK_VIEW_KEY, 'board'); }}>
                <LayoutGrid size={14} /> Board
              </button>
            </div>
          </div>

          {pinnedCard}

          {deskView === 'plan' ? (
            <div className="sched-desk-cols">
              <aside className="sched-desk-inbox">
                <div className="sched-desk-inbox-head">
                  <h2>Tasks</h2>
                  <span>{tk.tasks.filter((t) => t.status !== 'done').length} open</span>
                </div>
                <TaskPanel
                  {...taskPanelProps}
                  draggable
                />
              </aside>
              <div className="sched-desk-main">
                {calendarBar}
                {loading ? (
                  <LoadingSpinner message="Loading schedule..." />
                ) : (
                  <DayGrid
                    date={dateStr}
                    axisStart={axisStart}
                    nowMin={nowMin}
                    tasks={plannedTasks}
                    labelsById={labelsById}
                    blocks={visibleBlocks}
                    feedById={feedById}
                    onDropTask={dropTask}
                    onCreateTask={createPlannedTask}
                    onUpdateTask={tk.updateTask}
                    onOpenTask={setEditingTask}
                    onOpenBlock={setEditingBlock}
                    onToggleBlock={handleToggle}
                    tzLabel={tzLabel}
                    screen={screenSlots}
                  />
                )}
              </div>
            </div>
          ) : (
            <TaskPanel
                  {...taskPanelProps}
              draggable
              board
            />
          )}
        </>
      ) : (
        <>
          <AppHeader title="Schedule" subtitle="Time blocks" />
          {pinnedCard}
          {dateNav}
          {Math.abs(clockSkew) > 120_000 && <ClockWarning skew={clockSkew} />}

          <div className="sched-mobile-tabs">
            <button className={mobileTab === 'timeline' ? 'on' : ''} onClick={() => setMobileTab('timeline')}>Timeline</button>
            <button className={mobileTab === 'tasks' ? 'on' : ''} onClick={() => setMobileTab('tasks')}>
              Tasks <span>{tk.tasks.filter((t) => t.status !== 'done').length}</span>
            </button>
          </div>

          {mobileTab === 'tasks' ? (
            <TaskPanel
                  {...taskPanelProps}
              draggable={false}
            />
          ) : (
            <>
              <div className="sched-progress">
                <ProgressRing done={doneCount} total={totalCount} />
                <div className="sched-progress-text">
                  <div className="sched-progress-count">
                    {doneCount} <span>of {totalCount}</span>
                  </div>
                  <div className="sched-progress-label">
                    {totalCount === 0 ? 'No blocks yet' :
                      doneCount === totalCount ? 'All done, nice work' :
                      `${totalCount - doneCount} to go`}
                  </div>
                </div>
                <button className="sched-mobile-tz" onClick={() => setShowSettings(true)}>
                  {tzLabel} <Settings2 size={12} />
                </button>
              </div>

              {calendarBar}

              {loading ? (
                <LoadingSpinner message="Loading schedule..." />
              ) : visibleBlocks.length === 0 && plannedTasks.length === 0 ? (
                blocks.length > 0 ? (
                  <p className="sched-hidden-note">All of today's blocks are hidden by your calendar filters.</p>
                ) : (
                  <EmptyState onAdd={() => setShowAdd(true)} />
                )
              ) : (
                <MobileTimeline
                  blocks={visibleBlocks}
                  tasks={plannedTasks}
                  nowMin={nowMin}
                  feedById={feedById}
                  labelsById={labelsById}
                  celebratingId={celebratingId}
                  onToggleBlock={handleToggle}
                  onEditBlock={setEditingBlock}
                  onEditCategory={openCategoryFor}
                  onOpenTask={setEditingTask}
                  onToggleTask={(t) => tk.updateTask(t.id, { status: t.status === 'done' ? 'todo' : 'done' })}
                />
              )}
            </>
          )}
        </>
      )}

      {!(isDesktop && deskView === 'board') && !(!isDesktop && mobileTab === 'tasks') && (
        <button className="fab" onClick={() => setShowAdd(true)} aria-label="Add block" title="Add a calendar block">
          <Plus size={22} />
        </button>
      )}

      {showAdd && (
        <BlockModal
          initial={null}
          categories={categories}
          onClose={() => setShowAdd(false)}
          onSubmit={async (values) => {
            await createBlock(values);
            setShowAdd(false);
          }}
        />
      )}

      {editingBlock && (
        <BlockModal
          initial={editingBlock}
          categories={categories}
          calendar={editingBlock.calendar_id ? feedById.get(editingBlock.calendar_id) ?? null : null}
          nameColor={(() => {
            const c = categories.find((x) => x.name === (editingBlock.category_name || '').trim().toLowerCase());
            return c?.override_calendar_color || !editingBlock.calendar_id ? c?.color ?? null : null;
          })()}
          onPickNameColor={(color) => setNameColor(editingBlock, color)}
          onClose={() => setEditingBlock(null)}
          onSubmit={async (values) => {
            await updateBlock(editingBlock.id, values);
            setEditingBlock(null);
          }}
          onDelete={async () => {
            await deleteBlock(editingBlock.id);
            setEditingBlock(null);
          }}
        />
      )}

      {editingCategory && (
        <CategoryModal
          category={editingCategory}
          onClose={() => setEditingCategory(null)}
          onSave={async (updates) => {
            await updateCategory(editingCategory.id, { ...updates, override_calendar_color: true });
            setEditingCategory(null);
          }}
        />
      )}

      {editingTask && (
        <TaskModal
          task={editingTask}
          labels={tk.labels}
          projects={tk.projects}
          defaultDate={dateStr}
          onClose={() => setEditingTask(null)}
          onSave={(patch) => { void tk.updateTask(editingTask.id, patch); setEditingTask(null); }}
          onDelete={() => { void tk.deleteTask(editingTask.id); setEditingTask(null); }}
        />
      )}

      {editingProject && (
        <ProjectModal
          project={editingProject === 'new' ? null : editingProject}
          today={today}
          hasPinned={!!pinnedProject}
          onClose={() => setEditingProject(null)}
          onSave={async (input) => {
            if (editingProject === 'new') {
              const p = await tk.addProject(input);
              if (p) setProjectFilter(p.id);
            } else {
              await tk.updateProject(editingProject.id, input);
            }
            setEditingProject(null);
          }}
          onDelete={editingProject === 'new' ? undefined : (withTasks) => {
            void tk.deleteProject(editingProject.id, withTasks);
            setProjectFilter('all');
            setEditingProject(null);
          }}
        />
      )}

      {showLabels && (
        <LabelsModal
          labels={tk.labels}
          onClose={() => setShowLabels(false)}
          onAdd={tk.addLabel}
          onUpdate={tk.updateLabel}
          onDelete={tk.deleteLabel}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          onClose={() => setShowSettings(false)}
          onSave={(s) => {
            saveScheduleSettings(s);
            setSettings(s);
            setDateStr(scheduleToday(s));
            setShowSettings(false);
          }}
        />
      )}

      {showCalendars && (
        <CalendarsModal
          feeds={cal.feeds}
          onClose={() => setShowCalendars(false)}
          onAdd={async (values) => {
            const feed = await cal.addFeed(values);
            const [result] = await cal.sync(dateStr, feed.id, settings.timezone);
            await refetch();
            return result?.error ?? null;
          }}
          onUpdate={async (id, patch) => {
            await cal.updateFeed(id, patch);
            if (patch.ical_url) {
              const [result] = await cal.sync(dateStr, id, settings.timezone);
              await refetch();
              return result?.error ?? null;
            }
            return null;
          }}
          onRemove={async (id) => {
            await cal.removeFeed(id);
            await refetch();
          }}
        />
      )}
    </div>
  );
}

function ClockDiagnostics() {
  const dev = deviceClockInfo();
  const fmt = (ms: number) => new Date(ms).toISOString().slice(11, 19) + ' UTC';
  const check = lastClockCheck;
  const [deviceNow] = useState(() => Date.now());
  return (
    <div className="sched-clock-diag">
      <div><span>Device time zone</span><strong>{dev.tz} ({dev.utcOffset})</strong></div>
      <div><span>Device clock</span><strong>{fmt(deviceNow)}</strong></div>
      <div><span>Server clock</span><strong>{check?.ok ? fmt(deviceNow + check.skew) : 'not checked'}</strong></div>
      <div><span>Difference</span><strong>{check?.ok ? `${Math.round(check.skew / 60_000)} min` : '?'}</strong></div>
    </div>
  );
}

function ClockWarning({ skew }: { skew: number }) {
  const mins = Math.round(Math.abs(skew) / 60_000);
  const amount = mins >= 60 ? `${Math.round(mins / 6) / 10}h` : `${mins} min`;
  return (
    <div className="sched-clock-warn" title="Using the correct time from the internet instead. Fix it in your computer's Date & Time settings so other apps are right too.">
      <AlertTriangle size={13} /> Your device clock is {amount} {skew > 0 ? 'behind' : 'ahead'}. Showing the correct time.
    </div>
  );
}

// ============================================
// MobileTimeline — blocks + planned tasks in time order, with a red "now" line
// ============================================
function MobileTimeline({
  blocks, tasks, nowMin, feedById, labelsById, celebratingId,
  onToggleBlock, onEditBlock, onEditCategory, onOpenTask, onToggleTask,
}: {
  blocks: TimeBlockWithCategory[];
  tasks: Task[];
  nowMin: number | null;
  feedById: Map<string, CalendarFeed>;
  labelsById: Map<string, { name: string; color: string }>;
  celebratingId: string | null;
  onToggleBlock: (b: TimeBlockWithCategory) => void;
  onEditBlock: (b: TimeBlockWithCategory) => void;
  onEditCategory: (b: TimeBlockWithCategory) => void;
  onOpenTask: (t: Task) => void;
  onToggleTask: (t: Task) => void;
}) {
  type Item = { kind: 'block'; start: number; b: TimeBlockWithCategory } | { kind: 'task'; start: number; t: Task };
  const items: Item[] = [
    ...blocks.map((b) => ({ kind: 'block' as const, start: toMinutes(b.start_time), b })),
    ...tasks.map((t) => ({ kind: 'task' as const, start: toMinutes(t.start_time!), t })),
  ].sort((a, b) => a.start - b.start);

  // The line goes right before the first thing that hasn't started yet.
  const nowIndex = nowMin == null ? -1 : (() => {
    const i = items.findIndex((it) => it.start > nowMin);
    return i === -1 ? items.length : i;
  })();
  const nowLine = nowMin != null && (
    <div className="sched-now-line" key="now">
      <span>{fmtMinutes(nowMin)}</span>
    </div>
  );

  return (
    <div className="sched-timeline">
      {items.map((it, i) => (
        <div key={it.kind === 'block' ? it.b.id : it.t.id} className="sched-timeline-item">
          {i === nowIndex && nowLine}
          {it.kind === 'block' ? (
            <TimeBlockRow
              block={it.b}
              calendar={it.b.calendar_id ? feedById.get(it.b.calendar_id) ?? null : null}
              celebrating={celebratingId === it.b.id}
              onToggle={() => onToggleBlock(it.b)}
              onEditBlock={() => onEditBlock(it.b)}
              onEditCategory={() => onEditCategory(it.b)}
            />
          ) : (
            <PlannedTaskRow task={it.t} label={it.t.label_id ? labelsById.get(it.t.label_id) : undefined}
              onOpen={() => onOpenTask(it.t)} onToggle={() => onToggleTask(it.t)} />
          )}
        </div>
      ))}
      {nowIndex === items.length && nowLine}
    </div>
  );
}

function PlannedTaskRow({ task, label, onOpen, onToggle }: {
  task: Task; label: { name: string; color: string } | undefined; onOpen: () => void; onToggle: () => void;
}) {
  const color = label?.color ?? '#475569';
  const start = toMinutes(task.start_time!);
  return (
    <div className={`sched-row sched-task-row ${task.status === 'done' ? 'is-done' : ''}`}>
      <div className="sched-row-time">
        <div className="sched-row-time-start">{fmtMinutes(start)}</div>
        <div className="sched-row-time-dur">{fmtDuration(task.duration_min)}</div>
      </div>
      <button className="sched-task-card" style={{ '--task-color': color } as React.CSSProperties} onClick={onOpen}>
        <span className="sched-task-kicker">Task{label ? ` · ${label.name}` : ''}</span>
        <span className="sched-task-title">{task.title}</span>
      </button>
      <StatusButton status={task.status} color={color} size={28} onClick={onToggle} />
    </div>
  );
}

// ============================================
// SettingsModal — schedule time zone + when the day starts
// ============================================
const TZ_CHOICES = [
  { tz: 'America/New_York', label: 'Eastern (New York)' },
  { tz: 'America/Chicago', label: 'Central (Chicago)' },
  { tz: 'America/Denver', label: 'Mountain (Denver)' },
  { tz: 'America/Vancouver', label: 'Pacific (Vancouver)' },
  { tz: 'America/Bogota', label: 'Colombia (Medellín)' },
  { tz: 'Asia/Kuala_Lumpur', label: 'Malaysia (Kuala Lumpur)' },
  { tz: 'Europe/London', label: 'UK (London)' },
  { tz: 'UTC', label: 'UTC' },
];

function SettingsModal({ settings, onClose, onSave }: {
  settings: ScheduleSettings;
  onClose: () => void;
  onSave: (s: ScheduleSettings) => void;
}) {
  const [timezone, setTimezone] = useState(settings.timezone);
  const [dayStart, setDayStart] = useState(settings.dayStart);
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const choices = TZ_CHOICES.some((c) => c.tz === device) ? TZ_CHOICES : [...TZ_CHOICES, { tz: device, label: `This device (${device})` }];
  if (!choices.some((c) => c.tz === timezone)) choices.push({ tz: timezone, label: timezone });
  const now = zonedNow(timezone);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Schedule time</h3>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <label className="form-label">
            <span>Time zone <span className="form-hint">your schedule and calendars show in this zone, wherever you are</span></span>
            <select className="input" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
              {choices.map((c) => <option key={c.tz} value={c.tz}>{c.label}</option>)}
            </select>
          </label>
          <label className="form-label">
            <span>Day starts at <span className="form-hint">the timeline begins here; before this still counts as the previous day</span></span>
            <input className="input" type="time" step={900} value={dayStart} onChange={(e) => setDayStart(e.target.value)} />
          </label>
          <p className="sched-gcal-help">It's {fmtMinutes(now.minutes)} there right now.</p>
          <ClockDiagnostics />
        </div>
        <div className="modal-foot">
          <span />
          <div className="modal-foot-right">
            <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" onClick={() => onSave({ timezone, dayStart: dayStart.slice(0, 5) })} disabled={!dayStart}>Save</button>
          </div>
        </div>
      </div>
    </div>
  );
}


// ============================================
// TimeBlockRow — a single row in the timeline
// ============================================
function TimeBlockRow({
  block,
  calendar,
  celebrating,
  onToggle,
  onEditBlock,
  onEditCategory,
}: {
  block: TimeBlockWithCategory;
  calendar: CalendarFeed | null;
  celebrating: boolean;
  onToggle: () => void;
  onEditBlock: () => void;
  onEditCategory: () => void;
}) {
  // Synced events take their calendar's color (Work vs Personal at a glance);
  // blocks you add keep their category color.
  const color = blockColor(block, calendar);
  const iconName = block.category?.icon ?? iconForTitle(block.title);
  const Icon = ICON_MAP[iconName] ?? Circle;
  const isDone = !!block.completed_at;
  const mins = durationMinutes(block.start_time, block.end_time);

  // Row height scales with duration but with sensible floor/ceiling so a 15-min
  // block is still tappable and a 4h block doesn't dominate the viewport.
  const height = Math.max(72, Math.min(200, 60 + mins * 0.7));

  return (
    <div className={`sched-row ${isDone ? 'is-done' : ''} ${celebrating ? 'is-celebrating' : ''}`}>
      <div className="sched-row-time">
        <div className="sched-row-time-start">{fmtTime(block.start_time)}</div>
        <div className="sched-row-time-dur">{fmtDuration(mins)}</div>
      </div>

      <button
        className="sched-row-block"
        style={{
          background: `linear-gradient(135deg, ${color}, ${color}dd)`,
          minHeight: height,
        }}
        onClick={onEditBlock}
      >
        <button
          className="sched-row-icon"
          onClick={(e) => { e.stopPropagation(); onEditCategory(); }}
          title="Change color / icon for all blocks in this category"
          aria-label="Edit category"
        >
          <Icon size={22} />
        </button>
        <div className="sched-row-body">
          <div className="sched-row-title">{block.title}</div>
          {calendar ? (
            <div className="sched-row-cal">
              <span className="sched-cal-dot" style={{ background: calendar.color }} />
              {calendar.name}
            </div>
          ) : block.category && (
            <div className="sched-row-cat">{block.category.name}</div>
          )}
        </div>
      </button>

      <button
        className={`sched-check ${isDone ? 'checked' : ''}`}
        onClick={onToggle}
        aria-label={isDone ? 'Mark not done' : 'Mark done'}
        style={{ '--check-color': color } as React.CSSProperties}
      >
        {isDone && <Check size={18} strokeWidth={3} />}
        {celebrating && <span className="sched-check-burst" />}
      </button>
    </div>
  );
}

// ============================================
// Empty state
// ============================================
function EmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="sched-empty">
      <div className="sched-empty-icon">
        <Circle size={40} />
      </div>
      <h3>No blocks for this day</h3>
      <p>Add a time block for what you're planning to do.</p>
      <button className="btn btn-primary" onClick={onAdd}>
        <Plus size={18} /> Add block
      </button>
    </div>
  );
}

// ============================================
// ProgressRing — SVG donut showing done/total
// ============================================
function ProgressRing({ done, total, size = 56, stroke = 6 }: { done: number; total: number; size?: number; stroke?: number }) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = total > 0 ? done / total : 0;
  const dash = circumference * pct;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="sched-ring">
      <circle
        cx={size / 2} cy={size / 2} r={radius}
        fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={stroke}
      />
      <circle
        cx={size / 2} cy={size / 2} r={radius}
        fill="none" stroke="var(--success)" strokeWidth={stroke}
        strokeDasharray={`${dash} ${circumference - dash}`}
        strokeDashoffset={circumference / 4}
        strokeLinecap="round"
        style={{ transition: 'stroke-dasharray 400ms ease' }}
      />
    </svg>
  );
}

// ============================================
// BlockModal — create / edit a time block
// ============================================
function BlockModal({
  initial,
  categories,
  onClose,
  onSubmit,
  onDelete,
  calendar,
  nameColor,
  onPickNameColor,
}: {
  initial: TimeBlockWithCategory | null;
  categories: BlockCategory[];
  calendar?: CalendarFeed | null;
  nameColor?: string | null; // color chosen for every event with this name, if any
  onPickNameColor?: (color: string | null) => Promise<void>;
  onClose: () => void;
  onSubmit: (values: {
    title: string;
    start_time: string;
    end_time: string;
    category_name: string | null;
    notes: string | null;
  }) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [start, setStart] = useState(initial?.start_time?.slice(0, 5) ?? '09:00');
  const [end, setEnd] = useState(initial?.end_time?.slice(0, 5) ?? '10:00');
  const [category, setCategory] = useState(initial?.category_name ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [picked, setPicked] = useState<string | null>(nameColor ?? null);
  const pickColor = (c: string | null) => {
    setPicked(c);
    onPickNameColor?.(c);
  };

  const canSave = title.trim().length > 0 && end > start;

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    await onSubmit({
      title: title.trim(),
      start_time: `${start}:00`,
      end_time: `${end}:00`,
      category_name: category.trim() || null,
      notes: notes.trim() || null,
    });
    setSaving(false);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{initial ? 'Edit block' : 'New block'}</h3>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <label className="form-label">
            Title
            <input
              className="input"
              placeholder="e.g. Workout, Deep work, Lunch"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
            />
          </label>
          <div className="sched-modal-row">
            <label className="form-label" style={{ flex: 1 }}>
              Start
              <input className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label className="form-label" style={{ flex: 1 }}>
              End
              <input className="input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </div>
          {initial && onPickNameColor && (
            <div className="form-label">
              <span>
                Color <span className="form-hint">every "{initial.title}" event, including repeats</span>
              </span>
              <div className="sched-swatches sched-swatches--compact">
                {calendar && (
                  <button
                    type="button"
                    className={`sched-swatch sched-swatch--cal ${picked == null ? 'is-selected' : ''}`}
                    style={{ background: calendar.color }}
                    onClick={() => pickColor(null)}
                    title={`Use ${calendar.name} calendar color`}
                    aria-label={`Use ${calendar.name} calendar color`}
                  >
                    <CalendarDays size={13} />
                  </button>
                )}
                {COLOR_CHOICES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`sched-swatch ${c === picked ? 'is-selected' : ''}`}
                    style={{ background: c }}
                    onClick={() => pickColor(c)}
                    aria-label={`Set color ${c}`}
                  />
                ))}
              </div>
            </div>
          )}
          <label className="form-label">
            Category <span className="form-hint">shares color with other blocks by this name</span>
            <input
              className="input"
              list="sched-cat-list"
              placeholder={title || 'e.g. workout'}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
            <datalist id="sched-cat-list">
              {categories.map((c) => <option key={c.id} value={c.name} />)}
            </datalist>
          </label>
          <label className="form-label">
            Notes
            <textarea
              className="input"
              rows={2}
              placeholder="Optional"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
        </div>
        <div className="modal-foot">
          {onDelete ? (
            <button className="btn-danger-outline" onClick={onDelete} disabled={saving}>
              <Trash2 size={14} /> Delete
            </button>
          ) : <span />}
          <div className="modal-foot-right">
            <button className="btn btn-ghost" onClick={onClose} disabled={saving}>Cancel</button>
            <button className="btn btn-primary" onClick={handleSave} disabled={!canSave || saving}>
              {saving ? 'Saving...' : initial ? 'Save' : 'Add'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================
// CategoryModal — edit color/icon for a category
// (changes propagate to every block sharing this category)
// ============================================
function CategoryModal({
  category,
  onClose,
  onSave,
}: {
  category: BlockCategory;
  onClose: () => void;
  onSave: (updates: { color?: string; icon?: string | null }) => Promise<void>;
}) {
  const [color, setColor] = useState(category.color);
  const [icon, setIcon] = useState(category.icon ?? 'Circle');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    await onSave({ color, icon });
    setSaving(false);
  };

  const PreviewIcon = ICON_MAP[icon] ?? Circle;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Edit "{category.name}"</h3>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div className="sched-cat-preview" style={{ background: `linear-gradient(135deg, ${color}, ${color}dd)` }}>
            <PreviewIcon size={22} />
            <span>{category.name}</span>
          </div>
          <div className="form-label">
            <span>Color <span className="form-hint">applies to every "{category.name}" block</span></span>
            <div className="sched-swatches">
              {COLOR_CHOICES.map((c) => (
                <button
                  key={c}
                  className={`sched-swatch ${c === color ? 'is-selected' : ''}`}
                  style={{ background: c }}
                  onClick={() => setColor(c)}
                  aria-label={`Set color ${c}`}
                />
              ))}
            </div>
          </div>
          <div className="form-label">
            <span>Icon</span>
            <div className="sched-iconpick">
              {ICON_CHOICES.map((name) => {
                const I = ICON_MAP[name] ?? Circle;
                return (
                  <button
                    key={name}
                    className={`sched-iconpick-btn ${name === icon ? 'is-selected' : ''}`}
                    onClick={() => setIcon(name)}
                    aria-label={name}
                    style={name === icon ? { borderColor: color, color } : undefined}
                  >
                    <I size={18} />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="modal-foot">
          <Palette size={14} color="var(--text-muted)" />
          <div className="modal-foot-right">
            <button className="btn btn-ghost" onClick={onClose} disabled={saving}>Cancel</button>
            <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================
// CalendarBar — one chip per calendar (tap to show/hide) + sync + manage
// ============================================
function CalendarBar({
  feeds,
  loading,
  hidden,
  syncing,
  syncMessage,
  onToggle,
  onSync,
  onManage,
  inline,
}: {
  inline?: boolean;
  feeds: CalendarFeed[];
  loading: boolean;
  hidden: Set<string>;
  syncing: boolean;
  syncMessage: string | null;
  onToggle: (key: string) => void;
  onSync: () => void;
  onManage: () => void;
}) {
  if (loading) return null;

  if (feeds.length === 0) {
    return (
      <button className="sched-gcal-card sched-gcal-connect" onClick={onManage}>
        <CalendarSync size={18} />
        <div className="sched-gcal-text">
          <div className="sched-gcal-title">Connect Google Calendars</div>
          <div className="sched-gcal-sub">Add your work and personal calendars, they stay in sync</div>
        </div>
        <Plus size={16} />
      </button>
    );
  }

  const errored = feeds.filter((f) => f.last_error);
  const lastSync = feeds
    .map((f) => f.last_synced_at)
    .filter((t): t is string => !!t)
    .sort()
    .pop();
  const status = syncMessage
    ?? (errored.length
      ? `${errored.map((f) => f.name).join(', ')}: ${errored[0].last_error}`
      : lastSync
        ? `Synced ${formatDistanceToNow(new Date(lastSync), { addSuffix: true })}`
        : 'Not synced yet');

  const chip = (key: string, label: string, color: string, error?: boolean) => {
    const off = hidden.has(key);
    return (
      <button
        key={key}
        className={`sched-cal-chip ${off ? 'off' : ''}`}
        onClick={() => onToggle(key)}
        title={off ? `Show ${label}` : `Hide ${label}`}
      >
        <span className="sched-cal-dot" style={{ background: off ? 'transparent' : color, borderColor: color }} />
        {label}
        {error && <AlertTriangle size={12} className="sched-cal-chip-warn" />}
        {off ? <EyeOff size={12} /> : <Eye size={12} className="sched-cal-chip-eye" />}
      </button>
    );
  };

  return (
    <div className={`sched-cal-bar ${errored.length ? 'has-error' : ''} ${inline ? 'inline' : ''}`}>
      <div className="sched-cal-chips">
        {feeds.map((f) => chip(f.id, f.name, f.color, !!f.last_error))}
        {chip(MINE, 'My blocks', '#94a3b8')}
      </div>
      <div className="sched-cal-foot">
        <span className={`sched-cal-status ${errored.length && !syncMessage ? 'error' : ''}`}>{status}</span>
        <div className="sched-cal-actions">
          <button className="sched-gcal-btn" onClick={onSync} disabled={syncing} aria-label="Sync now" title="Sync now">
            <RefreshCw size={16} className={syncing ? 'sched-spin' : ''} />
          </button>
          <button className="sched-gcal-btn" onClick={onManage} aria-label="Manage calendars" title="Manage calendars">
            <Pencil size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================
// CalendarsModal — add / rename / recolor / remove calendars
// ============================================
type FeedForm = { name: string; color: string; ical_url: string };

function CalendarsModal({
  feeds,
  onClose,
  onAdd,
  onUpdate,
  onRemove,
}: {
  feeds: CalendarFeed[];
  onClose: () => void;
  onAdd: (values: FeedForm) => Promise<string | null>;
  onUpdate: (id: string, patch: Partial<FeedForm>) => Promise<string | null>;
  onRemove: (id: string) => Promise<void>;
}) {
  // null = list view; 'new' = add form; otherwise the feed being edited
  const [editing, setEditing] = useState<CalendarFeed | 'new' | null>(feeds.length === 0 ? 'new' : null);
  const [form, setForm] = useState<FeedForm>({ name: feeds.length === 0 ? 'Work' : '', color: CAL_COLORS[0], ical_url: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openNew = () => {
    const used = new Set(feeds.map((f) => f.color));
    setForm({
      name: feeds.length === 0 ? 'Work' : feeds.length === 1 ? 'Personal' : '',
      color: CAL_COLORS.find((c) => !used.has(c)) ?? CAL_COLORS[0],
      ical_url: '',
    });
    setError(null);
    setEditing('new');
  };
  const openEdit = (f: CalendarFeed) => {
    setForm({ name: f.name, color: f.color, ical_url: f.ical_url });
    setError(null);
    setEditing(f);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const values = { name: form.name.trim(), color: form.color, ical_url: form.ical_url.trim() };
      let syncError: string | null;
      if (editing === 'new') {
        syncError = await onAdd(values);
      } else if (editing) {
        const patch: Partial<FeedForm> = { name: values.name, color: values.color };
        if (values.ical_url !== editing.ical_url) patch.ical_url = values.ical_url;
        syncError = await onUpdate(editing.id, patch);
      } else {
        syncError = null;
      }
      if (syncError) {
        setError(`Saved, but it couldn't sync: ${syncError}. Double-check the address.`);
        setEditing(null);
      } else {
        setEditing(null);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (f: CalendarFeed) => {
    if (!window.confirm(`Remove "${f.name}"? Its events will disappear from your schedule (nothing changes in Google).`)) return;
    setBusy(true);
    try {
      await onRemove(f.id);
      setEditing(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const canSave = form.name.trim().length > 0 && /^https:\/\//.test(form.ical_url.trim()) && !busy;

  return (
    <div className="modal-backdrop" onClick={busy ? undefined : onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{editing === null ? 'Calendars' : editing === 'new' ? 'Add calendar' : `Edit ${editing.name}`}</h3>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close" disabled={busy}>
            <X size={16} />
          </button>
        </div>

        {editing === null ? (
          <>
            <div className="modal-body">
              <div className="sched-cal-list">
                {feeds.map((f) => (
                  <button key={f.id} className="sched-cal-list-item" onClick={() => openEdit(f)}>
                    <span className="sched-cal-dot big" style={{ background: f.color }} />
                    <span className="sched-cal-list-text">
                      <span className="sched-cal-list-name">{f.name}</span>
                      <span className={`sched-cal-list-sub ${f.last_error ? 'error' : ''}`}>
                        {f.last_error
                          ? f.last_error
                          : f.last_synced_at
                            ? `Synced ${formatDistanceToNow(new Date(f.last_synced_at), { addSuffix: true })}`
                            : 'Not synced yet'}
                      </span>
                    </span>
                    <Pencil size={14} />
                  </button>
                ))}
              </div>
              {error && <div className="sched-gcal-error-box"><AlertTriangle size={14} /> {error}</div>}
            </div>
            <div className="modal-foot">
              <span />
              <div className="modal-foot-right">
                <button className="btn btn-ghost" onClick={onClose}>Done</button>
                <button className="btn btn-primary" onClick={openNew}><Plus size={16} /> Add calendar</button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="modal-body">
              <label className="form-label">
                Name
                <input
                  className="input"
                  placeholder="Work"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  autoFocus
                />
              </label>
              <div className="form-label">
                Color
                <div className="sched-swatches">
                  {CAL_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`sched-swatch ${form.color === c ? 'is-selected' : ''}`}
                      style={{ background: c }}
                      onClick={() => setForm({ ...form, color: c })}
                      aria-label={c}
                    />
                  ))}
                </div>
              </div>
              <label className="form-label">
                Secret iCal address
                <input
                  className="input"
                  placeholder="https://calendar.google.com/calendar/ical/.../basic.ics"
                  value={form.ical_url}
                  onChange={(e) => setForm({ ...form, ical_url: e.target.value })}
                />
              </label>
              <p className="sched-gcal-help">
                In Google Calendar on a computer: <strong>Settings → click the calendar under
                "Settings for my calendars" → Integrate calendar → Secret address in iCal format</strong>.
                Do this once per Google account (work and personal). Treat the address like a password.
              </p>
              {error && <div className="sched-gcal-error-box"><AlertTriangle size={14} /> {error}</div>}
            </div>
            <div className="modal-foot">
              {editing !== 'new' ? (
                <button className="btn btn-ghost sched-danger" onClick={() => remove(editing)} disabled={busy}>
                  <Trash2 size={16} /> Remove
                </button>
              ) : <span />}
              <div className="modal-foot-right">
                <button
                  className="btn btn-ghost"
                  onClick={() => (feeds.length ? setEditing(null) : onClose())}
                  disabled={busy}
                >
                  Cancel
                </button>
                <button className="btn btn-primary" onClick={save} disabled={!canSave}>
                  {busy ? 'Syncing...' : editing === 'new' ? 'Add & sync' : 'Save'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
