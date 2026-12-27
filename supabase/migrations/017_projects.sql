-- ============================================
-- Projects: a goal with a concrete objective and a deadline. Tasks link to one.
-- One project can be pinned: it shows first on the dashboard and the schedule.
-- ============================================

create table if not exists public.projects (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users on delete cascade not null,
  name text not null,
  objective text,                 -- what "done" looks like
  color text not null default '#3b82f6',
  deadline date,
  pinned boolean not null default false,
  status text not null default 'active' check (status in ('active', 'done', 'archived')),
  sort_order double precision not null default 0,
  completed_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null
);

alter table public.projects enable row level security;
create policy "Users can view own projects"   on public.projects for select using (auth.uid() = user_id);
create policy "Users can insert own projects" on public.projects for insert with check (auth.uid() = user_id);
create policy "Users can update own projects" on public.projects for update using (auth.uid() = user_id);
create policy "Users can delete own projects" on public.projects for delete using (auth.uid() = user_id);
create index if not exists projects_user_idx on public.projects (user_id, status);
-- At most one pinned project per user.
create unique index if not exists projects_one_pinned on public.projects (user_id) where pinned;

create trigger projects_touch before update on public.projects
  for each row execute function public.touch_updated_at();

alter table public.tasks add column if not exists project_id uuid references public.projects on delete set null;
create index if not exists tasks_user_project_idx on public.tasks (user_id, project_id);
