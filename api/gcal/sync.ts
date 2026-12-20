import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from '../_lib/supabase-admin.js';
import { fetchGcalBlocksForDate } from '../_lib/gcal.js';

interface FeedRow {
  id: string;
  name: string;
  ical_url: string;
}

export interface FeedSyncResult {
  calendar_id: string;
  name: string;
  added: number;
  updated: number;
  removed: number;
  event_count: number;
  error: string | null;
}

/**
 * POST /api/gcal/sync
 * Body: { date: "YYYY-MM-DD", timezone: "America/Los_Angeles", calendar_id?: string }
 *
 * Syncs every calendar feed the user has (or just `calendar_id`) for one day:
 * fetches each iCal feed, expands events overlapping `date` in `timezone`, and
 * diffs them into time_blocks (source='gcal', calendar_id=<feed>). A feed that
 * fails to fetch keeps its existing blocks and records last_error; the others
 * still sync.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  // GET = the server's clock, so the app doesn't depend on the device's clock
  // or time zone setting being right. (Lives here to stay under Vercel's
  // function limit.)
  if (req.method === 'GET') {
    // Also the current UTC offset of each requested zone, because some
    // browsers (VPN/privacy extensions) convert time zones incorrectly.
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    const now = Date.now();
    const zones = String(req.query.tz ?? '').split(',').filter(Boolean).slice(0, 20);
    const offsets: Record<string, { offset: number; abbr: string }> = {};
    for (const zone of zones) {
      try {
        const parts = new Intl.DateTimeFormat('en-US', {
          timeZone: zone, hour12: false, timeZoneName: 'short',
          year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
        }).formatToParts(new Date(now));
        const p: Record<string, string> = {};
        for (const part of parts) p[part.type] = part.value;
        const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second));
        offsets[zone] = { offset: Math.round((asUtc - Math.floor(now / 1000) * 1000) / 60_000), abbr: p.timeZoneName ?? zone };
      } catch { /* unknown zone: skip */ }
    }
    return res.status(200).json({ now, offsets });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return res.status(401).json({ error: 'Missing authorization' });

  const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(
    authHeader.replace('Bearer ', ''),
  );
  if (authError || !user) return res.status(401).json({ error: 'Invalid token' });

  const { date, timezone, calendar_id } = (req.body ?? {}) as {
    date?: string; timezone?: string; calendar_id?: string;
  };
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'date (YYYY-MM-DD) required' });
  }
  const tz = timezone || 'UTC';

  let query = supabaseAdmin
    .from('calendar_feeds')
    .select('id, name, ical_url')
    .eq('user_id', user.id);
  if (calendar_id) query = query.eq('id', calendar_id);
  const { data: feeds, error: feedsErr } = await query;
  if (feedsErr) return res.status(500).json({ error: feedsErr.message });
  if (!feeds || feeds.length === 0) return res.status(200).json({ calendars: [] });

  const calendars = await Promise.all(
    (feeds as FeedRow[]).map((feed) => syncFeed(user.id, feed, date, tz)),
  );
  return res.status(200).json({ calendars });
}

async function syncFeed(userId: string, feed: FeedRow, date: string, tz: string): Promise<FeedSyncResult> {
  const result: FeedSyncResult = {
    calendar_id: feed.id, name: feed.name, added: 0, updated: 0, removed: 0, event_count: 0, error: null,
  };
  const fail = async (msg: string) => {
    result.error = msg;
    await supabaseAdmin.from('calendar_feeds').update({ last_error: msg }).eq('id', feed.id);
    return result;
  };

  if (!/^https?:\/\//i.test(feed.ical_url)) return fail('Calendar address must start with https://');

  let events;
  try {
    events = await fetchGcalBlocksForDate(feed.ical_url, date, tz);
  } catch (err) {
    return fail(`Couldn't read calendar: ${(err as Error).message || 'fetch failed'}`);
  }
  result.event_count = events.length;

  // Prefix ids with the feed so the same meeting on Work and Personal can't collide.
  const extId = (id: string) => `${feed.id}::${id}`;

  const { data: existing, error: exErr } = await supabaseAdmin
    .from('time_blocks')
    .select('id, external_id, title, start_time, end_time, tz')
    .eq('user_id', userId)
    .eq('block_date', date)
    .eq('calendar_id', feed.id);
  if (exErr) return fail(exErr.message);

  const existingByExtId = new Map((existing ?? []).filter((r) => r.external_id).map((r) => [r.external_id as string, r]));
  const toInsert: Array<Record<string, unknown>> = [];

  for (const ev of events) {
    const id = extId(ev.external_id);
    const row = existingByExtId.get(id);
    const category_name = ev.title.trim().toLowerCase();
    if (!row) {
      toInsert.push({
        user_id: userId,
        block_date: date,
        start_time: ev.start_time,
        end_time: ev.end_time,
        title: ev.title,
        category_name,
        source: 'gcal',
        external_id: id,
        calendar_id: feed.id,
        tz,
      });
    } else if (row.title !== ev.title || row.start_time !== ev.start_time || row.end_time !== ev.end_time || row.tz !== tz) {
      await supabaseAdmin
        .from('time_blocks')
        .update({ title: ev.title, start_time: ev.start_time, end_time: ev.end_time, category_name, tz })
        .eq('id', row.id);
      result.updated++;
    }
  }

  if (toInsert.length > 0) {
    const { error } = await supabaseAdmin.from('time_blocks').insert(toInsert);
    if (error) return fail(`Saving events failed: ${error.message}`);
    result.added = toInsert.length;
  }

  // Events deleted in Google disappear here too.
  const keep = new Set(events.map((e) => extId(e.external_id)));
  const stale = (existing ?? []).filter((r) => r.external_id && !keep.has(r.external_id));
  if (stale.length > 0) {
    await supabaseAdmin.from('time_blocks').delete().in('id', stale.map((r) => r.id));
    result.removed = stale.length;
  }

  await supabaseAdmin
    .from('calendar_feeds')
    .update({ last_synced_at: new Date().toISOString(), last_error: null })
    .eq('id', feed.id);
  return result;
}
