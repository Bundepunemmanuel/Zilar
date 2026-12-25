-- Run this once in your Supabase project: SQL Editor → New Query → paste → Run
-- Additive migration: adds `market_price_cache` for configurable cross-user
-- caching of raw market listings and fair-price ranges per (mode, condition,
-- currency, normalized search query).
--
-- Scope & accuracy guarantees:
-- 1. Stores ONLY raw market listings (pre-FX conversion) and fair-price ranges.
--    Live currency conversion (frankfurter.dev) and asking-price verdict math
--    always run fresh per request at $0 AI/search cost.
-- 2. Stores NO user_id, NO ip_hash/IP address, and NO user asking prices.
-- 3. Cache expiration is controlled dynamically via `SCAN_CACHE_TTL_HOURS`
--    (default 168h / 7 days; set 0 to disable).

create table if not exists market_price_cache (
  id uuid primary key default gen_random_uuid(),
  cache_key text not null,
  cache_version text not null,
  mode text not null check (mode in ('check', 'best')),
  condition text not null check (condition in ('new', 'used', 'refurbished')),
  currency text not null,
  search_query text not null,
  product_id uuid references products(id) on delete set null,
  payload_json jsonb not null,
  hit_count integer not null default 0,
  fetched_at timestamptz not null default now(),
  last_hit_at timestamptz,
  constraint market_price_cache_key_version_unique unique (cache_key, cache_version)
);

alter table market_price_cache
  add column if not exists product_id uuid references products(id) on delete set null;

create index if not exists idx_market_price_cache_lookup
  on market_price_cache (cache_key, cache_version, fetched_at desc);

create index if not exists idx_market_price_cache_product_id
  on market_price_cache (product_id, fetched_at desc);

-- Server-only access via SUPABASE_SERVICE_KEY (service_role bypasses RLS;
-- anon/authenticated clients have no direct access).
alter table market_price_cache enable row level security;
