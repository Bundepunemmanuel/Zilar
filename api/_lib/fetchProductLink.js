import dns from 'node:dns/promises';
import net from 'node:net';
import { sanitizeShortText } from './sanitize.js';

const MAX_REDIRECTS = 2;
const MAX_HTML_BYTES = 300 * 1024;
const FETCH_TIMEOUT_MS = 3500;

const BLOCKED_BOT_TITLE_PATTERN =
  /^(just a moment|attention required|access denied|robot check|are you a robot|403 forbidden|404 not found|page not found|security check|captcha|verify you are human|blocked|cloudflare)/i;

const CURRENCY_ALIASES = new Map([
  ['$', 'USD'],
  ['US$', 'USD'],
  ['₦', 'NGN'],
  ['£', 'GBP'],
  ['€', 'EUR'],
  ['₹', 'INR'],
  ['CA$', 'CAD'],
  ['C$', 'CAD'],
  ['A$', 'AUD'],
  ['GH₵', 'GHS'],
  ['₵', 'GHS'],
  ['KSH', 'KES'],
]);

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isBlockedIp(ip) {
  if (!ip || typeof ip !== 'string') return true;
  const cleaned = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(cleaned);
  if (version === 4) return isPrivateIpv4(cleaned);
  if (version === 6) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true; // ULA
    if (cleaned.startsWith('fe80:') || cleaned.startsWith('ff')) return true; // link-local / multicast
    if (cleaned.startsWith('::ffff:')) {
      return isPrivateIpv4(cleaned.slice(7));
    }
    return false;
  }
  return true;
}

async function validateSafePublicUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return { ok: false, error: 'Enter a valid product link.' };
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: 'Enter a valid product link.' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'That does not look like a valid link (start with https://).' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// product links are supported.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Links with embedded login credentials are not allowed.' };
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    return { ok: false, error: 'That link uses an unsupported port.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return { ok: false, error: 'Private or local network links are not allowed.' };
  }

  if (net.isIP(host.replace(/^\[|\]$/g, ''))) {
    if (isBlockedIp(host)) {
      return { ok: false, error: 'Private IP addresses are not allowed.' };
    }
    return { ok: true, url: parsed };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!Array.isArray(records) || records.length === 0) {
      return { ok: false, error: 'Could not reach that store domain.' };
    }
    for (const rec of records) {
      if (isBlockedIp(rec.address)) {
        return { ok: false, error: 'That domain resolves to a restricted network address.' };
      }
    }
  } catch {
    return { ok: false, error: 'Could not resolve that store link.' };
  }

  return { ok: true, url: parsed };
}

function decodeHtmlEntities(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code >= 32 && code < 127 ? String.fromCharCode(code) : ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeCondition(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const val = raw.toLowerCase();
  if (val.includes('refurb') || val.includes('renewed')) return 'refurbished';
  if (val.includes('used') || val.includes('pre-owned') || val.includes('preowned') || val.includes('second')) {
    return 'used';
  }
  if (val.includes('new')) return 'new';
  return null;
}

function normalizeCurrency(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (CURRENCY_ALIASES.has(upper)) return CURRENCY_ALIASES.get(upper);
  return /^[A-Z]{3}$/.test(upper) ? upper : null;
}

function parsePriceNumber(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : null;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[^\d.,]/g, '').replace(/,/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 && num <= 100_000_000 ? num : null;
}

const COLLECTION_SCHEMA_TYPES = new Set([
  'collectionpage',
  'searchresultspage',
  'itemlist',
  'offercatalog',
  'categorycode',
]);

function getLdTypes(node) {
  const raw = node?.['@type'];
  const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return arr.map((t) => String(t).toLowerCase());
}

function findProductJsonLd(node) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findProductJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  const types = getLdTypes(node);
  if (types.includes('product')) return node;
  if (node['@graph']) return findProductJsonLd(node['@graph']);
  return null;
}

