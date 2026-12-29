import { GoogleGenAI } from '@google/genai';
import { hashIp, nextMidnightUTC, getModeCount, recordEvent } from './_lib/ipLimit.js';
import {
  sanitizeText,
  sanitizeShortText,
  sanitizeSpecs,
  mergeSpecs,
  sanitizeNames,
  IDENTIFICATION_CONFIDENCE_LEVELS,
  UNCERTAINTY_REASONS,
} from './_lib/sanitize.js';
import { recordScanResult } from './_lib/scanHistory.js';
import { getAuthenticatedUserFromRequest, isAdminUser } from './_lib/auth.js';
import { resolveCanonicalProductId } from './_lib/canonicalProduct.js';
import {
  buildMarketCacheKey,
  findCachedMarketScan,
  storeCachedMarketScan,
} from './_lib/marketCache.js';
import {
  getOrCreateReferralInfo,
  getReferralBonusToday,
  claimReferralCode,
  awardReferrerOnFirstScan,
} from './_lib/referrals.js';

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}
function getTavilyApiKey() {
  return process.env.TAVILY_API_KEY;
}
function getExaApiKey() {
  return process.env.EXA_API_KEY;
}
function getSerpApiKey() {
  return process.env.SERPAPI_API_KEY;
}

const FREE_SCAN_LIMIT = 3;
const MAX_ASKING_PRICE = 100_000_000; // sanity ceiling against fat-fingered input, not a real-world price cap

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error(`${label} timed out after ${ms}ms`);
        err.isTimeout = true;
        reject(err);
      }, ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

// ---------- Real, user-facing scan limit (also serves as basic abuse protection) ----------
// Counts ONLY 'check'/'best' rows — deliberately separate from identify.js's
// own, quiet ceiling on the identify step (see api/_lib/ipLimit.js and the
// comment on IDENTIFY_LIMIT there). This is the one number the UI shows
// ("2 of 3 free checks left"), and it's consumed only on a successful
// verdict here, never on identification alone — closing the wizard or
// switching versions never costs the user a real check.

// userId is optional — present for a signed-in request, null for an
// anonymous one. See getModeCount in ipLimit.js for why this changes which
// column the count actually follows.
async function getScanStatus({ ipHash, userId, isAdmin = false }) {
  const [count, bonusToday, referral] = await Promise.all([
    getModeCount({ ipHash, userId, modes: ['check', 'best'] }),
    isAdmin ? Promise.resolve(0) : getReferralBonusToday({ ipHash, userId }),
    getOrCreateReferralInfo({ ipHash, userId }),
  ]);
  if (isAdmin) {
    return {
      used: count || 0,
      limit: null,
      baseLimit: null,
      bonusToday: 0,
      unlimited: true,
      isAdmin: true,
      resetsAt: null,
      referral,
    };
  }
  const safeBonus = Math.max(0, Number(bonusToday) || 0);
  const effectiveLimit = FREE_SCAN_LIMIT + safeBonus;
  if (count == null) {
    // Fail open on a read error — a broken limit check should not block
    // real usage; the write step below is what actually matters.
    return {
      used: 0,
      limit: effectiveLimit,
      baseLimit: FREE_SCAN_LIMIT,
      bonusToday: safeBonus,
      unlimited: false,
      resetsAt: nextMidnightUTC(),
      referral,
    };
  }
  return {
    used: count,
    limit: effectiveLimit,
    baseLimit: FREE_SCAN_LIMIT,
    bonusToday: safeBonus,
    unlimited: false,
    resetsAt: nextMidnightUTC(),
    referral,
  };
}

async function recordScan({ ipHash, userId, mode }) {
  await recordEvent({ ipHash, userId, mode });
}

// ---------- Search providers (Tavily primary, Exa fallback) ----------
//
// SHOPPING_DOMAINS biases live search toward known shopping platforms and
// marketplaces, built from Zilar's own platform list (global marketplaces,
// regional marketplaces across Africa, Asia, Europe, the Americas and
// Oceania, luxury/resale/sneaker sites, and category specialists).
// A handful of smaller regional entries (mostly Nigerian niche retailers)
// are best-effort domain guesses that haven't been independently verified —
// worst case a wrong one here is just dead weight (nothing is excluded by
// having it in the list), so it's safe to ship, but worth spot-checking.
const SHOPPING_DOMAINS = [
  // Global giants & multi-category marketplaces
  'amazon.com', 'aliexpress.com', 'temu.com', 'ebay.com', 'walmart.com',
  'target.com', 'wish.com', 'etsy.com', 'costco.com', 'samsclub.com',
  'rakuten.com', 'groupon.com', 'qoo10.sg', 'mercari.com', 'bonanza.com',
  'newegg.com', 'overstock.com', 'wayfair.com', 'shop.tiktok.com', 'facebook.com',
  // Nigeria & Africa
  'jumia.com.ng', 'konga.com', 'jiji.ng', 'takealot.com', 'kilimall.co.ke',
  'superbalist.com', 'zando.co.za', 'bobshop.co.za', 'makro.co.za', 'woolworths.co.za',
  'noon.com', 'amazon.eg', 'slot.ng', 'kara.com.ng', 'fouanistore.com',
  'payporte.com', 'kaiglo.com', 'obiwezy.com', '3chub.com', 'shopinverse.com',
  'pointekonline.com', 'garmspot.com', 'ajebomarket.com', 'supermart.ng', 'pricepally.com',
  'chowdeck.com', 'glovoapp.com', 'avito.ma', 'tonaton.com',
  // China, Japan, South Korea & Southeast Asia
  'taobao.com', 'tmall.com', 'jd.com', 'pinduoduo.com', 'alibaba.com',
  '1688.com', 'dhgate.com', 'banggood.com', 'gearbest.com', 'lightinthebox.com',
  'shopee.sg', 'shopee.ph', 'shopee.co.id', 'shopee.com.my', 'shopee.co.th', 'shopee.vn',
  'lazada.sg', 'lazada.com.my', 'lazada.co.th', 'lazada.com.ph', 'lazada.vn', 'lazada.co.id',
  'tokopedia.com', 'bukalapak.com', 'blibli.com', 'zalora.com', 'coupang.com',
  'gmarket.co.kr', '11st.co.kr', 'musinsa.com', 'oliveyoung.co.kr', 'yesstyle.com',
  'stylevana.com', 'shopping.yahoo.co.jp', 'zozo.jp', 'uniqlo.com', 'muji.com',
  'carousell.com', 'tiki.vn', 'sendo.vn',
  // India, South Asia & Middle East
  'flipkart.com', 'myntra.com', 'meesho.com', 'snapdeal.com', 'ajio.com',
  'nykaa.com', 'tatacliq.com', 'jiomart.com', 'bigbasket.com', 'firstcry.com',
  'daraz.pk', 'daraz.com.bd', 'daraz.lk', 'daraz.com.np', 'namshi.com',
  'ounass.com', '6thstreet.com', 'sivvi.com', 'jarir.com', 'extra.com',
  'trendyol.com', 'hepsiburada.com', 'n11.com',
  // Europe & UK
  'zalando.com', 'asos.com', 'otto.de', 'bol.com', 'allegro.pl',
  'cdiscount.com', 'fnac.com', 'darty.com', 'laredoute.com', 'veepee.com',
  'elcorteingles.es', 'mediamarkt.de', 'saturn.de', 'digitec.ch', 'galaxus.ch',
  'coolblue.nl', 'wehkamp.nl', 'alza.cz', 'emag.ro', 'rozetka.com.ua',
  'wildberries.ru', 'ozon.ru', 'argos.co.uk', 'very.co.uk', 'next.co.uk',
  'marksandspencer.com', 'johnlewis.com', 'currys.co.uk', 'boohoo.com',
  'prettylittlething.com', 'vinted.com',
  // North America & Latin America
  'mercadolibre.com', 'americanas.com.br', 'magazineluiza.com.br', 'casasbahia.com.br',
  'submarino.com.br', 'netshoes.com.br', 'dafiti.com', 'falabella.com', 'ripley.com',
  'liverpool.com.mx', 'coppel.com', 'linio.com', 'canadiantire.ca', 'hudsonsbay.com',
  'simons.ca', 'bestbuy.com', 'macys.com', 'nordstrom.com', 'kohls.com',
  'jcpenney.com', 'homedepot.com', 'lowes.com', 'chewy.com', 'instacart.com',
  'kroger.com',
  // Australia & Oceania
  'kogan.com', 'catch.com.au', 'jbhifi.com.au', 'harveynorman.com.au', 'myer.com.au',
  'davidjones.com', 'theiconic.com.au', 'bunnings.com.au', 'trademe.co.nz', 'mightyape.co.nz',
  // Global luxury, sneakers & streetwear
  'farfetch.com', 'ssense.com', 'net-a-porter.com', 'mrporter.com', 'mytheresa.com',
  'luisaviaroma.com', '24s.com', 'stockx.com', 'goat.com', 'flightclub.com',
  'grailed.com', 'therealreal.com', 'vestiairecollective.com', 'depop.com', 'poshmark.com',
  // Global niche: tech, fashion, beauty, books & sports
  'shein.com', 'fashionnova.com', 'zara.com', 'hm.com', 'sephora.com',
  'ulta.com', 'cultbeauty.com', 'lookfantastic.com', 'iherb.com', 'bhphotovideo.com',
  'backmarket.com', 'swappa.com', 'nike.com', 'adidas.com', 'decathlon.com',
  'jdsports.com', 'ikea.com', 'abebooks.com', 'reverb.com', 'discogs.com',
];

