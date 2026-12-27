import type { ScreenTimeHour } from '../types/database';
import { wallToInstant, shiftDate, type ScheduleSettings } from './scheduleTime';

export type Category = 'productive' | 'neutral' | 'distracting';
export const CATEGORY_ORDER: Category[] = ['productive', 'neutral', 'distracting'];
export const CATEGORY_LABEL: Record<Category, string> = {
  productive: 'Productive',
  neutral: 'Other',
  distracting: 'Distracting',
};
// Validated pair (dark surface #1a2332): CVD ΔE 12.8, normal ΔE 27.4, both >= 3:1.
// "Other" is a context gray, not a series hue.
export const CATEGORY_COLOR: Record<Category, string> = {
  productive: '#00a888',
  neutral: '#64748b',
  distracting: '#e76624',
};

/** Browsers: their time is judged by the website, not the app. */
export const BROWSERS = new Set([
  'safari', 'safari technology preview', 'google chrome', 'google chrome beta', 'google chrome canary',
  'brave browser', 'arc', 'microsoft edge', 'firefox', 'opera', 'vivaldi', 'chromium', 'orion', 'zen browser', 'dia',
]);

const DEFAULTS: Record<string, Category> = {
  // apps
  cursor: 'productive', code: 'productive', 'visual studio code': 'productive', xcode: 'productive',
  terminal: 'productive', iterm2: 'productive', warp: 'productive', ghostty: 'productive',
  notion: 'productive', obsidian: 'productive', slack: 'productive', 'zoom.us': 'productive',
  'microsoft teams': 'productive', figma: 'productive', linear: 'productive', claude: 'productive',
  chatgpt: 'productive', 'microsoft excel': 'productive', 'microsoft word': 'productive',
  'microsoft powerpoint': 'productive', numbers: 'productive', pages: 'productive', keynote: 'productive',
  close: 'productive', calendar: 'productive', mail: 'productive', 'google docs': 'productive',
  steam: 'distracting', tv: 'distracting', netflix: 'distracting', twitch: 'distracting',
  // websites
  'claude.ai': 'productive', 'chatgpt.com': 'productive', 'app.close.com': 'productive',
  'docs.google.com': 'productive', 'drive.google.com': 'productive', 'mail.google.com': 'productive',
  'calendar.google.com': 'productive', 'meet.google.com': 'productive', 'github.com': 'productive',
  'notion.so': 'productive', 'www.notion.so': 'productive', 'linear.app': 'productive', 'figma.com': 'productive',
  'www.figma.com': 'productive', 'vercel.com': 'productive', 'supabase.com': 'productive',
  'stackoverflow.com': 'productive', 'console.anthropic.com': 'productive',
  'app.slack.com': 'productive',
  'youtube.com': 'distracting', 'www.youtube.com': 'distracting', 'm.youtube.com': 'distracting',
  'instagram.com': 'distracting', 'www.instagram.com': 'distracting', 'x.com': 'distracting',
  'twitter.com': 'distracting', 'tiktok.com': 'distracting', 'www.tiktok.com': 'distracting',
  'reddit.com': 'distracting', 'www.reddit.com': 'distracting', 'netflix.com': 'distracting',
  'www.netflix.com': 'distracting', 'facebook.com': 'distracting', 'www.facebook.com': 'distracting',
  'twitch.tv': 'distracting', 'www.twitch.tv': 'distracting', '9gag.com': 'distracting',
  'primevideo.com': 'distracting', 'www.primevideo.com': 'distracting', 'disneyplus.com': 'distracting',
};

const RULES_KEY = 'screenTimeRules:v1';

export function loadRules(): Record<string, Category> {
  try {
    const raw = localStorage.getItem(RULES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, Category>) : {};
  } catch {
    return {};
  }
}
export function saveRules(rules: Record<string, Category>) {
  localStorage.setItem(RULES_KEY, JSON.stringify(rules));
}

/** Rule lookup: your own tag first, then defaults; "www." and subdomains fall back to the parent domain. */
export function categoryOf(name: string, rules: Record<string, Category>): Category {
  const k = name.trim().toLowerCase();
  if (rules[k]) return rules[k];
  if (DEFAULTS[k]) return DEFAULTS[k];
  const parts = k.split('.');
  for (let i = 1; i < parts.length - 1; i++) {
    const parent = parts.slice(i).join('.');
    if (rules[parent]) return rules[parent];
    if (DEFAULTS[parent]) return DEFAULTS[parent];
  }
  return 'neutral';
}

export function nextCategory(c: Category): Category {
  return c === 'neutral' ? 'productive' : c === 'productive' ? 'distracting' : 'neutral';
}

export type Split = Record<Category, number>;
const emptySplit = (): Split => ({ productive: 0, neutral: 0, distracting: 0 });

