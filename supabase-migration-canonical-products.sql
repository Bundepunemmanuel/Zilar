-- Run this once in your Supabase project: SQL Editor → New Query → paste → Run
-- Run AFTER supabase-migration-scans-table.sql and
-- supabase-migration-crowdsourced-prices-rls.sql.
--
-- Adds cross-user canonical product deduplication:
-- - `products`: one canonical row per distinct real-world product
-- - `product_aliases`: maps normalized naming variants to one canonical `product_id`
-- - Links `scans.product_id` and `crowdsourced_prices.product_id` to `products(id)`

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  canonical_slug text unique not null,
  canonical_name text not null,
  brand text,
  scan_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_products_brand on products (brand);
create index if not exists idx_products_scan_count on products (scan_count desc);

create table if not exists product_aliases (
  id uuid primary key default gen_random_uuid(),
  normalized_key text unique not null,
  raw_name text not null,
  brand text,
  product_id uuid not null references products(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_product_aliases_product_id on product_aliases (product_id);

-- Link `scans.product_id` (column already exists from scans-table migration)
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fk_scans_product_id'
  ) then
    alter table scans
      add constraint fk_scans_product_id
      foreign key (product_id) references products(id) on delete set null;
  end if;
end $$;

create index if not exists idx_scans_product_id on scans (product_id);

-- Add nullable product_id FK to crowdsourced_prices as well
alter table crowdsourced_prices
  add column if not exists product_id uuid references products(id) on delete set null;

create index if not exists idx_crowdsourced_prices_product_id on crowdsourced_prices (product_id);

-- RLS: `products` contains only non-PII canonical product metadata so it is
-- safe to allow read-only public access (useful for future canonical pages).
-- `product_aliases` stays server-only. All writes use SUPABASE_SERVICE_KEY.
alter table products enable row level security;
alter table product_aliases enable row level security;

drop policy if exists "Public can read canonical products" on products;

create policy "Public can read canonical products"
  on products
  for select
  to anon, authenticated
  using (true);