function hasCollectionJsonLd(node) {
  if (!node || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some((item) => hasCollectionJsonLd(item));
  const types = getLdTypes(node);
  if (types.some((t) => COLLECTION_SCHEMA_TYPES.has(t))) return true;
  if (node['@graph']) return hasCollectionJsonLd(node['@graph']);
  return false;
}

function extractOfferFromProduct(product) {
  if (!product?.offers) return { price: null, currency: null, condition: null };
  const offersList = Array.isArray(product.offers) ? product.offers : [product.offers];
  for (const offer of offersList) {
    if (!offer || typeof offer !== 'object') continue;
    const nested = Array.isArray(offer.offers) ? offer.offers[0] : offer;
    const price = parsePriceNumber(nested?.price ?? nested?.lowPrice ?? offer.price ?? offer.lowPrice);
    const currency = normalizeCurrency(nested?.priceCurrency ?? offer.priceCurrency);
    const condition = normalizeCondition(nested?.itemCondition ?? offer.itemCondition);
    if (price || currency || condition) {
      return { price, currency, condition };
    }
  }
  return { price: null, currency: null, condition: null };
}

function parseMetaTags(html) {
  const tags = new Map();
  const metaMatches = html.matchAll(/<meta\b[^>]*>/gi);
  for (const m of metaMatches) {
    const tag = m[0];
    const keyMatch = tag.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i);
    const contentMatch = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i);
    if (!keyMatch || !contentMatch) continue;
    const key = keyMatch[1].toLowerCase().trim();
    const val = decodeHtmlEntities(contentMatch[1]);
    if (val && !tags.has(key)) tags.set(key, val);
  }
  return tags;
}

function extractMetadataFromHtml(html) {
  let title = null;
  let brand = null;
  let description = null;
  let price = null;
  let currency = null;
  let condition = null;
  let siteName = null;
  let hasSingleProductSchema = false;
  let hasCollectionSchema = false;

  const ldMatches = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      if (hasCollectionJsonLd(parsed)) hasCollectionSchema = true;
      const product = findProductJsonLd(parsed);
      if (!product) continue;
      hasSingleProductSchema = true;
      if (!title && typeof product.name === 'string') title = decodeHtmlEntities(product.name);
      if (!brand) {
        const b = typeof product.brand === 'string' ? product.brand : product.brand?.name;
        if (typeof b === 'string') brand = decodeHtmlEntities(b);
      }
      if (!description && typeof product.description === 'string') {
        description = decodeHtmlEntities(product.description);
      }
      const offer = extractOfferFromProduct(product);
      if (price == null && offer.price != null) price = offer.price;
      if (!currency && offer.currency) currency = offer.currency;
      if (!condition && offer.condition) condition = offer.condition;
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  const meta = parseMetaTags(html);
  const ogType = (meta.get('og:type') || '').toLowerCase();
  const isSingleProductOgType = /^(?:og:)?product(?:\.item)?$/.test(ogType);

  if (!title) title = meta.get('og:title') || meta.get('twitter:title') || null;
  if (!title) {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch) title = decodeHtmlEntities(titleMatch[1]);
  }
  if (!brand) brand = meta.get('product:brand') || meta.get('og:brand') || null;
  if (!description) description = meta.get('og:description') || meta.get('description') || null;
  if (price == null) {
    price = parsePriceNumber(
      meta.get('product:price:amount') || meta.get('og:price:amount') || meta.get('price')
    );
  }
  if (!currency) {
    currency = normalizeCurrency(
      meta.get('product:price:currency') || meta.get('og:price:currency') || meta.get('pricecurrency')
    );
  }
  if (!condition) condition = normalizeCondition(meta.get('product:condition') || meta.get('itemcondition'));
  siteName = meta.get('og:site_name') || null;

  if (title && BLOCKED_BOT_TITLE_PATTERN.test(title.trim())) {
    title = null;
  }

  return {
    title: title ? sanitizeShortText(title, 200) : null,
    brand: brand ? sanitizeShortText(brand, 80) : null,
    description: description ? sanitizeShortText(description, 400) : null,
    price,
    currency,
    condition,
    siteName: siteName ? sanitizeShortText(siteName, 80) : null,
    hasSingleProductSchema,
    hasCollectionSchema,
    isSingleProductOgType,
  };
}

const SLUG_NOISE_SEGMENTS = new Set([
  'dp', 'gp', 'product', 'products', 'itm', 'item', 'p', 'pd', 'shop', 'listing',
  'buy', 'detail', 'details', 'en', 'us', 'ng', 'uk', 'ref', 'html', 'htm',
]);