/** One hour's active time split into categories. Browser time goes by website. */
export function splitHour(h: ScreenTimeHour, rules: Record<string, Category>): Split {
  const s = emptySplit();
  let browserSecs = 0;
  for (const [app, secs] of h.apps) {
    if (BROWSERS.has(app.toLowerCase())) browserSecs += secs;
    else s[categoryOf(app, rules)] += secs;
  }
  let siteSecs = 0;
  for (const [domain, secs] of h.domains) {
    s[categoryOf(domain, rules)] += secs;
    siteSecs += secs;
  }
  // Browser time with no URL (new tab, settings, private windows Safari won't share).
  if (browserSecs > siteSecs) s.neutral += browserSecs - siteSecs;
  // Scale to active time so overlaps or rounding never exceed it.
  const total = s.productive + s.neutral + s.distracting;
  if (total > h.active_seconds && total > 0) {
    const f = h.active_seconds / total;
    s.productive *= f; s.neutral *= f; s.distracting *= f;
  }
  return s;
}

/** [start, end) instants of a schedule day (same day boundary as the Schedule page). */
export function dayRange(date: string, s: ScheduleSettings): [Date, Date] {
  return [wallToInstant(date, `${s.dayStart}:00`, s.timezone), wallToInstant(shiftDate(date, 1), `${s.dayStart}:00`, s.timezone)];
}

/** Hours belong to the day containing their midpoint (the day may start on a half hour). */
export function hoursInRange(hours: ScreenTimeHour[], start: Date, end: Date) {
  return hours.filter((h) => {
    const mid = new Date(h.hour_start).getTime() + 30 * 60_000;
    return mid >= start.getTime() && mid < end.getTime();
  });
}

export interface DaySummary {
  active: number;
  split: Split;
  apps: [string, number][];
  domains: [string, number][];
  titles: [string, string, number][];
  byHour: { start: Date; active: number; split: Split; top: string | null }[];
}

export function summarize(hours: ScreenTimeHour[], rules: Record<string, Category>): DaySummary {
  const apps = new Map<string, number>();
  const domains = new Map<string, number>();
  const titles = new Map<string, [string, string, number]>();
  const split = emptySplit();
  let active = 0;
  const byHour = [...hours]
    .sort((a, b) => a.hour_start.localeCompare(b.hour_start))
    .map((h) => {
      active += h.active_seconds;
      for (const [k, v] of h.apps) apps.set(k, (apps.get(k) ?? 0) + v);
      for (const [k, v] of h.domains) domains.set(k, (domains.get(k) ?? 0) + v);
      for (const [app, title, v] of h.titles) {
        const key = `${app}\u0000${title}`;
        const cur = titles.get(key);
        titles.set(key, [app, title, (cur?.[2] ?? 0) + v]);
      }
      const s = splitHour(h, rules);
      for (const c of CATEGORY_ORDER) split[c] += s[c];
      // Name the hour by what took most of it: a website for browser time, else the app.
      const topApp = h.apps[0]?.[0] ?? null;
      const top = topApp && BROWSERS.has(topApp.toLowerCase()) ? h.domains[0]?.[0] ?? topApp : topApp;
      return { start: new Date(h.hour_start), active: h.active_seconds, split: s, top };
    });
  // Fill empty hours between the first and last active hour so breaks show as gaps.
  const filled: DaySummary['byHour'] = [];
  for (const b of byHour) {
    const prev = filled[filled.length - 1];
    if (prev) {
      for (let t = prev.start.getTime() + 3600_000; t < b.start.getTime(); t += 3600_000) {
        filled.push({ start: new Date(t), active: 0, split: emptySplit(), top: null });
      }
    }
    filled.push(b);
  }
  const sorted = <T extends [string, number]>(m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1]) as T[];
  return {
    active,
    split,
    apps: sorted(apps),
    domains: sorted(domains),
    titles: [...titles.values()].sort((a, b) => b[2] - a[2]),
    byHour: filled,
  };
}

export function fmtDuration(secs: number): string {
  const m = Math.round(secs / 60);
  if (m < 1) return secs > 0 ? '<1m' : '0m';
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

/** Random sync key (shown once) and the sha256 hex the database keeps. */
export async function newSyncKey(): Promise<{ key: string; hash: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const key = 'st_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { key, hash };
}

/** What took most of an hour: the website for browser time, else the app. */
export function hourTop(h: ScreenTimeHour): { name: string; secs: number } | null {
  const app = h.apps[0];
  if (!app) return null;
  if (BROWSERS.has(app[0].toLowerCase()) && h.domains[0]) return { name: h.domains[0][0], secs: h.domains[0][1] };
  return { name: app[0], secs: app[1] };
}

/** One hour of screen time placed on the schedule's day grid. */
export interface ScreenSlot {
  startMin: number; // wall-clock minute in the schedule's zone
  active: number;
  split: Split;
  top: { name: string; secs: number } | null;
}
