import { getSupabaseClient } from './_lib/supabase.js';
import { findMatchingStarterProduct } from './_lib/canonicalProduct.js';
import {
  SEO_STARTER_CATALOG,
  SEO_STARTER_BY_SLUG,
  SEO_CURRENCIES,
  SEO_CURRENCY_MAP,
  getCategoryGuide,
  inferProductCategory,
  deriveRefurbRange,
  buildConciseTitle,
  getUsdRatesMap,
  getRateToTarget,
  formatMoney,
  roundNiceAmount,
} from './_lib/seoCatalog.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLd(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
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

function cleanSlug(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

function baseStyles() {
  return `
    :root {
      --bg: #ffffff;
      --surface: #f7f7f9;
      --surface-2: #efeff4;
      --border: #e2e1e8;
      --ink: #111015;
      --ink-muted: #656170;
      --accent: #7c5cd6;
      --accent-dark: #6746c4;
      --good-bg: #ecfdf5;
      --good-ink: #065f46;
      --warn-bg: #fef3c7;
      --warn-ink: #92400e;
      --bad-bg: #fef2f2;
      --bad-ink: #991b1b;
    }
    [data-theme="dark"] {
      --bg: #0a090d;
      --surface: #141219;
      --surface-2: #1d1a24;
      --border: #2c2736;
      --ink: #f5f3f7;
      --ink-muted: #a89fb3;
      --accent: #9d7fe8;
      --accent-dark: #7c5cd6;
      --good-bg: rgba(34, 197, 94, 0.14);
      --good-ink: #86efac;
      --warn-bg: rgba(234, 179, 8, 0.14);
      --warn-ink: #fde047;
      --bad-bg: rgba(239, 68, 68, 0.14);
      --bad-ink: #fca5a5;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: var(--bg);
      color: var(--ink);
      line-height: 1.55;
      -webkit-font-smoothing: antialiased;
    }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    button:focus-visible, input:focus-visible, select:focus-visible, a:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .wrap { max-width: 880px; margin: 0 auto; padding: 20px 16px 64px; }
    .topbar {
      display: flex; align-items: center; justify-content: space-between;
      gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--border); margin-bottom: 22px;
    }
    .brand { display: inline-flex; align-items: center; gap: 9px; font-family: 'Space Grotesk', sans-serif; font-weight: 700; font-size: 18px; color: var(--ink); }
    .brand:hover { text-decoration: none; }
    .nav-links { display: flex; align-items: center; gap: 12px; font-size: 14px; }
    .nav-link { color: var(--ink-muted); font-weight: 500; }
    .nav-link:hover { color: var(--ink); text-decoration: none; }
    .icon-btn {
      display: inline-flex; align-items: center; justify-content: center;
      width: 36px; height: 36px; border-radius: 10px;
      border: 1px solid var(--border); background: var(--surface); color: var(--ink);
      cursor: pointer;
    }
    .icon-btn:hover { border-color: var(--accent); }
    .cta-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      background: var(--accent); color: #fff; font-weight: 600; font-size: 14px;
      padding: 10px 16px; border-radius: 10px; border: 0; cursor: pointer;
    }
    [data-theme="dark"] .cta-btn { color: #0a090d; }
    .cta-btn:hover { background: var(--accent-dark); color: #fff; text-decoration: none; }
    .crumbs { font-size: 13px; color: var(--ink-muted); margin-bottom: 10px; }
    h1 { font-family: 'Space Grotesk', sans-serif; font-size: clamp(24px, 4vw, 34px); line-height: 1.15; margin: 0 0 8px; letter-spacing: -0.02em; }
    h2 { font-family: 'Space Grotesk', sans-serif; font-size: 18px; margin: 0 0 12px; }
    .subtitle { color: var(--ink-muted); font-size: 15px; margin: 0 0 18px; }
    .toolbar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 14px; }
    .currency-bar { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 18px; }
    .curr-btn {
      font-family: inherit; font-size: 12.5px; font-weight: 600; padding: 6px 10px; border-radius: 8px;
      background: var(--surface); border: 1px solid var(--border); color: var(--ink); cursor: pointer;
    }
    .curr-btn:hover { border-color: var(--accent); }
    .curr-btn--active { background: var(--ink); color: var(--bg); border-color: var(--ink); }
    .notice {
      font-size: 13px; color: var(--ink-muted); background: var(--surface); border: 1px solid var(--border);
      border-radius: 10px; padding: 10px 13px; margin-bottom: 18px;
    }
    .grid-3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 18px; }
    .card {
      background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
      padding: 18px; margin-bottom: 16px;
    }
    .grid-3 .card { margin-bottom: 0; }
    .card-label { font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-muted); font-weight: 600; margin-bottom: 6px; }
    .range-val { font-family: 'Space Grotesk', sans-serif; font-size: 22px; font-weight: 700; margin-bottom: 6px; }
    .badge { display: inline-block; font-size: 12px; padding: 3px 8px; border-radius: 6px; background: var(--surface-2); border: 1px solid var(--border); color: var(--ink-muted); }
    .badge--live { background: var(--good-bg); border-color: transparent; color: var(--good-ink); font-weight: 600; }
    .calc-box { background: var(--surface); border: 1.5px solid var(--border); border-radius: 14px; padding: 20px; margin-bottom: 20px; }
    .calc-row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
    .calc-input, .calc-select {
      flex: 1; min-width: 140px; padding: 10px 12px; font-family: inherit; font-size: 15px; border-radius: 10px;
      border: 1px solid var(--border); background: var(--bg); color: var(--ink);
    }
    .calc-result { margin-top: 14px; padding: 12px 14px; border-radius: 10px; font-size: 14px; font-weight: 500; display: none; }
    .calc-result.good { background: var(--good-bg); color: var(--good-ink); display: block; }
    .calc-result.warn { background: var(--warn-bg); color: var(--warn-ink); display: block; }
    .calc-result.bad { background: var(--bad-bg); color: var(--bad-ink); display: block; }
    .calc-actions { margin-top: 14px; display: flex; flex-wrap: wrap; align-items: center; gap: 14px; }
    .secondary-link { font-size: 13.5px; font-weight: 500; color: var(--ink-muted); }
    .secondary-link:hover { color: var(--accent); }
    .checklist { margin: 0; padding-left: 18px; display: grid; gap: 8px; font-size: 14px; color: var(--ink); }
    .checklist li { color: var(--ink-muted); }
    .checklist li strong { color: var(--ink); }
    .list-row {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      padding: 11px 0; border-bottom: 1px solid var(--border); font-size: 14px;
    }
    .list-row:last-child { border-bottom: 0; }
    .specs-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px; }
    .spec-chip { background: var(--bg); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; }
    .spec-k { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--ink-muted); font-weight: 600; margin-bottom: 3px; }
    .spec-v { font-size: 14px; font-weight: 600; color: var(--ink); }
    .range-scan-link { font-family: 'Space Grotesk', sans-serif; font-size: 16px; font-weight: 700; display: inline-block; }
    .hero-head { display: flex; align-items: center; gap: 18px; margin-bottom: 18px; }
    .hero-head h1 { margin-bottom: 4px; }
    .hero-head .subtitle { margin-bottom: 0; }
    .hero-photo-wrap {
      flex-shrink: 0; width: 108px; height: 108px; border-radius: 14px;
      background: #ffffff; border: 1px solid var(--border); padding: 8px;
      display: flex; align-items: center; justify-content: center; overflow: hidden;
    }
    .hero-photo-wrap img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .directory-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(245px, 1fr)); gap: 12px; }
    .dir-card {
      display: flex; align-items: center; gap: 12px; padding: 14px; border-radius: 12px; background: var(--surface);
      border: 1px solid var(--border); color: var(--ink); transition: border-color 0.15s ease;
    }
    .dir-card:hover { border-color: var(--accent); text-decoration: none; }
    .dir-thumb-wrap {
      flex-shrink: 0; width: 54px; height: 54px; border-radius: 10px;
      background: #ffffff; border: 1px solid var(--border); padding: 4px;
      display: flex; align-items: center; justify-content: center; overflow: hidden;
    }
    .dir-thumb-wrap img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .dir-body { min-width: 0; flex: 1; }
    .dir-cat { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--ink-muted); margin-bottom: 4px; font-weight: 600; }
    .dir-name { font-weight: 600; font-size: 15px; margin-bottom: 4px; }
    .dir-price { font-size: 13px; color: var(--ink-muted); }
    .empty-msg { display: none; padding: 28px; text-align: center; color: var(--ink-muted); border: 1px dashed var(--border); border-radius: 12px; margin-top: 12px; }
    .related-grid { display: flex; flex-wrap: wrap; gap: 8px; }
    .related-link {
      font-size: 13px; padding: 7px 12px; border-radius: 8px;
      background: var(--surface); border: 1px solid var(--border); color: var(--ink);
    }
    .related-link:hover { border-color: var(--accent); text-decoration: none; }
    details { border-bottom: 1px solid var(--border); padding: 12px 0; }
    details:last-child { border-bottom: 0; }
    summary { font-weight: 600; cursor: pointer; font-size: 15px; }
    details p { margin: 8px 0 0; color: var(--ink-muted); font-size: 14px; }
    .footer { margin-top: 36px; padding-top: 18px; border-top: 1px solid var(--border); font-size: 13px; color: var(--ink-muted); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; }
  `;
}

function themeBootScript() {
  return `<script>try{if(localStorage.getItem('zilar_theme')==='dark')document.documentElement.setAttribute('data-theme','dark');}catch(e){}</script>`;
}

function themeToggleButtonHtml() {
  return `<button id="seoThemeToggle" class="icon-btn" type="button" aria-label="Toggle color theme" title="Toggle light/dark theme">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4"></circle>
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>
    </svg>
  </button>`;
}

function themeToggleScript() {
  return `<script>
    (function(){
      var btn = document.getElementById('seoThemeToggle');
      if (!btn) return;
      btn.addEventListener('click', function(){
        var dark = document.documentElement.getAttribute('data-theme') === 'dark';
        var next = dark ? 'light' : 'dark';
        if (next === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
        else document.documentElement.removeAttribute('data-theme');
        try { localStorage.setItem('zilar_theme', next); } catch(e) {}
      });
    })();
  </script>`;
}

const LOGO_IMG_PATTERN = /\b(logo|logotype|brand(?:ing|mark)?|favicon|icon|sprite|placeholder)\b/i;

function safeProductImageUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024 || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;
    if (
      /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:')
    ) {
      return null;
    }
    const full = u.toString();
    if (/\.svg(\?|$)/i.test(full) || LOGO_IMG_PATTERN.test(u.pathname)) return null;
    return full;
  } catch {
    return null;
  }
}

function pickBestImageFromSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return null;
  const direct = safeProductImageUrl(snap.product_image);
  if (direct) return direct;
  if (Array.isArray(snap.raw_sources)) {
    for (const s of snap.raw_sources) {
      const candidate = safeProductImageUrl(s?.image);
      if (candidate) return candidate;
    }
  }
  return null;
}

function pickBestImageFromListings(listings) {
  if (!Array.isArray(listings)) return null;
  for (const s of listings) {
    const candidate = safeProductImageUrl(s?.image);
    if (candidate) return candidate;
  }
  return null;
}

const SPEC_CONFIDENCE_RANK = { confirmed: 3, likely: 2, possible: 1 };

function collectProductSpecs(cachedRows, scanListingRows) {
  const byKey = new Map();
  const ingest = (list) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const label = String(item.label || '').trim().slice(0, 60);
      const value = String(item.value || '').trim().slice(0, 120);
      const conf = String(item.confidence || 'likely').toLowerCase();
      if (!label || !value || conf === 'unknown') continue;
      if (/^(unknown|n\/a|none|unspecified|-)$/i.test(value)) continue;
      const rank = SPEC_CONFIDENCE_RANK[conf] || 1;
      const key = label.toLowerCase();
      const prev = byKey.get(key);
      if (!prev || rank > prev.rank) {
        byKey.set(key, { label, value, confidence: conf, rank });
      }
    }
  };
  for (const row of cachedRows) ingest(row?.payload_json?.verified_specifications);
  for (const row of scanListingRows) ingest(row?.specifications);
  return Array.from(byKey.values())
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 8)
    .map(({ label, value, confidence }) => ({ label, value, confidence }));
}

const RELATED_STOPWORDS = new Set(['the', 'and', 'for', 'with', 'new', 'used', 'pro', 'max', 'edition', 'series', 'inch']);

function tokenizeTitle(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !RELATED_STOPWORDS.has(t));
}

