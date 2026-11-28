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
