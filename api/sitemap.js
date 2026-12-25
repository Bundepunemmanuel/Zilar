import { getSupabaseClient } from './_lib/supabase.js';
import { SEO_STARTER_CATALOG } from './_lib/seoCatalog.js';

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
  const proto = String(req.headers['x-forwarded-proto'] || (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https'))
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

  // 1. Seeded high-demand catalog (base + key currency pair pages)
  const keyCurrencies = ['ngn', 'gbp', 'eur'];
  for (const item of SEO_STARTER_CATALOG) {
    addUrl(`${origin}/price/${item.slug}`, { priority: '0.8', changefreq: 'weekly' });
    for (const curr of keyCurrencies) {
      addUrl(`${origin}/price/${item.slug}/${curr}`, { priority: '0.7', changefreq: 'weekly' });
    }
  }

  // 2. Qualified community-scanned products from Supabase (quality-gated: scan_count >= 2
  //    or present in market_price_cache / crowdsourced_prices so thin junk queries stay out)
  const supabase = getSupabaseClient();
  if (supabase) {
    try {
      const [{ data: scannedProducts }, { data: cachedProducts }] = await Promise.all([
        supabase
          .from('products')
          .select('canonical_slug, updated_at, scan_count')
          .gte('scan_count', 2)
          .order('scan_count', { ascending: false })
          .limit(500),
        supabase
          .from('market_price_cache')
          .select('product_id, currency, fetched_at, products!inner(canonical_slug)')
          .not('product_id', 'is', null)
          .order('fetched_at', { ascending: false })
          .limit(500),
      ]);

      for (const p of scannedProducts || []) {
        if (!p?.canonical_slug) continue;
        const lastmod = p.updated_at ? new Date(p.updated_at).toISOString().slice(0, 10) : null;
        addUrl(`${origin}/price/${p.canonical_slug}`, { priority: '0.8', changefreq: 'weekly', lastmod });
      }

      for (const row of cachedProducts || []) {
        const slug = row?.products?.canonical_slug;
        if (!slug) continue;
        const lastmod = row.fetched_at ? new Date(row.fetched_at).toISOString().slice(0, 10) : null;
        const curr = String(row.currency || 'USD').toLowerCase();
        addUrl(`${origin}/price/${slug}`, { priority: '0.8', changefreq: 'daily', lastmod });
        if (curr && curr !== 'usd') {
          addUrl(`${origin}/price/${slug}/${curr}`, { priority: '0.7', changefreq: 'daily', lastmod });
        }
      }
    } catch {
      // Fail open with starter catalog if optional tables/joins aren't populated yet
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
  res.setHeader('Cache-Control', 'public, s-maxage=43200, stale-while-revalidate=86400');
  return res.status(200).send(xml);
}
