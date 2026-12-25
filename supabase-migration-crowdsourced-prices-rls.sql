-- Run this once in your Supabase project: SQL Editor → New Query → paste → Run
-- Run AFTER supabase-schema (2).sql, supabase-migration-flagged-prices.sql,
-- and supabase-migration-account-linking.sql.
--
-- Secures `crowdsourced_prices` with Row Level Security (RLS) so signed-in
-- users can read ONLY their own submitted price rows in the dashboard's
-- "Your submitted prices" section.
--
-- Writes stay server-side through api/log-price.js using SUPABASE_SERVICE_KEY
-- (service_role bypasses RLS), preserving the per-IP anti-abuse rate limit
-- and outlier flagging. No anon/authenticated INSERT, UPDATE, or DELETE
-- policy is granted.

-- Ensure the user_id column exists (no-op if account-linking migration already ran)
alter table crowdsourced_prices
  add column if not exists user_id uuid references auth.users(id) on delete set null;

create index if not exists idx_crowdsourced_prices_user_time
  on crowdsourced_prices (user_id, created_at desc);

alter table crowdsourced_prices enable row level security;

drop policy if exists "Users can read own submitted prices" on crowdsourced_prices;

create policy "Users can read own submitted prices"
  on crowdsourced_prices
  for select
  to authenticated
  using (auth.uid() = user_id);
