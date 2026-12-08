import { GoogleGenAI } from '@google/genai';
import { hashIp, getModeCount, recordEvent } from './_lib/ipLimit.js';
import { sanitizeShortText, sanitizeVersionCandidates } from './_lib/sanitize.js';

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
        text: `Identify this product as precisely as you can from the photo or description below — but identify the PHYSICAL OBJECT first, independent of any name, caption, or claim attached to it.

Work in this order:
1. First, in "visual_observation", describe only what is physically visible: shape, approximate size relative to a hand/body if one is shown, material, visible controls or mechanisms, and how it appears to be held or used. Do this before deciding what the item is, and do not let a caption, hashtag, on-screen text, brand name, or the user's own description influence this step — describe only what the pixels show.
2. Only then decide what category of product this actually is, based on step 1.
3. If the photo's caption/on-screen text, or the user's description below, CLAIMS a specific function (e.g. "foot massager", "posture corrector") — treat that as a claim to verify against step 1, not a fact to repeat. A caption reflects what a seller wants to call something, not necessarily what it is. If the claimed function is physically implausible given the object's actual shape and scale (e.g. something sized and held like a one-hand device, claimed to be something that would need to be foot-sized), trust your own visual read over the claim, identify it as what it actually appears to be, and say so in "identification_caveat". If the claim and the visual evidence agree, leave "identification_caveat" as an empty string.

${textDescription ? `Description from the user: ${textDescription}` : ''}

If there is REAL ambiguity about exactly which version or configuration this is (e.g. storage size, color, carrier-lock status, size, model year — whatever actually varies for THIS category of item) that would meaningfully change its price, list each plausible version as a separate entry in "version_candidates". If there is only ONE sensible version, return exactly one entry representing your best single identification — do not invent alternatives that aren't actually plausible just to populate the list.

Enumerating specific candidate values (e.g. "43-inch" / "50-inch" / "55-inch") is only valid when something actually anchors that SPECIFIC set of numbers — a visible model-number suffix, on-screen or packaging text, or the user's own description naming the options. If nothing in the photo or description points to any particular values at all, you have no real basis for which numbers to guess, and enumerating a menu of them is not "identifying ambiguity" — it is fabricating options, and it will not even be consistent with what you'd guess on a different attempt at the same photo. In that case, return exactly ONE version_candidate and include the attribute as a single specification with "confidence": "unknown" instead — that gets asked as an open question later, rather than presented as if it were a real, evidenced choice.

Many products need few or no specifications at all (a single-edition book, a one-off handmade item, a plain t-shirt) — in that case "specifications" can be a short list or even empty. Never force-fill a spec that doesn't matter for pricing this particular item just to have something to show.

Each version's "specifications" must be ONE final, deduplicated list for that version — never list the same real-world attribute twice under two different names (e.g. never a "GPU" row and a separate "Graphics Card" row for the same spec; pick one label and use it once).

Whatever it is that actually distinguishes one version_candidate from another (the spec(s) that differ between candidates) must be set to "confirmed" within that candidate's own "specifications" — picking a candidate already resolves that spec, so do not also leave it at a lower confidence level as if it were still an open question.

For every OTHER specification you include, set "confidence" to exactly one of:
- "confirmed" — actually visible in the photo or explicitly stated in the description
- "likely" — not directly shown or stated, but strongly implied (e.g. this exact model only ever shipped with this spec)
- "possible" — a reasonable guess with real uncertainty (e.g. a common configuration for this product line, but others exist)
- "unknown" — you are filling in a placeholder with no real basis for it

Use only plain ASCII text — standard digits (0-9) and ordinary letters, never stylized, decorative, or lookalike Unicode characters, even if the packaging or photo uses a decorative font.

Respond with ONLY valid JSON, no markdown fences, in exactly this shape:
{
  "visual_observation": string (your step-1 physical description, written before you decided what the item is),
  "identification_caveat": string (empty string "" if the claimed function and the visual evidence agree; otherwise one plain sentence explaining the mismatch and what you identified it as instead),
  "product_name": string,
  "brand": string or null,
  "version_candidates": [
    {
      "label": string (e.g. "128GB, Space Gray, Unlocked"),
      "search_query": string (a short, specific phrase someone would type to find THIS version for sale online, including brand/model if known),
      "specifications": [{"label": string, "value": string, "confidence": "confirmed" | "likely" | "possible" | "unknown"}]
    }
  ]
}`,
      },
    ];
    if (imageBase64 && mimeType) {
      idParts.push({ inlineData: { data: imageBase64, mimeType } });
    }

    const idResponse = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [{ role: 'user', parts: idParts }],
      // Identification should be as reproducible as possible — the same
      // photo run twice should land on the same product and, critically,
      // the same set of version candidates. Left at the default sampling
      // temperature, this was observed producing completely different
      // guessed screen sizes (e.g. 43/50/55" vs 55/65") across back-to-back
      // runs on the same item. A low, non-zero temperature keeps some room
      // for genuinely reading the image while cutting down most of that
      // run-to-run drift.
      config: { temperature: 0.1 },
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

    // visual_observation is a reasoning scaffold only (it exists to force the
    // model to commit to what it physically sees before naming the product)
    // — it's not forwarded to the client. identification_caveat IS forwarded:
    // it's the one place a real claimed-vs-visual mismatch surfaces, and it
    // needs to reach the person, not just sit in a server log.
    return res.status(200).json({
      product_name: sanitizeShortText(idData.product_name),
      brand: idData.brand ? sanitizeShortText(idData.brand) : null,
      identification_caveat: idData.identification_caveat ? sanitizeShortText(idData.identification_caveat, 300) : null,
      version_candidates: versionCandidates,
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
