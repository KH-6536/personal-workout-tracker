// Wise (bank) sync for the tracker.
// POST { action: 'connect', token, home_currency? } | { action: 'sync', force? } |
//      { action: 'disconnect' } | { action: 'set_currency', home_currency }
// The caller must be signed in (Supabase JWT). The Wise token is stored in
// wise_connections, which only this function (service role) can read.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const WISE = 'https://api.wise.com';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

class WiseError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

async function wise(token: string, path: string) {
  const res = await fetch(`${WISE}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) throw new WiseError('Wise rejected the token. Create a new read-only token and connect again.', 401);
  if (res.status === 403 && res.headers.get('x-2fa-approval')) {
    throw new WiseError('Wise needs extra approval (SCA) to share statements with a personal token for this account, so transactions can\'t be read this way.', 403);
  }
  if (!res.ok) throw new WiseError(`Wise error ${res.status} on ${path.split('?')[0]}: ${(await res.text()).slice(0, 200)}`, 502);
  return res.json();
}

// deno-lint-ignore no-explicit-any
type Any = any;

interface Profile { id: number; type: string; name: string | null }

async function listProfiles(token: string): Promise<Profile[]> {
  const profiles: Any[] = await wise(token, '/v2/profiles');
  if (!Array.isArray(profiles) || profiles.length === 0) throw new WiseError('No Wise profile found for this token.');
  return profiles.map((p) => ({
    id: Number(p.id),
    type: String(p.type ?? '').toUpperCase(),
    name: (p.fullName ?? p.details?.name ?? p.businessName ?? p.details?.businessName
      ?? [p.details?.firstName, p.details?.lastName].filter(Boolean).join(' ')) || null,
  })).sort((a, b) => (a.type === 'PERSONAL' ? -1 : 0) - (b.type === 'PERSONAL' ? -1 : 0));
}

async function rateTo(token: string, from: string, to: string, cache: Map<string, number>) {
  if (from === to) return 1;
  const k = `${from}>${to}`;
  if (cache.has(k)) return cache.get(k)!;
  try {
    const r: Any[] = await wise(token, `/v1/rates?source=${from}&target=${to}`);
    const rate = Number(r?.[0]?.rate);
    cache.set(k, Number.isFinite(rate) ? rate : NaN);
  } catch {
    cache.set(k, NaN);
  }
  return cache.get(k)!;
}

async function sync(admin: Any, userId: string, conn: Any, days: number) {
  const token = conn.api_token as string;
  const home = (conn.home_currency as string) || 'CAD';
  const rates = new Map<string, number>();
  const now = new Date();
  const profiles: Profile[] = Array.isArray(conn.profiles) && conn.profiles.length ? conn.profiles : await listProfiles(token);

  const since = conn.last_synced_at && days <= 0
    ? new Date(new Date(conn.last_synced_at).getTime() - 3 * 86_400_000)
    : new Date(now.getTime() - Math.min(Math.max(days, 1), 460) * 86_400_000);

  const balRows = [];
  let count = 0;
  for (const prof of profiles) {
    const balances: Any[] = await wise(token, `/v4/profiles/${prof.id}/balances?types=STANDARD,SAVINGS`);
    for (const b of balances ?? []) {
      const amt = Number(b.amount?.value ?? 0);
      const r = await rateTo(token, b.currency, home, rates);
      balRows.push({
        user_id: userId, balance_id: Number(b.id), profile_id: prof.id, balance_type: b.type ?? null,
        name: b.name ?? null, currency: b.currency, amount: amt,
        amount_home: Number.isFinite(r) ? amt * r : null, updated_at: now.toISOString(),
      });
    }

    for (const b of balances ?? []) {
      const q = new URLSearchParams({
        currency: b.currency, intervalStart: since.toISOString(), intervalEnd: now.toISOString(), type: 'COMPACT',
      });
      let st: Any;
      try {
        st = await wise(token, `/v1/profiles/${prof.id}/balance-statements/${b.id}/statement.json?${q}`);
      } catch (e) {
        if (String(b.type).toUpperCase() === 'SAVINGS') continue; // jar history isn't always available; keep going
        throw e;
      }
      const rows = [];
      const seen = new Map<string, number>();
      for (const t of st?.transactions ?? []) {
        const value = Number(t.amount?.value ?? 0);
        const currency = t.amount?.currency ?? b.currency;
        const out = String(t.type).toUpperCase() === 'DEBIT' || value < 0;
        const amount = Math.abs(value);
        const r = await rateTo(token, currency, home, rates);
        const d = t.details ?? {};
        // One Wise reference can cover several lines (e.g. a conversion and its fee): give each its own key.
        const base = `${String(t.referenceNumber ?? `${t.date}-${value}-${currency}`)}:${b.id}:${out ? 'o' : 'i'}`;
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        const ref = n === 1 ? base : `${base}#${n}`;
        rows.push({
          user_id: userId,
          profile_id: prof.id,
          reference: ref,
          occurred_at: t.date,
          direction: out ? 'out' : 'in',
          kind: d.type ?? null,
          amount,
          currency,
          amount_home: Number.isFinite(r) ? amount * r : null,
          fees: Math.abs(Number(t.totalFees?.value ?? 0)),
          description: (d.description ?? '').slice(0, 300) || null,
          merchant: (d.merchant?.name ?? d.recipient?.name ?? d.senderName ?? null)?.slice?.(0, 200) ?? null,
          category: d.merchant?.category ?? d.category ?? null,
        });
      }
      if (rows.length) {
        const { error } = await admin.from('wise_transactions').upsert(rows, { onConflict: 'user_id,reference' });
        if (error) throw new WiseError(`Saving transactions failed: ${error.message}`, 500);
        count += rows.length;
      }
    }
  }
  await admin.from('wise_balances').delete().eq('user_id', userId);
  if (balRows.length) await admin.from('wise_balances').insert(balRows);
  await admin.from('wise_connections').update({ last_synced_at: now.toISOString(), last_error: null, profiles }).eq('user_id', userId);
  return { profiles: profiles.length, balances: balRows.length, transactions: count };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const authHeader = req.headers.get('Authorization') ?? '';
  const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: 'Not signed in' }, 401);
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  let body: Any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const action = body.action;

  try {
    if (action === 'connect') {
      const token = String(body.token ?? '').trim();
      if (!/^[A-Za-z0-9-]{20,100}$/.test(token)) throw new WiseError('That doesn\'t look like a Wise API token.');
      const profiles = await listProfiles(token);
      const profile = profiles[0];
      const home = /^[A-Z]{3}$/.test(body.home_currency ?? '') ? body.home_currency : 'CAD';
      const conn = { user_id: user.id, api_token: token, profile_id: profile.id, profile_name: profile.name, home_currency: home, last_error: null, last_synced_at: null, profiles };
      const { error } = await admin.from('wise_connections').upsert(conn);
      if (error) throw new WiseError(`Saving the connection failed: ${error.message}`, 500);
      const result = await sync(admin, user.id, conn, 365);
      return json({ ok: true, profile: profile.name, ...result });
    }

    const { data: conn } = await admin.from('wise_connections').select('*').eq('user_id', user.id).maybeSingle();
    if (action === 'disconnect') {
      await admin.from('wise_connections').delete().eq('user_id', user.id);
      await admin.from('wise_balances').delete().eq('user_id', user.id);
      return json({ ok: true });
    }
    if (!conn) return json({ error: 'Wise is not connected' }, 404);

    if (action === 'set_currency') {
      const home = String(body.home_currency ?? '').toUpperCase();
      if (!/^[A-Z]{3}$/.test(home)) throw new WiseError('Use a 3-letter currency code, like CAD.');
      await admin.from('wise_connections').update({ home_currency: home }).eq('user_id', user.id);
      const result = await sync(admin, user.id, { ...conn, home_currency: home }, 180);
      return json({ ok: true, ...result });
    }

    if (action === 'sync') {
      // Upgrade from the personal-profile-only version, or an explicit re-pull: fetch profiles again and backfill.
      const needsBackfill = !Array.isArray(conn.profiles) || conn.profiles.length === 0;
      const backfillDays = Number(body.days) > 0 ? Number(body.days) : needsBackfill ? 365 : 0;
      if (backfillDays > 0) {
        await admin.from('wise_transactions').delete().eq('user_id', user.id);
        const result = await sync(admin, user.id, { ...conn, profiles: await listProfiles(conn.api_token) }, backfillDays);
        return json({ ok: true, backfilled: backfillDays, ...result });
      }
      const fresh = conn.last_synced_at && Date.now() - new Date(conn.last_synced_at).getTime() < 10 * 60_000;
      if (fresh && !body.force) return json({ ok: true, skipped: true });
      const result = await sync(admin, user.id, conn, 0);
      return json({ ok: true, ...result });
    }
    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (action !== 'connect') await admin.from('wise_connections').update({ last_error: msg }).eq('user_id', user.id);
    return json({ error: msg }, e instanceof WiseError ? e.status : 500);
  }
});
