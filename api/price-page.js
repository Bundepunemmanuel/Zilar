import { getSupabaseClient } from './_lib/supabase.js';
import {
  SEO_STARTER_CATALOG,
  SEO_STARTER_BY_SLUG,
  SEO_CURRENCIES,
  SEO_CURRENCY_MAP,
  getUsdExchangeRate,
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
  const proto = String(req.headers['x-forwarded-proto'] || (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https'))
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
      --surface: #f7f7f8;
      --surface-2: #ffffff;
      --border: #e5e7eb;
      --ink: #111827;
      --ink-muted: #6b7280;
      --accent: #7c5cd6;
      --accent-dark: #6847c7;
      --good-bg: #ecfdf5;
      --good-ink: #065f46;
      --warn-bg: #fef3c7;
      --warn-ink: #92400e;
      --bad-bg: #fef2f2;
      --bad-ink: #991b1b;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0f1115;
        --surface: #171a21;
        --surface-2: #1c2029;
        --border: #2a2f3a;
        --ink: #f3f4f6;
        --ink-muted: #9ca3af;
        --good-bg: rgba(16, 185, 129, 0.14);
        --good-ink: #6ee7b7;
        --warn-bg: rgba(245, 158, 11, 0.14);
        --warn-ink: #fcd34d;
        --bad-bg: rgba(239, 68, 68, 0.14);
        --bad-ink: #fca5a5;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: var(--bg);
      color: var(--ink);
      line-height: 1.5;
    }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .wrap { max-width: 820px; margin: 0 auto; padding: 20px 16px 56px; }
    .topbar {
      display: flex; align-items: center; justify-content: space-between;
      gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--border); margin-bottom: 20px;
    }
    .brand { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; font-size: 18px; color: var(--ink); }
    .brand:hover { text-decoration: none; }
    .nav-links { display: flex; align-items: center; gap: 14px; font-size: 14px; }
    .cta-pill {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      background: var(--accent); color: #fff; font-weight: 600; font-size: 14px;
      padding: 9px 16px; border-radius: 10px; border: 0; cursor: pointer;
    }
    .cta-pill:hover { background: var(--accent-dark); text-decoration: none; }
    .crumbs { font-size: 13px; color: var(--ink-muted); margin-bottom: 12px; }
    h1 { font-family: 'Space Grotesk', sans-serif; font-size: clamp(24px, 4vw, 34px); line-height: 1.15; margin: 0 0 10px; }
    .subtitle { color: var(--ink-muted); font-size: 15px; margin: 0 0 18px; }
    .currency-bar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; }
    .curr-link {
      font-size: 13px; font-weight: 600; padding: 6px 11px; border-radius: 8px;
      background: var(--surface); border: 1px solid var(--border); color: var(--ink);
    }
    .curr-link--active { background: var(--ink); color: var(--bg); border-color: var(--ink); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; margin-bottom: 20px; }
    .card {
      background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
      padding: 18px; margin-bottom: 16px;
    }
    .card-label { font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--ink-muted); font-weight: 600; margin-bottom: 6px; }
    .range-val { font-family: 'Space Grotesk', sans-serif; font-size: 24px; font-weight: 700; margin-bottom: 4px; }
    .badge { display: inline-block; font-size: 12px; padding: 3px 8px; border-radius: 6px; background: var(--surface-2); border: 1px solid var(--border); color: var(--ink-muted); }
    .calc-box { background: var(--surface-2); border: 1.5px solid var(--border); border-radius: 14px; padding: 20px; margin-bottom: 22px; }
    .calc-row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
    .calc-input, .calc-select {
      flex: 1; min-width: 140px; padding: 11px 12px; font-size: 15px; border-radius: 10px;
      border: 1px solid var(--border); background: var(--bg); color: var(--ink);
    }
    .calc-result { margin-top: 14px; padding: 12px 14px; border-radius: 10px; font-size: 14px; font-weight: 500; display: none; }
    .calc-result.good { background: var(--good-bg); color: var(--good-ink); display: block; }
    .calc-result.warn { background: var(--warn-bg); color: var(--warn-ink); display: block; }
    .calc-result.bad { background: var(--bad-bg); color: var(--bad-ink); display: block; }
    .list-row {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      padding: 12px 0; border-bottom: 1px solid var(--border); font-size: 14px;
    }
    .list-row:last-child { border-bottom: 0; }
    .directory-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
    .dir-card {
      display: block; padding: 14px; border-radius: 12px; background: var(--surface);
      border: 1px solid var(--border); color: var(--ink);
    }
    .dir-card:hover { border-color: var(--accent); text-decoration: none; }
    .dir-cat { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--ink-muted); margin-bottom: 4px; }
    .dir-name { font-weight: 600; font-size: 15px; margin-bottom: 6px; }
    .dir-price { font-size: 13px; color: var(--ink-muted); }
    .related-grid { display: flex; flex-wrap: wrap; gap: 8px; }
    .related-link {
      font-size: 13px; padding: 7px 12px; border-radius: 8px;
      background: var(--surface); border: 1px solid var(--border); color: var(--ink);
    }
    details { border-bottom: 1px solid var(--border); padding: 12px 0; }
    summary { font-weight: 600; cursor: pointer; font-size: 15px; }
    details p { margin: 8px 0 0; color: var(--ink-muted); font-size: 14px; }
    .footer { margin-top: 32px; padding-top: 18px; border-top: 1px solid var(--border); font-size: 13px; color: var(--ink-muted); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; }
  `;
}

async function fetchProductGuideData(slug, targetCurrency) {
  const starter = SEO_STARTER_BY_SLUG.get(slug) || null;
  const supabase = getSupabaseClient();

  let dbProduct = null;
  let cachedRows = [];
  let communityRows = [];

  if (supabase) {
    try {
      const { data: prod } = await supabase
        .from('products')
        .select('id, canonical_slug, canonical_name, brand, scan_count, updated_at')
        .eq('canonical_slug', slug)
        .maybeSingle();

      if (prod?.id) {
        dbProduct = prod;
        const [{ data: cacheData }, { data: priceData }] = await Promise.all([
          supabase
            .from('market_price_cache')
            .select('condition, currency, payload_json, fetched_at')
            .eq('product_id', prod.id)
            .order('fetched_at', { ascending: false })
            .limit(6),
          supabase
            .from('crowdsourced_prices')
            .select('price_paid, currency, city, country, created_at')
            .eq('product_id', prod.id)
            .eq('flagged', false)
            .order('created_at', { ascending: false })
            .limit(8),
        ]);
        cachedRows = Array.isArray(cacheData) ? cacheData : [];
        communityRows = Array.isArray(priceData) ? priceData : [];
      }
    } catch {
      // Fail open so SEO starter pages still render even if optional columns/tables differ
    }
  }

  if (!starter && !dbProduct) {
    return null;
  }

  const productName = dbProduct?.canonical_name || starter?.name;
  const brand = dbProduct?.brand || starter?.brand || null;
  const category = starter?.category || 'Products';

  let liveNewRange = null;
  let liveUsedRange = null;
  let listings = [];
  let lastUpdatedIso = dbProduct?.updated_at || null;

  for (const row of cachedRows) {
    const snap = row?.payload_json || {};
    if (!lastUpdatedIso || (row.fetched_at && row.fetched_at > lastUpdatedIso)) {
      lastUpdatedIso = row.fetched_at;
    }
    if (Array.isArray(snap.raw_sources) && listings.length === 0) {
      listings = snap.raw_sources.slice(0, 5);
    }
    if (snap.raw_fair_low != null && snap.raw_fair_high != null) {
      const rate = await getRateToTarget(snap.raw_fair_currency || row.currency, targetCurrency);
      if (rate) {
        const low = roundNiceAmount(snap.raw_fair_low * rate, targetCurrency);
        const high = roundNiceAmount(snap.raw_fair_high * rate, targetCurrency);
        if (row.condition === 'used' && !liveUsedRange) liveUsedRange = [low, high];
        if (row.condition === 'new' && !liveNewRange) liveNewRange = [low, high];
      }
    }
  }

  // Convert raw listings to targetCurrency for display
  const convertedListings = [];
  for (const item of listings) {
    const rawNum = Number(item?.price);
    if (!Number.isFinite(rawNum) || rawNum <= 0) continue;
    const srcCurr = String(item.source_currency || 'USD').toUpperCase();
    const rate = await getRateToTarget(srcCurr, targetCurrency);
    const convertedPrice = rate ? roundNiceAmount(rawNum * rate, targetCurrency) : rawNum;
    const usedCurr = rate ? targetCurrency : srcCurr;
    convertedListings.push({
      name: item.name || 'Retail listing',
      url: item.url || '',
      formattedPrice: formatMoney(convertedPrice, usedCurr),
    });
  }

  // Seeded starter ranges converted to targetCurrency as baseline/reference when no live scan yet
  let refNewRange = null;
  let refUsedRange = null;
  if (starter) {
    const usdRate = await getUsdExchangeRate(targetCurrency);
    if (usdRate) {
      if (starter.newUsd) {
        refNewRange = [
          roundNiceAmount(starter.newUsd[0] * usdRate, targetCurrency),
          roundNiceAmount(starter.newUsd[1] * usdRate, targetCurrency),
        ];
      }
      if (starter.usedUsd) {
        refUsedRange = [
          roundNiceAmount(starter.usedUsd[0] * usdRate, targetCurrency),
          roundNiceAmount(starter.usedUsd[1] * usdRate, targetCurrency),
        ];
      }
    }
  }

  const newRange = liveNewRange || refNewRange;
  const usedRange = liveUsedRange || refUsedRange;
  const hasLiveData = Boolean(liveNewRange || liveUsedRange || convertedListings.length > 0 || communityRows.length > 0);
  const indexable = Boolean(starter || hasLiveData || (dbProduct?.scan_count || 0) >= 2);

  return {
    slug,
    productName,
    brand,
    category,
    currency: targetCurrency,
    newRange,
    usedRange,
    listings: convertedListings,
    communityRows,
    scanCount: dbProduct?.scan_count || 0,
    hasLiveData,
    indexable,
    lastUpdatedIso,
  };
}

async function renderDirectoryPage(req, origin) {
  const supabase = getSupabaseClient();
  let extraProducts = [];
  if (supabase) {
    try {
      const { data } = await supabase
        .from('products')
        .select('canonical_slug, canonical_name, brand, scan_count')
        .gte('scan_count', 2)
        .order('scan_count', { ascending: false })
        .limit(60);
      if (Array.isArray(data)) extraProducts = data;
    } catch {
      // Ignore optional DB read issues
    }
  }

  const usdToNgn = await getUsdExchangeRate('NGN');
  const seen = new Set();
  const cards = [];

  for (const item of SEO_STARTER_CATALOG) {
    seen.add(item.slug);
    const usdStr = `${formatMoney(item.newUsd[0], 'USD')} – ${formatMoney(item.newUsd[1], 'USD')}`;
    const ngnLow = usdToNgn ? roundNiceAmount(item.newUsd[0] * usdToNgn, 'NGN') : null;
    const ngnStr = ngnLow ? ` · from ${formatMoney(ngnLow, 'NGN')}` : '';
    cards.push({
      slug: item.slug,
      name: item.name,
      category: item.category,
      priceHint: `${usdStr}${ngnStr}`,
    });
  }

  for (const p of extraProducts) {
    if (!p?.canonical_slug || seen.has(p.canonical_slug)) continue;
    seen.add(p.canonical_slug);
    cards.push({
      slug: p.canonical_slug,
      name: p.canonical_name,
      category: p.brand || 'Community Scanned',
      priceHint: `${p.scan_count} live price checks`,
    });
  }

  const canonicalUrl = `${origin}/price`;
  const title = 'Product Fair Price Guides — Check Before You Buy | Zilar';
  const description =
    'Browse fair market price ranges for phones, laptops, headphones, consoles, and sneakers in USD, NGN, GBP, and EUR before paying a seller.';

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
  <meta property="og:image" content="${escapeHtml(origin)}/og-image.png" />
  <meta property="og:site_name" content="Zilar" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <link rel="icon" type="image/png" href="/favicon.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&family=IBM+Plex+Sans:wght@400;500;600&display=swap" rel="stylesheet" />
  <style>${baseStyles()}</style>
</head>
<body>
  <div class="wrap">
    <header class="topbar">
      <a href="/" class="brand"><img src="/logo.png" alt="" width="26" height="26" /><span>Zilar</span></a>
      <nav class="nav-links">
        <a href="/price">Price Guides</a>
        <a href="/" class="cta-pill">Check any product</a>
      </nav>
    </header>
    <h1>Fair Price Guides</h1>
    <p class="subtitle">Check typical new and used market prices before negotiating with a seller — or open any item in Zilar to search today's live store listings.</p>
    <input id="filterInput" class="calc-input" style="width:100%; margin-bottom:18px;" type="search" placeholder="Search phones, laptops, headphones, consoles, sneakers..." aria-label="Filter products" />
    <div class="directory-grid" id="dirGrid">
      ${cards
        .map(
          (c) => `<a class="dir-card" href="/price/${escapeHtml(c.slug)}" data-name="${escapeHtml(c.name.toLowerCase())} ${escapeHtml(c.category.toLowerCase())}">
            <div class="dir-cat">${escapeHtml(c.category)}</div>
            <div class="dir-name">${escapeHtml(c.name)}</div>
            <div class="dir-price">${escapeHtml(c.priceHint)}</div>
          </a>`
        )
        .join('')}
    </div>
    <footer class="footer">
      <span>Zilar — know if you're overpaying before you buy.</span>
      <span><a href="/">Open Price Scanner</a> · <a href="/sitemap.xml">Sitemap</a></span>
    </footer>
  </div>
  <script>
    const inp = document.getElementById('filterInput');
    const cards = Array.from(document.querySelectorAll('#dirGrid .dir-card'));
    inp.addEventListener('input', () => {
      const q = inp.value.trim().toLowerCase();
      cards.forEach((el) => {
        el.style.display = !q || el.dataset.name.includes(q) ? '' : 'none';
      });
    });
  </script>
</body>
</html>`;
}

