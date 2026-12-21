-- Run this once in your Supabase project: SQL Editor → New Query → paste → Run
-- Run this AFTER the scans-table and scans-rls migrations.
--
-- Two independent, additive changes, both nullable so existing rows and
-- existing anonymous inserts are unaffected:
--
-- 1. scan_log.user_id — lets the free-scan quota follow a signed-in
--    user's ACCOUNT instead of their IP (see getModeCount/recordEvent in
--    api/_lib/ipLimit.js, and getScanStatus/recordScan in api/scan.js).
--    Without this, a signed-in user's quota would still silently reset
--    just by switching wifi/mobile data, and could be shared with
--    strangers on the same NAT'd IP — exactly the problem account-based
--    quota is supposed to fix.
--
-- 2. crowdsourced_prices.user_id — attributes a "what did you actually
--    pay" submission to an account, if the person was signed in when they
--    submitted it (see api/log-price.js). This does NOT change the
--    per-IP rate limit on that endpoint, which stays IP-only on purpose
--    (see log-price.js's own comment) — it only enables a future "your
--    submitted prices" view, which doesn't exist yet.

alter table scan_log
  add column if not exists user_id uuid references auth.users(id) on delete set null;

create index if not exists idx_scan_log_user_time on scan_log (user_id, created_at);

alter table crowdsourced_prices
  add column if not exists user_id uuid references auth.users(id) on delete set null;

create index if not exists idx_crowdsourced_prices_user on crowdsourced_prices (user_id);
