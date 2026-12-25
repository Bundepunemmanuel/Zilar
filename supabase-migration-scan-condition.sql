-- Optional migration: persist item condition ('new' | 'used' | 'refurbished') on scans.
-- Zilar retries without this column automatically if you haven't run this yet.
alter table public.scans
  add column if not exists condition text default 'new';