function extractSlugHint(urlObj) {
  try {
    const rawSegments = urlObj.pathname
      .split('/')
      .map((s) => decodeURIComponent(s).trim())
      .filter(Boolean);

    const candidateSegments = rawSegments
      .filter((seg) => {
        const lower = seg.toLowerCase().replace(/\.(html?|php|aspx?)$/i, '');
        if (!lower || SLUG_NOISE_SEGMENTS.has(lower)) return false;
        if (/^[a-z0-9]{10}$/i.test(lower) && /\d/.test(lower)) return false; // ASIN / SKU token
        if (/^\d+$/.test(lower)) return false;
        return /[-_\s]/.test(lower) || lower.length >= 6;
      })
      .map((seg) =>
        seg
          .replace(/\.(html?|php|aspx?)$/i, '')
          .replace(/[-_+]+/g, ' ')
          .replace(/\b[a-f0-9]{8,}\b/gi, '')
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter((seg) => seg.length >= 4);

    if (candidateSegments.length === 0) return null;
    // Prefer the longest descriptive segment (usually the product title slug)
    candidateSegments.sort((a, b) => b.length - a.length);
    return sanitizeShortText(candidateSegments[0], 160);
  } catch {
    return null;
  }
}

const SINGLE_PRODUCT_PATH_PATTERNS = [
  /\/dp\/[a-z0-9]{8,}/i,
  /\/gp\/product\//i,
  /\/itm\//i,
  /\/ip\//i,
  /\/listing\/\d+/i,
  /\/products?\/[^/?#]+/i,
  /\/items?\/[^/?#]+/i,
  /\/pd\/[^/?#]+/i,
  /\/p\/[^/?#]+/i,
];

const SINGLE_PRODUCT_QUERY_KEYS = new Set([
  'asin', 'pid', 'sku', 'product_id', 'productid', 'item_id', 'itemid', 'offer_id', 'id',
]);

const SEARCH_QUERY_KEYS = new Set([
  'q', 'k', 'query', 'search', 'keyword', 'keywords', '_nkw', 'searchtext', 'search_query', 'searchterm', 'ft',
]);

const GENERIC_CATEGORY_SEGMENTS = new Set([
  'phones', 'smartphones', 'mobile', 'mobiles', 'laptops', 'computers', 'electronics',
  'tablets', 'watches', 'smartwatches', 'shoes', 'sneakers', 'clothing', 'clothes',
  'fashion', 'apparel', 'mens', 'womens', 'kids', 'beauty', 'skincare', 'perfumes',
  'fragrances', 'accessories', 'bags', 'jewelry', 'appliances', 'home', 'kitchen',
  'furniture', 'gaming', 'consoles', 'games', 'cameras', 'audio', 'headphones',
  'earbuds', 'speakers', 'tvs', 'televisions', 'monitors', 'printers', 'groceries',
  'sports', 'fitness', 'automotive', 'tools', 'toys', 'books', 'deals', 'bestsellers',
  'trending', 'featured', 'clearance', 'sale', 'sales', 'new-arrivals', 'catalog',
  'categories', 'category', 'collections', 'shop', 'store', 'products', 'items',
]);

const CATEGORY_TITLE_PATTERNS = [
  /^(?:search results|results for|amazon\.[^:]+:\s*)/i,
  /^(?:shop|buy)\s+.{2,60}\s+(?:online|at\s+|for sale)/i,
  /\bfor sale\s*\|\s*ebay$/i,
  /\s+-\s+buy\s+.+\s+online\s+at\s+best\s+prices/i,
];

function isLocaleSegment(seg) {
  return /^(?:[a-z]{2}|[a-z]{2}-[a-z]{2})$/i.test(seg);
}

function hasSingleProductUrlSignature(urlObj) {
  const path = urlObj.pathname || '/';
  if (SINGLE_PRODUCT_PATH_PATTERNS.some((re) => re.test(path))) return true;
  for (const [key, val] of urlObj.searchParams.entries()) {
    if (SINGLE_PRODUCT_QUERY_KEYS.has(key.toLowerCase()) && val.trim().length >= 3) return true;
  }
  return false;
}

export function detectNonProductPage(urlObj, meta = {}) {
  const hasSingleProductSchema = Boolean(meta.hasSingleProductSchema);
  const hasCollectionSchema = Boolean(meta.hasCollectionSchema);
  const isSingleProductOgType = Boolean(meta.isSingleProductOgType);
  const hasPrice = meta.price != null;

  // Authoritative single-product page signals override generic heuristics
  if (hasSingleProductSchema || isSingleProductOgType) {
    return { isNonProduct: false };
  }

  const path = urlObj.pathname || '/';
  const lowerPath = path.toLowerCase();
  const segments = path.split('/').map((s) => decodeURIComponent(s).trim()).filter(Boolean);
  const nonLocaleSegments =
    segments.length > 0 && isLocaleSegment(segments[0]) ? segments.slice(1) : segments;
  const isProductRoute = hasSingleProductUrlSignature(urlObj);

  // Explicit collection/search schema with no single-product schema
  if (hasCollectionSchema && !hasPrice) {
    return {
      isNonProduct: true,
      error: 'That looks like a category or search page — open a specific product listing and paste that link instead.',
    };
  }

  // Homepage check (no path beyond optional locale and no product ID query param)
  if (nonLocaleSegments.length === 0 && !isProductRoute && !hasPrice) {
    return {
      isNonProduct: true,
      error: 'That looks like a store homepage — open a specific product listing and paste that link instead.',
    };
  }

  if (!isProductRoute) {
    // Search page path or active search query parameters
    if (
      /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:s|sch|search|catalogsearch|find|results)(?:\/|$)/i.test(lowerPath) ||
      /\/(?:searchpage|search_results|searchresults)(?:\.|$)/i.test(lowerPath)
    ) {
      return {
        isNonProduct: true,
        error: 'That looks like a search results page — open a specific product listing and paste that link instead.',
      };
    }

    for (const [key, val] of urlObj.searchParams.entries()) {
      if (SEARCH_QUERY_KEYS.has(key.toLowerCase()) && val.trim().length > 0) {
        return {
          isNonProduct: true,
          error: 'That looks like a search results page — open a specific product listing and paste that link instead.',
        };
      }
    }

    // Category / collection / browse routes
    if (
      /\/(?:category|categories|departments?|catalogsearch)(?:\/|$)/i.test(lowerPath) ||
      /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:b|c|cp|browse|wholesale)(?:\/|$)/i.test(lowerPath) ||
      /\/gp\/(?:bestsellers|browse|new-releases|movers-and-shakers)/i.test(lowerPath) ||
      (/\/collections(?:\/|$)/i.test(lowerPath) && !/\/products?\/[^/]+/i.test(lowerPath)) ||
      /\/(?:products?|shop|store|catalog|deals|bestsellers|new-arrivals|sale)\/?$/i.test(lowerPath)
    ) {
      return {
        isNonProduct: true,
        error: 'That looks like a category or collection page — open a specific product listing and paste that link instead.',
      };
    }

    // Single generic category word (e.g. /smartphones/, /laptops/) with no price
    if (nonLocaleSegments.length === 1 && !hasPrice) {
      const seg = nonLocaleSegments[0].toLowerCase().replace(/\/+$/, '');
      if (GENERIC_CATEGORY_SEGMENTS.has(seg)) {
        return {
          isNonProduct: true,
          error: 'That looks like a category page — open a specific product listing and paste that link instead.',
        };
      }
    }
  }

  // Title-based category/search page signal when no price or Product schema was found
  if (!hasPrice && meta.title && CATEGORY_TITLE_PATTERNS.some((re) => re.test(meta.title))) {
    return {
      isNonProduct: true,
      error: 'That looks like a category or search page — open a specific product listing and paste that link instead.',
    };
  }

  return { isNonProduct: false };
}

export async function fetchProductLinkDetails(rawUrl) {
  const initialCheck = await validateSafePublicUrl(rawUrl);
  if (!initialCheck.ok) {
    return { ok: false, invalidUrl: true, error: initialCheck.error };
  }

  let currentUrl = initialCheck.url;
  const fallbackSlug = extractSlugHint(currentUrl);
  let html = '';
  let fetchBlocked = false;

  try {
    let res = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      res = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) break;
        const resolved = new URL(loc, currentUrl).toString();
        const hopCheck = await validateSafePublicUrl(resolved);
        if (!hopCheck.ok) {
          return { ok: false, invalidUrl: true, error: hopCheck.error };
        }
        currentUrl = hopCheck.url;
        continue;
      }
      break;
    }

    if (res && res.ok) {
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html') || contentType.includes('application/xhtml') || !contentType) {
        const reader = res.body?.getReader();
        if (reader) {
          const decoder = new TextDecoder();
          let bytes = 0;
          while (bytes < MAX_HTML_BYTES) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            html += decoder.decode(value, { stream: true });
          }
          reader.cancel().catch(() => {});
        } else {
          html = (await res.text()).slice(0, MAX_HTML_BYTES);
        }
      }
    } else {
      fetchBlocked = true;
    }
  } catch {
    fetchBlocked = true;
  }

  const host = currentUrl.hostname.replace(/^www\./i, '');
  const urlSlugHint = extractSlugHint(currentUrl) || fallbackSlug;
  const meta = html ? extractMetadataFromHtml(html) : {};

  const nonProductCheck = detectNonProductPage(currentUrl, meta);
  if (nonProductCheck.isNonProduct) {
    return {
      ok: false,
      nonProductPage: true,
      error: nonProductCheck.error,
    };
  }

  if (!meta.title && !urlSlugHint) {
    return {
      ok: false,
      blockedBySite: fetchBlocked || true,
      error: 'That store blocked automatic link reading — paste the product name or take a photo instead.',
    };
  }

  return {
    ok: true,
    finalUrl: currentUrl.toString(),
    host,
    siteName: meta.siteName || host,
    title: meta.title || null,
    brand: meta.brand || null,
    description: meta.description || null,
    price: meta.price ?? null,
    currency: meta.currency || null,
    condition: meta.condition || null,
    urlSlugHint,
    blockedBySite: fetchBlocked,
  };
}
