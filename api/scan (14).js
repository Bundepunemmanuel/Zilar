import { GoogleGenAI } from '@google/genai';
import { hashIp, nextMidnightUTC, getModeCount, recordEvent } from './_lib/ipLimit.js';
import {
  sanitizeText,
  sanitizeShortText,
  sanitizeSpecs,
  sanitizeNames,
  IDENTIFICATION_CONFIDENCE_LEVELS,
  UNCERTAINTY_REASONS,
} from './_lib/sanitize.js';
import { recordScanResult } from './_lib/scanHistory.js';
import { getUserIdFromRequest } from './_lib/auth.js';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const TAVILY_API_KEY = process.env.TAVILY_API_KEY;
const EXA_API_KEY = process.env.EXA_API_KEY;

const FREE_SCAN_LIMIT = 3;
const MAX_ASKING_PRICE = 100_000_000; // sanity ceiling against fat-fingered input, not a real-world price cap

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
async function getScanStatus({ ipHash, userId }) {
  const count = await getModeCount({ ipHash, userId, modes: ['check', 'best'] });
  if (count == null) {
    // Fail open on a read error — a broken limit check should not block
    // real usage; the write step below is what actually matters.
    return { used: 0, limit: FREE_SCAN_LIMIT, resetsAt: nextMidnightUTC() };
  }
  return { used: count, limit: FREE_SCAN_LIMIT, resetsAt: nextMidnightUTC() };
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

async function searchTavily(query) {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: TAVILY_API_KEY,
      query,
      max_results: 5,
      include_images: true,
      include_domains: SHOPPING_DOMAINS,
      include_domains_mode: 'prefer', // bias toward these domains without excluding the rest of the web
    }),
  });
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
async function searchExa(query) {
  const res = await fetch('https://api.exa.ai/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': EXA_API_KEY },
    body: JSON.stringify({
      query,
      numResults: 5,
      contents: { text: { maxCharacters: 800 } },
    }),
  });
  const data = await res.json();
  const results = Array.isArray(data.results) ? data.results : [];
  return results.map((r) => ({
    title: r.title,
    content: r.text,
    url: r.url,
    image: r.image || null,
  }));
}

