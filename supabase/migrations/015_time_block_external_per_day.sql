-- An event that crosses midnight (or spans days) is stored once per day it covers,
-- with the same external_id. Uniqueness has to be per day, not per event.
drop index if exists public.time_blocks_external_unique;
create unique index time_blocks_external_unique
  on public.time_blocks (user_id, source, external_id, block_date)
  where external_id is not null;
