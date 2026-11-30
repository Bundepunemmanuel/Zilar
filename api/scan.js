import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const TAVILY_API_KEY = process.env.TAVILY_API_KEY;
const EXA_API_KEY = process.env.EXA_API_KEY;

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
  // Tavily's per-result "images" array (when present) holds images found on
  // that specific listing page — that's the one we want for a source thumbnail.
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
  // Exa commonly includes a representative "image" field per result.
  return results.map((r) => ({
    title: r.title,
    content: r.text,
    url: r.url,
    image: r.image || null,
  }));
}

// Tries Tavily first (Option A). Only calls Exa if Tavily throws or returns nothing.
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

// Matches each source Gemini returned (by URL) back to the original search
// results, so we can attach a real image without trusting Gemini to pass
// image URLs through itself (it's never shown them, so it can't hallucinate one).
function attachImages(sourceList, searchResults) {
  if (!Array.isArray(sourceList)) return sourceList;
  const byUrl = new Map(searchResults.map((r) => [r.url, r.image]));
  return sourceList.map((s) => ({ ...s, image: byUrl.get(s.url) || null }));
}

// Backstop in case the model outputs a stylized/lookalike character despite
// being told not to (this is what caused "1" to render as a curly glyph).
// NFKC normalization folds most Unicode lookalikes back to their plain form.
function sanitizeText(value) {
  if (typeof value !== 'string') return value;
  return value.normalize('NFKC');
}

function sanitizeNames(list) {
  if (!Array.isArray(list)) return list;
  return list.map((s) => ({ ...s, name: sanitizeText(s.name) }));
}

function sanitizeResult(data) {
  const clean = { ...data };
  clean.product_name = sanitizeText(clean.product_name);
  clean.brand = sanitizeText(clean.brand);
  clean.notes = sanitizeText(clean.notes);
  clean.cheaper_sources = sanitizeNames(clean.cheaper_sources);
  clean.sources = sanitizeNames(clean.sources);
  return clean;
}

export default async function handler(req, res) {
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

    if (!currency) {
      return res.status(400).json({ error: 'Missing currency' });
    }
    if (scanMode === 'check' && !askingPrice) {
      return res.status(400).json({ error: 'Missing asking price' });
    }
    if (!imageBase64 && !textDescription) {
      return res.status(400).json({ error: 'Provide a photo or a text description' });
    }

    const locationLine =
      city && country ? `${city}, ${country}` : country || 'the user\'s general region';

    // ---- Step 1: identify the item (plain Gemini call, no search tool — free tier) ----
    const idParts = [
      {
        text: `Identify this product as precisely as you can from the photo or description below.

${textDescription ? `Description from the user: ${textDescription}` : ''}

Use only plain ASCII text — standard digits (0-9) and ordinary letters, never stylized, decorative, or lookalike Unicode characters, even if the packaging or photo uses a decorative font.

Respond with ONLY valid JSON, no markdown fences, in exactly this shape:
{"product_name": string, "brand": string or null, "search_query": string}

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
      return res.status(502).json({ error: 'Could not identify this item. Try a clearer photo or description.' });
    }

    // ---- Step 2: live web search — Tavily first, Exa only if Tavily fails or is empty ----
    const searchQuery =
      scanMode === 'best'
        ? `${idData.search_query} best price ${locationLine} ${currency}`
        : `${idData.search_query} price ${locationLine} ${currency}`;
    const searchResults = await searchWithFallback(searchQuery);

    const sourcesText =
      searchResults.length > 0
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
1. Set "confidence" to "exact_match" only if a result clearly prices this exact item, "estimated" if the results are for similar items, or "no_data" if the results above don't give you anything usable.
2. List every usable listing FROM THE RESULTS ABOVE ONLY as "sources", sorted CHEAPEST FIRST, each with a name, a price (in ${currency}), and the exact URL given above. For "name": lead with the platform or retailer (e.g. "Facebook Marketplace", "Jumia", "Amazon"), never an individual seller's personal name as the main label.

Use only plain ASCII text in every field — standard digits (0-9) and ordinary letters, never stylized, decorative, or lookalike Unicode characters.

Respond with ONLY valid JSON, no markdown fences, no extra commentary, in exactly this shape:
{
  "product_name": string,
  "brand": string or null,
  "confidence": "exact_match" | "estimated" | "no_data",
  "sources": [{"name": string, "price": number, "url": string}],
  "notes": string
}`;
    } else {
      verdictPrompt = `You are the pricing engine for Zilar, a shopping app that tells users if they're overpaying.

Item: ${idData.product_name}${idData.brand ? ` (${idData.brand})` : ''}
Asking price: ${askingPrice} ${currency}
Location: ${locationLine}

Here are real, current web search results about this item or similar listings:

${sourcesText}

Using ONLY the information above — never invent a price or URL that isn't in these results:
1. Set "confidence" to "exact_match" only if a result clearly prices this exact item, "estimated" if the results are for similar items, or "no_data" if the results above don't give you anything usable.
2. Compare the asking price (${askingPrice} ${currency}) to what you found and set "verdict" to "fair", "negotiate", or "overpriced". If confidence is "no_data", set verdict to null.
3. List up to 3 cheaper sources FROM THE RESULTS ABOVE ONLY, each with a name, a price, and the exact URL given above. For the "name" field: lead with the platform or retailer (e.g. "Facebook Marketplace", "Jumia", "Amazon"), never an individual seller's personal name as the main label. If you need to distinguish between multiple listings on the same platform, add a short neutral descriptor in parentheses (e.g. "Facebook Marketplace (listing from Oct 2026)"), not a person's name.

Use only plain ASCII text in every field — standard digits (0-9) and ordinary letters, never stylized, decorative, or lookalike Unicode characters.

Respond with ONLY valid JSON, no markdown fences, no extra commentary, in exactly this shape:
{
  "product_name": string,
  "brand": string or null,
  "confidence": "exact_match" | "estimated" | "no_data",
  "fair_price_low": number or null,
  "fair_price_high": number or null,
  "verdict": "fair" | "negotiate" | "overpriced" | null,
  "cheaper_sources": [{"name": string, "price": number, "url": string}],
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
      return res.status(502).json({ error: 'Could not read the AI response. Try again.' });
    }

    // Attach real images by matching URLs back to the original search results —
    // never trust the model to pass through an image URL it was never given.
    if (scanMode === 'best') {
      parsed.sources = attachImages(parsed.sources, searchResults);
    } else {
      parsed.cheaper_sources = attachImages(parsed.cheaper_sources, searchResults);
    }
    parsed.mode = scanMode;

    return res.status(200).json(sanitizeResult(parsed));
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
