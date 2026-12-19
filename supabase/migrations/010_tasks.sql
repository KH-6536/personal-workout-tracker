-- ============================================
-- Tasks (inbox) + color-coded labels, schedulable onto the day planner
-- ============================================

create table if not exists public.task_labels (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users on delete cascade not null,
  name text not null,
  color text not null default '#3b82f6',
  sort_order int not null default 0,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null
);

alter table public.task_labels enable row level security;
create policy "Users can view own task labels"   on public.task_labels for select using (auth.uid() = user_id);
create policy "Users can insert own task labels" on public.task_labels for insert with check (auth.uid() = user_id);
create policy "Users can update own task labels" on public.task_labels for update using (auth.uid() = user_id);
create policy "Users can delete own task labels" on public.task_labels for delete using (auth.uid() = user_id);
create index if not exists task_labels_user_idx on public.task_labels (user_id);

create table if not exists public.tasks (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users on delete cascade not null,
  title text not null,
  notes text,
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  label_id uuid references public.task_labels on delete set null,
  -- When planned onto the day planner (all three set together, or all null)
  scheduled_date date,
  start_time time,
  duration_min int not null default 30 check (duration_min between 5 and 1440),
  sort_order double precision not null default 0,
  completed_at timestamptz,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null
);

alter table public.tasks enable row level security;
create policy "Users can view own tasks"   on public.tasks for select using (auth.uid() = user_id);
create policy "Users can insert own tasks" on public.tasks for insert with check (auth.uid() = user_id);
create policy "Users can update own tasks" on public.tasks for update using (auth.uid() = user_id);
create policy "Users can delete own tasks" on public.tasks for delete using (auth.uid() = user_id);
create index if not exists tasks_user_status_idx on public.tasks (user_id, status);
create index if not exists tasks_user_sched_idx on public.tasks (user_id, scheduled_date);

create trigger task_labels_touch before update on public.task_labels
  for each row execute function public.touch_updated_at();
create trigger tasks_touch before update on public.tasks
  for each row execute function public.touch_updated_at();
