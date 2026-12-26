import { getAuthenticatedUserFromRequest, isAdminUser } from './_lib/auth.js';
import { getSupabaseClient } from './_lib/supabase.js';
import { getMarketCacheTtlHours } from './_lib/marketCache.js';

const SCAN_PHOTOS_BUCKET = 'scan-photos';
const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const ALLOWED_ACTIONS = new Set([
  'set_price_flag',
  'delete_submitted_price',
  'delete_cache_entry',
  'clear_expired_cache',
  'delete_scan',
]);

function isValidId(value) {
  return typeof value === 'string' && SAFE_ID_PATTERN.test(value.trim());
}

async function requireAdmin(req, res) {
  const user = await getAuthenticatedUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Sign in required.' });
    return null;
  }
  if (!isAdminUser(user)) {
    res.status(403).json({ error: 'Admin access required.' });
    return null;
  }
  return user;
}

async function handleGetOverview(req, res, adminUser) {
  if (String(req.query?.check || '') === '1') {
    return res.status(200).json({ isAdmin: true, email: adminUser.email });
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return res.status(503).json({ error: 'Database is not configured.' });
  }

  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);
  const todayIso = todayStart.toISOString();

  const [
    scansCountRes,
    todayLogsRes,
    pricesCountRes,
    flaggedCountRes,
    cacheCountRes,
    productsCountRes,
    pricesListRes,
    cacheListRes,
    scansListRes,
    productsListRes,
  ] = await Promise.allSettled([
    supabase.from('scans').select('id', { count: 'exact', head: true }),
    supabase.from('scan_log').select('id', { count: 'exact', head: true }).gte('created_at', todayIso),
    supabase.from('crowdsourced_prices').select('id', { count: 'exact', head: true }),
    supabase.from('crowdsourced_prices').select('id', { count: 'exact', head: true }).eq('flagged', true),
    supabase.from('market_price_cache').select('id', { count: 'exact', head: true }),
    supabase.from('products').select('id', { count: 'exact', head: true }),
    supabase
      .from('crowdsourced_prices')
      .select('id, product_name, brand, price_paid, currency, city, country, flagged, flag_reason, created_at')
      .order('flagged', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(40),
    supabase
      .from('market_price_cache')
      .select('id, mode, condition, currency, search_query, hit_count, fetched_at, last_hit_at')
      .order('fetched_at', { ascending: false })
      .limit(40),
    supabase
      .from('scans')
      .select(
        'id, product_name, brand, mode, condition, asking_price, currency, fair_price_low, fair_price_high, best_price, verdict, city, country, created_at'
      )
      .order('created_at', { ascending: false })
      .limit(40),
    supabase
      .from('products')
      .select('id, canonical_slug, canonical_name, brand, scan_count, updated_at')
      .order('scan_count', { ascending: false })
      .limit(40),
  ]);

  const readCount = (r) => (r.status === 'fulfilled' && !r.value.error ? r.value.count || 0 : 0);
  const readRows = (r) => (r.status === 'fulfilled' && !r.value.error && Array.isArray(r.value.data) ? r.value.data : []);

  const cacheEntries = readRows(cacheListRes);
  const ttlHours = getMarketCacheTtlHours();
  const cutoffMs = ttlHours > 0 ? Date.now() - ttlHours * 3600 * 1000 : Date.now() + 1;

  return res.status(200).json({
    isAdmin: true,
    email: adminUser.email,
    stats: {
      totalScans: readCount(scansCountRes),
      todayScanEvents: readCount(todayLogsRes),
      totalSubmittedPrices: readCount(pricesCountRes),
      flaggedPricesCount: readCount(flaggedCountRes),
      cacheEntriesCount: readCount(cacheCountRes),
      canonicalProductsCount: readCount(productsCountRes),
      cacheTtlHours: ttlHours,
    },
    prices: readRows(pricesListRes),
    cacheEntries: cacheEntries.map((row) => ({
      ...row,
      expired: !row.fetched_at || Date.parse(row.fetched_at) < cutoffMs,
    })),
    recentScans: readRows(scansListRes),
    topProducts: readRows(productsListRes),
  });
}