async function searchWithFallback(query) {
  if (TAVILY_API_KEY) {
    try {
      const results = await searchTavily(query);
      if (results.length > 0) return results;
    } catch (e) {
      console.error('Tavily search failed, falling back to Exa:', e);
    }
  }
  if (EXA_API_KEY) {
    try {
      return await searchExa(query);
    } catch (e) {
      console.error('Exa search also failed:', e);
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
const CATEGORY_PAGE_URL_PATTERN = /\/(search|s|category|catalogsearch|browse|collections)(\/|\?|$)|[?&](q|query|keyword)=/i;

function looksLikeCategoryPageUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    const u = new URL(url);
    return CATEGORY_PAGE_URL_PATTERN.test(u.pathname) || CATEGORY_PAGE_URL_PATTERN.test(u.search);
  } catch (e) {
    return CATEGORY_PAGE_URL_PATTERN.test(url);
  }
}

function attachImages(sourceList, searchResults) {
  if (!Array.isArray(sourceList)) return sourceList;

  // If the same image URL shows up more than once across this result set,
  // it's a generic/stock/placeholder image (or a search provider re-using
  // one thumbnail for several listings) rather than something specific to
  // any one product — so drop it everywhere instead of showing it as if it
  // depicted a particular listing.
  const imageCounts = new Map();
  for (const r of searchResults) {
    if (!r.image) continue;
    imageCounts.set(r.image, (imageCounts.get(r.image) || 0) + 1);
  }

  const byUrl = new Map(searchResults.map((r) => [normalizeUrlForMatch(r.url), r.image]));

  return sourceList.map((s) => {
    const rawImage = byUrl.get(normalizeUrlForMatch(s.url)) || null;
    const isDuplicate = rawImage && imageCounts.get(rawImage) > 1;
    const isLogo = rawImage && looksLikeLogoUrl(rawImage);
    return {
      ...s,
      image: isDuplicate || isLogo ? null : rawImage,
      shipping_scope: shippingScopeForUrl(s.url),
      is_category_page: looksLikeCategoryPageUrl(s.url),
    };
  });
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

function flagPriceOutliers(sources) {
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

  const prices = list.map((s) => Number(s.price)).filter(Number.isFinite);
  if (prices.length < MIN_SOURCES_FOR_OUTLIER_CHECK) {
    return { sources: list, spreadWarning: null };
  }

  const med = median(prices);
  const flagged = list.map((s) => {
    const p = Number(s.price);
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

function sanitizeCurrencyCode(code, fallback) {
  const normalized = typeof code === 'string' ? code.trim().toUpperCase() : '';
  return CURRENCY_CODE_PATTERN.test(normalized) ? normalized : fallback;
}

async function fetchRate(from, to) {
  if (from === to) return 1;
  try {
    const res = await fetch(`${FRANKFURTER_API}/rate/${from.toLowerCase()}/${to.toLowerCase()}`);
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
  return sources.map((s) => {
    const from = sanitizeCurrencyCode(s.source_currency, displayCurrency);
    const price = Number(s.price);
    if (!Number.isFinite(price) || from === displayCurrency) {
      return { ...s, display_currency: displayCurrency };
    }
    const rate = rates.get(from);
    if (rate == null) {
      // Could not get a real rate — show the TRUE number in its own real
      // currency rather than silently mislabeling it with the wrong symbol.
      // This is what directly replaces the old bug (a raw USD price shown
      // with a ₦ symbol and zero conversion).
      return { ...s, display_currency: from };
    }
    return { ...s, price: Math.round(price * rate * 100) / 100, display_currency: displayCurrency };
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
  const userId = await getUserIdFromRequest(req);

  // ---- GET: report scan status only, no side effects ----
  if (req.method === 'GET') {
    try {
      const status = await getScanStatus({ ipHash, userId });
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
      // Not yet sent by the client today — identify.js returns these, but
      // the frontend doesn't currently forward them into this endpoint's
      // request body. Destructured here (and clamped below) so scan
      // history starts capturing them automatically the moment that
      // wiring is added, with zero further backend changes needed.
      identificationConfidence,
      uncertaintyReason,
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

    // ---- Server-side limit check (the real enforcement, not just the UI's) ----
    // This is the ONLY quota this endpoint consumes from, and it's consumed
    // only on a successful verdict below — never here, and never by the
    // separate identify step (see api/identify.js and api/_lib/ipLimit.js).
    const status = await getScanStatus({ ipHash, userId });
    if (status.used >= status.limit) {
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

    const locationLine =
      city && country ? `${city}, ${country}` : country || 'the user\'s general region';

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

    // ---- Step 1: live web search — Tavily first, Exa only if Tavily fails or is empty ----
    // Location is deliberately NOT part of the query sent to the search
    // provider: it's used only for currency (above) and the shipping-cost
    // caveat (below), never to steer which platforms/pages get searched.
    //
    // Both modes use the SAME plain "<item> price <currency>" phrasing —
    // best mode used to add a literal "best price", but that phrasing is
    // exactly what comparison-aggregator and SEO-bait pages are written to
    // rank for, and it demonstrably pushed results away from the item's
    // actual retail listing in testing (same item, same platform, found
    // instantly under "price" but came back with nothing under "best
    // price"). The ranking-by-cheapest-first happens in the verdict prompt
    // below, not by begging the search query for it.
    const searchQuery = `${safeSearchQuery} price ${currency}`;
    const searchResults = await searchWithFallback(searchQuery);
    const sourceCount = searchResults.length;

    const sourcesText =
      sourceCount > 0
        ? searchResults
            .map((r, i) => `[${i + 1}] ${r.title}\n${r.content}\nURL: ${r.url}`)
            .join('\n\n')
        : 'No live search results were found for this item.';

    // ---- Step 2: write the result, grounded ONLY in the search results above ----
    let verdictPrompt;

    if (scanMode === 'best') {
      verdictPrompt = `You are the pricing engine for Zilar, a shopping app that helps users find the best price for something they want to buy.

Item: ${safeProductName}${safeBrand ? ` (${safeBrand})` : ''}
Location: ${locationLine}
Currency: ${currency}

Here are real, current web search results about this item or similar listings:

${sourcesText}

Using ONLY the information above — never invent a price or URL that isn't in these results:
1. Set "confidence" to "high" only if multiple results clearly price this exact item, "medium" if results are for similar items or only one exact match, or "insufficient_data" if the results above don't give you anything usable.
2. Give a one-sentence "confidence_basis" explaining why, referencing how many sources you actually found.
3. List every usable listing FROM THE RESULTS ABOVE ONLY as "sources", sorted CHEAPEST FIRST, each with a name, a price, the exact URL given above, and "source_currency": the 3-letter ISO code for whatever currency THIS specific listing's price is actually stated in (read the symbol/code next to the price in that result's own text — e.g. "$" or "USD" means USD, "₦" or "NGN" means NGN — do NOT assume every listing is already in ${currency} just because that's what was asked for; a US retailer's page is usually USD regardless of what currency the user wants to see). For "name": lead with the platform or retailer (e.g. "Facebook Marketplace", "Jumia", "Amazon"), never an individual seller's personal name as the main label.
4. Write a one-sentence "explanation" in plain language describing how you arrived at this.
5. Never mention shipping, delivery costs, or the user's location in "notes" — a separate caveat already covers that. Use "notes" only for anything else worth flagging about this result, or leave it as an empty string if nothing else applies.

Use only plain ASCII text in every field.

Respond with ONLY valid JSON, no markdown fences, no extra commentary, in exactly this shape:
{
  "confidence": "high" | "medium" | "insufficient_data",
  "confidence_basis": string,
  "sources": [{"name": string, "price": number, "source_currency": string, "url": string}],
  "explanation": string,
  "notes": string
}`;
    } else {
      verdictPrompt = `You are the pricing engine for Zilar, a shopping app that tells users whether an asking price is fair.

Item: ${safeProductName}${safeBrand ? ` (${safeBrand})` : ''}
Asking price: ${askingPrice} ${currency}
Location: ${locationLine}

Here are real, current web search results about this item or similar listings:

${sourcesText}

Using ONLY the information above — never invent a price or URL that isn't in these results:
1. Set "confidence" to "high" only if multiple results clearly price this exact item, "medium" if results are for similar items or only one exact match, or "insufficient_data" if the results above don't give you anything usable.
2. Give a one-sentence "confidence_basis" explaining why, referencing how many sources you actually found.
3. If you have enough to estimate one, give a fair-price range as "fair_price_low" and "fair_price_high", PLUS "fair_price_currency": the 3-letter ISO code for whatever currency those two figures are actually computed in. Do your best to base the range on listings already in ${currency} if you have any; if not, it's fine to compute it from whatever currency your evidence is actually in and report that honestly in "fair_price_currency" rather than mislabeling it as ${currency}. If confidence is "insufficient_data", set fair_price_low and fair_price_high to null — do not guess a range.
4. List up to 3 cheaper sources FROM THE RESULTS ABOVE ONLY, each with a name, a price, "source_currency" (the 3-letter ISO code for whatever currency THIS specific listing's price is actually stated in — read the symbol/code next to the price in that result's own text, don't assume it's already ${currency}), and the exact URL given above. For "name": lead with the platform or retailer, never an individual seller's personal name. If distinguishing multiple listings on the same platform, use a neutral descriptor (e.g. "(listing from Oct 2026)"), not a person's name.
5. Write a one-sentence "explanation" in plain language describing how you arrived at this — what you compared the asking price against.
6. Never mention shipping, delivery costs, or the user's location in "notes" — a separate caveat already covers that. Use "notes" only for anything else worth flagging about this result, or leave it as an empty string if nothing else applies.

Use only plain ASCII text in every field.

Respond with ONLY valid JSON, no markdown fences, no extra commentary, in exactly this shape:
{
  "confidence": "high" | "medium" | "insufficient_data",
  "confidence_basis": string,
  "fair_price_low": number or null,
  "fair_price_high": number or null,
  "fair_price_currency": string or null,
  "cheaper_sources": [{"name": string, "price": number, "source_currency": string, "url": string}],
  "explanation": string,
  "notes": string
}`;
    }

    const verdictResponse = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [{ role: 'user', parts: [{ text: verdictPrompt }] }],
      // Same rationale as identify.js: temperature/topP/topK are ignored
      // on this model generation, so they're left out entirely rather than
      // set to a value that silently does nothing. thinkingLevel 'medium'
      // gives more reasoning budget than this model's 'minimal' default
      // for judging source quality and writing an honest confidence_basis
      // — lower than identify.js's 'high' since this step is weighing text
      // search results, not hunting for small visual details.
      //
      // Guaranteed JSON from the API itself — no more manual markdown-fence
      // stripping needed.
      config: {
        thinkingConfig: { thinkingLevel: 'medium' },
        responseMimeType: 'application/json',
      },
    });

    let parsed;
    try {
      parsed = JSON.parse(verdictResponse.text || '{}');
    } catch (e) {
      console.error('Could not parse verdict response:', verdictResponse.text);
      return res.status(502).json({ error: 'Could not read the pricing result. Try again.' });
    }

    // ---- Honesty guards: never let the model report confidence/evidence
    // that the real search results don't back up ----
    if (sourceCount === 0) {
      parsed.confidence = 'insufficient_data';
      parsed.fair_price_low = null;
      parsed.fair_price_high = null;
      parsed.confidence_basis = 'No live listings were found for this item, so a reliable price comparison isn\u2019t possible right now.';
    }

    parsed.product_name = safeProductName;
    parsed.brand = safeBrand;
    parsed.specifications = safeSpecifications;
    parsed.source_count = sourceCount;
    parsed.confidence_basis = sanitizeText(parsed.confidence_basis);
    parsed.explanation = sanitizeText(parsed.explanation);
    parsed.notes = sanitizeText(parsed.notes);
    parsed.mode = scanMode;

    // Data-freshness: this is live at scan time, not cached — but the user
    // may read the result well after it was generated, so say exactly when
    // it was fetched rather than imply it's current indefinitely.
    parsed.generated_at = new Date().toISOString();

    // Shipping caveat: the only place location is allowed to influence the
    // result, since it was intentionally kept out of the search query above.
    parsed.shipping_caveat = sanitizeText(
      `Prices shown are from general web listings and may not include shipping or delivery costs to ${locationLine}.`
    );

    const displayCurrency = sanitizeCurrencyCode(currency, String(currency || 'USD').toUpperCase());

    if (scanMode === 'best') {
      const withImages = attachImages(sanitizeNames(parsed.sources), searchResults);
      const rates = await getRatesMap(
        withImages.map((s) => sanitizeCurrencyCode(s.source_currency, displayCurrency)),
        displayCurrency
      );
      const converted = convertSourcePrices(withImages, displayCurrency, rates);
      const { sources, spreadWarning } = flagPriceOutliers(converted);
      parsed.sources = sources;
      parsed.price_spread_warning = spreadWarning;
    } else {
      const fairCurrency = sanitizeCurrencyCode(parsed.fair_price_currency, displayCurrency);
      const withImages = attachImages(sanitizeNames(parsed.cheaper_sources), searchResults);
      const neededCurrencies = withImages.map((s) => sanitizeCurrencyCode(s.source_currency, displayCurrency));
      const fairRangePresent = parsed.fair_price_low != null && parsed.fair_price_high != null;
      if (fairRangePresent && fairCurrency !== displayCurrency) neededCurrencies.push(fairCurrency);
      const rates = await getRatesMap(neededCurrencies, displayCurrency);

      // The fair-price range has to be in the SAME unit as the asking price
      // (already typed in the display currency) before any percent-diff
      // math means anything. If it isn't already in that currency and a
      // real conversion rate isn't available, the honest move is
      // insufficient_data — never silently compare mismatched currencies
      // the way the old code did (a raw USD figure treated as if it were
      // already Naira).
      let fairLow = parsed.fair_price_low;
      let fairHigh = parsed.fair_price_high;
      if (fairRangePresent && fairCurrency !== displayCurrency) {
        const rate = rates.get(fairCurrency);
        if (rate == null) {
          fairLow = null;
          fairHigh = null;
          parsed.confidence = 'insufficient_data';
          parsed.confidence_basis = `Found pricing data in ${fairCurrency}, but could not convert it to ${displayCurrency} to compare against your asking price.`;
        } else {
          fairLow = Math.round(fairLow * rate * 100) / 100;
          fairHigh = Math.round(fairHigh * rate * 100) / 100;
        }
      }
      parsed.fair_price_low = fairLow;
      parsed.fair_price_high = fairHigh;

      // Verdict and percentage are computed here, not by the model.
      const { verdict, percentDiff } = computeVerdict(Number(askingPrice), fairLow, fairHigh);
      parsed.verdict = verdict;
      parsed.verdict_label = VERDICT_LABELS[verdict];
      parsed.percent_diff = percentDiff;

      const converted = convertSourcePrices(withImages, displayCurrency, rates);
      const { sources, spreadWarning } = flagPriceOutliers(converted);
      parsed.cheaper_sources = sources;
      parsed.price_spread_warning = spreadWarning;
    }

    // One comparable "best price found" value regardless of mode: the
    // cheapest of whichever listing array this mode actually produced
    // (parsed.sources in 'best' mode, parsed.cheaper_sources in 'check'
    // mode) — rather than two differently-shaped, differently-named
    // columns that scan history would have to special-case by mode later.
    const listingsForHistory = scanMode === 'best' ? parsed.sources : parsed.cheaper_sources;
    const historyPrices = (listingsForHistory || []).map((s) => Number(s.price)).filter(Number.isFinite);
    const bestPriceForHistory = historyPrices.length ? Math.min(...historyPrices) : null;

    // Only recorded on success — a failed scan never reaches this line.
    // userId was already resolved at the top of the handler (needed early
    // for the quota check above), so it's just reused here, not re-fetched.
    await recordScan({ ipHash, userId, mode: scanMode });

    // Fire-and-forget in spirit (see recordScanResult's own error handling)
    // but awaited here so a Vercel serverless function doesn't get frozen
    // mid-write the instant the response below is sent.
    await recordScanResult({
      ipHash,
      userId,
      mode: scanMode,
      productName: safeProductName,
      brand: safeBrand,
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
    });

    return res.status(200).json(parsed);
  } catch (err) {
    console.error('scan.js error:', err);
    if (err?.status === 429) {
      return res
        .status(429)
        .json({ error: 'Zilar hit its API usage limit for right now. Wait a few minutes and try again.' });
    }
    return res.status(500).json({ error: 'Something went wrong checking this price. Try again.' });
  }
}
