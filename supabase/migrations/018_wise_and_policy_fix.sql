-- ============================================
-- 1) Security fix: these "service role" policies had no role restriction, so
--    they applied to everyone, including the public anon key. The service role
--    bypasses RLS anyway, so they only opened the tables up. Drop them.
-- ============================================
drop policy if exists "Service role manages health metrics" on public.health_metrics;
drop policy if exists "Service role manages rize connections" on public.rize_connections;
drop policy if exists "Service role manages rize data" on public.rize_daily;
drop policy if exists "Service role manages whoop tokens" on public.whoop_tokens;

-- ============================================
-- 2) Wise (bank) connection. The API token is written and read only by the
--    `wise` edge function (service role). No client policy can read it.
-- ============================================
create table if not exists public.wise_connections (
  user_id uuid primary key references auth.users on delete cascade,
  api_token text not null,
  profile_id bigint not null,
  profile_name text,
  home_currency text not null default 'CAD',
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz default now() not null
);
alter table public.wise_connections enable row level security;
-- (no policies: invisible to the app; status comes from wise_status())

create or replace function public.wise_status()
returns table (profile_name text, home_currency text, last_synced_at timestamptz, last_error text, connected_at timestamptz)
language sql stable security definer set search_path = public as $$
  select profile_name, home_currency, last_synced_at, last_error, created_at
  from wise_connections where user_id = auth.uid();
$$;
revoke all on function public.wise_status() from public;
grant execute on function public.wise_status() to authenticated;

create table if not exists public.wise_balances (
  user_id uuid references auth.users on delete cascade not null,
  balance_id bigint not null,
  currency text not null,
  amount numeric not null,
  amount_home numeric,
  updated_at timestamptz default now() not null,
  primary key (user_id, balance_id)
);
alter table public.wise_balances enable row level security;
create policy "Users can view own wise balances" on public.wise_balances for select using (auth.uid() = user_id);

create table if not exists public.wise_transactions (
  user_id uuid references auth.users on delete cascade not null,
  reference text not null,          -- Wise referenceNumber
  occurred_at timestamptz not null,
  direction text not null check (direction in ('in', 'out')),
  kind text,                        -- CARD, TRANSFER, CONVERSION, DEPOSIT, ...
  amount numeric not null,          -- positive, in `currency`
  currency text not null,
  amount_home numeric,              -- positive, in the connection's home currency
  fees numeric not null default 0,
  description text,
  merchant text,
  category text,
  primary key (user_id, reference)
);
alter table public.wise_transactions enable row level security;
create policy "Users can view own wise transactions" on public.wise_transactions for select using (auth.uid() = user_id);
create index if not exists wise_tx_user_time on public.wise_transactions (user_id, occurred_at desc);