async function searchTavily(query, apiKey) {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: 8,
      include_images: true,
      include_domains: SHOPPING_DOMAINS,
      include_domains_mode: 'prefer', // bias toward these domains without excluding the rest of the web
    }),
  });
  if (!res.ok) {
    throw new Error(`Tavily HTTP ${res.status}`);
  }
  const data = await res.json();
  const results = Array.isArray(data.results) ? data.results : [];
  return results.map((r) => ({
    title: r.title,
    content: r.content,
    url: r.url,
    image: Array.isArray(r.images) && r.images.length > 0 ? r.images[0] : null,
  }));
}

// Exa is intentionally left without include_domains: Exa's domain filter is a
// hard restrict only (no Tavily-style "prefer" mode), and Exa is only ever
// called after Tavily has already failed or returned nothing. Restricting it
// too would risk a double-empty result on exactly the requests where
// falling back to a second provider was supposed to help.
async function searchExa(query, apiKey) {
  const res = await fetch('https://api.exa.ai/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      query,
      numResults: 8,
      contents: { text: { maxCharacters: 800 } },
    }),
  });
  if (!res.ok) {
    throw new Error(`Exa HTTP ${res.status}`);
  }
  const data = await res.json();
  const results = Array.isArray(data.results) ? data.results : [];
  return results.map((r) => ({
    title: r.title,
    content: r.text,
    url: r.url,
    image: r.image || null,
  }));
}

async function searchSerpApi(query, apiKey) {
  const params = new URLSearchParams({
    engine: 'google_shopping',
    q: query,
    hl: 'en',
    num: '10',
    api_key: apiKey,
  });
  const res = await fetch(`https://serpapi.com/search.json?${params.toString()}`, {
    method: 'GET',
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`SerpApi HTTP ${res.status}`);
  }
  const data = await res.json();
  const shopping = Array.isArray(data.shopping_results) ? data.shopping_results : [];
  if (shopping.length > 0) {
    return shopping.slice(0, 8).map((r) => {
      const priceText = r.price || (r.extracted_price != null ? String(r.extracted_price) : '');
      const sourceText = r.source ? `Store: ${r.source}` : '';
      const condText = r.second_hand_condition ? `Condition: ${r.second_hand_condition}` : '';
      const snippet = [priceText ? `Price: ${priceText}` : '', sourceText, condText, r.delivery || '']
        .filter(Boolean)
        .join(' | ');
      return {
        title: r.title || r.source || 'Listing',
        content: snippet || r.title || '',
        url: r.link || r.product_link || '',
        image: r.thumbnail || null,
      };
    }).filter((r) => Boolean(r.url));
  }

  // Fallback to organic Google results if Google Shopping returned empty
  const organic = Array.isArray(data.organic_results) ? data.organic_results : [];
  return organic.slice(0, 8).map((r) => ({
    title: r.title || '',
    content: r.snippet || '',
    url: r.link || '',
    image: r.thumbnail || null,
  })).filter((r) => Boolean(r.url));
}

async function searchWithFallback(query) {
  const providers = [
    { name: 'Tavily', key: getTavilyApiKey(), fn: searchTavily },
    { name: 'Exa', key: getExaApiKey(), fn: searchExa },
    { name: 'SerpApi', key: getSerpApiKey(), fn: searchSerpApi },
  ];

  for (const p of providers) {
    if (!p.key) continue;
    try {
      const results = await p.fn(query, p.key);
      if (Array.isArray(results) && results.length > 0) {
        return results;
      }
      console.warn(`${p.name} returned 0 results, trying next provider...`);
    } catch (e) {
      // Never log full URLs containing API keys — only status/message
      console.error(`${p.name} search failed, trying next provider:`, e?.message || 'error');
    }
  }
  return [];
}

