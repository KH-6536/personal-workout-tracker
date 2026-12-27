-- ============================================
-- Screen time from ActivityWatch on the user's computer.
-- A small script on the Mac reads ActivityWatch's local API every few minutes
-- and sends hourly summaries here through ingest_screen_time(), authenticated
-- by a per-user sync key (only its sha256 hash is stored).
-- ============================================

create table if not exists public.screen_time_keys (
  user_id uuid primary key references auth.users on delete cascade,
  key_hash text not null unique,
  created_at timestamptz default now() not null,
  last_seen_at timestamptz
);

alter table public.screen_time_keys enable row level security;
create policy "Users can view own screen time key"
  on public.screen_time_keys for select using (auth.uid() = user_id);
create policy "Users can create own screen time key"
  on public.screen_time_keys for insert with check (auth.uid() = user_id);
create policy "Users can replace own screen time key"
  on public.screen_time_keys for update using (auth.uid() = user_id);
create policy "Users can delete own screen time key"
  on public.screen_time_keys for delete using (auth.uid() = user_id);

-- One row per user per clock hour (UTC). Lists are [name, seconds] pairs, longest first.
create table if not exists public.screen_time_hours (
  user_id uuid references auth.users on delete cascade not null,
  hour_start timestamptz not null,
  active_seconds integer not null default 0,
  apps jsonb not null default '[]',      -- [["Safari", 1800], ...]
  domains jsonb not null default '[]',   -- [["youtube.com", 900], ...]
  titles jsonb not null default '[]',    -- [["Safari", "Some page", 600], ...]
  updated_at timestamptz default now() not null,
  primary key (user_id, hour_start)
);

alter table public.screen_time_hours enable row level security;
create policy "Users can view own screen time"
  on public.screen_time_hours for select using (auth.uid() = user_id);
create policy "Users can delete own screen time"
  on public.screen_time_hours for delete using (auth.uid() = user_id);

-- Called by the Mac script with the raw ActivityWatch query results, one entry per hour.
create or replace function public.ingest_screen_time(
  p_key text,
  p_periods jsonb,  -- ["2026-12-27T15:00:00Z/2026-12-27T16:00:00Z", ...]
  p_active jsonb,   -- per period: events of the not-afk merge
  p_apps jsonb,     -- per period: events merged by app
  p_domains jsonb,  -- per period: events merged by $domain
  p_titles jsonb    -- per period: events merged by app + title
) returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user uuid;
  i integer;
  n integer := 0;
  v_start timestamptz;
  v_active integer;
begin
  select user_id into v_user from screen_time_keys
   where key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
  if v_user is null then
    raise exception 'invalid screen time key' using errcode = '28000';
  end if;
  if jsonb_typeof(p_periods) <> 'array' or jsonb_array_length(p_periods) > 200 then
    raise exception 'bad periods';
  end if;

  for i in 0 .. jsonb_array_length(p_periods) - 1 loop
    v_start := split_part(p_periods ->> i, '/', 1)::timestamptz;
    select coalesce(round(sum((e ->> 'duration')::numeric)), 0)::int into v_active
      from jsonb_array_elements(coalesce(p_active -> i, '[]')) e;

    if v_active = 0 then
      -- No activity that hour: drop anything stale rather than store empty rows.
      delete from screen_time_hours where user_id = v_user and hour_start = v_start;
      continue;
    end if;

    insert into screen_time_hours (user_id, hour_start, active_seconds, apps, domains, titles, updated_at)
    values (
      v_user, v_start, least(v_active, 3600),
      coalesce((select jsonb_agg(jsonb_build_array(left(e -> 'data' ->> 'app', 120), round((e ->> 'duration')::numeric)) order by (e ->> 'duration')::numeric desc)
                  from (select e from jsonb_array_elements(coalesce(p_apps -> i, '[]')) e
                        where (e ->> 'duration')::numeric >= 1
                        order by (e ->> 'duration')::numeric desc limit 40) s), '[]'),
      coalesce((select jsonb_agg(jsonb_build_array(left(e -> 'data' ->> '$domain', 200), round((e ->> 'duration')::numeric)) order by (e ->> 'duration')::numeric desc)
                  from (select e from jsonb_array_elements(coalesce(p_domains -> i, '[]')) e
                        where (e ->> 'duration')::numeric >= 1 and coalesce(e -> 'data' ->> '$domain', '') <> ''
                        order by (e ->> 'duration')::numeric desc limit 40) s), '[]'),
      coalesce((select jsonb_agg(jsonb_build_array(left(e -> 'data' ->> 'app', 120), left(e -> 'data' ->> 'title', 300), round((e ->> 'duration')::numeric)) order by (e ->> 'duration')::numeric desc)
                  from (select e from jsonb_array_elements(coalesce(p_titles -> i, '[]')) e
                        where (e ->> 'duration')::numeric >= 1
                        order by (e ->> 'duration')::numeric desc limit 25) s), '[]'),
      now()
    )
    on conflict (user_id, hour_start) do update
      set active_seconds = excluded.active_seconds,
          apps = excluded.apps,
          domains = excluded.domains,
          titles = excluded.titles,
          updated_at = now();
    n := n + 1;
  end loop;

  update screen_time_keys set last_seen_at = now() where user_id = v_user;
  return n;
end;
$$;

revoke all on function public.ingest_screen_time(text, jsonb, jsonb, jsonb, jsonb, jsonb) from public;
grant execute on function public.ingest_screen_time(text, jsonb, jsonb, jsonb, jsonb, jsonb) to anon, authenticated;
