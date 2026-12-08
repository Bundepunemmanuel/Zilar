import { GoogleGenAI } from '@google/genai';
import { hashIp, nextMidnightUTC, getModeCount, recordEvent } from './_lib/ipLimit.js';
import { sanitizeText, sanitizeShortText, sanitizeSpecs, sanitizeNames } from './_lib/sanitize.js';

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

async function getScanStatus(ipHash) {
  const count = await getModeCount(ipHash, ['check', 'best']);
  if (count == null) {
    // Fail open on a read error — a broken limit check should not block
    // real usage; the write step below is what actually matters.
    return { used: 0, limit: FREE_SCAN_LIMIT, resetsAt: nextMidnightUTC() };
  }
  return { used: count, limit: FREE_SCAN_LIMIT, resetsAt: nextMidnightUTC() };
}

async function recordScan(ipHash, mode) {
  await recordEvent(ipHash, mode);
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
    const image = byUrl.get(normalizeUrlForMatch(s.url)) || null;
    const isDuplicate = image && imageCounts.get(image) > 1;
    return { ...s, image: isDuplicate ? null : image };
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
  if (!Array.isArray(sources) || sources.length < MIN_SOURCES_FOR_OUTLIER_CHECK) {
    return { sources: Array.isArray(sources) ? sources : [], spreadWarning: null };
  }

  const prices = sources.map((s) => Number(s.price)).filter(Number.isFinite);
  if (prices.length < MIN_SOURCES_FOR_OUTLIER_CHECK) {
    return { sources, spreadWarning: null };
  }

  const med = median(prices);
  const flagged = sources.map((s) => {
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

export default async function handler(req, res) {
  const ipHash = hashIp(req);

  // ---- GET: report scan status only, no side effects ----
  if (req.method === 'GET') {
    try {
      const status = await getScanStatus(ipHash);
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
    } = req.body || {};

    const scanMode = mode === 'best' ? 'best' : 'check';

    // ---- Server-side limit check (the real enforcement, not just the UI's) ----
    // This is the ONLY quota this endpoint consumes from, and it's consumed
    // only on a successful verdict below — never here, and never by the
    // separate identify step (see api/identify.js and api/_lib/ipLimit.js).
    const status = await getScanStatus(ipHash);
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
3. List every usable listing FROM THE RESULTS ABOVE ONLY as "sources", sorted CHEAPEST FIRST, each with a name, a price (in ${currency}), and the exact URL given above. For "name": lead with the platform or retailer (e.g. "Facebook Marketplace", "Jumia", "Amazon"), never an individual seller's personal name as the main label.
4. Write a one-sentence "explanation" in plain language describing how you arrived at this.
5. Never mention shipping, delivery costs, or the user's location in "notes" — a separate caveat already covers that. Use "notes" only for anything else worth flagging about this result, or leave it as an empty string if nothing else applies.

Use only plain ASCII text in every field.

Respond with ONLY valid JSON, no markdown fences, no extra commentary, in exactly this shape:
{
  "confidence": "high" | "medium" | "insufficient_data",
  "confidence_basis": string,
  "sources": [{"name": string, "price": number, "url": string}],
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
3. If you have enough to estimate one, give a fair-price range as "fair_price_low" and "fair_price_high". If confidence is "insufficient_data", set both to null — do not guess a range.
4. List up to 3 cheaper sources FROM THE RESULTS ABOVE ONLY, each with a name, a price, and the exact URL given above. For "name": lead with the platform or retailer, never an individual seller's personal name. If distinguishing multiple listings on the same platform, use a neutral descriptor (e.g. "(listing from Oct 2026)"), not a person's name.
5. Write a one-sentence "explanation" in plain language describing how you arrived at this — what you compared the asking price against.
6. Never mention shipping, delivery costs, or the user's location in "notes" — a separate caveat already covers that. Use "notes" only for anything else worth flagging about this result, or leave it as an empty string if nothing else applies.

Use only plain ASCII text in every field.

Respond with ONLY valid JSON, no markdown fences, no extra commentary, in exactly this shape:
{
  "confidence": "high" | "medium" | "insufficient_data",
  "confidence_basis": string,
  "fair_price_low": number or null,
  "fair_price_high": number or null,
  "cheaper_sources": [{"name": string, "price": number, "url": string}],
  "explanation": string,
  "notes": string
}`;
    }

    const verdictResponse = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [{ role: 'user', parts: [{ text: verdictPrompt }] }],
    });

    const verdictCleaned = (verdictResponse.text || '').replace(/```json|```/g, '').trim();
    let parsed;
    try {
      parsed = JSON.parse(verdictCleaned);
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

    if (scanMode === 'best') {
      const withImages = attachImages(sanitizeNames(parsed.sources), searchResults);
      const { sources, spreadWarning } = flagPriceOutliers(withImages);
      parsed.sources = sources;
      parsed.price_spread_warning = spreadWarning;
    } else {
      // Verdict and percentage are computed here, not by the model.
      const { verdict, percentDiff } = computeVerdict(
        Number(askingPrice),
        parsed.fair_price_low,
        parsed.fair_price_high
      );
      parsed.verdict = verdict;
      parsed.verdict_label = VERDICT_LABELS[verdict];
      parsed.percent_diff = percentDiff;
      const withImages = attachImages(sanitizeNames(parsed.cheaper_sources), searchResults);
      const { sources, spreadWarning } = flagPriceOutliers(withImages);
      parsed.cheaper_sources = sources;
      parsed.price_spread_warning = spreadWarning;
    }

    // Only recorded on success — a failed scan never reaches this line.
    await recordScan(ipHash, scanMode);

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
