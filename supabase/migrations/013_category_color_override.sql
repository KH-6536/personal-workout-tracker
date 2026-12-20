-- Let a color picked for an event name win over the calendar's color,
-- so recurring synced events ("Deep work", "Sales calls") can be color coded.
alter table public.block_categories
  add column if not exists override_calendar_color boolean not null default false;