async function handleAdminAction(req, res) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return res.status(503).json({ error: 'Database is not configured.' });
  }

  const { action, entryId, flagged, flagReason, cacheId, scanId } = req.body || {};
  if (typeof action !== 'string' || !ALLOWED_ACTIONS.has(action)) {
    return res.status(400).json({ error: 'Unsupported admin action.' });
  }

  if (action === 'set_price_flag') {
    if (!isValidId(entryId) || typeof flagged !== 'boolean') {
      return res.status(400).json({ error: 'Valid entryId and boolean flagged status are required.' });
    }
    const cleanReason =
      flagged && typeof flagReason === 'string' && flagReason.trim()
        ? flagReason.trim().slice(0, 200)
        : flagged
        ? 'Flagged by admin'
        : null;

    const { error } = await supabase
      .from('crowdsourced_prices')
      .update({ flagged, flag_reason: cleanReason })
      .eq('id', entryId.trim());

    if (error) {
      console.error('admin set_price_flag error:', error.message);
      return res.status(500).json({ error: 'Failed to update price flag.' });
    }
    return res.status(200).json({ ok: true });
  }

  if (action === 'delete_submitted_price') {
    if (!isValidId(entryId)) {
      return res.status(400).json({ error: 'Valid entryId is required.' });
    }
    const { error } = await supabase.from('crowdsourced_prices').delete().eq('id', entryId.trim());
    if (error) {
      console.error('admin delete_submitted_price error:', error.message);
      return res.status(500).json({ error: 'Failed to delete submitted price.' });
    }
    return res.status(200).json({ ok: true });
  }

  if (action === 'delete_cache_entry') {
    if (!isValidId(cacheId)) {
      return res.status(400).json({ error: 'Valid cacheId is required.' });
    }
    const { error } = await supabase.from('market_price_cache').delete().eq('id', cacheId.trim());
    if (error) {
      console.error('admin delete_cache_entry error:', error.message);
      return res.status(500).json({ error: 'Failed to delete cache entry.' });
    }
    return res.status(200).json({ ok: true });
  }

  if (action === 'clear_expired_cache') {
    const ttlHours = getMarketCacheTtlHours();
    const cutoffIso =
      ttlHours > 0 ? new Date(Date.now() - ttlHours * 3600 * 1000).toISOString() : new Date().toISOString();
    const { error } = await supabase.from('market_price_cache').delete().lt('fetched_at', cutoffIso);
    if (error) {
      console.error('admin clear_expired_cache error:', error.message);
      return res.status(500).json({ error: 'Failed to clear expired cache entries.' });
    }
    return res.status(200).json({ ok: true });
  }

  if (action === 'delete_scan') {
    if (!isValidId(scanId)) {
      return res.status(400).json({ error: 'Valid scanId is required.' });
    }
    const cleanId = scanId.trim();
    const { data: existing, error: fetchErr } = await supabase
      .from('scans')
      .select('id, photo_path')
      .eq('id', cleanId)
      .maybeSingle();

    if (fetchErr) {
      console.error('admin delete_scan lookup error:', fetchErr.message);
      return res.status(500).json({ error: 'Failed to look up scan.' });
    }
    if (!existing) {
      return res.status(404).json({ error: 'Scan not found.' });
    }

    if (
      typeof existing.photo_path === 'string' &&
      existing.photo_path.length > 0 &&
      !existing.photo_path.includes('..') &&
      !existing.photo_path.startsWith('/')
    ) {
      await supabase.storage.from(SCAN_PHOTOS_BUCKET).remove([existing.photo_path]).catch(() => {});
    }

    const { error: delErr } = await supabase.from('scans').delete().eq('id', cleanId);
    if (delErr) {
      console.error('admin delete_scan error:', delErr.message);
      return res.status(500).json({ error: 'Failed to delete scan.' });
    }
    return res.status(200).json({ ok: true });
  }

  return res.status(400).json({ error: 'Unsupported action.' });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const adminUser = await requireAdmin(req, res);
  if (!adminUser) return;

  try {
    if (req.method === 'GET') {
      return await handleGetOverview(req, res, adminUser);
    }
    if (req.method === 'POST') {
      return await handleAdminAction(req, res);
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('api/admin unhandled error:', err?.message || err);
    return res.status(500).json({ error: 'Admin request failed.' });
  }
}
