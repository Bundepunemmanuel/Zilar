import { createHash } from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const TAVILY_API_KEY = process.env.TAVILY_API_KEY;
const EXA_API_KEY = process.env.EXA_API_KEY;
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

const FREE_SCAN_LIMIT = 3;
const MAX_ASKING_PRICE = 100_000_000; // sanity ceiling against fat-fingered input, not a real-world price cap
const MAX_IMAGE_BYTES = 6 * 1024 * 1024; // generous ceiling for the already-resized payload we actually receive

// ---------- Per-IP scan limit (also serves as basic abuse protection) ----------
// Real, honest, server-side — replaces a client-side counter that was
// trivially reset by clearing cookies. Resets at UTC midnight, every day.

function hashIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim()
    || req.socket?.remoteAddress
    || 'unknown';
  return createHash('sha256').update(ip).digest('hex');
}

function startOfTodayUTC() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

function nextMidnightUTC() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
}

async function getScanStatus(ipHash) {
  const { count, error } = await supabase
    .from('scan_log')
    .select('id', { count: 'exact', head: true })
    .eq('ip_hash', ipHash)
    .gte('created_at', startOfTodayUTC());

  if (error) {
    console.error('scan_log count error:', error);
    // Fail open on a read error — a broken limit check should not block
    // real usage; the write step below is what actually matters.
    return { used: 0, limit: FREE_SCAN_LIMIT, resetsAt: nextMidnightUTC() };
  }

  return { used: count || 0, limit: FREE_SCAN_LIMIT, resetsAt: nextMidnightUTC() };
}

async function recordScan(ipHash, mode) {
  const { error } = await supabase.from('scan_log').insert({ ip_hash: ipHash, mode });
  if (error) console.error('scan_log insert error:', error);
}

// ---------- Search providers (Tavily primary, Exa fallback) ----------