function renderProductPage(guide, origin) {
  const {
    slug,
    productName,
    brand,
    category,
    currency,
    newRange,
    usedRange,
    listings,
    communityRows,
    hasLiveData,
    indexable,
    lastUpdatedIso,
  } = guide;

  const canonicalUrl =
    currency === 'USD' ? `${origin}/price/${slug}` : `${origin}/price/${slug}/${currency.toLowerCase()}`;
  const title = `${productName} Fair Price in ${currency} — Zilar`;
  const rangeSnippet = newRange
    ? `${formatMoney(newRange[0], currency)}–${formatMoney(newRange[1], currency)}`
    : 'live market range';
  const description = `Fair market price for ${productName} in ${currency} (${rangeSnippet}). Enter a seller's asking price to check if it's a good deal or overpriced on Zilar.`;

  const primaryRange = newRange || usedRange;
  const productLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: productName,
    category,
    ...(brand ? { brand: { '@type': 'Brand', name: brand } } : {}),
    ...(primaryRange
      ? {
          offers: {
            '@type': 'AggregateOffer',
            priceCurrency: currency,
            lowPrice: String(primaryRange[0]),
            highPrice: String(primaryRange[1]),
            offerCount: Math.max(listings.length, 3),
          },
        }
      : {}),
  };

  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: `What is a fair price for ${productName} in ${currency}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: newRange
            ? `A typical fair retail range for a new ${productName} is ${formatMoney(newRange[0], currency)} to ${formatMoney(newRange[1], currency)}${usedRange ? `, while a clean used unit generally runs around ${formatMoney(usedRange[0], currency)} to ${formatMoney(usedRange[1], currency)}` : ''}.`
            : `Run a live check on Zilar to compare today's real store listings for ${productName} in ${currency}.`,
        },
      },
      {
        '@type': 'Question',
        name: `How do I know if a seller is overcharging for ${productName}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `Enter the seller's asking price above or paste the seller's link/photo into Zilar. Zilar compares their price against live retail and marketplace listings to flag overpriced quotes immediately.`,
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

  const related = SEO_STARTER_CATALOG.filter((item) => item.slug !== slug)
    .sort((a, b) => (a.category === category ? -1 : 1) - (b.category === category ? -1 : 1))
    .slice(0, 10);

  const scanLinkParams = new URLSearchParams({
    q: productName,
    currency,
    condition: 'new',
    mode: 'check',
  });
  const bestLinkParams = new URLSearchParams({
    q: productName,
    currency,
    condition: 'new',
    mode: 'best',
  });

  const updatedLabel = lastUpdatedIso
    ? `Live market snapshot · Updated ${new Date(lastUpdatedIso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
    : 'Reference market guide · Tap Check Live Stores for today’s exact prices';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta name="robots" content="${indexable ? 'index, follow' : 'noindex, follow'}" />
  <meta property="og:type" content="product" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:image" content="${escapeHtml(origin)}/og-image.png" />
  <meta property="og:site_name" content="Zilar" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <link rel="icon" type="image/png" href="/favicon.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&family=IBM+Plex+Sans:wght@400;500;600&display=swap" rel="stylesheet" />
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
        <a href="/price">All Price Guides</a>
        <a href="/?${escapeHtml(bestLinkParams.toString())}" class="cta-pill">Find Best Live Price</a>
      </nav>
    </header>

    <div class="crumbs"><a href="/">Home</a> / <a href="/price">Price Guides</a> / <span>${escapeHtml(productName)}</span></div>
    <h1>${escapeHtml(productName)} Price in ${escapeHtml(currency)}</h1>
    <p class="subtitle">${escapeHtml(updatedLabel)}</p>

    <div class="currency-bar" aria-label="Switch currency">
      ${SEO_CURRENCIES.map((c) => {
        const href = c.code === 'USD' ? `/price/${slug}` : `/price/${slug}/${c.code.toLowerCase()}`;
        const active = c.code === currency ? ' curr-link--active' : '';
        return `<a class="curr-link${active}" href="${escapeHtml(href)}">${escapeHtml(c.code)} (${escapeHtml(c.symbol)})</a>`;
      }).join('')}
    </div>

    <div class="grid">
      <div class="card">
        <div class="card-label">Brand New Fair Range (${escapeHtml(currency)})</div>
        <div class="range-val">${newRange ? `${escapeHtml(formatMoney(newRange[0], currency))} – ${escapeHtml(formatMoney(newRange[1], currency))}` : 'Check live listings'}</div>
        <span class="badge">${hasLiveData ? 'Based on recent market scans' : 'Typical retail benchmark'}</span>
      </div>
      <div class="card">
        <div class="card-label">Used / Pre-Owned Range (${escapeHtml(currency)})</div>
        <div class="range-val">${usedRange ? `${escapeHtml(formatMoney(usedRange[0], currency))} – ${escapeHtml(formatMoney(usedRange[1], currency))}` : 'Run live used check'}</div>
        <span class="badge">Depends on battery, storage & condition</span>
      </div>
    </div>

    <section class="calc-box">
      <div class="card-label">Interactive Seller Quote Checker</div>
      <strong>Got a seller's asking price for ${escapeHtml(productName)}?</strong>
      <div class="calc-row">
        <input id="quoteInput" class="calc-input" type="number" min="1" step="any" placeholder="Enter asking price in ${escapeHtml(currency)}" />
        <select id="quoteCond" class="calc-select" style="max-width:160px;">
          <option value="new">New</option>
          <option value="used">Used</option>
        </select>
        <button id="checkQuoteBtn" class="cta-pill" type="button">Check deal</button>
      </div>
      <div id="quoteResult" class="calc-result"></div>
      <div style="margin-top:14px; display:flex; flex-wrap:wrap; gap:10px;">
        <a id="liveScanLink" href="/?${escapeHtml(scanLinkParams.toString())}" class="cta-pill">Check live stores on Zilar →</a>
        <a href="/?${escapeHtml(bestLinkParams.toString())}" class="curr-link" style="padding:9px 14px;">Search cheapest listings now</a>
      </div>
    </section>

    ${
      listings.length > 0
        ? `<section class="card">
            <div class="card-label">Recent Verified Store Listings</div>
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
            <div class="card-label">Buyer-Submitted Street Prices</div>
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
      <div class="card-label">Frequently Asked Questions</div>
      <details open>
        <summary>What is a fair price for ${escapeHtml(productName)} in ${escapeHtml(currency)}?</summary>
        <p>${
          newRange
            ? `Most fair listings for a new ${escapeHtml(productName)} fall between ${escapeHtml(formatMoney(newRange[0], currency))} and ${escapeHtml(formatMoney(newRange[1], currency))}${usedRange ? `, while clean pre-owned units typically range around ${escapeHtml(formatMoney(usedRange[0], currency))} to ${escapeHtml(formatMoney(usedRange[1], currency))}` : ''}.`
            : `Tap "Check live stores on Zilar" above to pull current marketplace listings in ${escapeHtml(currency)}.`
        }</p>
      </details>
      <details>
        <summary>How can I verify a vendor's price from Instagram, WhatsApp, or Jiji?</summary>
        <p>Take a photo, screenshot, or copy the product link into Zilar. Zilar identifies the exact model and compares the asking price against live listings globally and locally in seconds.</p>
      </details>
    </section>

    <section>
      <div class="card-label" style="margin-bottom:10px;">Check Other Popular Products</div>
      <div class="related-grid">
        ${related
          .map(
            (r) => `<a class="related-link" href="/price/${escapeHtml(r.slug)}${currency !== 'USD' ? `/${currency.toLowerCase()}` : ''}">${escapeHtml(r.name)}</a>`
          )
          .join('')}
      </div>
    </section>

    <footer class="footer">
      <span>Zilar — instant fair-price verdict before you pay.</span>
      <span><a href="/">Scanner</a> · <a href="/price">All Price Guides</a> · <a href="/sitemap.xml">Sitemap</a></span>
    </footer>
  </div>

  <script>
    (function() {
      const newRange = ${safeJsonLd(newRange)};
      const usedRange = ${safeJsonLd(usedRange)};
      const currency = ${safeJsonLd(currency)};
      const productName = ${safeJsonLd(productName)};
      const quoteInput = document.getElementById('quoteInput');
      const quoteCond = document.getElementById('quoteCond');
      const checkBtn = document.getElementById('checkQuoteBtn');
      const resultEl = document.getElementById('quoteResult');
      const liveLink = document.getElementById('liveScanLink');

      function updateLiveLink() {
        const params = new URLSearchParams({
          q: productName,
          currency: currency,
          condition: quoteCond.value,
          mode: 'check',
        });
        if (quoteInput.value.trim()) params.set('price', quoteInput.value.trim());
        liveLink.href = '/?' + params.toString();
      }

      function evaluateQuote() {
        updateLiveLink();
        const val = parseFloat(quoteInput.value);
        if (!Number.isFinite(val) || val <= 0) {
          resultEl.className = 'calc-result warn';
          resultEl.textContent = 'Enter a positive asking price to compare against the fair range.';
          return;
        }
        const range = quoteCond.value === 'used' ? (usedRange || newRange) : (newRange || usedRange);
        if (!range) {
          resultEl.className = 'calc-result warn';
          resultEl.textContent = 'Tap "Check live stores on Zilar" below for an exact live-listing verdict.';
          return;
        }
        const [low, high] = range;
        if (val <= low) {
          const pct = low > 0 ? Math.round(((low - val) / low) * 100) : 0;
          resultEl.className = 'calc-result good';
          resultEl.textContent = 'Good deal' + (pct > 0 ? ' (~' + pct + '% below typical market low)' : '') + ' — double-check seller authenticity and run a live store scan below.';
        } else if (val <= high) {
          resultEl.className = 'calc-result good';
          resultEl.textContent = 'Fair price — this quote sits right inside the expected market range.';
        } else {
          const overPct = high > 0 ? Math.round(((val - high) / high) * 100) : 0;
          resultEl.className = overPct <= 15 ? 'calc-result warn' : 'calc-result bad';
          resultEl.textContent = (overPct <= 15 ? 'Slightly high' : 'Likely overpriced') + ' (~' + overPct + '% above typical range). Run a live scan below to find cheaper sellers.';
        }
      }

      checkBtn.addEventListener('click', evaluateQuote);
      quoteInput.addEventListener('input', updateLiveLink);
      quoteCond.addEventListener('change', () => {
        if (quoteInput.value.trim()) evaluateQuote();
        else updateLiveLink();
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
  const rawCurrency = String(req.query?.currency ?? req.params?.currency ?? 'USD').toUpperCase().trim();
  const currency = SEO_CURRENCY_MAP.has(rawCurrency) ? rawCurrency : 'USD';

  try {
    if (!slug) {
      const html = await renderDirectoryPage(req, origin);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, s-maxage=43200, stale-while-revalidate=604800');
      return res.status(200).send(html);
    }

    const guide = await fetchProductGuideData(slug, currency);
    if (!guide) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res
        .status(404)
        .send(
          `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="robots" content="noindex"><title>Price guide not found — Zilar</title><style>${baseStyles()}</style></head><body><div class="wrap"><h1>Price guide not found</h1><p class="subtitle">We don't have a saved price guide for that item yet.</p><a href="/" class="cta-pill">Check its live price on Zilar →</a> <a href="/price" class="curr-link" style="margin-left:8px;">Browse all guides</a></div></body></html>`
        );
    }

    const html = renderProductPage(guide, origin);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=43200, stale-while-revalidate=604800');
    return res.status(200).send(html);
  } catch (err) {
    console.error('price-page error:', err?.message || err);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(500).send('Unable to load price guide right now.');
  }
}