// The model is told to copy "the exact URL given above" into sources[], but
// it sometimes trims a trailing slash or drops a tracking query string when
// it does — a trivial difference that broke an exact-string match entirely
// and silently fell back to "no image" rather than flagging anything. This
// normalizes both sides the same way before comparing, so that kind of
// near-identical URL still matches.
function normalizeUrlForMatch(url) {
  if (typeof url !== 'string') return '';
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`.replace(/\/+$/, '').toLowerCase();
  } catch (e) {
    return url.trim().replace(/\/+$/, '').toLowerCase();
  }
}

// A search provider sometimes has no real product photo indexed for a page
// and falls back to that SITE's own logo/branding image instead — showing
// that as if it depicted the product (a company globe logo standing in for
// a gaming PC, say) is worse than showing no image at all. This is a cheap,
// deterministic proxy, not a real image-content check: it can't catch every
// case, only the common one where the image URL's own path says what it is.
const LOGO_URL_PATTERN = /\b(logo|logotype|brand(?:ing|mark)?|favicon|icon)\b/i;

function looksLikeLogoUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    return LOGO_URL_PATTERN.test(new URL(url).pathname);
  } catch (e) {
    return LOGO_URL_PATTERN.test(url);
  }
}

// A per-platform shipping-scope table — deliberately SMALL. Real shipping
// availability depends on the specific seller/product even on a platform
// that mostly ships internationally, so this only classifies the handful
// of cases confident enough to assert from the platform's own business
// model (a cross-border wholesale site; a local classifieds app built
// around in-person pickup). Everything else gets no badge at all rather
// than a guessed one — "varies" isn't a value here, it's the silent
// default for not claiming something we don't actually know.
const SHIPPING_SCOPE = {
  'aliexpress.com': 'international',
  'dhgate.com': 'international',
  'alibaba.com': 'international',
  '1688.com': 'international',
  'banggood.com': 'international',
  'gearbest.com': 'international',
  'lightinthebox.com': 'international',
  'jiji.ng': 'domestic',
  'jiji.co.ke': 'domestic',
  'jumia.com.ng': 'domestic',
  'konga.com': 'domestic',
  'takealot.com': 'domestic',
  'kilimall.co.ke': 'domestic',
};

function shippingScopeForUrl(url) {
  if (typeof url !== 'string') return null;
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, '');
    return SHIPPING_SCOPE[hostname] || null;
  } catch (e) {
    return null;
  }
}

// Another cheap, deterministic URL-shape check: a search/category page
// with many products is a different thing to click into than a single
// product's own page, and the person deserves to know which one they're
// about to open — we can't invent the product-specific URL that may not
// exist in the search index, but we CAN flag when the only URL available
// looks like this kind of page instead of staying silent about it.
const CATEGORY_PAGE_URL_PATTERN = /\/(search|s|category|catalogsearch|browse|collections|slp|b|plp|c|shop)(\/|\?|$)|[?&](q|query|keyword|k|_nkw)=/i;

function looksLikeCategoryPageUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    const u = new URL(url);
    return CATEGORY_PAGE_URL_PATTERN.test(u.pathname) || CATEGORY_PAGE_URL_PATTERN.test(u.search);
  } catch (e) {
    return CATEGORY_PAGE_URL_PATTERN.test(url);
  }
}

function dedupeSourcesByUrl(sources) {
  if (!Array.isArray(sources)) return [];
  const seen = new Set();
  const unique = [];
  for (const s of sources) {
    const key = normalizeUrlForMatch(s.url) || `${s.name}:${s.price}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(s);
  }
  return unique;
}

function attachImages(sourceList, searchResults) {
  if (!Array.isArray(sourceList)) return [];

  // Count how many distinct domains reuse the same image URL. Two listings
  // on the SAME retailer (e.g., two variants of the same product) can
  // legitimately share a stock photo, whereas an image reused across
  // multiple unrelated domains or >3 results is likely a generic placeholder.
  const domainsByImage = new Map();
  const countByImage = new Map();
  for (const r of searchResults) {
    if (!r.image) continue;
    countByImage.set(r.image, (countByImage.get(r.image) || 0) + 1);
    try {
      const host = new URL(r.url).hostname.replace(/^www\./, '');
      if (!domainsByImage.has(r.image)) domainsByImage.set(r.image, new Set());
      domainsByImage.get(r.image).add(host);
    } catch {}
  }

  const byUrl = new Map(searchResults.map((r) => [normalizeUrlForMatch(r.url), r.image]));

  return sourceList.map((s) => {
    const rawImage = byUrl.get(normalizeUrlForMatch(s.url)) || null;
    const domainCount = rawImage ? (domainsByImage.get(rawImage)?.size || 1) : 0;
    const totalCount = rawImage ? (countByImage.get(rawImage) || 0) : 0;
    const isGenericDuplicate = rawImage && (domainCount > 1 || totalCount > 3);
    const isLogo = rawImage && looksLikeLogoUrl(rawImage);
    return {
      ...s,
      image: isGenericDuplicate || isLogo ? null : rawImage,
      shipping_scope: shippingScopeForUrl(s.url),
      is_category_page: looksLikeCategoryPageUrl(s.url),
    };
  });
}

// SSRF guard: only fetch public HTTP(S) pages when enriching missing thumbnails.
function isSafePublicHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      return false;
    }
    if (
      /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function resolveValidImageUrl(candidate, baseUrl) {
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.startsWith('data:')) return null;
  try {
    const resolved = new URL(trimmed, baseUrl).toString();
    if (!isSafePublicHttpUrl(resolved)) return null;
    if (/\.svg(\?|$)/i.test(resolved)) return null;
    if (looksLikeLogoUrl(resolved)) return null;
    return resolved;
  } catch {
    return null;
  }
}

function extractProductImageFromJsonLd(obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = extractProductImageFromJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  const typeVal = obj['@type'];
  const isProduct = Array.isArray(typeVal)
    ? typeVal.some((t) => String(t).toLowerCase() === 'product')
    : String(typeVal || '').toLowerCase() === 'product';
  if (isProduct && obj.image) {
    const img = Array.isArray(obj.image) ? obj.image[0] : obj.image;
    if (typeof img === 'string') return img;
    if (img && typeof img === 'object' && typeof img.url === 'string') return img.url;
  }
  if (obj['@graph']) {
    return extractProductImageFromJsonLd(obj['@graph']);
  }
  return null;
}

function extractThumbnailFromHtml(html, pageUrl) {
  if (!html) return null;

  // 1. JSON-LD schema.org Product.image
  const ldMatches = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const raw = extractProductImageFromJsonLd(parsed);
      const valid = resolveValidImageUrl(raw, pageUrl);
      if (valid) return valid;
    } catch {
      // ignore malformed JSON-LD blocks
    }
  }

  // 2. OpenGraph / Twitter meta tags (attribute order agnostic)
  const metaMatches = html.matchAll(/<meta\b[^>]*>/gi);
  const candidates = [];
  for (const m of metaMatches) {
    const tag = m[0];
    const keyMatch = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i);
    const contentMatch = tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i);
    if (!keyMatch || !contentMatch) continue;
    const key = keyMatch[1].toLowerCase();
    if (
      key === 'og:image:secure_url' ||
      key === 'og:image' ||
      key === 'og:image:url' ||
      key === 'twitter:image' ||
      key === 'twitter:image:src'
    ) {
      candidates.push({ key, value: contentMatch[1] });
    }
  }
  const priority = ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'];
  candidates.sort((a, b) => priority.indexOf(a.key) - priority.indexOf(b.key));
  for (const c of candidates) {
    const valid = resolveValidImageUrl(c.value, pageUrl);
    if (valid) return valid;
  }

  return null;
}

