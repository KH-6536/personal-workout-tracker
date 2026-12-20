// Time helpers for the Schedule page. The schedule runs in one chosen time
// zone (default US Eastern, since work runs on ET) regardless of where the
// device is, and each "day" starts at a chosen hour (default 2:30am).

export interface ScheduleSettings {
  timezone: string;  // IANA zone, e.g. America/New_York
  dayStart: string;  // HH:MM
}

const KEY = 'scheduleSettings:v1';
export const DEFAULT_SETTINGS: ScheduleSettings = { timezone: 'America/New_York', dayStart: '02:30' };

export function loadScheduleSettings(): ScheduleSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw.timezone === 'string' && /^\d{2}:\d{2}$/.test(raw.dayStart)) return raw;
  } catch { /* fall through */ }
  return DEFAULT_SETTINGS;
}

export function saveScheduleSettings(s: ScheduleSettings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** Wall clock in `timezone` right now: date (YYYY-MM-DD) and minutes since midnight. */
export function zonedNow(timezone: string, at: Date = new Date(serverNow())): { date: string; minutes: number } {
  const known = serverOffsets[timezone];
  if (known) {
    const d = new Date(at.getTime() + known.offset * 60_000);
    return { date: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(at);
  const p: Record<string, string> = {};
  for (const part of parts) p[part.type] = part.value;
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    minutes: (Number(p.hour) % 24) * 60 + Number(p.minute),
  };
}

/** "Today" in schedule terms: before the day-start hour still counts as the previous day. */
export function scheduleToday(s: ScheduleSettings, at: Date = new Date(serverNow())): string {
  const now = zonedNow(s.timezone, at);
  return now.minutes < toMinutes(s.dayStart) ? shiftDate(now.date, -1) : now.date;
}

export function toMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + (m || 0);
}

/** minutes -> "HH:MM:SS" (clamped to the day) */
export function toTime(mins: number): string {
  const m = Math.max(0, Math.min(24 * 60 - 1, Math.round(mins)));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
}

/** "YYYY-MM-DD" +/- n days (calendar math, no time zone involved). */
export function shiftDate(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

/** A Date at local noon for a YYYY-MM-DD, only for formatting labels with date-fns. */
export function dateForLabel(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

/** 570 -> "9:30 AM"; compact drops ":00" ("9 AM") */
export function fmtMinutes(mins: number, compact = false): string {
  const h = Math.floor(mins / 60) % 24;
  const m = Math.round(mins % 60);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  if (compact && m === 0) return `${h12} ${period}`;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function tzShortName(timezone: string): string {
  if (serverOffsets[timezone]) return serverOffsets[timezone].abbr;
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'short' })
      .formatToParts(new Date()).find((p) => p.type === 'timeZoneName');
    return part?.value ?? timezone;
  } catch {
    return timezone;
  }
}

// ---- Trust the server's clock, not the device's ----
// If the computer's clock or time zone setting is wrong, Date.now() is off by
// hours. We read the Date header from our own server once and correct for it.
let clockSkewMs = 0;

export function serverNow(): number {
  return Date.now() + clockSkewMs;
}

/** Measures how far the device clock is from the server's. Returns the skew in ms. */
// Current UTC offset (minutes) per zone, as computed by our server. Used
// instead of the browser's own conversion, which some extensions break.
const serverOffsets: Record<string, { offset: number; abbr: string }> = {};
export function hasServerOffset(tz: string) { return !!serverOffsets[tz]; }

export async function syncServerClock(zones: string[] = []): Promise<number> {
  const apply = (server: number, t0: number, t1: number) => {
    const skew = server - (t0 + t1) / 2;
    clockSkewMs = Math.abs(skew) > 5_000 ? skew : 0;
    lastClockCheck = { ok: true, server, skew: clockSkewMs };
  };
  // 1) Our own API: never cached, millisecond precision.
  try {
    const t0 = Date.now();
    const tzq = encodeURIComponent([...new Set(zones)].join(','));
    const res = await fetch(`/api/gcal/sync?t=${t0}&tz=${tzq}`, { cache: 'no-store' });
    const t1 = Date.now();
    if (res.ok) {
      const body = await res.json();
      if (body?.offsets && typeof body.offsets === 'object') Object.assign(serverOffsets, body.offsets);
      if (typeof body?.now === 'number') { apply(body.now, t0, t1); return clockSkewMs; }
    }
  } catch { /* fall through */ }
  // 2) Fallback: the Date header of any fresh response.
  try {
    const t0 = Date.now();
    const res = await fetch(`/index.html?t=${t0}`, { method: 'HEAD', cache: 'no-store' });
    const t1 = Date.now();
    const server = new Date(res.headers.get('date') ?? '').getTime();
    if (!Number.isNaN(server)) { apply(server, t0, t1); return clockSkewMs; }
  } catch { /* offline: keep the device clock */ }
  lastClockCheck = { ok: false, server: null, skew: clockSkewMs };
  return clockSkewMs;
}

export let lastClockCheck: { ok: boolean; server: number | null; skew: number } | null = null;

/** What the device itself reports, for the diagnostics readout. */
export function deviceClockInfo() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown';
  const offsetMin = -new Date().getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const utcOffset = `UTC${sign}${Math.floor(abs / 60)}${abs % 60 ? ':' + String(abs % 60).padStart(2, '0') : ''}`;
  return { tz, utcOffset };
}

/** "YYYY-MM-DD" + "HH:MM:SS" as wall time in `timezone` -> the real instant. */
export function wallToInstant(date: string, time: string, timezone: string): Date {
  const [Y, M, D] = date.split('-').map(Number);
  const [h, m, sec] = time.split(':').map(Number);
  const guess = Date.UTC(Y, M - 1, D, h, m, sec || 0);
  const known = serverOffsets[timezone];
  if (known) return new Date(guess - known.offset * 60_000);
  const offsetAt = (ms: number) => {
    const p: Record<string, string> = {};
    for (const part of new Intl.DateTimeFormat('en-US', {
      timeZone: timezone, hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(ms))) p[part.type] = part.value;
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second)) - ms;
  };
  let ms = guess - offsetAt(guess);
  ms = guess - offsetAt(ms); // second pass settles DST edges
  return new Date(ms);
}

/**
 * Re-express a block written in `fromTz` on `date` as wall times in `toTz`,
 * cut to `date` in the new zone. Returns null if nothing of it falls on that day.
 */
export function convertBlockTimes(
  date: string, start: string, end: string, fromTz: string, toTz: string,
): { start_time: string; end_time: string } | null {
  const s = zonedNow(toTz, wallToInstant(date, start, fromTz));
  const e = zonedNow(toTz, wallToInstant(date, end, fromTz));
  if (e.date < date || s.date > date) return null;
  const startMin = s.date < date ? 0 : s.minutes;
  const endMin = e.date > date ? 24 * 60 - 1 : e.minutes;
  if (endMin <= startMin) return null;
  return { start_time: toTime(startMin), end_time: toTime(endMin) };
}
