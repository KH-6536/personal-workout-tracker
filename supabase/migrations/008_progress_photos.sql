-- ============================================
-- Progress photos: front / side / back, one of each per day.
-- Image files live in a PRIVATE storage bucket; this table indexes them.
-- ============================================

create table public.progress_photos (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users on delete cascade not null,
  photo_date date not null,          -- user's local date
  pose text not null check (pose in ('front', 'side', 'back')),
  storage_path text not null,        -- object path inside the progress-photos bucket
  thumb_path text,                   -- small preview for grids (full-res stays in storage_path)
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null,
  unique (user_id, photo_date, pose)
);

alter table public.progress_photos enable row level security;

create policy "Users can view own progress photos"
  on public.progress_photos for select using (auth.uid() = user_id);
create policy "Users can insert own progress photos"
  on public.progress_photos for insert with check (auth.uid() = user_id);
create policy "Users can update own progress photos"
  on public.progress_photos for update using (auth.uid() = user_id);
create policy "Users can delete own progress photos"
  on public.progress_photos for delete using (auth.uid() = user_id);

create index progress_photos_user_date_idx on public.progress_photos (user_id, photo_date desc);

-- Private bucket: files are only reachable through short-lived signed URLs.
insert into storage.buckets (id, name, public)
values ('progress-photos', 'progress-photos', false)
on conflict (id) do nothing;

-- Each user can only touch objects under their own "<user_id>/..." folder.
create policy "Users can view own progress photo files"
  on storage.objects for select to authenticated
  using (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Users can upload own progress photo files"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Users can update own progress photo files"
  on storage.objects for update to authenticated
  using (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Users can delete own progress photo files"
  on storage.objects for delete to authenticated
  using (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = auth.uid()::text);
