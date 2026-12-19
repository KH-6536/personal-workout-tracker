import { useState, useEffect, useRef, useCallback } from 'react';
import {
  ChevronLeft, ChevronRight, Plus, X, Check, Trash2, Palette, Circle,
  Dumbbell, Brain, Phone, Utensils, Moon, BookOpen, Footprints, Coffee, Mail, NotebookPen,
  CalendarSync, RefreshCw, AlertTriangle, Pencil, Eye, EyeOff,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useTimeBlocks, iconForTitle } from '../hooks/useTimeBlocks';
import { useCalendarFeeds } from '../hooks/useCalendarFeeds';
import { AppHeader } from '../components/Layout';
import LoadingSpinner from '../components/LoadingSpinner';
import type { TimeBlockWithCategory, BlockCategory, CalendarFeed } from '../types/database';
import { addDays, format, formatDistanceToNow, isSameDay } from 'date-fns';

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

function loadHidden(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

// YYYY-MM-DD in local time
function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// "13:45:00" -> "1:45 PM"
function fmtTime(t: string): string {
  const [hh, mm] = t.split(':');
  const h = Number(hh);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mm} ${period}`;
}

// Duration in minutes between two HH:MM:SS strings.
function durationMinutes(start: string, end: string): number {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  return (eh * 60 + em) - (sh * 60 + sm);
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
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const dateStr = ymd(anchorDate);

  const {
    blocks, categories, loading,
    createBlock, updateBlock, deleteBlock, toggleComplete, updateCategory,
    refetch,
  } = useTimeBlocks(user?.id, dateStr);
  const cal = useCalendarFeeds(user?.id);

  const [showAdd, setShowAdd] = useState(false);
  const [editingBlock, setEditingBlock] = useState<TimeBlockWithCategory | null>(null);
  const [editingCategory, setEditingCategory] = useState<BlockCategory | null>(null);
  const [showCalendars, setShowCalendars] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(loadHidden);
  // Track the id of a block that was JUST completed so we can show the reward burst.
  const [celebratingId, setCelebratingId] = useState<string | null>(null);

  // Which calendar a block belongs to ('mine' = blocks you added yourself).
  const sourceKey = (b: TimeBlockWithCategory) => b.calendar_id ?? MINE;
  const feedById = new Map(cal.feeds.map((f) => [f.id, f]));
  const visibleBlocks = blocks.filter((b) => !hidden.has(sourceKey(b)));

  const doneCount = visibleBlocks.filter((b) => b.completed_at).length;
  const totalCount = visibleBlocks.length;
  const isToday = isSameDay(anchorDate, new Date());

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
  // Syncs the day you're looking at when you open Schedule, change day, or come
  // back to the app. Each day is re-synced at most once a minute.
  const lastSynced = useRef<Record<string, number>>({});
  const runSync = useCallback(async (date: string, opts: { force?: boolean; quiet?: boolean } = {}) => {
    if (cal.feeds.length === 0) return;
    if (!opts.force && Date.now() - (lastSynced.current[date] ?? 0) < 60_000) return;
    lastSynced.current[date] = Date.now();
    setSyncing(true);
    if (!opts.quiet) setSyncMessage(null);
    try {
      const results = await cal.sync(date);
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
  }, [cal, refetch]);

  const feedCount = cal.feeds.length;
  useEffect(() => {
    if (feedCount > 0) void runSync(dateStr, { quiet: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateStr, feedCount]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void runSync(dateStr, { quiet: true });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [dateStr, runSync]);

  return (
    <div className="page">
      <AppHeader title="Schedule" subtitle="Time blocks" />

      {/* Date navigator */}
      <div className="sched-datebar">
        <button
          className="sched-datebar-btn"
          onClick={() => setAnchorDate((d) => addDays(d, -1))}
          aria-label="Previous day"
        >
          <ChevronLeft size={18} />
        </button>
        <button
          className="sched-datebar-label"
          onClick={() => setAnchorDate(new Date())}
          title="Jump to today"
        >
          <span className="sched-datebar-day">{format(anchorDate, 'EEEE')}</span>
          <span className="sched-datebar-date">
            {isToday ? 'Today · ' : ''}{format(anchorDate, 'MMM d')}
          </span>
        </button>
        <button
          className="sched-datebar-btn"
          onClick={() => setAnchorDate((d) => addDays(d, 1))}
          aria-label="Next day"
        >
          <ChevronRight size={18} />
        </button>
      </div>

      {/* Progress ring */}
      <div className="sched-progress">
        <ProgressRing done={doneCount} total={totalCount} />
        <div className="sched-progress-text">
          <div className="sched-progress-count">
            {doneCount} <span>of {totalCount}</span>
          </div>
          <div className="sched-progress-label">
            {totalCount === 0 ? 'No blocks yet' :
              doneCount === totalCount ? 'All done — nice work' :
              `${totalCount - doneCount} to go`}
          </div>
        </div>
      </div>

      <CalendarBar
        feeds={cal.feeds}
        loading={cal.loading}
        hidden={hidden}
        syncing={syncing}
        syncMessage={syncMessage}
        onToggle={toggleHidden}
        onSync={() => runSync(dateStr, { force: true })}
        onManage={() => setShowCalendars(true)}
      />

      {loading ? (
        <LoadingSpinner message="Loading schedule..." />
      ) : visibleBlocks.length === 0 ? (
        blocks.length > 0 ? (
          <p className="sched-hidden-note">All of today's blocks are hidden by your calendar filters.</p>
        ) : (
          <EmptyState onAdd={() => setShowAdd(true)} />
        )
      ) : (
        <div className="sched-timeline">
          {visibleBlocks.map((block) => (
            <TimeBlockRow
              key={block.id}
              block={block}
              calendar={block.calendar_id ? feedById.get(block.calendar_id) ?? null : null}
              celebrating={celebratingId === block.id}
              onToggle={() => handleToggle(block)}
              onEditBlock={() => setEditingBlock(block)}
              onEditCategory={() => block.category && setEditingCategory(block.category)}
            />
          ))}
        </div>
      )}

      <button className="fab" onClick={() => setShowAdd(true)} aria-label="Add block">
        <Plus size={22} />
      </button>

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
            await updateCategory(editingCategory.id, updates);
            setEditingCategory(null);
          }}
        />
      )}

      {showCalendars && (
        <CalendarsModal
          feeds={cal.feeds}
          onClose={() => setShowCalendars(false)}
          onAdd={async (values) => {
            const feed = await cal.addFeed(values);
            const [result] = await cal.sync(dateStr, feed.id);
            await refetch();
            return result?.error ?? null;
          }}
          onUpdate={async (id, patch) => {
            await cal.updateFeed(id, patch);
            if (patch.ical_url) {
              const [result] = await cal.sync(dateStr, id);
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
  const color = calendar?.color ?? block.category?.color ?? '#3b82f6';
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
function ProgressRing({ done, total }: { done: number; total: number }) {
  const size = 56;
  const stroke = 6;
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
}: {
  initial: TimeBlockWithCategory | null;
  categories: BlockCategory[];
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
}: {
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
    <div className={`sched-cal-bar ${errored.length ? 'has-error' : ''}`}>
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
