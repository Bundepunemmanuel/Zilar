import { getSupabaseClient } from './supabase.js';

// Bump whenever cached snapshot schema or prompt expectations change cleanly.
export const MARKET_CACHE_VERSION = 'v1-market-2026-12-25';

// Default 168 hours (7 days). Override via SCAN_CACHE_TTL_HOURS env var:
// 0 disables the cache, 24 = 1 day, 72 = 3 days, 168 = 7 days (clamped to max 720h / 30d).
const DEFAULT_TTL_HOURS = 168;
const MAX_TTL_HOURS = 720;
const MEMORY_CACHE_LIMIT = 500;

// In-memory fallback used when Supabase isn't configured or the migration hasn't run yet.
const memoryMarketCache = new Map();

export function getMarketCacheTtlHours() {
  const raw = process.env.SCAN_CACHE_TTL_HOURS;
  if (raw == null || String(raw).trim() === '') return DEFAULT_TTL_HOURS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_TTL_HOURS;
  return Math.min(MAX_TTL_HOURS, Math.floor(parsed));
}

export function buildMarketCacheKey({ searchQuery, condition, currency, mode }) {
  const cleanQuery = String(searchQuery || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanCondition = String(condition || 'new').toLowerCase().trim() || 'new';
  const cleanCurrency = String(currency || 'USD').toUpperCase().trim() || 'USD';
  const cleanMode = mode === 'best' ? 'best' : 'check';
  if (!cleanQuery) return null;
  return `${cleanMode}::${cleanCondition}::${cleanCurrency}::${cleanQuery}`;
}

function isFreshTimestamp(isoTimestamp, ttlHours) {
  if (ttlHours <= 0 || !isoTimestamp) return false;
  const fetchedMs = Date.parse(isoTimestamp);
  if (!Number.isFinite(fetchedMs)) return false;
  return Date.now() - fetchedMs <= ttlHours * 3600 * 1000;
}

function pickMarketSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  return {
    confidence: snapshot.confidence || 'insufficient_data',
    confidence_basis: snapshot.confidence_basis || '',
    explanation: snapshot.explanation || '',
    notes: snapshot.notes || '',
    source_count: Number(snapshot.source_count) || 0,
    raw_sources: Array.isArray(snapshot.raw_sources) ? snapshot.raw_sources : [],
    raw_fair_low: snapshot.raw_fair_low ?? null,
    raw_fair_high: snapshot.raw_fair_high ?? null,
    raw_fair_currency: snapshot.raw_fair_currency || null,
    product_image: typeof snapshot.product_image === 'string' && snapshot.product_image ? snapshot.product_image : null,
    verified_specifications: Array.isArray(snapshot.verified_specifications) ? snapshot.verified_specifications : [],
  };
}

export async function findCachedMarketScan(cacheKey, cacheVersion = MARKET_CACHE_VERSION) {
  if (!cacheKey) return null;
  const ttlHours = getMarketCacheTtlHours();
  if (ttlHours <= 0) return null;

  const memKey = `${cacheVersion}::${cacheKey}`;
  const memHit = memoryMarketCache.get(memKey);
  if (memHit && isFreshTimestamp(memHit.fetched_at, ttlHours)) {
    memHit.hit_count = (memHit.hit_count || 0) + 1;
    memHit.last_hit_at = new Date().toISOString();
    return {
      snapshot: pickMarketSnapshot(memHit.payload_json),
      fetchedAt: memHit.fetched_at,
    };
  }
  if (memHit && !isFreshTimestamp(memHit.fetched_at, ttlHours)) {
    memoryMarketCache.delete(memKey);
  }

  try {
    const supabase = getSupabaseClient();
    if (!supabase) return null;

    const { data, error } = await supabase
      .from('market_price_cache')
      .select('id, payload_json, fetched_at, hit_count')
      .eq('cache_key', cacheKey)
      .eq('cache_version', cacheVersion)
      .maybeSingle();

    if (error) {
      // Fail open if migration hasn't been applied yet or Supabase is busy
      console.warn('market_price_cache lookup error (failing open):', error.message);
      return null;
    }

    if (!data || !isFreshTimestamp(data.fetched_at, ttlHours)) {
      return null;
    }

    // Best-effort hit counter update
    supabase
      .from('market_price_cache')
      .update({
        hit_count: (data.hit_count || 0) + 1,
        last_hit_at: new Date().toISOString(),
      })
      .eq('id', data.id)
      .then(({ error: updateErr }) => {
        if (updateErr) console.warn('market_price_cache hit update error:', updateErr.message);
      });

    return {
      snapshot: pickMarketSnapshot(data.payload_json),
      fetchedAt: data.fetched_at,
    };
  } catch (err) {
    console.warn('findCachedMarketScan failed (failing open):', err?.message || err);
    return null;
  }
}

export async function storeCachedMarketScan({
  cacheKey,
  cacheVersion = MARKET_CACHE_VERSION,
  mode,
  condition,
  currency,
  searchQuery,
  productId = null,
  snapshot,
  fetchedAt = new Date().toISOString(),
}) {
  if (!cacheKey) return;
  const ttlHours = getMarketCacheTtlHours();
  if (ttlHours <= 0) return;

  const cleanSnapshot = pickMarketSnapshot(snapshot);
  if (!cleanSnapshot || cleanSnapshot.confidence === 'insufficient_data' || cleanSnapshot.source_count <= 0) {
    return;
  }

  const memKey = `${cacheVersion}::${cacheKey}`;
  if (memoryMarketCache.size >= MEMORY_CACHE_LIMIT) {
    const oldestKey = memoryMarketCache.keys().next().value;
    if (oldestKey) memoryMarketCache.delete(oldestKey);
  }
  memoryMarketCache.set(memKey, {
    product_id: productId || null,
    payload_json: cleanSnapshot,
    fetched_at: fetchedAt,
    hit_count: 0,
    last_hit_at: null,
  });

  try {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const baseRow = {
      cache_key: cacheKey,
      cache_version: cacheVersion,
      mode: mode === 'best' ? 'best' : 'check',
      condition: String(condition || 'new'),
      currency: String(currency || 'USD'),
      search_query: String(searchQuery || '').slice(0, 200),
      payload_json: cleanSnapshot,
      fetched_at: fetchedAt,
    };

    const rowWithProduct = productId ? { ...baseRow, product_id: productId } : baseRow;
    let { error } = await supabase
      .from('market_price_cache')
      .upsert(rowWithProduct, { onConflict: 'cache_key,cache_version' });

    if (error && productId && /product_id/i.test(error.message || '')) {
      const retry = await supabase
        .from('market_price_cache')
        .upsert(baseRow, { onConflict: 'cache_key,cache_version' });
      error = retry.error;
    }

    if (error) {
      console.warn('market_price_cache store error:', error.message);
    }
  } catch (err) {
    console.warn('storeCachedMarketScan failed:', err?.message || err);
  }
}
