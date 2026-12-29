import { getSupabaseClient } from './_lib/supabase.js';
import { SEO_STARTER_CATALOG, SEO_CURRENCY_MAP } from './_lib/seoCatalog.js';

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveOrigin(req) {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) return configured;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'zilar.vercel.app')
    .split(',')[0]
    .trim();
  const proto = String(
    req.headers['x-forwarded-proto'] || (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https')
  )
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).send('Method not allowed');
  }

  const origin = resolveOrigin(req);
  const urls = new Map();

  const addUrl = (loc, { priority = '0.7', changefreq = 'weekly', lastmod = null } = {}) => {
    if (!urls.has(loc)) {
      urls.set(loc, { loc, priority, changefreq, lastmod });
    }
  };

  addUrl(`${origin}/`, { priority: '1.0', changefreq: 'daily' });
  addUrl(`${origin}/price`, { priority: '0.9', changefreq: 'daily' });
  addUrl(`${origin}/privacy`, { priority: '0.3', changefreq: 'monthly' });
  addUrl(`${origin}/terms`, { priority: '0.3', changefreq: 'monthly' });

  // 1. Canonical product guides from starter catalog (no duplicated FX currency clones)
  for (const item of SEO_STARTER_CATALOG) {
    addUrl(`${origin}/price/${item.slug}`, { priority: '0.8', changefreq: 'weekly' });
  }

  // 2. Qualified community-scanned products + native local-currency guides from Supabase
  const supabase = getSupabaseClient();
  if (supabase) {
    try {
      const { data: allProducts } = await supabase
        .from('products')
        .select('id, canonical_slug, updated_at, scan_count')
        .order('scan_count', { ascending: false })
        .limit(1000);

      const slugById = new Map();
      for (const p of allProducts || []) {
        if (!p?.id || !p?.canonical_slug) continue;
        slugById.set(p.id, p.canonical_slug);
        if ((p.scan_count || 0) >= 2) {
          const lastmod = p.updated_at ? new Date(p.updated_at).toISOString().slice(0, 10) : null;
          addUrl(`${origin}/price/${p.canonical_slug}`, { priority: '0.8', changefreq: 'weekly', lastmod });
        }
      }

      // Query optional cache + crowdsourced + scans tables independently so a missing column never drops results
      const [cacheRes, crowdRes, scansRes] = await Promise.allSettled([
        supabase
          .from('market_price_cache')
          .select('product_id, currency, fetched_at')
          .not('product_id', 'is', null)
          .order('fetched_at', { ascending: false })
          .limit(500),
        supabase
          .from('crowdsourced_prices')
          .select('product_id, currency, created_at')
          .eq('flagged', false)
          .not('product_id', 'is', null)
          .order('created_at', { ascending: false })
          .limit(500),
        supabase
          .from('scans')
          .select('product_id, created_at')
          .not('product_id', 'is', null)
          .order('created_at', { ascending: false })
          .limit(500),
      ]);

      const cacheRows = cacheRes.status === 'fulfilled' && Array.isArray(cacheRes.value?.data) ? cacheRes.value.data : [];
      const crowdRows = crowdRes.status === 'fulfilled' && Array.isArray(crowdRes.value?.data) ? crowdRes.value.data : [];
      const scanRows = scansRes.status === 'fulfilled' && Array.isArray(scansRes.value?.data) ? scansRes.value.data : [];

      for (const row of [...cacheRows, ...crowdRows, ...scanRows]) {
        const slug = slugById.get(row.product_id);
        if (!slug) continue;
        const ts = row.fetched_at || row.created_at;
        const lastmod = ts ? new Date(ts).toISOString().slice(0, 10) : null;
        addUrl(`${origin}/price/${slug}`, { priority: '0.8', changefreq: 'daily', lastmod });

        const curr = String(row.currency || 'USD').toUpperCase();
        if (curr !== 'USD' && SEO_CURRENCY_MAP.has(curr)) {
          addUrl(`${origin}/price/${slug}/${curr.toLowerCase()}`, {
            priority: '0.7',
            changefreq: 'daily',
            lastmod,
          });
        }
      }
    } catch {
      // Fail open with starter catalog if Supabase is unavailable
    }
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${Array.from(urls.values())
  .map(
    (entry) => `  <url>
    <loc>${escapeXml(entry.loc)}</loc>${entry.lastmod ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : ''}
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>`;

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=86400');
  return res.status(200).send(xml);
}