async function fetchListingThumbnail(pageUrl) {
  if (!isSafePublicHttpUrl(pageUrl)) return null;
  try {
    const res = await fetch(pageUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(2500),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      return null;
    }
    const reader = res.body?.getReader();
    let html = '';
    if (reader) {
      const decoder = new TextDecoder();
      let bytes = 0;
      const MAX_BYTES = 250 * 1024;
      while (bytes < MAX_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        html += decoder.decode(value, { stream: true });
      }
      reader.cancel().catch(() => {});
    } else {
      html = (await res.text()).slice(0, 250 * 1024);
    }
    return extractThumbnailFromHtml(html, res.url || pageUrl);
  } catch {
    return null;
  }
}

async function enrichMissingThumbnails(sourceList) {
  if (!Array.isArray(sourceList) || sourceList.length === 0) return sourceList;
  return Promise.all(
    sourceList.map(async (s) => {
      if (s.image) return s;
      const enriched = await fetchListingThumbnail(s.url);
      return enriched ? { ...s, image: enriched } : s;
    })
  );
}

// Text sanitizing, spec-confidence validation and risk-checklist clamping
// now live in ./_lib/sanitize.js, shared with identify.js.

// ---------- Deterministic verdict + percentage math ----------
// Computed here, never asked of the model — arithmetic should be exact and
// auditable, not an LLM's self-report. If the model can't give us a usable
// range, this honestly resolves to "insufficient_data", not a guess.

function computeVerdict(askingPrice, low, high) {
  if (low == null || high == null || typeof askingPrice !== 'number') {
    return { verdict: 'insufficient_data', percentDiff: null };
  }
  if (askingPrice <= low) {
    const percentDiff = low > 0 ? ((askingPrice - low) / low) * 100 : 0;
    return { verdict: 'good_deal', percentDiff };
  }
  if (askingPrice <= high) {
    return { verdict: 'fair_price', percentDiff: 0 };
  }
  const percentAboveHigh = ((askingPrice - high) / high) * 100;
  return {
    verdict: percentAboveHigh <= 15 ? 'slightly_high' : 'likely_overpriced',
    percentDiff: percentAboveHigh,
  };
}

const VERDICT_LABELS = {
  good_deal: 'Good deal',
  fair_price: 'Fair price',
  slightly_high: 'Slightly high',
  likely_overpriced: 'Likely overpriced',
  insufficient_data: 'Too little data',
};

// ---------- Price-outlier flagging ----------
// Deterministic, same rationale as computeVerdict above: a listing dramatically
// cheaper or pricier than the others found for the "same" item is exactly the
// case where a user can get scammed by a sketchy listing, or where "comparable"
// listings turn out not to be the same product at all — and nothing before this
// flagged it. This never removes a listing, only marks it, the same way
// log-price.js flags rather than rejects an outlier "what I paid" submission.
const OUTLIER_LOW_RATIO = 0.4; // a listing under 40% of the median price is flagged as unusually cheap
const OUTLIER_HIGH_RATIO = 2.5; // a listing over 250% of the median price is flagged as unusually expensive
const WIDE_SPREAD_RATIO = 3; // max/min >= 3x across all listings triggers a page-level caution note
const MIN_SOURCES_FOR_OUTLIER_CHECK = 3; // need enough listings for "median" to mean anything

