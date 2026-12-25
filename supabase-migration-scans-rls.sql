-- Run this once in your Supabase project: SQL Editor → New Query → paste → Run
-- Run AFTER supabase-migration-scans-table.sql.
--
-- Secures `scans` with Row Level Security (RLS) so signed-in users can read
-- ONLY their own scan history in the dashboard.
--
-- Writes stay server-side through api/scan.js using SUPABASE_SERVICE_KEY
-- (service_role bypasses RLS). No anon/authenticated INSERT, UPDATE, or
-- DELETE policy is granted.

alter table scans enable row level security;

drop policy if exists "Users can read own scans" on scans;

create policy "Users can read own scans"
  on scans
  for select
  to authenticated
  using (auth.uid() = user_id);
