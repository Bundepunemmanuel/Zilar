-- Run this once in your Supabase project: SQL Editor → New Query → paste → Run
-- Additive migration: adds the `scans` table, which stores the FULL result
-- of a successful scan (product, specs, prices found) — not just a count.
--
-- scan_log (see supabase-schema (2).sql) only ever recorded ip_hash/mode/
-- created_at for the free-scan quota. Nothing about WHAT was scanned has
-- ever been persisted anywhere — the product name, specs, and prices found
-- are computed in scan.js and sent straight to the client, then gone. This
-- table is the raw material both the dashboard's scan history and any
-- future canonical-product/SEO pages depend on; neither is buildable
-- without it.

create table if not exists scans (
  id uuid primary key default gen_random_uuid(),

  -- Nullable: anonymous scans are still allowed, no login required to use
  -- the app. auth.users exists in every Supabase project by default, so
  -- this reference is valid even before any login UI is built.
  user_id uuid references auth.users(id) on delete set null,

  ip_hash text not null,
  mode text not null, -- 'check' | 'best' — same two values scan_log.mode already uses

  product_name text not null,
  brand text,

  -- Carried over from identify.js's response, IF the client forwards it —
  -- it does not yet. scan.js's request body today has no
  -- identification_confidence/uncertainty_reason fields at all (checked:
  -- productName, brand, specifications, searchQuery, askingPrice, currency,
  -- city, country, mode is the full current list). Left nullable rather
  -- than defaulted to 'uncertain' so an absent value reads honestly as
  -- "not recorded" rather than being confused with a genuinely uncertain
  -- identification. Every row will have null here until the client is
  -- updated to send these two fields through from its earlier call to
  -- /api/identify.
  identification_confidence text,
  uncertainty_reason text,

  specifications jsonb not null default '[]'::jsonb,

  -- Only meaningful in 'check' mode (a user-entered asking price being
  -- judged fair/overpriced). Null in 'best' mode, which has no asking price.
  asking_price numeric,
  currency text not null,
  fair_price_low numeric,  -- 'check' mode only
  fair_price_high numeric, -- 'check' mode only
  verdict text,            -- 'check' mode only: good_deal | fair_price | slightly_high | likely_overpriced | insufficient_data

  -- 'high' | 'medium' | 'insufficient_data' — set in both modes (this is
  -- parsed.confidence either way, not the fair-price-range confidence).
  price_confidence text not null,

  -- The cheapest listing's price, computed the same way regardless of
  -- mode (min of whichever listing array applies: parsed.sources in 'best'
  -- mode, parsed.cheaper_sources in 'check' mode) — one comparable column
  -- to sort/filter scan history by, instead of two differently-shaped ones.
  best_price numeric,

  -- The listing array itself (whichever of sources/cheaper_sources applied),
  -- same per-item shape either way: name, price, source_currency/
  -- display_currency, url, image, shipping_scope, is_category_page, price_outlier.
  listings jsonb not null default '[]'::jsonb,

  city text,
  country text,

  -- Filled in later by a product-dedup step that doesn't exist yet (see the
  -- product_aliases/products design discussed separately) — left null
  -- until that's built. Not having it populated yet doesn't block this
  -- table from being useful today: scan history works off these raw rows
  -- directly.
  product_id uuid,

  created_at timestamptz default now()
);

create index if not exists idx_scans_user_time on scans (user_id, created_at);
create index if not exists idx_scans_ip_time on scans (ip_hash, created_at);
create index if not exists idx_scans_product_name on scans (product_name);
create index if not exists idx_scans_location on scans (country, city);
create index if not exists idx_scans_confidence on scans (identification_confidence);
