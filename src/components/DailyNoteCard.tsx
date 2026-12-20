import { useEffect, useRef, useState } from 'react';
import { NotebookPen, Plus, X, Check } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import type { DailyNote } from '../types/database';

const TAGS_KEY = 'noteTags:v1';
const DEFAULT_TAGS = ['Creatine', 'Bloated', 'Poor sleep', 'Big meal', 'High sodium', 'Alcohol', 'Sore', 'Sick'];

function loadTags(): string[] {
  try {
    const raw = localStorage.getItem(TAGS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed) && parsed.every((t) => typeof t === 'string')) return parsed;
  } catch {
    /* fall through */
  }
  return DEFAULT_TAGS;
}

function saveTags(tags: string[]) {
  localStorage.setItem(TAGS_KEY, JSON.stringify(tags));
}

type Status = 'idle' | 'typing' | 'saving' | 'saved' | 'error';

/**
 * Mini diary for one day: quick tags plus free text. Autosaves.
 * Mount with key={date} so switching days starts from that day's entry.
 */
export default function DailyNoteCard({
  date,
  note,
  history,
  onSave,
  onPickDate,
  title = 'Daily notes',
}: {
  date: string;
  note: DailyNote | undefined;
  history?: DailyNote[];
  onSave: (date: string, body: string, tags: string[]) => Promise<boolean>;
  onPickDate?: (date: string) => void;
  title?: string;
}) {
  const [body, setBody] = useState(note?.body ?? '');
  const [tags, setTags] = useState<string[]>(note?.tags ?? []);
  const [tagList, setTagList] = useState<string[]>(() => {
    const list = loadTags();
    // Tags used on this entry but since removed from the list still show.
    return [...list, ...(note?.tags ?? []).filter((t) => !list.includes(t))];
  });
  const [status, setStatus] = useState<Status>('idle');
  const [adding, setAdding] = useState(false);
  const [newTag, setNewTag] = useState('');
  const [editingTags, setEditingTags] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const timer = useRef<number | null>(null);
  const latest = useRef({ body, tags });
  const dirty = useRef(false);
  useEffect(() => {
    latest.current = { body, tags };
  }, [body, tags]);

  const flush = async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (!dirty.current) return;
    dirty.current = false;
    setStatus('saving');
    const ok = await onSave(date, latest.current.body, latest.current.tags);
    setStatus(ok ? 'saved' : 'error');
    if (!ok) dirty.current = true;
  };

  const schedule = (delay = 900) => {
    dirty.current = true;
    setStatus('typing');
    if (timer.current) clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, delay);
  };

  // Save whatever is pending when leaving the page or switching days.
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flushRef.current();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      flushRef.current();
    };
  }, []);

  const toggleTag = (t: string) => {
    if (editingTags) return;
    const next = tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t];
    setTags(next);
    latest.current = { ...latest.current, tags: next };
    schedule(300);
  };

  const addTag = () => {
    const t = newTag.trim().slice(0, 24);
    setNewTag('');
    setAdding(false);
    if (!t) return;
    if (!tagList.includes(t)) {
      const next = [...tagList, t];
      setTagList(next);
      saveTags(next);
    }
    if (!tags.includes(t)) {
      const nextTags = [...tags, t];
      setTags(nextTags);
      latest.current = { ...latest.current, tags: nextTags };
      schedule(300);
    }
  };

  const removeFromList = (t: string) => {
    const next = tagList.filter((x) => x !== t);
    setTagList(next);
    saveTags(next);
  };

  const statusText =
    status === 'saving' || status === 'typing'
      ? 'Saving...'
      : status === 'saved'
        ? 'Saved'
        : status === 'error'
          ? 'Not saved, tap away to retry'
          : note
            ? `Last edit ${format(new Date(note.updated_at), 'h:mm a')}`
            : '';

  const past = (history ?? []).filter((n) => n.note_date !== date);
  const shown = showAll ? past : past.slice(0, 4);

  return (
    <div className="daily-note-card">
      <div className="daily-note-head">
        <div className="daily-note-title">
          <NotebookPen size={16} />
          <span>{title}</span>
        </div>
        <span className={`daily-note-status ${status === 'error' ? 'is-error' : ''}`}>
          {status === 'saved' && <Check size={12} />} {statusText}
        </span>
      </div>

      <div className="daily-note-tags">
        {tagList.map((t) => (
          <button
            key={t}
            type="button"
            className={`daily-note-tag ${tags.includes(t) ? 'active' : ''} ${editingTags ? 'editing' : ''}`}
            onClick={() => (editingTags ? removeFromList(t) : toggleTag(t))}
            title={editingTags ? `Remove "${t}" from the list` : undefined}
          >
            {t}
            {editingTags && <X size={11} />}
          </button>
        ))}
        {adding ? (
          <input
            autoFocus
            className="daily-note-tag-input"
            value={newTag}
            placeholder="New tag"
            maxLength={24}
            onChange={(e) => setNewTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addTag();
              if (e.key === 'Escape') {
                setAdding(false);
                setNewTag('');
              }
            }}
            onBlur={addTag}
          />
        ) : (
          !editingTags && (
            <button type="button" className="daily-note-tag daily-note-tag--add" onClick={() => setAdding(true)}>
              <Plus size={12} /> Tag
            </button>
          )
        )}
        <button type="button" className="daily-note-tag-edit" onClick={() => setEditingTags((v) => !v)}>
          {editingTags ? 'Done' : 'Edit'}
        </button>
      </div>

      <textarea
        className="daily-note-body"
        rows={3}
        placeholder="How do you feel? Sleep, food, energy, anything that explains today's weight or photos."
        value={body}
        onChange={(e) => {
          setBody(e.target.value);
          latest.current = { ...latest.current, body: e.target.value };
          schedule();
        }}
        onBlur={flush}
      />

      {past.length > 0 && (
        <div className="daily-note-history">
          <div className="daily-note-history-title">Recent entries</div>
          {shown.map((n) => (
            <button
              key={n.id}
              type="button"
              className="daily-note-entry"
              onClick={() => onPickDate?.(n.note_date)}
              disabled={!onPickDate}
            >
              <span className="daily-note-entry-date">{format(parseISO(n.note_date), 'EEE MMM d')}</span>
              {n.tags.length > 0 && (
                <span className="daily-note-entry-tags">
                  {n.tags.map((t) => (
                    <span key={t} className="daily-note-chip">
                      {t}
                    </span>
                  ))}
                </span>
              )}
              {n.body && <span className="daily-note-entry-body">{n.body}</span>}
            </button>
          ))}
          {past.length > 4 && (
            <button type="button" className="daily-note-more" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Show less' : `Show all ${past.length}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
