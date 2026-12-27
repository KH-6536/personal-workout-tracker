-- Sync every Wise profile (personal + business) and savings jars, not just the personal one.
alter table public.wise_connections add column if not exists profiles jsonb not null default '[]'::jsonb;
alter table public.wise_balances add column if not exists profile_id bigint;
alter table public.wise_balances add column if not exists balance_type text;
alter table public.wise_balances add column if not exists name text;
alter table public.wise_transactions add column if not exists profile_id bigint;

drop function if exists public.wise_status();
create function public.wise_status()
returns table (profile_name text, home_currency text, last_synced_at timestamptz, last_error text, connected_at timestamptz, profiles jsonb)
language sql stable security definer set search_path = public as $$
  select profile_name, home_currency, last_synced_at, last_error, created_at, profiles
  from wise_connections where user_id = auth.uid();
$$;
revoke all on function public.wise_status() from public;
grant execute on function public.wise_status() to authenticated;