async function searchTavily(query) {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: TAVILY_API_KEY,
      query,
      max_results: 5,
      include_images: true,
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

function attachImages(sourceList, searchResults) {
  if (!Array.isArray(sourceList)) return sourceList;
  const byUrl = new Map(searchResults.map((r) => [r.url, r.image]));
  return sourceList.map((s) => ({ ...s, image: byUrl.get(s.url) || null }));
}

// ---------- Text sanitizing (backstop against stylized/lookalike glyphs) ----------

function sanitizeText(value) {
  if (typeof value !== 'string') return value;
  return value.normalize('NFKC');
}

function sanitizeNames(list) {
  if (!Array.isArray(list)) return list;
  return list.map((s) => ({ ...s, name: sanitizeText(s.name) }));
}

function sanitizeSpecs(list) {
  if (!Array.isArray(list)) return list;
  return list.map((s) => ({ ...s, label: sanitizeText(s.label), value: sanitizeText(s.value) }));
}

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
    const {
      imageBase64,
      mimeType,
      textDescription,
      askingPrice,
      currency,
      city,
      country,
      mode, // 'check' (default) or 'best'
    } = req.body || {};

    const scanMode = mode === 'best' ? 'best' : 'check';

    // ---- Server-side limit check (the real enforcement, not just the UI's) ----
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
    if (!imageBase64 && (!textDescription || !textDescription.trim())) {
      return res.status(400).json({ error: "Add a photo, or describe what you're buying." });
    }
    if (textDescription && textDescription.trim().length < 3) {
      return res.status(400).json({
        error: 'Add a few more details, such as the brand, model, condition, or size, so Zilar can identify it.',
      });
    }
    if (imageBase64) {
      const approxBytes = Math.floor((imageBase64.length * 3) / 4);
      if (approxBytes > MAX_IMAGE_BYTES) {
        return res.status(400).json({ error: 'Please upload an image smaller than 10 MB.' });
      }
      if (!mimeType || !mimeType.startsWith('image/')) {
        return res.status(400).json({ error: 'That file doesn\u2019t look like an image. Try a photo instead.' });
      }
    }

    const locationLine =
      city && country ? `${city}, ${country}` : country || 'the user\'s general region';

    // ---- Step 1: identify the item + extract real specifications ----
    const idParts = [
      {
        text: `Identify this product as precisely as you can from the photo or description below, and extract whatever real specifications are visible or stated (for electronics: things like storage, RAM, CPU/GPU, screen size; for shoes/clothing: size, colorway, condition; for anything: condition, age, included accessories — whatever is actually relevant to THIS category of item, not a fixed checklist).

${textDescription ? `Description from the user: ${textDescription}` : ''}

For each specification you include, set "assumed" to true if you could NOT actually determine it from the photo/description and are filling in a reasonable default, or false if it's actually visible/stated. Only include specifications that matter for pricing this specific category of item — do not force-fill irrelevant fields.

Use only plain ASCII text — standard digits (0-9) and ordinary letters, never stylized, decorative, or lookalike Unicode characters, even if the packaging or photo uses a decorative font.

Respond with ONLY valid JSON, no markdown fences, in exactly this shape:
{
  "product_name": string,
  "brand": string or null,
  "search_query": string,
  "specifications": [{"label": string, "value": string, "assumed": boolean}]
}

"search_query" should be a short, specific phrase someone would type to find this exact item for sale online (include the brand/model if you can see or infer one).`,
      },
    ];
    if (imageBase64 && mimeType) {
      idParts.push({ inlineData: { data: imageBase64, mimeType } });
    }

    const idResponse = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [{ role: 'user', parts: idParts }],
    });

    const idCleaned = (idResponse.text || '').replace(/```json|```/g, '').trim();
    let idData;
    try {
      idData = JSON.parse(idCleaned);
    } catch (e) {
      console.error('Could not parse identification response:', idResponse.text);
      return res.status(502).json({ error: 'Could not identify this item. Try a clearer photo or a more detailed description.' });
    }

    // ---- Step 2: live web search — Tavily first, Exa only if Tavily fails or is empty ----
    const searchQuery =
      scanMode === 'best'
        ? `${idData.search_query} best price ${locationLine} ${currency}`
        : `${idData.search_query} price ${locationLine} ${currency}`;
    const searchResults = await searchWithFallback(searchQuery);
    const sourceCount = searchResults.length;

    const sourcesText =
      sourceCount > 0
        ? searchResults
            .map((r, i) => `[${i + 1}] ${r.title}\n${r.content}\nURL: ${r.url}`)
            .join('\n\n')
        : 'No live search results were found for this item.';

    // ---- Step 3: write the result, grounded ONLY in the search results above ----
    let verdictPrompt;

    if (scanMode === 'best') {
      verdictPrompt = `You are the pricing engine for Zilar, a shopping app that helps users find the best price for something they want to buy.

Item: ${idData.product_name}${idData.brand ? ` (${idData.brand})` : ''}
Location: ${locationLine}
Currency: ${currency}

Here are real, current web search results about this item or similar listings:

${sourcesText}

Using ONLY the information above — never invent a price or URL that isn't in these results:
1. Set "confidence" to "high" only if multiple results clearly price this exact item, "medium" if results are for similar items or only one exact match, or "insufficient_data" if the results above don't give you anything usable.
2. Give a one-sentence "confidence_basis" explaining why, referencing how many sources you actually found.
3. List every usable listing FROM THE RESULTS ABOVE ONLY as "sources", sorted CHEAPEST FIRST, each with a name, a price (in ${currency}), and the exact URL given above. For "name": lead with the platform or retailer (e.g. "Facebook Marketplace", "Jumia", "Amazon"), never an individual seller's personal name as the main label.
4. Write a one-sentence "explanation" in plain language describing how you arrived at this.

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

Item: ${idData.product_name}${idData.brand ? ` (${idData.brand})` : ''}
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

    parsed.product_name = idData.product_name;
    parsed.brand = idData.brand;
    parsed.specifications = sanitizeSpecs(idData.specifications);
    parsed.source_count = sourceCount;
    parsed.confidence_basis = sanitizeText(parsed.confidence_basis);
    parsed.explanation = sanitizeText(parsed.explanation);
    parsed.notes = sanitizeText(parsed.notes);
    parsed.product_name = sanitizeText(parsed.product_name);
    parsed.brand = sanitizeText(parsed.brand);
    parsed.mode = scanMode;

    if (scanMode === 'best') {
      parsed.sources = attachImages(sanitizeNames(parsed.sources), searchResults);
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
      parsed.cheaper_sources = attachImages(sanitizeNames(parsed.cheaper_sources), searchResults);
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
