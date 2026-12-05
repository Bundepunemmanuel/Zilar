-- Run this once in your Supabase project: SQL Editor → New Query → paste → Run
-- Additive migration for outlier-flagging on submitted "what I paid" prices.
-- Safe to run on an existing crowdsourced_prices table: both new columns are
-- nullable/defaulted, so existing rows and existing inserts are unaffected.

alter table crowdsourced_prices
  add column if not exists flagged boolean not null default false,
  add column if not exists flag_reason text;

create index if not exists idx_crowdsourced_prices_flagged on crowdsourced_prices (flagged);
