import { GoogleGenAI } from '@google/genai';
import { hashIp, getModeCount, recordEvent } from './_lib/ipLimit.js';
import { sanitizeShortText, sanitizeRiskChecklist, sanitizeVersionCandidates } from './_lib/sanitize.js';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const MAX_IMAGE_BYTES = 6 * 1024 * 1024; // generous ceiling for the already-resized payload we actually receive

// A quiet, per-IP ceiling on identification attempts — NEVER shown to the
// user and NEVER counted against the real 3/day scan quota (see scan.js).
// It exists only so this endpoint can't be hammered for free, unlimited
// Gemini vision calls by a script that never completes a real scan.
const IDENTIFY_LIMIT = 15;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const ipHash = hashIp(req);

  try {
    // ---- Quiet abuse ceiling (distinct from, and invisible to, the real scan quota) ----
    const identifyUsed = await getModeCount(ipHash, ['identify']);
    if (identifyUsed != null && identifyUsed >= IDENTIFY_LIMIT) {
      return res.status(429).json({ error: 'Too many identification attempts right now. Try again in a bit.' });
    }

    const { imageBase64, mimeType, textDescription } = req.body || {};

    // ---- Validation, with specific, actionable messages ----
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

    // ---- Identify the item, surface real version ambiguity, extract specs ----
    const idParts = [
      {
        text: `Identify this product as precisely as you can from the photo or description below.

${textDescription ? `Description from the user: ${textDescription}` : ''}

If there is REAL ambiguity about exactly which version or configuration this is (e.g. storage size, color, carrier-lock status, size, model year) that would meaningfully change its price, list each plausible version as a separate entry in "version_candidates", each with its own full specification set. If there is only ONE sensible version, return exactly one entry representing your best single identification — do not invent alternatives that aren't actually plausible just to populate the list.

For each specification in a version's "specifications", extract whatever real specifications are visible or stated (for electronics: things like storage, RAM, CPU/GPU, screen size; for shoes/clothing: size, colorway, condition; for anything: condition, age, included accessories — whatever is actually relevant to THIS category of item, not a fixed checklist), and set "confidence" to exactly one of:
- "confirmed" — actually visible in the photo or explicitly stated in the description
- "likely" — not directly shown or stated, but strongly implied (e.g. this exact model only ever shipped with this spec)
- "possible" — a reasonable guess with real uncertainty (e.g. a common configuration for this product line, but others exist)
- "unknown" — you are filling in a placeholder with no real basis for it
Only include specifications that matter for pricing this specific category of item — do not force-fill irrelevant fields.

Also write a "risk_checklist": 3 to 5 things specific to THIS item and category that a buyer should check or watch out for before paying — grounded in what this item actually is, not generic filler (e.g. for used electronics: verify the IMEI/serial isn't blacklisted, test every port and button in person; for in-person/marketplace deals: meet in a public place, never pay before inspecting it; for sneakers or luxury goods: check the specific authentication markers for this brand/model). Give each item a one-sentence "why" explaining the risk it guards against.

Use only plain ASCII text — standard digits (0-9) and ordinary letters, never stylized, decorative, or lookalike Unicode characters, even if the packaging or photo uses a decorative font.

Respond with ONLY valid JSON, no markdown fences, in exactly this shape:
{
  "product_name": string,
  "brand": string or null,
  "version_candidates": [
    {
      "label": string (e.g. "128GB, Space Gray, Unlocked"),
      "search_query": string (a short, specific phrase someone would type to find THIS version for sale online, including brand/model if known),
      "specifications": [{"label": string, "value": string, "confidence": "confirmed" | "likely" | "possible" | "unknown"}]
    }
  ],
  "risk_checklist": [{"item": string, "why": string}]
}`,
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

    const versionCandidates = sanitizeVersionCandidates(idData.version_candidates);
    if (versionCandidates.length === 0) {
      return res.status(502).json({ error: 'Could not identify this item. Try a clearer photo or a more detailed description.' });
    }

    // Only recorded on success — a failed identification never reaches this line.
    await recordEvent(ipHash, 'identify');

    return res.status(200).json({
      product_name: sanitizeShortText(idData.product_name),
      brand: idData.brand ? sanitizeShortText(idData.brand) : null,
      version_candidates: versionCandidates,
      risk_checklist: sanitizeRiskChecklist(idData.risk_checklist),
    });
  } catch (err) {
    console.error('identify.js error:', err);
    if (err?.status === 429) {
      return res
        .status(429)
        .json({ error: 'Zilar hit its API usage limit for right now. Wait a few minutes and try again.' });
    }
    return res.status(500).json({ error: 'Something went wrong identifying this item. Try again.' });
  }
}