function rankRelatedGuides({ slug, productName, brand, category, dbCandidates = [] }) {
  const targetBrand = String(brand || '').trim().toLowerCase();
  const targetCat = category && category !== 'Default' ? category : null;
  const targetTokens = new Set(tokenizeTitle(productName));

  const seen = new Set([slug]);
  const pool = [];

  for (const item of SEO_STARTER_CATALOG) {
    if (!item?.slug || seen.has(item.slug)) continue;
    seen.add(item.slug);
    pool.push({
      slug: item.slug,
      name: item.name,
      brand: item.brand || null,
      category: item.category || null,
      isStarter: true,
    });
  }

  for (const p of dbCandidates) {
    if (!p?.canonical_slug || seen.has(p.canonical_slug)) continue;
    if ((p.scan_count || 0) < 1) continue;
    seen.add(p.canonical_slug);
    pool.push({
      slug: p.canonical_slug,
      name: p.canonical_name,
      brand: p.brand || null,
      category: inferProductCategory(p.canonical_name, p.brand) || null,
      isStarter: false,
    });
  }

  return pool
    .map((candidate) => {
      let score = candidate.isStarter ? 5 : 0;
      const candBrand = String(candidate.brand || '').trim().toLowerCase();
      if (targetBrand && candBrand && targetBrand === candBrand) score += 100;
      if (targetCat && candidate.category === targetCat) score += 55;
      else if (targetCat && candidate.category) {
        const candGroup = getCategoryGuide(candidate.category).group;
        const targetGroup = getCategoryGuide(targetCat).group;
        if (candGroup && candGroup === targetGroup && candGroup !== 'All Categories') score += 20;
      }
      for (const tok of tokenizeTitle(candidate.name)) {
        if (targetTokens.has(tok)) score += 15;
      }
      return { slug: candidate.slug, name: candidate.name, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map(({ slug: s, name }) => ({ slug: s, name }));
}

export async function fetchProductGuideData(slug, targetCurrency) {
  const starter = SEO_STARTER_BY_SLUG.get(slug) || null;
  const supabase = getSupabaseClient();

  let dbProduct = null;
  let cachedRows = [];
  let communityRows = [];
  let scanListingRows = [];
  let relatedDbCandidates = [];

  if (supabase) {
    try {
      let { data: prod } = await supabase
        .from('products')
        .select('id, canonical_slug, canonical_name, brand, scan_count, updated_at')
        .eq('canonical_slug', slug)
        .maybeSingle();

      // Also match older scan rows created under variant slugs before starter-slug matching.
      if (!prod?.id && starter) {
        let q = supabase
          .from('products')
          .select('id, canonical_slug, canonical_name, brand, scan_count, updated_at')
          .order('updated_at', { ascending: false })
          .limit(120);
        if (starter.brand) q = q.ilike('brand', starter.brand);
        const { data: candidates } = await q;
        prod =
          (Array.isArray(candidates) ? candidates : []).find(
            (c) => findMatchingStarterProduct(c.canonical_name, c.brand)?.slug === starter.slug
          ) || null;
      }

      if (prod?.id) {
        dbProduct = prod;
        const [{ data: cacheData }, { data: priceData }, { data: scanData }, { data: peerData }] = await Promise.all([
          supabase
            .from('market_price_cache')
            .select('condition, currency, payload_json, fetched_at')
            .eq('product_id', prod.id)
            .order('fetched_at', { ascending: false })
            .limit(10),
          supabase
            .from('crowdsourced_prices')
            .select('price_paid, currency, city, country, created_at')
            .eq('product_id', prod.id)
            .eq('flagged', false)
            .order('created_at', { ascending: false })
            .limit(10),
          supabase
            .from('scans')
            .select('listings, specifications, fair_price_low, fair_price_high, currency, best_price, created_at')
            .eq('product_id', prod.id)
            .order('created_at', { ascending: false })
            .limit(4),
          supabase
            .from('products')
            .select('canonical_slug, canonical_name, brand, scan_count')
            .order('scan_count', { ascending: false })
            .limit(40),
        ]);
        cachedRows = Array.isArray(cacheData) ? cacheData : [];
        communityRows = Array.isArray(priceData) ? priceData : [];
        scanListingRows = Array.isArray(scanData) ? scanData : [];
        relatedDbCandidates = Array.isArray(peerData) ? peerData : [];
      }
    } catch {
      // Fail open so SEO starter pages still render if optional DB columns/tables differ
    }
  }

  if (!starter && !dbProduct) {
    return null;
  }

  const productName = dbProduct?.canonical_name || starter?.name;
  const brand = dbProduct?.brand || starter?.brand || null;
  const category = starter?.category || inferProductCategory(productName, brand) || 'Default';
  const checklistLabel = category === 'Default' ? (brand ? `${brand} buyer` : 'Buyer') : category;

  // Fetch USD FX rates once (1-hour cached)
  const usdRates = await getUsdRatesMap();

  let liveNewUsd = null;
  let liveUsedUsd = null;
  let liveRefurbUsd = null;
  let rawListings = [];
  let productImage = null;
  let lastUpdatedIso = dbProduct?.updated_at || null;
  const nativeCurrencies = new Set();

  for (const row of cachedRows) {
    const snap = row?.payload_json || {};
    if (!lastUpdatedIso || (row.fetched_at && row.fetched_at > lastUpdatedIso)) {
      lastUpdatedIso = row.fetched_at;
    }
    if (!productImage) {
      productImage = pickBestImageFromSnapshot(snap);
    }
    const rowCurr = String(snap.raw_fair_currency || row.currency || '').toUpperCase();
    if (SEO_CURRENCY_MAP.has(rowCurr)) {
      nativeCurrencies.add(rowCurr);
    }
    if (Array.isArray(snap.raw_sources) && snap.raw_sources.length > 0 && rawListings.length === 0) {
      rawListings = snap.raw_sources.slice(0, 6);
    }
    if (snap.raw_fair_low != null && snap.raw_fair_high != null) {
      const rateToUsd = await getRateToTarget(rowCurr || 'USD', 'USD');
      if (rateToUsd) {
        const lowUsd = Number(snap.raw_fair_low) * rateToUsd;
        const highUsd = Number(snap.raw_fair_high) * rateToUsd;
        if (Number.isFinite(lowUsd) && Number.isFinite(highUsd) && lowUsd > 0) {
          const pair = [Math.round(lowUsd), Math.round(highUsd)];
          if (row.condition === 'new' && !liveNewUsd) liveNewUsd = pair;
          if (row.condition === 'used' && !liveUsedUsd) liveUsedUsd = pair;
          if (row.condition === 'refurbished' && !liveRefurbUsd) liveRefurbUsd = pair;
        }
      }
    }
  }

  for (const sRow of scanListingRows) {
    if (!lastUpdatedIso || (sRow.created_at && sRow.created_at > lastUpdatedIso)) {
      lastUpdatedIso = sRow.created_at;
    }
    if (!productImage) {
      productImage = pickBestImageFromListings(sRow?.listings);
    }
    if (rawListings.length === 0 && Array.isArray(sRow?.listings) && sRow.listings.length > 0) {
      rawListings = sRow.listings.slice(0, 6);
    }
    const sCurr = String(sRow?.currency || 'USD').toUpperCase();
    if (SEO_CURRENCY_MAP.has(sCurr)) {
      nativeCurrencies.add(sCurr);
    }
    if (!liveNewUsd && sRow?.fair_price_low != null && sRow?.fair_price_high != null) {
      const rateToUsd = await getRateToTarget(sCurr, 'USD');
      if (rateToUsd) {
        const lowUsd = Number(sRow.fair_price_low) * rateToUsd;
        const highUsd = Number(sRow.fair_price_high) * rateToUsd;
        if (Number.isFinite(lowUsd) && Number.isFinite(highUsd) && lowUsd > 0) {
          liveNewUsd = [Math.round(lowUsd), Math.round(highUsd)];
        }
      }
    }
  }

  for (const row of communityRows) {
    const rowCurr = String(row?.currency || '').toUpperCase();
    if (SEO_CURRENCY_MAP.has(rowCurr)) {
      nativeCurrencies.add(rowCurr);
    }
  }

  const convertedListings = [];
  for (const item of rawListings) {
    const rawNum = Number(item?.price);
    if (!Number.isFinite(rawNum) || rawNum <= 0) continue;
    const srcCurr = String(item.source_currency || item.currency || 'USD').toUpperCase();
    if (SEO_CURRENCY_MAP.has(srcCurr)) {
      nativeCurrencies.add(srcCurr);
    }
    const rateToTarget = await getRateToTarget(srcCurr, targetCurrency);
    const rateToUsd = await getRateToTarget(srcCurr, 'USD');
    const convertedPrice = rateToTarget ? roundNiceAmount(rawNum * rateToTarget, targetCurrency) : rawNum;
    const usedCurr = rateToTarget ? targetCurrency : srcCurr;
    convertedListings.push({
      name: item.name || item.store || item.seller || 'Retail listing',
      url: item.url || item.link || '',
      formattedPrice: formatMoney(convertedPrice, usedCurr),
      usdValue: rateToUsd ? rawNum * rateToUsd : null,
      sourceCurrency: srcCurr,
    });
  }

  convertedListings.sort((a, b) => (a.usdValue ?? Number.MAX_SAFE_INTEGER) - (b.usdValue ?? Number.MAX_SAFE_INTEGER));

  let rangeSource = liveNewUsd ? 'market_scan' : starter?.newUsd ? 'starter' : null;
  if (!liveNewUsd && !starter?.newUsd && !liveUsedUsd) {
    const validUsd = convertedListings.map((l) => l.usdValue).filter((v) => Number.isFinite(v) && v > 0);
    if (validUsd.length > 0) {
      const minUsd = Math.min(...validUsd);
      const maxUsd = Math.max(...validUsd);
      if (validUsd.length >= 2 && Math.round(maxUsd) > Math.round(minUsd)) {
        liveNewUsd = [Math.round(minUsd), Math.round(maxUsd)];
      } else {
        liveNewUsd = [Math.max(1, Math.round(minUsd * 0.92)), Math.max(2, Math.round(maxUsd * 1.08))];
      }
      rangeSource = 'derived_from_listings';
    }
  }

  const newUsd = liveNewUsd || starter?.newUsd || null;
  const usedUsd = liveUsedUsd || starter?.usedUsd || null;
  const refurbUsd = liveRefurbUsd || deriveRefurbRange(newUsd, usedUsd);
  const refurbEstimated = !liveRefurbUsd && Boolean(refurbUsd);

  const targetRate = usdRates[targetCurrency] || 1;
  const convertPair = (pair) =>
    pair
      ? [
          roundNiceAmount(pair[0] * targetRate, targetCurrency),
          roundNiceAmount(pair[1] * targetRate, targetCurrency),
        ]
      : null;

  const newRange = convertPair(newUsd);
  const usedRange = convertPair(usedUsd);
  const refurbRange = convertPair(refurbUsd);

  const specs = collectProductSpecs(cachedRows, scanListingRows);
  const relatedGuides = rankRelatedGuides({
    slug,
    productName,
    brand,
    category,
    dbCandidates: relatedDbCandidates,
  });

  const hasLiveMarketScan = Boolean(liveNewUsd || liveUsedUsd || liveRefurbUsd || convertedListings.length > 0);
  const hasCommunityPrices = communityRows.length > 0;
  const hasLiveData = hasLiveMarketScan || hasCommunityPrices;
  const hasNativeCurrencyData = targetCurrency === 'USD' ? true : nativeCurrencies.has(targetCurrency);

  const indexable =
    targetCurrency === 'USD'
      ? Boolean(starter || hasLiveData || (dbProduct?.scan_count || 0) >= 2)
      : Boolean(hasNativeCurrencyData && (starter || hasLiveData || (dbProduct?.scan_count || 0) >= 2));

  return {
    slug,
    productName,
    brand,
    category,
    checklistLabel,
    currency: targetCurrency,
    usdRates,
    newUsd,
    usedUsd,
    refurbUsd,
    newRange,
    usedRange,
    refurbRange,
    refurbEstimated,
    rangeSource,
    specs,
    listings: convertedListings,
    communityRows,
    relatedGuides,
    nativeCurrencies: Array.from(nativeCurrencies),
    productImage,
    hasLiveData,
    hasLiveMarketScan,
    hasNativeCurrencyData,
    indexable,
    lastUpdatedIso,
  };
}

async function renderDirectoryPage(req, origin) {
  const supabase = getSupabaseClient();
  let extraProducts = [];
  const imageBySlug = new Map();
  if (supabase) {
    try {
      const { data: allProds } = await supabase
        .from('products')
        .select('id, canonical_slug, canonical_name, brand, scan_count')
        .order('scan_count', { ascending: false })
        .limit(160);
      const prodList = Array.isArray(allProds) ? allProds : [];
      extraProducts = prodList.filter((p) => (p.scan_count || 0) >= 2).slice(0, 80);

      const idToSlug = new Map(prodList.filter((p) => p.id && p.canonical_slug).map((p) => [p.id, p.canonical_slug]));
      const prodIds = Array.from(idToSlug.keys());
      if (prodIds.length > 0) {
        const [{ data: cacheImgs }, { data: scanImgs }] = await Promise.all([
          supabase
            .from('market_price_cache')
            .select('product_id, payload_json, fetched_at')
            .in('product_id', prodIds)
            .order('fetched_at', { ascending: false })
            .limit(240),
          supabase
            .from('scans')
            .select('product_id, listings, created_at')
            .in('product_id', prodIds)
            .order('created_at', { ascending: false })
            .limit(200),
        ]);
        for (const row of Array.isArray(cacheImgs) ? cacheImgs : []) {
          const s = idToSlug.get(row.product_id);
          if (!s || imageBySlug.has(s)) continue;
          const img = pickBestImageFromSnapshot(row.payload_json);
          if (img) imageBySlug.set(s, img);
        }
        for (const row of Array.isArray(scanImgs) ? scanImgs : []) {
          const s = idToSlug.get(row.product_id);
          if (!s || imageBySlug.has(s)) continue;
          const img = pickBestImageFromListings(row.listings);
          if (img) imageBySlug.set(s, img);
        }
      }
    } catch {
      // Ignore optional DB read issues
    }
  }

  const usdRates = await getUsdRatesMap();
  const seen = new Set();
  const cards = [];

  for (const item of SEO_STARTER_CATALOG) {
    seen.add(item.slug);
    const guideMeta = getCategoryGuide(item.category);
    cards.push({
      slug: item.slug,
      name: item.name,
      category: item.category,
      group: guideMeta.group,
      image: imageBySlug.get(item.slug) || null,
      newUsd: item.newUsd,
      priceHint: `New est. ${formatMoney(item.newUsd[0], 'USD')} – ${formatMoney(item.newUsd[1], 'USD')}`,
      searchKey: `${item.name} ${item.brand || ''} ${item.category} ${guideMeta.group}`.toLowerCase(),
    });
  }

  for (const p of extraProducts) {
    if (!p?.canonical_slug || seen.has(p.canonical_slug)) continue;
    seen.add(p.canonical_slug);
    const inferredCat = inferProductCategory(p.canonical_name, p.brand);
    const guideMeta = inferredCat ? getCategoryGuide(inferredCat) : null;
    cards.push({
      slug: p.canonical_slug,
      name: p.canonical_name,
      category: inferredCat || p.brand || 'Community Scanned',
      group: guideMeta?.group || 'Community Scanned',
      image: imageBySlug.get(p.canonical_slug) || null,
      newUsd: null,
      priceHint: `${p.scan_count} live store scans`,
      searchKey: `${p.canonical_name} ${p.brand || ''} ${inferredCat || ''} community`.toLowerCase(),
    });
  }

  const groups = ['All', ...Array.from(new Set(cards.map((c) => c.group)))];
  const canonicalUrl = `${origin}/price`;
  const title = 'Global Fair Price Guides — Check Before You Pay | Zilar';
  const description =
    'Compare global new, refurbished, and used fair price benchmarks for phones, laptops, audio, gaming, cameras, and sneakers—or scan live stores on Zilar.';

  const collectionLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Zilar Fair Price Guides',
    description,
    url: canonicalUrl,
  };

  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Zilar', item: `${origin}/` },
      { '@type': 'ListItem', position: 2, name: 'Price Guides', item: canonicalUrl },
    ],
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta name="robots" content="index, follow" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:image" content="${escapeHtml(origin)}/og-image.png?v=2" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="Zilar — Know if you're overpaying before you buy" />
  <meta property="og:site_name" content="Zilar" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="twitter:image" content="${escapeHtml(origin)}/og-image.png?v=2" />
  <link rel="icon" type="image/png" href="/favicon.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&family=IBM+Plex+Sans:wght@400;500;600&display=swap" rel="stylesheet" />
  ${themeBootScript()}
  <script type="application/ld+json">${safeJsonLd(collectionLd)}</script>
  <script type="application/ld+json">${safeJsonLd(breadcrumbLd)}</script>
  <style>${baseStyles()}</style>
</head>
<body>
  <div class="wrap">
    <header class="topbar">
      <a href="/" class="brand"><img src="/logo.png" alt="" width="26" height="26" /><span>Zilar</span></a>
      <nav class="nav-links">
        ${themeToggleButtonHtml()}
        <a href="/" class="cta-btn">Scan live prices</a>
      </nav>
    </header>

    <div class="crumbs"><a href="/">Home</a> / <span>Price Guides</span></div>
    <h1>Fair Price Guides</h1>
    <p class="subtitle">Check global new, refurbished, and used benchmarks before paying a seller—or open any guide to run a live store scan.</p>

    <div class="toolbar">
      <input id="filterInput" class="calc-input" type="search" placeholder="Search phones, laptops, headphones, consoles, sneakers..." aria-label="Search price guides" />
      <select id="dirCurrency" class="calc-select" style="max-width:170px;" aria-label="Display currency">
        ${SEO_CURRENCIES.map(
          (c) => `<option value="${escapeHtml(c.code)}">${escapeHtml(c.code)} (${escapeHtml(c.symbol)}) — ${escapeHtml(c.label)}</option>`
        ).join('')}
      </select>
    </div>

    <div class="currency-bar" id="catBar" role="tablist" aria-label="Filter by category">
      ${groups
        .map(
          (g, idx) =>
            `<button type="button" class="curr-btn${idx === 0 ? ' curr-btn--active' : ''}" data-group="${escapeHtml(g)}">${escapeHtml(g)}</button>`
        )
        .join('')}
    </div>

    <div class="directory-grid" id="dirGrid">
      ${cards
        .map(
          (c) => `<a class="dir-card" href="/price/${escapeHtml(c.slug)}" data-search="${escapeHtml(c.searchKey)}" data-group="${escapeHtml(c.group)}" data-low="${c.newUsd ? c.newUsd[0] : ''}" data-high="${c.newUsd ? c.newUsd[1] : ''}">
            ${
              c.image
                ? `<div class="dir-thumb-wrap"><img src="${escapeHtml(c.image)}" alt="${escapeHtml(c.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentElement.remove()" /></div>`
                : ''
            }
            <div class="dir-body">
              <div class="dir-cat">${escapeHtml(c.category)}</div>
              <div class="dir-name">${escapeHtml(c.name)}</div>
              <div class="dir-price">${escapeHtml(c.priceHint)}</div>
            </div>
          </a>`
        )
        .join('')}
    </div>
    <div id="emptyState" class="empty-msg">No saved guide matches that filter yet. <a href="/">Check any item live on Zilar →</a></div>

    <footer class="footer">
      <span>Zilar — instant fair-price verdict before you pay.</span>
      <span><a href="/">Scanner</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/sitemap.xml">Sitemap</a></span>
    </footer>
  </div>

  ${themeToggleScript()}
  <script>
    (function(){
      var rates = ${safeJsonLd(usdRates)};
      var symbols = ${safeJsonLd(Object.fromEntries(SEO_CURRENCIES.map((c) => [c.code, c.symbol])))};
      var inp = document.getElementById('filterInput');
      var currSel = document.getElementById('dirCurrency');
      var catBtns = Array.from(document.querySelectorAll('#catBar .curr-btn'));
      var cards = Array.from(document.querySelectorAll('#dirGrid .dir-card'));
      var emptyState = document.getElementById('emptyState');
      var activeGroup = 'All';

      function niceRound(amount, code) {
        if (code === 'NGN' && amount > 10000) return Math.round(amount / 1000) * 1000;
        if (amount >= 500) return Math.round(amount);
        return Math.round(amount * 100) / 100;
      }

      function fmt(amount, code) {
        var sym = symbols[code] || (code + ' ');
        var dec = amount >= 100 || ['NGN','KES','INR'].indexOf(code) !== -1 ? 0 : 2;
        var val = dec === 0 ? Math.round(amount) : Math.round(amount * 100) / 100;
        return sym + val.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
      }

      function applyFilter() {
        var q = inp.value.trim().toLowerCase();
        var shown = 0;
        cards.forEach(function(el){
          var matchGroup = activeGroup === 'All' || el.dataset.group === activeGroup;
          var matchQuery = !q || el.dataset.search.indexOf(q) !== -1;
          var vis = matchGroup && matchQuery;
          el.style.display = vis ? '' : 'none';
          if (vis) shown++;
        });
        emptyState.style.display = shown === 0 ? 'block' : 'none';
      }

      function updatePrices(code) {
        var rate = rates[code] || 1;
        cards.forEach(function(el){
          var low = parseFloat(el.dataset.low);
          var high = parseFloat(el.dataset.high);
          if (!Number.isFinite(low) || !Number.isFinite(high)) return;
          var priceEl = el.querySelector('.dir-price');
          if (!priceEl) return;
          var prefix = code === 'USD' ? 'New est. ' : 'FX est. ';
          priceEl.textContent = prefix + fmt(niceRound(low * rate, code), code) + ' – ' + fmt(niceRound(high * rate, code), code);
        });
      }

      catBtns.forEach(function(btn){
        btn.addEventListener('click', function(){
          activeGroup = btn.dataset.group || 'All';
          catBtns.forEach(function(b){ b.classList.toggle('curr-btn--active', b === btn); });
          applyFilter();
        });
      });

      inp.addEventListener('input', applyFilter);
      currSel.addEventListener('change', function(){ updatePrices(currSel.value); });
    })();
  </script>
</body>
</html>`;
}

export function renderProductPage(guide, origin) {
  const {
    slug,
    productName,
    brand,
    category,
    checklistLabel,
    currency,
    usdRates,
    newUsd,
    usedUsd,
    refurbUsd,
    newRange,
    usedRange,
    refurbRange,
    refurbEstimated = false,
    rangeSource = 'starter',
    specs = [],
    listings = [],
    communityRows = [],
    relatedGuides = [],
    nativeCurrencies = [],
    productImage,
    hasLiveData,
    hasLiveMarketScan,
    hasNativeCurrencyData,
    indexable,
    lastUpdatedIso,
  } = guide;

  const catGuide = getCategoryGuide(category);
  const headingCat = checklistLabel || (category === 'Default' ? 'Buyer' : category);

  // Consolidate SEO authority on `/price/:slug`, unless this currency URL has real native DB records.
  const canonicalUrl =
    currency !== 'USD' && hasNativeCurrencyData
      ? `${origin}/price/${slug}/${currency.toLowerCase()}`
      : `${origin}/price/${slug}`;

  const title = buildConciseTitle(productName, currency, currency !== 'USD' && hasNativeCurrencyData);
  const description = hasLiveData
    ? `Live market price ranges, verified store listings, and buyer checks for ${productName}. Compare a seller's asking price on Zilar.`
    : `Compare global new, refurbished, and used benchmarks plus key buying checks for ${productName}, or scan live stores on Zilar.`;

  const primaryRange = newRange || refurbRange || usedRange;
  const realOfferCount = Math.max(listings.length, communityRows.length);

  // Only emit Product + AggregateOffer schema when real live DB listings/community records exist.
  const productLd =
    hasLiveData && primaryRange && realOfferCount > 0
      ? {
          '@context': 'https://schema.org',
          '@type': 'Product',
          name: productName,
          category: category === 'Default' ? 'Electronics & Goods' : category,
          ...(productImage ? { image: productImage } : {}),
          ...(brand ? { brand: { '@type': 'Brand', name: brand } } : {}),
          ...(specs.length > 0
            ? {
                additionalProperty: specs.map((s) => ({
                  '@type': 'PropertyValue',
                  name: s.label,
                  value: s.value,
                })),
              }
            : {}),
          offers: {
            '@type': 'AggregateOffer',
            priceCurrency: currency,
            lowPrice: String(primaryRange[0]),
            highPrice: String(primaryRange[1]),
            offerCount: realOfferCount,
          },
        }
      : {
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: title,
          description,
          url: canonicalUrl,
        };

  const spreadSentence =
    listings.length >= 2
      ? ` Recent tracked listings for ${productName} range from ${listings[0].formattedPrice} (${listings[0].name}) up to ${listings[listings.length - 1].formattedPrice} (${listings[listings.length - 1].name}).`
      : '';
  const priceVarianceAnswer = `${catGuide.priceDrivers} Import duties, shipping costs, and local sales taxes can also create gaps between base USD pricing and local street retail.${spreadSentence}`;

  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: `What should I inspect before buying a ${productName}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: catGuide.checks.join(' '),
        },
      },
      {
        '@type': 'Question',
        name: `Why do ${productName} prices vary across sellers and countries?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: priceVarianceAnswer,
        },
      },
      {
        '@type': 'Question',
        name: `How does Zilar verify if a seller's quote is fair?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `Enter the asking price above or open Zilar to upload a photo, screenshot, or product link. Zilar checks current online retail and marketplace listings to give an instant Fair, Good Deal, or Overpriced verdict.`,
        },
      },
    ],
  };

  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Zilar', item: `${origin}/` },
      { '@type': 'ListItem', position: 2, name: 'Price Guides', item: `${origin}/price` },
      { '@type': 'ListItem', position: 3, name: productName, item: canonicalUrl },
    ],
  };

  const related =
    relatedGuides.length > 0
      ? relatedGuides
      : rankRelatedGuides({ slug, productName, brand, category });

  const makeScanHref = (condition, mode = 'check') =>
    `/?${new URLSearchParams({ q: productName, currency, condition, mode }).toString()}`;

  const newScanHref = makeScanHref('new', 'check');
  const refurbScanHref = makeScanHref('refurbished', 'best');
  const usedScanHref = makeScanHref('used', 'best');
  const bestHref = makeScanHref('new', 'best');

  const updatedLabel = hasLiveData && lastUpdatedIso
    ? `Live market snapshot · Updated ${new Date(lastUpdatedIso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
    : 'Global reference benchmark · Open Zilar for today’s live retail & marketplace listings';

  const newBadgeLabel =
    rangeSource === 'derived_from_listings'
      ? `From ${listings.length} live listing${listings.length === 1 ? '' : 's'}`
      : hasLiveMarketScan
        ? 'Recent market scans'
        : 'Retail benchmark';

  const showFxWarning = currency !== 'USD' && !hasNativeCurrencyData;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta name="robots" content="${indexable ? 'index, follow' : 'noindex, follow'}" />
  <meta property="og:type" content="${hasLiveData ? 'product' : 'website'}" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:image" content="${escapeHtml(origin)}/og-image.png?v=2" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="Zilar — Know if you're overpaying before you buy" />
  <meta property="og:site_name" content="Zilar" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="twitter:image" content="${escapeHtml(origin)}/og-image.png?v=2" />
  <link rel="icon" type="image/png" href="/favicon.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&family=IBM+Plex+Sans:wght@400;500;600&display=swap" rel="stylesheet" />
  ${themeBootScript()}
  <script type="application/ld+json">${safeJsonLd(productLd)}</script>
  <script type="application/ld+json">${safeJsonLd(faqLd)}</script>
  <script type="application/ld+json">${safeJsonLd(breadcrumbLd)}</script>
  <style>${baseStyles()}</style>
</head>
<body>
  <div class="wrap">
    <header class="topbar">
      <a href="/" class="brand"><img src="/logo.png" alt="" width="26" height="26" /><span>Zilar</span></a>
      <nav class="nav-links">
        <a href="/price" class="nav-link">All Guides</a>
        ${themeToggleButtonHtml()}
        <a href="${escapeHtml(newScanHref)}" class="cta-btn">Scan live stores</a>
      </nav>
    </header>

    <div class="crumbs"><a href="/">Home</a> / <a href="/price">Price Guides</a> / <span>${escapeHtml(productName)}</span></div>
    <div class="hero-head">
      ${
        productImage
          ? `<div class="hero-photo-wrap"><img src="${escapeHtml(productImage)}" alt="${escapeHtml(productName)} product photo" referrerpolicy="no-referrer" onerror="this.parentElement.remove()" /></div>`
          : ''
      }
      <div>
        <h1>${escapeHtml(productName)}</h1>
        <p class="subtitle">${escapeHtml(updatedLabel)}</p>
      </div>
    </div>

    <div class="currency-bar" id="currSwitcher" aria-label="Currency selector">
      ${SEO_CURRENCIES.map((c) => {
        const active = c.code === currency ? ' curr-btn--active' : '';
        return `<button type="button" class="curr-btn${active}" data-code="${escapeHtml(c.code)}">${escapeHtml(c.code)} (${escapeHtml(c.symbol)})</button>`;
      }).join('')}
    </div>

    <div id="fxNotice" class="notice" style="display:${showFxWarning ? 'block' : 'none'};">
      Showing a live FX-converted estimate from our USD benchmark. Local taxes, import duties, and stock levels affect street prices—run a live store scan below for exact local listings.
    </div>

    <div class="grid-3">
      <div class="card">
        <div class="card-label">New (<span class="active-curr">${escapeHtml(currency)}</span>)</div>
        <div id="rangeNew" class="range-val" data-scan-href="${escapeHtml(newScanHref)}">${
          newRange
            ? `${escapeHtml(formatMoney(newRange[0], currency))} – ${escapeHtml(formatMoney(newRange[1], currency))}`
            : `<a class="range-scan-link" data-cond="new" href="${escapeHtml(newScanHref)}">Scan new prices →</a>`
        }</div>
        <span id="badgeNew" class="badge${hasLiveMarketScan ? ' badge--live' : ''}">${escapeHtml(newBadgeLabel)}</span>
      </div>
      <div class="card">
        <div class="card-label">Refurbished (<span class="active-curr">${escapeHtml(currency)}</span>)</div>
        <div id="rangeRefurb" class="range-val" data-scan-href="${escapeHtml(refurbScanHref)}">${
          refurbRange
            ? `${escapeHtml(formatMoney(refurbRange[0], currency))} – ${escapeHtml(formatMoney(refurbRange[1], currency))}`
            : `<a class="range-scan-link" data-cond="refurbished" href="${escapeHtml(refurbScanHref)}">Scan refurb prices →</a>`
        }</div>
        <span class="badge">${refurbEstimated ? 'Estimated from new' : 'Certified / grade-A'}</span>
      </div>
      <div class="card">
        <div class="card-label">Used (<span class="active-curr">${escapeHtml(currency)}</span>)</div>
        <div id="rangeUsed" class="range-val" data-scan-href="${escapeHtml(usedScanHref)}">${
          usedRange
            ? `${escapeHtml(formatMoney(usedRange[0], currency))} – ${escapeHtml(formatMoney(usedRange[1], currency))}`
            : `<a class="range-scan-link" data-cond="used" href="${escapeHtml(usedScanHref)}">Scan used prices →</a>`
        }</div>
        <span class="badge">${usedRange ? 'Clean pre-owned' : 'Live pre-owned check'}</span>
      </div>
    </div>

    <section class="calc-box">
      <div class="card-label">Seller Quote Checker</div>
      <strong>Got a quote for ${escapeHtml(productName)}?</strong>
      <div class="calc-row">
        <input id="quoteInput" class="calc-input" type="number" min="1" step="any" placeholder="Asking price in ${escapeHtml(currency)}" />
        <select id="quoteCond" class="calc-select" style="max-width:165px;">
          <option value="new">New</option>
          <option value="refurbished">Refurbished</option>
          <option value="used">Used</option>
        </select>
        <button id="checkQuoteBtn" class="cta-btn" type="button">Check quote</button>
      </div>
      <div id="quoteResult" class="calc-result"></div>
      <div class="calc-actions">
        <a id="liveScanLink" href="${escapeHtml(newScanHref)}" class="cta-btn">Check live stores on Zilar →</a>
        <a id="bestPriceLink" href="${escapeHtml(bestHref)}" class="secondary-link">Find lowest live price instead →</a>
      </div>
    </section>

    ${
      specs.length > 0
        ? `<section class="card">
            <h2>Key Specifications</h2>
            <div class="specs-grid">
              ${specs
                .map(
                  (s) => `<div class="spec-chip">
                    <div class="spec-k">${escapeHtml(s.label)}</div>
                    <div class="spec-v">${escapeHtml(s.value)}</div>
                  </div>`
                )
                .join('')}
            </div>
          </section>`
        : ''
    }

    <section class="card">
      <h2>Before you pay: ${escapeHtml(headingCat)} inspection checklist</h2>
      <ul class="checklist">
        ${catGuide.checks.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}
      </ul>
    </section>

    ${
      listings.length > 0
        ? `<section class="card">
            <div class="card-label">Recent Live Store Listings</div>
            ${listings
              .map(
                (l) => `<div class="list-row">
                  <span>${escapeHtml(l.name)}</span>
                  <span><strong>${escapeHtml(l.formattedPrice)}</strong>${l.url ? ` · <a href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">View</a>` : ''}</span>
                </div>`
              )
              .join('')}
          </section>`
        : ''
    }

    ${
      communityRows.length > 0
        ? `<section class="card">
            <div class="card-label">Buyer-Submitted Prices</div>
            ${communityRows
              .map((r) => {
                const place = [r.city, r.country].filter(Boolean).join(', ') || 'Verified buyer';
                return `<div class="list-row">
                  <span>${escapeHtml(place)}</span>
                  <strong>${escapeHtml(formatMoney(Number(r.price_paid), String(r.currency || 'USD').toUpperCase()))}</strong>
                </div>`;
              })
              .join('')}
          </section>`
        : ''
    }

    <section class="card">
      <h2>Frequently Asked Questions</h2>
      <details open>
        <summary>Why do ${escapeHtml(productName)} prices differ across stores and regions?</summary>
        <p>${escapeHtml(priceVarianceAnswer)}</p>
      </details>
      <details>
        <summary>How does Zilar verify whether a seller is overcharging?</summary>
        <p>Use the quote checker above for an instant benchmark check, or open Zilar with a photo, screenshot, or product link. Zilar searches live online stores and buyer-reported prices to show where your quote sits.</p>
      </details>
    </section>

    ${
      nativeCurrencies.filter((c) => c !== 'USD').length > 0
        ? `<section class="card">
            <div class="card-label">Verified Local Currency Snapshots</div>
            <div class="related-grid">
              ${nativeCurrencies
                .filter((c) => c !== 'USD')
                .map(
                  (c) => `<a class="related-link" href="/price/${escapeHtml(slug)}/${escapeHtml(c.toLowerCase())}">${escapeHtml(productName)} in ${escapeHtml(c)}</a>`
                )
                .join('')}
            </div>
          </section>`
        : ''
    }

    <section>
      <div class="card-label" style="margin-bottom:10px;">Related Price Guides</div>
      <div class="related-grid">
        ${related
          .map((r) => `<a class="related-link" href="/price/${escapeHtml(r.slug)}">${escapeHtml(r.name)}</a>`)
          .join('')}
      </div>
    </section>

    <footer class="footer">
      <span>Zilar — instant fair-price verdict before you pay.</span>
      <span><a href="/">Scanner</a> · <a href="/price">All Price Guides</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/sitemap.xml">Sitemap</a></span>
    </footer>
  </div>

  ${themeToggleScript()}
  <script>
    (function() {
      var usdRates = ${safeJsonLd(usdRates)};
      var symbols = ${safeJsonLd(Object.fromEntries(SEO_CURRENCIES.map((c) => [c.code, c.symbol])))};
      var nativeSet = ${safeJsonLd(nativeCurrencies)};
      var usdPairs = {
        new: ${safeJsonLd(newUsd)},
        refurbished: ${safeJsonLd(refurbUsd)},
        used: ${safeJsonLd(usedUsd)}
      };
      var currency = ${safeJsonLd(currency)};
      var productName = ${safeJsonLd(productName)};
      var hasLiveMarketScan = ${safeJsonLd(hasLiveMarketScan)};

      var quoteInput = document.getElementById('quoteInput');
      var quoteCond = document.getElementById('quoteCond');
      var checkBtn = document.getElementById('checkQuoteBtn');
      var resultEl = document.getElementById('quoteResult');
      var liveLink = document.getElementById('liveScanLink');
      var bestLink = document.getElementById('bestPriceLink');
      var fxNotice = document.getElementById('fxNotice');
      var badgeNew = document.getElementById('badgeNew');
      var rangeEls = {
        new: document.getElementById('rangeNew'),
        refurbished: document.getElementById('rangeRefurb'),
        used: document.getElementById('rangeUsed')
      };
      var currBtns = Array.from(document.querySelectorAll('#currSwitcher .curr-btn'));

      function niceRound(amount, code) {
        if (!Number.isFinite(amount)) return null;
        if (code === 'NGN' && amount > 10000) return Math.round(amount / 1000) * 1000;
        if (amount >= 500) return Math.round(amount);
        return Math.round(amount * 100) / 100;
      }

      function fmt(amount, code) {
        var sym = symbols[code] || (code + ' ');
        var dec = amount >= 100 || ['NGN','KES','INR'].indexOf(code) !== -1 ? 0 : 2;
        var val = dec === 0 ? Math.round(amount) : Math.round(amount * 100) / 100;
        return sym + val.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
      }

      function getRangeFor(condKey) {
        var pair = usdPairs[condKey];
        if (!pair) return null;
        var rate = usdRates[currency] || 1;
        return [niceRound(pair[0] * rate, currency), niceRound(pair[1] * rate, currency)];
      }

      function updateLinks() {
        var scanParams = new URLSearchParams({
          q: productName,
          currency: currency,
          condition: quoteCond.value,
          mode: 'check'
        });
        if (quoteInput.value.trim()) scanParams.set('price', quoteInput.value.trim());
        liveLink.href = '/?' + scanParams.toString();

        var bestParams = new URLSearchParams({
          q: productName,
          currency: currency,
          condition: quoteCond.value,
          mode: 'best'
        });
        bestLink.href = '/?' + bestParams.toString();
      }

      function renderCurrencyState(nextCurr) {
        currency = nextCurr;
        currBtns.forEach(function(b){ b.classList.toggle('curr-btn--active', b.dataset.code === currency); });
        document.querySelectorAll('.active-curr').forEach(function(el){ el.textContent = currency; });
        quoteInput.placeholder = 'Asking price in ' + currency;

        ['new', 'refurbished', 'used'].forEach(function(condKey){
          var r = getRangeFor(condKey);
          var el = rangeEls[condKey];
          if (!el) return;
          if (r) {
            el.textContent = fmt(r[0], currency) + ' – ' + fmt(r[1], currency);
          } else {
            var scanHref = el.getAttribute('data-scan-href');
            if (!scanHref) el.textContent = 'Scan live stores';
          }
        });

        var isNative = currency === 'USD' || nativeSet.indexOf(currency) !== -1;
        fxNotice.style.display = !isNative ? 'block' : 'none';
        if (badgeNew) {
          badgeNew.textContent = hasLiveMarketScan
            ? (isNative ? 'Recent market scans' : 'Recent scan (FX converted)')
            : (currency === 'USD' ? 'Global USD benchmark' : 'FX-converted benchmark');
        }

        updateLinks();
        if (quoteInput.value.trim()) evaluateQuote();
      }

      function evaluateQuote() {
        updateLinks();
        var val = parseFloat(quoteInput.value);
        if (!Number.isFinite(val) || val <= 0) {
          resultEl.className = 'calc-result warn';
          resultEl.textContent = 'Enter a positive asking price to compare against the range.';
          return;
        }
        var range = getRangeFor(quoteCond.value) || getRangeFor('new') || getRangeFor('used');
        if (!range) {
          resultEl.className = 'calc-result warn';
          resultEl.textContent = 'Open "Check live stores on Zilar" below for a live-listing verdict.';
          return;
        }
        var low = range[0];
        var high = range[1];
        if (val <= low) {
          var pct = low > 0 ? Math.round(((low - val) / low) * 100) : 0;
          resultEl.className = 'calc-result good';
          resultEl.textContent = 'Looks like a good deal' + (pct > 0 ? ' (~' + pct + '% below benchmark low)' : '') + '. Verify seller authenticity and run a live store scan below.';
        } else if (val <= high) {
          resultEl.className = 'calc-result good';
          resultEl.textContent = 'Fair range — this quote sits inside the expected ' + quoteCond.value + ' market band.';
        } else {
          var overPct = high > 0 ? Math.round(((val - high) / high) * 100) : 0;
          resultEl.className = overPct <= 15 ? 'calc-result warn' : 'calc-result bad';
          resultEl.textContent = (overPct <= 15 ? 'Slightly high' : 'Likely overpriced') + ' (~' + overPct + '% above benchmark). Run a live store scan below to confirm today’s street prices.';
        }
      }

      currBtns.forEach(function(btn){
        btn.addEventListener('click', function(){
          if (btn.dataset.code) renderCurrencyState(btn.dataset.code);
        });
      });

      checkBtn.addEventListener('click', evaluateQuote);
      quoteInput.addEventListener('input', updateLinks);
      quoteCond.addEventListener('change', function() {
        if (quoteInput.value.trim()) evaluateQuote();
        else updateLinks();
      });
    })();
  </script>
</body>
</html>`;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).send('Method not allowed');
  }

  const origin = resolveOrigin(req);
  const rawSlug = req.query?.slug ?? req.params?.slug ?? '';
  const slug = cleanSlug(rawSlug);
  const rawCurrencyInput = String(req.query?.currency ?? req.params?.currency ?? '').trim();
  const upperCurrency = rawCurrencyInput.toUpperCase();

  try {
    if (!slug) {
      const html = await renderDirectoryPage(req, origin);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
      return res.status(200).send(html);
    }

    // Avoid `/price/:slug/usd` duplicating `/price/:slug`, and reject unknown currency codes.
    if (upperCurrency === 'USD') {
      return res.redirect(301, `/price/${slug}`);
    }
    if (upperCurrency && !SEO_CURRENCY_MAP.has(upperCurrency)) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res
        .status(404)
        .send(
          `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="robots" content="noindex"><title>Currency guide not found — Zilar</title>${themeBootScript()}<style>${baseStyles()}</style></head><body><div class="wrap"><h1>Currency not supported here</h1><p class="subtitle">View this product guide in USD or switch currencies on the main guide page.</p><a href="/price/${escapeHtml(slug)}" class="cta-btn">Open guide →</a></div></body></html>`
        );
    }

    const currency = upperCurrency || 'USD';
    const guide = await fetchProductGuideData(slug, currency);
    if (!guide) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res
        .status(404)
        .send(
          `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="robots" content="noindex"><title>Price guide not found — Zilar</title>${themeBootScript()}<style>${baseStyles()}</style></head><body><div class="wrap"><h1>Price guide not found</h1><p class="subtitle">We don't have a saved price guide for that item yet.</p><a href="/" class="cta-btn">Check its live price on Zilar →</a> <a href="/price" class="secondary-link" style="margin-left:12px;">Browse all guides</a></div></body></html>`
        );
    }

    const html = renderProductPage(guide, origin);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
    return res.status(200).send(html);
  } catch (err) {
    console.error('price-page error:', err?.message || err);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(500).send('Unable to load price guide right now.');
  }
}
