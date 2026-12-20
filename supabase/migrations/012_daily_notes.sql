-- ============================================
-- Daily notes: a short diary entry per day, shown with the weigh-in and progress photos.
-- ============================================

create table if not exists public.daily_notes (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users on delete cascade not null,
  note_date date not null,               -- user's local date
  body text not null default '',
  tags text[] not null default '{}',     -- quick flags like "Creatine", "Bloated"
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  unique (user_id, note_date)
);

alter table public.daily_notes enable row level security;

create policy "Users can view own daily notes"
  on public.daily_notes for select using (auth.uid() = user_id);
create policy "Users can insert own daily notes"
  on public.daily_notes for insert with check (auth.uid() = user_id);
create policy "Users can update own daily notes"
  on public.daily_notes for update using (auth.uid() = user_id);
create policy "Users can delete own daily notes"
  on public.daily_notes for delete using (auth.uid() = user_id);

create index if not exists daily_notes_user_date_idx on public.daily_notes (user_id, note_date desc);

create trigger daily_notes_touch before update on public.daily_notes
  for each row execute function public.touch_updated_at();
