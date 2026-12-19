-- ============================================
-- Multiple calendar feeds (e.g. Work + Personal Google Calendars)
-- ============================================
-- Replaces the one-per-user gcal_connections row with any number of named,
-- colored iCal feeds. Synced time blocks point at the feed they came from, so
-- they can be colored/filtered per calendar and are removed with the feed.

create table public.calendar_feeds (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users on delete cascade not null,
  name text not null,
  color text not null default '#3b82f6',
  ical_url text not null,             -- secret iCal address: treat like a password
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null
);

alter table public.calendar_feeds enable row level security;

create policy "Users can view own calendar feeds"
  on public.calendar_feeds for select using (auth.uid() = user_id);
create policy "Users can insert own calendar feeds"
  on public.calendar_feeds for insert with check (auth.uid() = user_id);
create policy "Users can update own calendar feeds"
  on public.calendar_feeds for update using (auth.uid() = user_id);
create policy "Users can delete own calendar feeds"
  on public.calendar_feeds for delete using (auth.uid() = user_id);

create index calendar_feeds_user_idx on public.calendar_feeds (user_id);

create trigger calendar_feeds_touch
  before update on public.calendar_feeds
  for each row execute function public.touch_updated_at();

-- Synced blocks remember their calendar; removing a calendar removes its events.
alter table public.time_blocks
  add column calendar_id uuid references public.calendar_feeds (id) on delete cascade;

create index time_blocks_calendar_idx on public.time_blocks (calendar_id, block_date);

-- Carry over an existing single-calendar connection as "Google Calendar",
-- and re-key its already-synced blocks so the next sync updates them in place
-- (external ids are now prefixed with the feed id, so the same meeting on two
-- calendars can't collide). Skipped when migration 007 was never applied.
do $$
begin
  if to_regclass('public.gcal_connections') is not null then
    with moved as (
      insert into public.calendar_feeds (user_id, name, color, ical_url, last_synced_at, last_error)
      select user_id, 'Google Calendar', '#3b82f6', ical_url, last_synced_at, last_error
      from public.gcal_connections
      returning id, user_id
    )
    update public.time_blocks tb
    set calendar_id = moved.id,
        external_id = moved.id::text || '::' || tb.external_id
    from moved
    where tb.user_id = moved.user_id
      and tb.source = 'gcal'
      and tb.external_id is not null;
  end if;
end $$;
