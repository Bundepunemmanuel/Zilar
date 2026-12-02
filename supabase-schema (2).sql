-- Run this once in your Supabase project: SQL Editor → New Query → paste → Run

create table if not exists crowdsourced_prices (
  id uuid primary key default gen_random_uuid(),
  product_name text not null,
  brand text,
  price_paid numeric not null,
  currency text not null,
  city text,
  country text,
  lat double precision,
  lng double precision,
  created_at timestamptz default now()
);

create index if not exists idx_crowdsourced_prices_product on crowdsourced_prices (product_name);
create index if not exists idx_crowdsourced_prices_location on crowdsourced_prices (country, city);

-- One row per SUCCESSFUL scan (never written if a scan fails — that's what
-- makes "failed scans don't consume a free check" true rather than just
-- claimed). ip_hash is a SHA-256 hash, never the raw IP, so this table
-- itself never stores anything personally identifying in plain form.
-- Used for both the real free-scan-limit count and basic abuse protection —
-- the same per-IP, per-day count legitimately serves both purposes.
create table if not exists scan_log (
  id uuid primary key default gen_random_uuid(),
  ip_hash text not null,
  mode text,
  created_at timestamptz default now()
);

create index if not exists idx_scan_log_ip_time on scan_log (ip_hash, created_at);
