-- Run this once in your Supabase project: SQL Editor → New Query → paste → Run
-- Optional enhancement: Zilar automatically uses `referral_codes` and
-- `referral_events` once created, and falls back gracefully to `scan_log`
-- if this migration hasn't been applied yet.

create table if not exists referral_codes (
  code text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  ip_hash text not null,
  created_at timestamptz default now()
);

create index if not exists idx_referral_codes_user on referral_codes (user_id);
create index if not exists idx_referral_codes_ip on referral_codes (ip_hash);

create table if not exists referral_events (
  id uuid primary key default gen_random_uuid(),
  referral_code text not null references referral_codes(code) on delete cascade,
  event_type text not null check (event_type in ('claimed', 'rewarded')),
  referrer_user_id uuid references auth.users(id) on delete set null,
  referrer_ip_hash text not null,
  referee_user_id uuid references auth.users(id) on delete set null,
  referee_ip_hash text not null,
  bonus_scans integer not null default 0,
  created_at timestamptz default now()
);

create index if not exists idx_referral_events_referee_ip on referral_events (event_type, referee_ip_hash);
create index if not exists idx_referral_events_referee_user on referral_events (event_type, referee_user_id);
create index if not exists idx_referral_events_referrer_time on referral_events (event_type, referrer_ip_hash, created_at);
create index if not exists idx_referral_events_referrer_user_time on referral_events (event_type, referrer_user_id, created_at);

-- Server-only access via SUPABASE_SERVICE_KEY (service_role bypasses RLS;
-- anon/authenticated clients have no direct access).
alter table referral_codes enable row level security;
alter table referral_events enable row level security;
