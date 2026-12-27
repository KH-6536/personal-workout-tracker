import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Check, Monitor, RefreshCw, Unplug } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { AppHeader } from '../components/Layout';
import { useAuth } from '../hooks/useAuth';
import { useScreenTime, type SyncKeyInfo } from '../hooks/useScreenTime';
import {
  loadScheduleSettings, scheduleToday, shiftDate, dateForLabel, zonedNow, fmtMinutes, syncServerClock, tzShortName,
} from '../lib/scheduleTime';
import {
  CATEGORY_COLOR, CATEGORY_LABEL, CATEGORY_ORDER, BROWSERS, categoryOf, dayRange, fmtDuration, hoursInRange,
  loadRules, nextCategory, saveRules, summarize, type Category, type DaySummary,
} from '../lib/screenTime';
import { format } from 'date-fns';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_ANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export default function ScreenTimePage() {
  const { user } = useAuth();
  const [settings] = useState(loadScheduleSettings);
  const [today, setToday] = useState(() => scheduleToday(settings));
  const [date, setDate] = useState(today);
  const [rules, setRules] = useState(loadRules);
  const [, setOffsetsReady] = useState(0);

  // Same clock fix as the Schedule page: offsets from the server, not the browser.
  useEffect(() => {
    syncServerClock([settings.timezone]).then(() => {
      setOffsetsReady((n) => n + 1);
      setToday(scheduleToday(settings));
    });
  }, [settings]);

  // One query covers the selected day and the 6 before it (for the week strip).
  const [weekStart] = dayRange(shiftDate(date, -6), settings);
  const [dayStart, dayEnd] = dayRange(date, settings);
  const { hours, keyInfo, loading, reload, createKey, disconnect } = useScreenTime(
    user?.id,
    new Date(weekStart.getTime() - 3600_000),
    new Date(dayEnd.getTime() + 3600_000),
  );

  const day = useMemo(() => summarize(hoursInRange(hours, dayStart, dayEnd), rules), [hours, dayStart, dayEnd, rules]);
  const week = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const d = shiftDate(date, i - 6);
        const [s, e] = dayRange(d, settings);
        return { date: d, sum: summarize(hoursInRange(hours, s, e), rules) };
      }),
    [hours, date, settings, rules],
  );

  const tag = (name: string, current: Category) => {
    const next = { ...rules, [name.toLowerCase()]: nextCategory(current) };
    setRules(next);
    saveRules(next);
  };

  const connected = !!keyInfo?.last_seen_at;
  const label = date === today ? 'Today' : date === shiftDate(today, -1) ? 'Yesterday' : format(dateForLabel(date), 'EEE, MMM d');

  return (
    <div className="page screen-page">
      <AppHeader title="Screen Time" subtitle={`Day starts ${fmtMinutes(Number(settings.dayStart.slice(0, 2)) * 60 + Number(settings.dayStart.slice(3, 5)))} ${tzShortName(settings.timezone)}`} />

      {!loading && !connected && (
        <SetupCard keyInfo={keyInfo} onCreate={createKey} onCheck={reload} />
      )}

      {(connected || hours.length > 0) && (
        <>
          <div className="screen-datenav">
            <button className="btn-icon-small" onClick={() => setDate(shiftDate(date, -1))} aria-label="Previous day"><ChevronLeft size={20} /></button>
            <span>{label}</span>
            <button className="btn-icon-small" onClick={() => setDate(shiftDate(date, 1))} disabled={date >= today} aria-label="Next day"><ChevronRight size={20} /></button>
          </div>

          <Hero day={day} />
          <HourChart day={day} timezone={settings.timezone} />
          <WeekStrip week={week} selected={date} onPick={setDate} />

          <div className="screen-lists">
            <RankList title="Apps" hint="Browsers are split by website below" items={day.apps} rules={rules} onTag={tag} isBrowser />
            <RankList title="Websites" items={day.domains} rules={rules} onTag={tag} />
            <TitleList titles={day.titles} />
          </div>

          <SyncFooter keyInfo={keyInfo} onReconnect={createKey} onDisconnect={disconnect} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Hero({ day }: { day: DaySummary }) {
  const total = CATEGORY_ORDER.reduce((s, c) => s + day.split[c], 0);
  return (
    <div className="screen-hero">
      <div className="screen-hero-num">{fmtDuration(day.active)}</div>
      <div className="screen-hero-sub">active on your computer</div>
      {total > 0 && (
        <>
          <div className="screen-splitbar" role="img" aria-label={CATEGORY_ORDER.map((c) => `${CATEGORY_LABEL[c]} ${fmtDuration(day.split[c])}`).join(', ')}>
            {CATEGORY_ORDER.map((c) =>
              day.split[c] > 0 ? (
                <span key={c} style={{ flexGrow: day.split[c], background: CATEGORY_COLOR[c] }} title={`${CATEGORY_LABEL[c]}: ${fmtDuration(day.split[c])}`} />
              ) : null,
            )}
          </div>
          <div className="screen-legend">
            {CATEGORY_ORDER.map((c) => (
              <span key={c}>
                <i style={{ background: CATEGORY_COLOR[c] }} />
                {CATEGORY_LABEL[c]} <b>{fmtDuration(day.split[c])}</b>
                <em>{Math.round((day.split[c] / total) * 100)}%</em>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function HourChart({ day, timezone }: { day: DaySummary; timezone: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (day.byHour.length === 0) return <div className="screen-card screen-empty">No activity recorded for this day.</div>;
  const h = hover != null ? day.byHour[hover] : null;
  const labelFor = (d: Date) => fmtMinutes(zonedNow(timezone, d).minutes, true);
  return (
    <div className="screen-card">
      <div className="screen-card-title">By hour</div>
      <div className="screen-hours" onMouseLeave={() => setHover(null)}>
        {day.byHour.map((b, i) => (
          <button
            key={b.start.toISOString()}
            className={`screen-hour ${hover === i ? 'is-hover' : ''}`}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onClick={() => setHover(hover === i ? null : i)}
            aria-label={`${labelFor(b.start)}: ${fmtDuration(b.active)} active, ${CATEGORY_ORDER.map((c) => `${CATEGORY_LABEL[c]} ${fmtDuration(b.split[c])}`).join(', ')}`}
          >
            <span className={`screen-hour-stack ${b.active ? '' : 'is-empty'}`} style={{ height: `${Math.min(100, (b.active / 3600) * 100)}%` }}>
              {[...CATEGORY_ORDER].reverse().map((c) =>
                b.split[c] > 0 ? <span key={c} style={{ flexGrow: b.split[c], background: CATEGORY_COLOR[c] }} /> : null,
              )}
            </span>
            <span className="screen-hour-label">{i % 3 === 0 ? labelFor(b.start) : ''}</span>
          </button>
        ))}
      </div>
      <div className="screen-tooltip" aria-live="polite">
        {h ? (
          <>
            <b>{labelFor(h.start)}</b> · {fmtDuration(h.active)} active
            {h.top && <> · mostly {h.top}</>}
            {h.active === 0 && <> · away</>}
            <span className="screen-tooltip-split">
              {CATEGORY_ORDER.filter((c) => h.split[c] > 0).map((c) => (
                <span key={c}><i style={{ background: CATEGORY_COLOR[c] }} />{CATEGORY_LABEL[c]} {fmtDuration(h.split[c])}</span>
              ))}
            </span>
          </>
        ) : (
          <span className="screen-muted">Hover or tap an hour for details</span>
        )}
      </div>
    </div>
  );
}

function WeekStrip({ week, selected, onPick }: { week: { date: string; sum: DaySummary }[]; selected: string; onPick: (d: string) => void }) {
  const max = Math.max(3600, ...week.map((w) => w.sum.active));
  return (
    <div className="screen-card">
      <div className="screen-card-title">Last 7 days</div>
      <div className="screen-week">
        {week.map((w) => (
          <button
            key={w.date}
            className={`screen-weekday ${w.date === selected ? 'is-selected' : ''}`}
            onClick={() => onPick(w.date)}
            aria-label={`${format(dateForLabel(w.date), 'EEEE MMM d')}: ${fmtDuration(w.sum.active)}`}
            title={`${format(dateForLabel(w.date), 'EEE MMM d')}: ${fmtDuration(w.sum.active)} (${fmtDuration(w.sum.split.productive)} productive, ${fmtDuration(w.sum.split.distracting)} distracting)`}
          >
            <span className="screen-weekday-val">{w.sum.active ? fmtDuration(w.sum.active).replace(/ \d+m$/, '') : ''}</span>
            <span className="screen-weekday-bar">
              <span className="screen-hour-stack" style={{ height: `${(w.sum.active / max) * 100}%` }}>
                {[...CATEGORY_ORDER].reverse().map((c) =>
                  w.sum.split[c] > 0 ? <span key={c} style={{ flexGrow: w.sum.split[c], background: CATEGORY_COLOR[c] }} /> : null,
                )}
              </span>
            </span>
            <span className="screen-weekday-label">{format(dateForLabel(w.date), 'EEEEE')}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function RankList({ title, hint, items, rules, onTag, isBrowser }: {
  title: string; hint?: string; items: [string, number][]; rules: Record<string, Category>;
  onTag: (name: string, current: Category) => void; isBrowser?: boolean;
}) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const max = items[0][1];
  const shown = all ? items : items.slice(0, 8);
  return (
    <div className="screen-card">
      <div className="screen-card-title">
        {title} {hint && <span className="screen-muted">{hint}</span>}
      </div>
      {shown.map(([name, secs]) => {
        const browser = isBrowser && BROWSERS.has(name.toLowerCase());
        const cat = categoryOf(name, rules);
        return (
          <div key={name} className="screen-row">
            <div className="screen-row-main">
              <span className="screen-row-name">{name}</span>
              <span className="screen-row-bar"><span style={{ width: `${(secs / max) * 100}%`, background: browser ? '#475569' : CATEGORY_COLOR[cat] }} /></span>
            </div>
            <span className="screen-row-time">{fmtDuration(secs)}</span>
            {browser ? (
              <span className="screen-chip screen-chip--static">Browser</span>
            ) : (
              <button className={`screen-chip screen-chip--${cat}`} onClick={() => onTag(name, cat)} title="Tap to change the category">
                {CATEGORY_LABEL[cat]}
              </button>
            )}
          </div>
        );
      })}
      {items.length > 8 && (
        <button className="screen-more" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${items.length}`}</button>
      )}
    </div>
  );
}

function TitleList({ titles }: { titles: [string, string, number][] }) {
  const [all, setAll] = useState(false);
  if (titles.length === 0) return null;
  const shown = all ? titles.slice(0, 60) : titles.slice(0, 10);
  return (
    <div className="screen-card">
      <div className="screen-card-title">Top windows <span className="screen-muted">pages, videos, files, chats</span></div>
      {shown.map(([app, t, secs]) => (
        <div key={app + t} className="screen-row">
          <div className="screen-row-main">
            <span className="screen-row-name" title={t}>{t || '(no title)'}</span>
            <span className="screen-row-app">{app}</span>
          </div>
          <span className="screen-row-time">{fmtDuration(secs)}</span>
        </div>
      ))}
      {titles.length > 10 && (
        <button className="screen-more" onClick={() => setAll(!all)}>{all ? 'Show less' : 'Show more'}</button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function installCommand(key: string) {
  const origin = window.location.origin;
  return `curl -fsSL ${origin}/screentime/install.sh | bash -s -- ${key} ${SUPABASE_URL} ${SUPABASE_ANON} ${origin}`;
}

function CopyBox({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="screen-copy">
      <code>{text}</code>
      <button
        className="btn btn-primary btn-small"
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

function SetupCard({ keyInfo, onCreate, onCheck }: {
  keyInfo: SyncKeyInfo | null; onCreate: () => Promise<string | null>; onCheck: () => void;
}) {
  const [cmd, setCmd] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="screen-card screen-setup">
      <div className="screen-setup-head"><Monitor size={18} /> Connect your Mac</div>
      <ol>
        <li>
          Install <a href="https://activitywatch.net/downloads/" target="_blank" rel="noreferrer">ActivityWatch</a> for macOS
          and open it. When macOS asks, allow <b>Accessibility</b> and let it control <b>Safari</b> and <b>Chrome</b>, so it can see which site you're on.
        </li>
        <li>
          {cmd ? 'Open Terminal, paste this, press Enter:' : 'Get your install command:'}
          {cmd ? (
            <CopyBox text={cmd} />
          ) : (
            <button
              className="btn btn-primary btn-small screen-setup-btn"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const key = await onCreate();
                if (key) setCmd(installCommand(key));
                setBusy(false);
              }}
            >
              {keyInfo ? 'Make a new install command' : 'Get install command'}
            </button>
          )}
          {cmd && <p className="screen-muted">This command holds your private sync key. It's shown once; make a new one any time.</p>}
        </li>
        <li>
          That's it. It syncs every 5 minutes, and the first run pulls in your last 7 days.
          <button className="btn btn-outline btn-small screen-setup-btn" onClick={onCheck}><RefreshCw size={14} /> Check connection</button>
        </li>
      </ol>
    </div>
  );
}

function SyncFooter({ keyInfo, onReconnect, onDisconnect }: {
  keyInfo: SyncKeyInfo | null; onReconnect: () => Promise<string | null>; onDisconnect: () => Promise<void>;
}) {
  const [cmd, setCmd] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const seen = keyInfo?.last_seen_at ? new Date(keyInfo.last_seen_at) : null;
  const stale = seen ? now - seen.getTime() > 30 * 60_000 : true;
  return (
    <div className="screen-footer">
      <span className={stale ? 'screen-warn' : 'screen-muted'}>
        {seen ? `Last sync from your Mac ${formatDistanceToNow(seen, { addSuffix: true })}` : 'Not connected'}
        {seen && stale && '. Is your Mac on and ActivityWatch running?'}
      </span>
      <div className="screen-footer-actions">
        <button className="btn btn-outline btn-small" onClick={async () => { const k = await onReconnect(); if (k) setCmd(installCommand(k)); }}>
          New install command
        </button>
        <button
          className="btn btn-outline btn-small btn-danger-outline"
          onClick={async () => { if (confirm('Disconnect your Mac? Synced history stays; new data stops arriving.')) await onDisconnect(); }}
        >
          <Unplug size={14} /> Disconnect
        </button>
      </div>
      {cmd && <CopyBox text={cmd} />}
    </div>
  );
}
