-- Synced calendar blocks store wall-clock times; remember which time zone
-- they were written in so any device can convert them to the zone it shows.
alter table public.time_blocks add column if not exists tz text;