function median(nums) {
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function flagPriceOutliers(sources, displayCurrency = null) {
  const list = Array.isArray(sources) ? sources : [];

  if (list.length === 0) {
    return { sources: list, spreadWarning: null };
  }

  if (list.length < MIN_SOURCES_FOR_OUTLIER_CHECK) {
    // Too few listings for "median" to mean anything — and these are
    // exactly the scans with the LEAST other data to catch a bad listing
    // (a sketchy price, a currency mix-up, a non-matching "comparable"
    // product) against. Say so explicitly instead of silently skipping any
    // caution just because the statistical check below can't run.
    return {
      sources: list.map((s) => ({ ...s, price_outlier: null })),
      spreadWarning:
        list.length === 1
          ? "This result is based on a single listing \u2014 there's nothing else to compare it against, so treat this price with extra caution."
          : 'This result is based on very few listings \u2014 treat it with extra caution; it may not reflect the real market price.',
    };
  }

  const isComparable = (s) =>
    !displayCurrency || (s.display_currency || displayCurrency) === displayCurrency;

  const prices = list
    .filter(isComparable)
    .map((s) => parseNumericPrice(s.price))
    .filter(Number.isFinite);
  if (prices.length < MIN_SOURCES_FOR_OUTLIER_CHECK) {
    return {
      sources: list.map((s) => ({ ...s, price_outlier: null })),
      spreadWarning: null,
    };
  }

  const med = median(prices);
  const flagged = list.map((s) => {
    if (!isComparable(s)) return { ...s, price_outlier: null };
    const p = parseNumericPrice(s.price);
    if (!Number.isFinite(p) || !med) return { ...s, price_outlier: null };
    const ratio = p / med;
    if (ratio <= OUTLIER_LOW_RATIO) return { ...s, price_outlier: 'low' };
    if (ratio >= OUTLIER_HIGH_RATIO) return { ...s, price_outlier: 'high' };
    return { ...s, price_outlier: null };
  });

  const maxP = Math.max(...prices);
  const minP = Math.min(...prices);
  const spreadWarning =
    minP > 0 && maxP / minP >= WIDE_SPREAD_RATIO
      ? "Prices found for this item vary unusually widely. The cheapest and priciest listings may not be for the exact same condition, configuration, or product \u2014 treat outliers with extra caution before buying."
      : null;

  return { sources: flagged, spreadWarning };
}

// ---------- Currency conversion (frankfurter.dev — free, no key, no caps) ----------
// The model is reasonably reliable at READING a price and the currency
// symbol/code printed next to it in a search snippet; it is NOT trusted to
// do the actual arithmetic of converting between currencies — same
// philosophy as computeVerdict above. Real FX conversion happens here,
// deterministically, rather than asking the model to silently report a
// number "in" a currency it never actually converted anything into (which
// is exactly how a raw USD listing ended up rendered with a ₦ symbol with
// no conversion at all).
const FRANKFURTER_API = 'https://api.frankfurter.dev/v2';
const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;

const CURRENCY_SYMBOL_ALIASES = {
  '$': 'USD',
  'US$': 'USD',
  'USD$': 'USD',
  '₦': 'NGN',
  'NAIRA': 'NGN',
  '£': 'GBP',
  '€': 'EUR',
  '₹': 'INR',
  'RS': 'INR',
  'CA$': 'CAD',
  'C$': 'CAD',
  'A$': 'AUD',
  'AU$': 'AUD',
  'S$': 'SGD',
  'HK$': 'HKD',
  'NZ$': 'NZD',
  'R$': 'BRL',
  'MX$': 'MXN',
  'GH₵': 'GHS',
  '₵': 'GHS',
  'KSH': 'KES',
  'E£': 'EGP',
  'CN¥': 'CNY',
  'RMB': 'CNY',
  '¥': 'JPY',
  'YEN': 'JPY',
  '₱': 'PHP',
  '₺': 'TRY',
  '₩': 'KRW',
  '฿': 'THB',
  'ZŁ': 'PLN',
  'CFA': 'XOF',
  'FCFA': 'XAF',
};

function sanitizeCurrencyCode(code, fallback) {
  const raw = typeof code === 'string' ? code.trim().toUpperCase() : '';
  const normalized = CURRENCY_SYMBOL_ALIASES[raw] || raw;
  return CURRENCY_CODE_PATTERN.test(normalized) ? normalized : fallback;
}

function parseNumericPrice(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
  if (typeof val !== 'string') return NaN;
  const cleaned = val.replace(/,/g, '').trim();
  if (!cleaned) return NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

async function fetchRate(from, to) {
  if (from === to) return 1;
  try {
    const res = await fetch(`${FRANKFURTER_API}/rate/${from.toLowerCase()}/${to.toLowerCase()}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data.rate === 'number' ? data.rate : null;
  } catch (e) {
    console.error('frankfurter rate fetch failed:', from, '->', to, e.message);
    return null;
  }
}

// Fetches each distinct currency's rate to the display currency exactly
// once, however many sources (or the fair-price range) need it.
async function getRatesMap(fromCurrencies, toCurrency) {
  const unique = Array.from(new Set(fromCurrencies)).filter((c) => c && c !== toCurrency);
  const rates = new Map();
  await Promise.all(
    unique.map(async (from) => {
      const rate = await fetchRate(from, toCurrency);
      if (rate != null) rates.set(from, rate);
    })
  );
  return rates;
}

function convertSourcePrices(sources, displayCurrency, rates) {
  if (!Array.isArray(sources)) return [];
  const converted = sources.map((s) => {
    const from = sanitizeCurrencyCode(s.source_currency, displayCurrency);
    const price = parseNumericPrice(s.price);
    if (!Number.isFinite(price)) {
      return { ...s, display_currency: from };
    }
    if (from === displayCurrency) {
      return { ...s, price, display_currency: displayCurrency };
    }
    const rate = rates.get(from);
    if (rate == null) {
      // Could not get a real rate — show the TRUE number in its own real
      // currency rather than silently mislabeling it with the wrong symbol.
      // This is what directly replaces the old bug (a raw USD price shown
      // with a ₦ symbol and zero conversion).
      return { ...s, price, display_currency: from };
    }
    return { ...s, price: Math.round(price * rate * 100) / 100, display_currency: displayCurrency };
  });

  // Re-sort after conversion so cheapest-first reflects converted prices in
  // displayCurrency (keeping converted displayCurrency listings ahead of any
  // unconverted fallback currencies so mixed units never take the #1 spot).
  return converted.sort((a, b) => {
    const aSame = a.display_currency === displayCurrency ? 0 : 1;
    const bSame = b.display_currency === displayCurrency ? 0 : 1;
    if (aSame !== bSame) return aSame - bSame;
    const aPrice = Number.isFinite(Number(a.price)) ? Number(a.price) : Infinity;
    const bPrice = Number.isFinite(Number(b.price)) ? Number(b.price) : Infinity;
    return aPrice - bPrice;
  });
}

export default async function handler(req, res) {
  const ipHash = hashIp(req);

  // Resolved immediately rather than deferred: quota itself is now
  // account-aware (see getScanStatus), so both the GET status check right
  // below and the POST pre-check further down need this before they can
  // know which quota to check — not just at the very end for scan
  // history, which is all it was needed for before. Login is optional
  // (see getUserIdFromRequest's own comment on why it must fail open) — an
  // anonymous request simply has no Authorization header, and this
  // resolves to null for it with no real delay (no network call happens
  // at all without a header to check).
  const authUser = await getAuthenticatedUserFromRequest(req);
  const userId = authUser?.id || null;
  const isAdmin = isAdminUser(authUser);

  // ---- GET: report scan status only, no side effects ----
  if (req.method === 'GET') {
    try {
      const status = await getScanStatus({ ipHash, userId, isAdmin });
      return res.status(200).json(status);
    } catch (err) {
      console.error('scan.js GET error:', err);
      return res.status(500).json({ error: 'Could not check scan status.' });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = req.body || {};
    if (body.action === 'claim_referral') {
      const claimResult = await claimReferralCode({
        code: body.referralCode,
        ipHash,
        userId,
      });
      const status = await getScanStatus({ ipHash, userId, isAdmin });
      const httpStatus = claimResult.ok ? 200 : 400;
      return res.status(httpStatus).json({ ...claimResult, status });
    }

    // The photo itself never reaches this endpoint — it was only ever
    // needed for identification, which now happens in a prior call to
    // /api/identify (see that file). This endpoint takes the RESOLVED
    // identification the client already has (the version the user picked,
    // with any wizard answers folded in) and does only the search + verdict
    // steps that used to be Step 2/3 of a single combined call.
    const {
      productName,
      brand,
      specifications,
      searchQuery: rawSearchQuery,
      askingPrice,
      currency,
      city,
      country,
      mode, // 'check' (default) or 'best'
      condition, // 'new' (default) | 'used' | 'refurbished'
      // Not yet sent by the client today — identify.js returns these, but
      // the frontend doesn't currently forward them into this endpoint's
      // request body. Destructured here (and clamped below) so scan
      // history starts capturing them automatically the moment that
      // wiring is added, with zero further backend changes needed.
      identificationConfidence,
      uncertaintyReason,
      photoBase64,
      photoMimeType,
    } = req.body || {};

    // Same defensive clamping as everything else in this body: never trust
    // an unrecognized value, and never let a client-supplied uncertainty
    // reason survive if identificationConfidence itself wasn't "uncertain".
    const safeIdentificationConfidence = IDENTIFICATION_CONFIDENCE_LEVELS.has(identificationConfidence)
      ? identificationConfidence
      : null;
    const safeUncertaintyReason =
      safeIdentificationConfidence === 'uncertain' && UNCERTAINTY_REASONS.has(uncertaintyReason)
        ? uncertaintyReason
        : null;

    const scanMode = mode === 'best' ? 'best' : 'check';
    const ALLOWED_CONDITIONS = new Set(['new', 'used', 'refurbished']);
    const rawCondition = typeof condition === 'string' ? condition.trim().toLowerCase() : 'new';
    const safeCondition = ALLOWED_CONDITIONS.has(rawCondition) ? rawCondition : 'new';
    const conditionLabel =
      safeCondition === 'used' ? 'Used' : safeCondition === 'refurbished' ? 'Refurbished' : 'New';

    // ---- Server-side limit check (the real enforcement, not just the UI's) ----
    // This is the ONLY quota this endpoint consumes from, and it's consumed
    // only on a successful verdict below — never here, and never by the
    // separate identify step (see api/identify.js and api/_lib/ipLimit.js).
    const status = await getScanStatus({ ipHash, userId, isAdmin });
    if (!status.unlimited && status.used >= status.limit) {
      return res.status(429).json({
        error: "You've used today's free checks. They reset at midnight UTC.",
        limitReached: true,
        resetsAt: status.resetsAt,
      });
    }

    // ---- Validation, with specific, actionable messages ----
    if (!currency) {
      return res.status(400).json({ error: 'Select a currency.' });
    }
    if (scanMode === 'check') {
      if (askingPrice === undefined || askingPrice === null || askingPrice === '') {
        return res.status(400).json({ error: 'Enter the price the seller is asking.' });
      }
      const priceNum = Number(askingPrice);
      if (!Number.isFinite(priceNum)) {
        return res.status(400).json({ error: 'Enter the asking price as a number, like 49.99.' });
      }
      if (priceNum <= 0) {
        return res.status(400).json({ error: 'The asking price must be greater than zero.' });
      }
      if (priceNum > MAX_ASKING_PRICE) {
        return res.status(400).json({ error: 'That price looks too large — double-check the number you entered.' });
      }
    }
    if (!productName || typeof productName !== 'string' || !productName.trim()) {
      return res.status(400).json({ error: 'Missing item identification. Start a new scan.' });
    }
    if (!rawSearchQuery || typeof rawSearchQuery !== 'string' || !rawSearchQuery.trim()) {
      return res.status(400).json({ error: 'Missing item identification. Start a new scan.' });
    }

    const safeCity = city ? sanitizeShortText(city, 100).trim() : '';
    const safeCountry = country ? sanitizeShortText(country, 100).trim() : '';
    const locationLine = [safeCity, safeCountry].filter(Boolean).join(', ') || "the user's general region";

    // ---- Resolve + sanitize the identification the client sent ----
    // This payload now comes from the client (after the version-picker and
    // wizard steps), not straight from our own Gemini call, so it gets the
    // same sanitizing/clamping treatment identify.js applies to the model's
    // raw output — both as a glyph-spoofing backstop and as the only real
    // guard against a crafted request stuffing an oversized/malicious field
    // into the verdict prompt below.
    const safeProductName = sanitizeShortText(productName);
    const safeBrand = brand ? sanitizeShortText(brand) : null;
    const safeSpecifications = sanitizeSpecs(specifications);
    const safeSearchQuery = sanitizeShortText(rawSearchQuery);
    const displayCurrency = sanitizeCurrencyCode(currency, String(currency || 'USD').toUpperCase());
    const canonicalProductId = await resolveCanonicalProductId({
      productName: safeProductName,
      brand: safeBrand,
      incrementScanCount: true,
    });
    const cacheKey = buildMarketCacheKey({
      searchQuery: safeSearchQuery,
      condition: safeCondition,
      currency: displayCurrency,
      mode: scanMode,
    });

    let parsed = null;
    let rawSources = [];
    let rawFairLow = null;
    let rawFairHigh = null;
    let rawFairCurrency = displayCurrency;
    let sourceCount = 0;
    let productImage = null;
    let verifiedSpecsFromListings = [];
    let generatedAt = new Date().toISOString();

    const cachedMarket = await findCachedMarketScan(cacheKey);
    if (cachedMarket?.snapshot) {
      const snap = cachedMarket.snapshot;
      parsed = {
        confidence: snap.confidence,
        confidence_basis: snap.confidence_basis,
        explanation: snap.explanation,
        notes: snap.notes,
      };
      rawSources = snap.raw_sources;
      rawFairLow = snap.raw_fair_low;
      rawFairHigh = snap.raw_fair_high;
      rawFairCurrency = snap.raw_fair_currency || displayCurrency;
      sourceCount = snap.source_count;
      productImage = snap.product_image || rawSources.find((s) => s.image)?.image || null;
      verifiedSpecsFromListings = Array.isArray(snap.verified_specifications) ? snap.verified_specifications : [];
      generatedAt = cachedMarket.fetchedAt || generatedAt;
    } else {
      // ---- Step 1: live web search — Tavily first, Exa only if Tavily fails or is empty ----
      const conditionQueryTerm = safeCondition === 'new' ? '' : `${safeCondition} `;
      const searchQuery = `${safeSearchQuery} ${conditionQueryTerm}price ${currency}`;
      const searchResults = await searchWithFallback(searchQuery);
      sourceCount = searchResults.length;

      const sourcesText =
        sourceCount > 0
          ? searchResults
              .map((r, i) => `[${i + 1}] ${r.title}\n${r.content}\nURL: ${r.url}`)
              .join('\n\n')
          : 'No live search results were found for this item.';

      // ---- Step 2: write the result, grounded ONLY in the search results above ----
      const knownSpecsLine =
        safeSpecifications.length > 0
          ? `\nCandidate specifications to check against listings: ${safeSpecifications
              .slice(0, 15)
              .map((s) => `${s.label}: ${s.value} (${s.confidence})`)
              .join('; ')}\n`
          : '';
      let verdictPrompt;

      if (scanMode === 'best') {
        verdictPrompt = `You are the pricing engine for Zilar, a shopping app that helps users find the best price for something they want to buy.

Item: ${safeProductName}${safeBrand ? ` (${safeBrand})` : ''}
Condition: ${conditionLabel}
Location: ${locationLine}
Currency: ${currency}${knownSpecsLine}

Here are real, current web search results about this item or similar listings:

${sourcesText}

Using ONLY the information above — never invent a price or URL that isn't in these results:
1. Set "confidence" to "high" only if multiple distinct results clearly price this exact item, "medium" if results are for similar items or only one exact match, or "insufficient_data" if the results above don't give you anything usable.
2. Give a one-sentence "confidence_basis" explaining why, referencing how many unique sources you actually found.
3. List usable listings FROM THE RESULTS ABOVE ONLY as "sources", sorted CHEAPEST FIRST:
   - Include AT MOST ONE entry per unique URL — never list the same URL twice.
   - Exclude accessories, replacement parts (cases, earpads, cables, adapters), and clearly wrong-color or wrong-model variants when exact matches exist.
   - Prefer direct single-product pages over search/category pages, and label used/refurbished listings clearly in "name" (e.g. "eBay (Refurbished)" or "Back Market (Used)") so the user knows why a price is lower.
   - Each entry needs: "name" (lead with platform or retailer, never an individual seller's personal name), "price", exact "url" given above, and "source_currency" (the 3-letter ISO code for whatever currency THIS specific listing's price is actually stated in — read the symbol/code next to the price in that result's own text, do NOT assume it is already ${currency}).
4. Write a one-sentence "explanation" in plain language describing how you arrived at this.
5. Never mention shipping, delivery costs, or the user's location in "notes" — a separate caveat already covers that. Use "notes" only for anything else worth flagging about this result, or leave it as an empty string if nothing else applies.
6. Return "verified_specifications" checking specs directly stated in the matching listings above:
   - Set "confidence" to "confirmed" ONLY when a matching listing explicitly states that exact spec value.
   - Set "confidence" to "likely" when strongly supported for this exact model name but not spelled out in the listing snippets.
   - Set "confidence" to "possible" or "unknown" if listings conflict or don't confirm it.

Use only plain ASCII text in every field.

Respond with ONLY valid JSON, no markdown fences, no extra commentary, in exactly this shape:
{
  "confidence": "high" | "medium" | "insufficient_data",
  "confidence_basis": string,
  "sources": [{"name": string, "price": number, "source_currency": string, "url": string}],
  "verified_specifications": [{"label": string, "value": string, "confidence": "confirmed" | "likely" | "possible" | "unknown"}],
  "explanation": string,
  "notes": string
}`;
      } else {
        verdictPrompt = `You are the pricing engine for Zilar, a shopping app that tells users whether an asking price is fair.

Item: ${safeProductName}${safeBrand ? ` (${safeBrand})` : ''}
Condition: ${conditionLabel}
Currency: ${currency}${knownSpecsLine}

Here are real, current web search results about this item or similar listings:

${sourcesText}

Using ONLY the information above — never invent a price or URL that isn't in these results:
1. Set "confidence" to "high" only if multiple distinct results clearly price this exact item, "medium" if results are for similar items or only one exact match, or "insufficient_data" if the results above don't give you anything usable.
2. Give a one-sentence "confidence_basis" explaining why, referencing how many unique sources you actually found.
3. If you have enough to estimate one, give a fair-price range as "fair_price_low" and "fair_price_high", PLUS "fair_price_currency": the 3-letter ISO code for whatever currency those two figures are actually computed in. Exclude accessories, replacement parts, and heavily discounted broken/parts listings from the fair-price range. Prioritize listings matching the requested condition (${conditionLabel}) when estimating the range. Do your best to base the range on listings already in ${currency} if you have any; if not, it's fine to compute it from whatever currency your evidence is actually in and report that honestly in "fair_price_currency" rather than mislabeling it as ${currency}. If confidence is "insufficient_data", set fair_price_low and fair_price_high to null — do not guess a range.
4. List up to 5 representative listings FROM THE RESULTS ABOVE ONLY, sorted CHEAPEST FIRST, AT MOST ONE entry per unique URL (never repeat the same URL), excluding accessories/parts and labeling used/refurbished condition in "name" if applicable (e.g. "eBay (Used)"). Each needs "name" (lead with platform or retailer, never a person's name), "price", "source_currency" (3-letter ISO code read from that listing's own text), and the exact "url" given above.
5. Write a one-sentence "explanation" in plain language summarizing the live market listings you compared against (do NOT include a specific asking price figure).
6. Never mention shipping, delivery costs, or the user's location in "notes" — a separate caveat already covers that. Use "notes" only for anything else worth flagging about this result, or leave it as an empty string if nothing else applies.
7. Return "verified_specifications" checking specs directly stated in the matching listings above:
   - Set "confidence" to "confirmed" ONLY when a matching listing explicitly states that exact spec value.
   - Set "confidence" to "likely" when strongly supported for this exact model name but not spelled out in the listing snippets.
   - Set "confidence" to "possible" or "unknown" if listings conflict or don't confirm it.

Use only plain ASCII text in every field.

Respond with ONLY valid JSON, no markdown fences, no extra commentary, in exactly this shape:
{
  "confidence": "high" | "medium" | "insufficient_data",
  "confidence_basis": string,
  "fair_price_low": number or null,
  "fair_price_high": number or null,
  "fair_price_currency": string or null,
  "cheaper_sources": [{"name": string, "price": number, "source_currency": string, "url": string}],
  "verified_specifications": [{"label": string, "value": string, "confidence": "confirmed" | "likely" | "possible" | "unknown"}],
  "explanation": string,
  "notes": string
}`;
      }

      const ai = getAiClient();
      if (!ai) {
        return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      }

      const verdictInteraction = await withTimeout(
        ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: verdictPrompt,
          generation_config: { thinking_level: 'medium' },
          response_format: { type: 'text', mime_type: 'application/json' },
          store: false,
        }),
        28_000,
        'Scan verdict'
      );

      try {
        parsed = JSON.parse(verdictInteraction.output_text || '{}');
      } catch (e) {
        console.error('Could not parse verdict response:', verdictInteraction.output_text);
        return res.status(502).json({ error: 'Could not read the pricing result. Try again.' });
      }

      if (sourceCount === 0) {
        parsed.confidence = 'insufficient_data';
        parsed.fair_price_low = null;
        parsed.fair_price_high = null;
        parsed.confidence_basis =
          'No live listings were found for this item, so a reliable price comparison isn\u2019t possible right now.';
      }

      const candidateList = scanMode === 'best' ? parsed.sources : parsed.cheaper_sources;
      rawSources = await enrichMissingThumbnails(
        dedupeSourcesByUrl(attachImages(sanitizeNames(candidateList), searchResults))
      );

      // Prefer an image from a matched product listing; fall back to any valid non-logo image from searchResults.
      productImage =
        rawSources.find((s) => typeof s.image === 'string' && isSafePublicHttpUrl(s.image) && !looksLikeLogoUrl(s.image))?.image ||
        searchResults.find((r) => typeof r.image === 'string' && isSafePublicHttpUrl(r.image) && !looksLikeLogoUrl(r.image) && !/\.svg(\?|$)/i.test(r.image))?.image ||
        null;
      verifiedSpecsFromListings = sanitizeSpecs(parsed.verified_specifications);

      rawFairCurrency = sanitizeCurrencyCode(parsed.fair_price_currency, displayCurrency);
      const parsedLow = parsed.fair_price_low != null ? parseNumericPrice(parsed.fair_price_low) : NaN;
      const parsedHigh = parsed.fair_price_high != null ? parseNumericPrice(parsed.fair_price_high) : NaN;
      const fairRangePresent = Number.isFinite(parsedLow) && Number.isFinite(parsedHigh);
      rawFairLow = fairRangePresent ? parsedLow : null;
      rawFairHigh = fairRangePresent ? parsedHigh : null;
      generatedAt = new Date().toISOString();

      // Store raw pre-FX market snapshot ONLY when real usable listings/evidence were found.
      if (
        sourceCount > 0 &&
        parsed.confidence !== 'insufficient_data' &&
        (rawSources.length > 0 || (rawFairLow != null && rawFairHigh != null))
      ) {
        await storeCachedMarketScan({
          cacheKey,
          mode: scanMode,
          condition: safeCondition,
          currency: displayCurrency,
          searchQuery: safeSearchQuery,
          productId: canonicalProductId,
          fetchedAt: generatedAt,
          snapshot: {
            confidence: parsed.confidence,
            confidence_basis: sanitizeText(parsed.confidence_basis),
            explanation: sanitizeText(parsed.explanation),
            notes: sanitizeText(parsed.notes),
            source_count: sourceCount,
            raw_sources: rawSources,
            raw_fair_low: rawFairLow,
            raw_fair_high: rawFairHigh,
            raw_fair_currency: rawFairCurrency,
            product_image: productImage,
            verified_specifications: verifiedSpecsFromListings,
          },
        });
      }
    }

    const mergedSpecifications = mergeSpecs(safeSpecifications, verifiedSpecsFromListings);

    parsed.product_name = safeProductName;
    parsed.brand = safeBrand;
    parsed.specifications = mergedSpecifications;
    parsed.product_image = productImage;
    parsed.source_count = sourceCount;
    parsed.confidence_basis = sanitizeText(parsed.confidence_basis);
    parsed.explanation = sanitizeText(parsed.explanation);
    parsed.notes = sanitizeText(parsed.notes);
    parsed.mode = scanMode;
    parsed.condition = safeCondition;
    parsed.generated_at = generatedAt;
    parsed.shipping_caveat = sanitizeText(
      `Prices shown are from general web listings and may not include shipping or delivery costs to ${locationLine}.`
    );

    if (scanMode === 'best') {
      const rates = await getRatesMap(
        rawSources.map((s) => sanitizeCurrencyCode(s.source_currency, displayCurrency)),
        displayCurrency
      );
      const converted = dedupeSourcesByUrl(convertSourcePrices(rawSources, displayCurrency, rates));
      if (converted.length === 0) {
        parsed.confidence = 'insufficient_data';
      } else if (converted.length === 1 && parsed.confidence === 'high') {
        parsed.confidence = 'medium';
      }
      const { sources, spreadWarning } = flagPriceOutliers(converted, displayCurrency);
      parsed.sources = sources;
      parsed.price_spread_warning = spreadWarning;
    } else {
      const neededCurrencies = rawSources.map((s) => sanitizeCurrencyCode(s.source_currency, displayCurrency));
      const fairRangePresent = rawFairLow != null && rawFairHigh != null;
      if (fairRangePresent && rawFairCurrency !== displayCurrency) neededCurrencies.push(rawFairCurrency);
      const rates = await getRatesMap(neededCurrencies, displayCurrency);

      let fairLow = fairRangePresent ? rawFairLow : null;
      let fairHigh = fairRangePresent ? rawFairHigh : null;
      if (fairRangePresent && rawFairCurrency !== displayCurrency) {
        const rate = rates.get(rawFairCurrency);
        if (rate == null) {
          fairLow = null;
          fairHigh = null;
          parsed.confidence = 'insufficient_data';
          parsed.confidence_basis = `Found pricing data in ${rawFairCurrency}, but could not convert it to ${displayCurrency} to compare against your asking price.`;
        } else {
          fairLow = Math.round(fairLow * rate * 100) / 100;
          fairHigh = Math.round(fairHigh * rate * 100) / 100;
        }
      }
      parsed.fair_price_low = fairLow;
      parsed.fair_price_high = fairHigh;

      const { verdict, percentDiff } = computeVerdict(Number(askingPrice), fairLow, fairHigh);
      parsed.verdict = verdict;
      parsed.verdict_label = VERDICT_LABELS[verdict];
      parsed.percent_diff = percentDiff;

      const converted = dedupeSourcesByUrl(
        convertSourcePrices(rawSources, displayCurrency, rates).filter((s) => {
          if ((s.display_currency || displayCurrency) !== displayCurrency) return true;
          const p = parseNumericPrice(s.price);
          return Number.isFinite(p) && p < Number(askingPrice);
        })
      ).slice(0, 3);
      const { sources, spreadWarning } = flagPriceOutliers(converted, displayCurrency);
      parsed.cheaper_sources = sources;
      parsed.price_spread_warning = spreadWarning;
    }

    // One comparable "best price found" value regardless of mode: the
    // cheapest of whichever listing array this mode actually produced
    // (parsed.sources in 'best' mode, parsed.cheaper_sources in 'check'
    // mode) — rather than two differently-shaped, differently-named
    // columns that scan history would have to special-case by mode later.
    const listingsForHistory = scanMode === 'best' ? parsed.sources : parsed.cheaper_sources;
    const historyPrices = (listingsForHistory || [])
      .filter((s) => (s.display_currency || displayCurrency) === displayCurrency)
      .map((s) => parseNumericPrice(s.price))
      .filter(Number.isFinite);
    const bestPriceForHistory = historyPrices.length ? Math.min(...historyPrices) : null;
    parsed.product_id = canonicalProductId;

    // Only recorded on success — a failed scan never reaches this line.
    // userId was already resolved at the top of the handler (needed early
    // for the quota check above), so it's just reused here, not re-fetched.
    await recordScan({ ipHash, userId, mode: scanMode });
    const referralReward = await awardReferrerOnFirstScan({ ipHash, userId });

    // Awaited so a Vercel serverless function doesn't get frozen mid-write.
    // Photo storage runs ONLY when userId is present (private per-user bucket)
    // and never touches identification_cache.
    const historyResult = await recordScanResult({
      ipHash,
      userId,
      mode: scanMode,
      condition: safeCondition,
      productName: safeProductName,
      brand: safeBrand,
      productId: canonicalProductId,
      identificationConfidence: safeIdentificationConfidence,
      uncertaintyReason: safeUncertaintyReason,
      specifications: safeSpecifications,
      askingPrice: scanMode === 'check' ? Number(askingPrice) : null,
      currency: displayCurrency,
      fairPriceLow: scanMode === 'check' ? parsed.fair_price_low : null,
      fairPriceHigh: scanMode === 'check' ? parsed.fair_price_high : null,
      verdict: scanMode === 'check' ? parsed.verdict : null,
      priceConfidence: parsed.confidence,
      bestPrice: bestPriceForHistory,
      listings: listingsForHistory || [],
      city: city || null,
      country: country || null,
      photoBase64: userId && typeof photoBase64 === 'string' ? photoBase64 : null,
      photoMimeType: userId && typeof photoMimeType === 'string' ? photoMimeType : null,
    });

    parsed.history_saved = Boolean(userId && historyResult?.saved);
    parsed.referral_rewarded = Boolean(referralReward?.rewarded);

    return res.status(200).json(parsed);
  } catch (err) {
    console.error('scan.js error:', err);
    if (err?.isTimeout) {
      return res.status(504).json({ error: 'Checking live prices took too long — please try again.' });
    }
    if (err?.status === 429) {
      return res
        .status(429)
        .json({ error: 'Zilar hit its API usage limit for right now. Wait a few minutes and try again.' });
    }
    if (String(err?.message || '').includes('API_KEY_INVALID') || String(err?.message || '').includes('API key not valid')) {
      return res.status(500).json({ error: 'GEMINI_API_KEY is invalid or missing. Check Settings > Secrets.' });
    }
    return res.status(500).json({ error: 'Something went wrong checking this price. Try again.' });
  }
}
