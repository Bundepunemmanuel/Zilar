import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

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
    } = req.body || {};

    if (!askingPrice || !currency) {
      return res.status(400).json({ error: 'Missing asking price or currency' });
    }
    if (!imageBase64 && !textDescription) {
      return res.status(400).json({ error: 'Provide a photo or a text description' });
    }

    const locationLine =
      city && country ? `${city}, ${country}` : country || 'the user\'s general region';

    const promptText = `You are the pricing engine for Zilar, a shopping app that tells users if they're overpaying.

You will be given a photo or description of a product, the seller's asking price, and the user's location. Do the following:

1. Identify the exact product (name, brand, model/SKU if visible).
2. Use Google Search to find current real prices for this exact product from retailers and marketplaces in or near ${locationLine}, priced in ${currency}. Prioritize local sources over generic global listings.
3. Set "confidence" to one of: "exact_match" (barcode/model number confirmed), "estimated" (identified but no exact catalog match, price is a range), or "no_data" (could not find reliable comparison prices).
4. Compare the asking price (${askingPrice} ${currency}) against what you found and set "verdict" to "fair", "negotiate", or "overpriced". If confidence is "no_data", set verdict to null.
5. List up to 3 cheaper sources you actually found, each with a name, approximate price, and source URL. Only include real sources from your search — never invent one.

${textDescription ? `The user describes the item as: ${textDescription}` : ''}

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

    const parts = [{ text: promptText }];
    if (imageBase64 && mimeType) {
      parts.push({ inlineData: { data: imageBase64, mimeType } });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-lite',
      contents: [{ role: 'user', parts }],
      config: {
        tools: [{ googleSearch: {} }],
      },
    });

    const rawText = response.text || '';
    const cleaned = rawText.replace(/```json|```/g, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      console.error('Could not parse Gemini response:', rawText);
      return res.status(502).json({ error: 'Could not read the AI response. Try again.' });
    }

    return res.status(200).json(parsed);
  } catch (err) {
    console.error('scan.js error:', err);
    return res.status(500).json({ error: 'Something went wrong checking this price. Try again.' });
  }
}
