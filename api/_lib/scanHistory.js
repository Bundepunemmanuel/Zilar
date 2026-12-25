import { getSupabaseClient } from './supabase.js';

const memoryScanHistory = [];

// Persists the full result of a successful scan (product, specs, prices
// found) to the `scans` table — see supabase-migration-scans-table.sql.
// This is the thing scan_log never did: scan_log only ever counted events
// for the free-scan quota (see api/_lib/ipLimit.js), so until this table
// and this function existed, nothing a user scanned survived past the
// response being sent. This is the raw material the dashboard's scan
// history, and any future canonical-product/SEO pages, depend on.
//
// Failure here must NEVER break the actual scan response the user is
// waiting on — same "fail open" philosophy as getScanStatus() in
// ipLimit.js. A lost history row is recoverable in spirit (the user still
// gets their real answer); a broken scan response because history-logging
// failed would not be.
export async function recordScanResult({
  ipHash,
  userId = null,
  mode,
  productName,
  brand = null,
  identificationConfidence = null,
  uncertaintyReason = null,
  specifications = [],
  askingPrice = null,
  currency,
  fairPriceLow = null,
  fairPriceHigh = null,
  verdict = null,
  priceConfidence,
  bestPrice = null,
  listings = [],
  city = null,
  country = null,
}) {
  try {
    const record = {
      user_id: userId,
      ip_hash: ipHash,
      mode,
      product_name: productName,
      brand,
      identification_confidence: identificationConfidence,
      uncertainty_reason: uncertaintyReason,
      specifications,
      asking_price: askingPrice,
      currency,
      fair_price_low: fairPriceLow,
      fair_price_high: fairPriceHigh,
      verdict,
      price_confidence: priceConfidence,
      best_price: bestPrice,
      listings,
      city,
      country,
    };

    const supabase = getSupabaseClient();
    if (!supabase) {
      memoryScanHistory.push({ ...record, created_at: new Date().toISOString() });
      if (memoryScanHistory.length > 100) memoryScanHistory.shift();
      return;
    }

    const { error } = await supabase.from('scans').insert(record);
    if (error) console.error('scans insert error:', error);
  } catch (e) {
    console.error('recordScanResult failed:', e);
  }
}
