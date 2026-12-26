import { getAuthenticatedUserFromRequest, isAdminUser, getAdminEmailsSet } from './_lib/auth.js';
import { getSupabaseClient } from './_lib/supabase.js';
import { getMarketCacheTtlHours } from './_lib/marketCache.js';

const SCAN_PHOTOS_BUCKET = 'scan-photos';
const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_SECTIONS = new Set(['users', 'prices', 'cache', 'scans', 'products']);
const ALLOWED_ACTIONS = new Set([
  'set_price_flag',
  'delete_submitted_price',
  'delete_cache_entry',
  'clear_expired_cache',
  'delete_scan',
  'delete_user',
]);

function isValidId(value) {
  return typeof value === 'string' && SAFE_ID_PATTERN.test(value.trim());
}

function clampInt(val, min, max, fallback) {
  const n = Number.parseInt(String(val ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeSearchTerm(raw) {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9\s@._-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function escapeLikeValue(term) {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

async function removeUserPhotos(supabase, userId) {
  try {
    const { data: files, error } = await supabase.storage.from(SCAN_PHOTOS_BUCKET).list(userId, { limit: 200 });
    if (error || !Array.isArray(files) || files.length === 0) return;
    const paths = files
      .map((f) => f?.name)
      .filter((name) => typeof name === 'string' && name.length > 0 && !name.includes('/') && !name.includes('..'))
      .map((name) => `${userId}/${name}`);
    if (paths.length > 0) {
      await supabase.storage.from(SCAN_PHOTOS_BUCKET).remove(paths);
    }
  } catch (err) {
    console.warn('admin removeUserPhotos warning:', err?.message || err);
  }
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

async function fetchUsersPage(supabase, { page, pageSize, search, adminUserId }) {
  const adminEmails = getAdminEmailsSet();
  let pageUsers = [];
  let totalUsers = 0;

  if (!search) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: pageSize });
    if (error) {
      throw new Error(error.message || 'Could not load users.');
    }
    pageUsers = Array.isArray(data?.users) ? data.users : [];
    totalUsers = typeof data?.total === 'number' ? data.total : pageUsers.length;
  } else {
    const needle = search.toLowerCase();
    const matches = [];
    for (let p = 1; p <= 10; p++) {
      const { data, error } = await supabase.auth.admin.listUsers({ page: p, perPage: 100 });
      if (error) throw new Error(error.message || 'Could not search users.');
      const batch = Array.isArray(data?.users) ? data.users : [];
      for (const u of batch) {
        const email = String(u?.email || '').toLowerCase();
        const id = String(u?.id || '').toLowerCase();
        if (email.includes(needle) || id.includes(needle)) {
          matches.push(u);
        }
      }
      if (batch.length < 100) break;
    }
    totalUsers = matches.length;
    const offset = (page - 1) * pageSize;
    pageUsers = matches.slice(offset, offset + pageSize);
  }

  const userIds = pageUsers.map((u) => u.id).filter(Boolean);
  const scanCounts = new Map();
  const priceCounts = new Map();

  if (userIds.length > 0) {
    const [scansRes, pricesRes] = await Promise.allSettled([
      supabase.from('scans').select('user_id').in('user_id', userIds),
      supabase.from('crowdsourced_prices').select('user_id').in('user_id', userIds),
    ]);
    if (scansRes.status === 'fulfilled' && Array.isArray(scansRes.value?.data)) {
      for (const row of scansRes.value.data) {
        if (row.user_id) scanCounts.set(row.user_id, (scanCounts.get(row.user_id) || 0) + 1);
      }
    }
    if (pricesRes.status === 'fulfilled' && Array.isArray(pricesRes.value?.data)) {
      for (const row of pricesRes.value.data) {
        if (row.user_id) priceCounts.set(row.user_id, (priceCounts.get(row.user_id) || 0) + 1);
      }
    }
  }

  const items = pageUsers.map((u) => {
    const cleanEmail = typeof u.email === 'string' ? u.email.trim().toLowerCase() : '';
    const confirmed = Boolean(u.email_confirmed_at || u.confirmed_at);
    return {
      id: u.id,
      email: u.email || 'No email',
      confirmed,
      createdAt: u.created_at || null,
      lastSignInAt: u.last_sign_in_at || null,
      scanCount: scanCounts.get(u.id) || 0,
      priceCount: priceCounts.get(u.id) || 0,
      isAdmin: Boolean(confirmed && cleanEmail && adminEmails.has(cleanEmail)),
      isSelf: u.id === adminUserId,
    };
  });

  return { items, totalItems: totalUsers };
}

async function handleGetOverview(req, res, adminUser) {
  if (String(req.query?.check || '') === '1') {
    return res.status(200).json({ isAdmin: true, email: adminUser.email });
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return res.status(503).json({ error: 'Database is not configured.' });
  }

  const rawSection = String(req.query?.section || 'users').toLowerCase().trim();
  const section = ALLOWED_SECTIONS.has(rawSection) ? rawSection : 'users';
  const page = clampInt(req.query?.page, 1, 500, 1);
  const pageSize = clampInt(req.query?.limit, 5, 50, 20);
  const search = sanitizeSearchTerm(req.query?.q);
  const flaggedOnly = String(req.query?.flaggedOnly || '') === '1';

  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);
  const todayIso = todayStart.toISOString();

  const [usersHeadRes, scansCountRes, todayLogsRes, flaggedCountRes, cacheCountRes] = await Promise.allSettled([
    supabase.auth.admin.listUsers({ page: 1, perPage: 1 }),
    supabase.from('scans').select('id', { count: 'exact', head: true }),
    supabase.from('scan_log').select('id', { count: 'exact', head: true }).gte('created_at', todayIso),
    supabase.from('crowdsourced_prices').select('id', { count: 'exact', head: true }).eq('flagged', true),
    supabase.from('market_price_cache').select('id', { count: 'exact', head: true }),
  ]);

  const readCount = (r) => (r.status === 'fulfilled' && !r.value.error ? r.value.count || 0 : 0);
  const totalUsersCount =
    usersHeadRes.status === 'fulfilled' && !usersHeadRes.value.error
      ? typeof usersHeadRes.value.data?.total === 'number'
        ? usersHeadRes.value.data.total
        : (usersHeadRes.value.data?.users || []).length
      : 0;

  const ttlHours = getMarketCacheTtlHours();
  const cutoffMs = ttlHours > 0 ? Date.now() - ttlHours * 3600 * 1000 : Date.now() + 1;

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const likePattern = search ? `%${escapeLikeValue(search)}%` : null;

  let items = [];
  let totalItems = 0;

  if (section === 'users') {
    const resUsers = await fetchUsersPage(supabase, {
      page,
      pageSize,
      search,
      adminUserId: adminUser.id,
    });
    items = resUsers.items;
    totalItems = resUsers.totalItems;
  } else if (section === 'prices') {
    let query = supabase
      .from('crowdsourced_prices')
      .select('id, product_name, brand, price_paid, currency, city, country, flagged, flag_reason, created_at', {
        count: 'exact',
      })
      .order('flagged', { ascending: false })
      .order('created_at', { ascending: false });
    if (flaggedOnly) query = query.eq('flagged', true);
    if (likePattern) query = query.ilike('product_name', likePattern);
    const { data, count, error } = await query.range(from, to);
    if (!error) {
      items = Array.isArray(data) ? data : [];
      totalItems = count || 0;
    }
  } else if (section === 'cache') {
    let query = supabase
      .from('market_price_cache')
      .select('id, mode, condition, currency, search_query, hit_count, fetched_at, last_hit_at', { count: 'exact' })
      .order('fetched_at', { ascending: false });
    if (likePattern) query = query.ilike('search_query', likePattern);
    const { data, count, error } = await query.range(from, to);
    if (!error) {
      items = (Array.isArray(data) ? data : []).map((row) => ({
        ...row,
        expired: !row.fetched_at || Date.parse(row.fetched_at) < cutoffMs,
      }));
      totalItems = count || 0;
    }
  } else if (section === 'scans') {
    let query = supabase
      .from('scans')
      .select(
        'id, product_name, brand, mode, condition, asking_price, currency, fair_price_low, fair_price_high, best_price, verdict, city, country, created_at',
        { count: 'exact' }
      )
      .order('created_at', { ascending: false });
    if (likePattern) query = query.ilike('product_name', likePattern);
    const { data, count, error } = await query.range(from, to);
    if (!error) {
      items = Array.isArray(data) ? data : [];
      totalItems = count || 0;
    }
  } else if (section === 'products') {
    let query = supabase
      .from('products')
      .select('id, canonical_slug, canonical_name, brand, scan_count, updated_at', { count: 'exact' })
      .order('scan_count', { ascending: false });
    if (likePattern) query = query.ilike('canonical_name', likePattern);
    const { data, count, error } = await query.range(from, to);
    if (!error) {
      items = Array.isArray(data) ? data : [];
      totalItems = count || 0;
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  return res.status(200).json({
    isAdmin: true,
    email: adminUser.email,
    stats: {
      totalUsers: totalUsersCount,
      totalScans: readCount(scansCountRes),
      todayScanEvents: readCount(todayLogsRes),
      flaggedPricesCount: readCount(flaggedCountRes),
      cacheEntriesCount: readCount(cacheCountRes),
      cacheTtlHours: ttlHours,
    },
    section,
    page,
    pageSize,
    totalItems,
    totalPages,
    items,
  });
}

async function handleAdminAction(req, res, adminUser) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return res.status(503).json({ error: 'Database is not configured.' });
  }

  const { action, entryId, flagged, flagReason, cacheId, scanId, userId: targetUserId } = req.body || {};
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

  if (action === 'delete_user') {
    if (typeof targetUserId !== 'string' || !UUID_PATTERN.test(targetUserId.trim())) {
      return res.status(400).json({ error: 'Valid userId is required.' });
    }
    const cleanUserId = targetUserId.trim();
    if (cleanUserId === adminUser.id) {
      return res.status(400).json({ error: 'Cannot delete your own currently signed-in admin account here.' });
    }

    const { data: targetLookup, error: lookupErr } = await supabase.auth.admin.getUserById(cleanUserId);
    if (lookupErr || !targetLookup?.user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const targetEmail = String(targetLookup.user.email || '').trim().toLowerCase();
    if (targetEmail && getAdminEmailsSet().has(targetEmail)) {
      return res.status(400).json({ error: 'Remove this email from ADMIN_EMAILS before deleting the account.' });
    }

    await removeUserPhotos(supabase, cleanUserId);
    await supabase.from('scans').delete().eq('user_id', cleanUserId);
    await supabase.from('crowdsourced_prices').delete().eq('user_id', cleanUserId);
    try {
      await supabase.from('scan_log').delete().eq('user_id', cleanUserId);
    } catch {
      // Optional table cleanup
    }

    const { error: delUserErr } = await supabase.auth.admin.deleteUser(cleanUserId);
    if (delUserErr) {
      console.error('admin delete_user error:', delUserErr.message);
      return res.status(500).json({ error: 'Failed to delete user.' });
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
      return await handleAdminAction(req, res, adminUser);
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('api/admin unhandled error:', err?.message || err);
    return res.status(500).json({ error: 'Admin request failed.' });
  }
}
