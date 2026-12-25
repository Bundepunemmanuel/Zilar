-- Run this once in your Supabase project: SQL Editor → New Query → paste → Run
-- Additive migration: adds `identification_cache` for shared, anonymous,
-- cross-user caching of visual product identifications ONLY.
--
-- Scope & privacy guarantees:
-- 1. Stores ONLY the 64-bit dHash (16-char hex), prompt_version, and the
--    resulting identification JSON (product_name, brand, confidence fields,
--    version_candidates/specifications). NEVER stores prices, listings, or
--    verdicts — every /api/scan call still runs a fresh live price search.
-- 2. Stores NO user_id, NO ip_hash/IP address, and NO photo/image bytes.
-- 3. prompt_version ensures old cached identifications never collide with
--    updated prompts in api/identify.js.
-- 4. Note: Hamming-distance matching is performed in application code across
--    rows for the active prompt_version (Postgres/Supabase has no native index
--    for arbitrary bit-difference search).

create table if not exists identification_cache (
  id uuid primary key default gen_random_uuid(),
  dhash text not null check (dhash ~ '^[0-9a-f]{16}$'),
  prompt_version text not null,
  identification_json jsonb not null,
  hit_count integer not null default 0,
  created_at timestamptz not null default now(),
  last_hit_at timestamptz,
  constraint identification_cache_dhash_version_unique unique (dhash, prompt_version)
);

-- Supports fetching recent cached entries for the active prompt_version cleanly.
create index if not exists idx_identification_cache_prompt_created
  on identification_cache (prompt_version, created_at desc);

-- Server-only access via SUPABASE_SERVICE_KEY (service_role bypasses RLS;
-- anon/authenticated clients have no direct access).
alter table identification_cache enable row level security;
