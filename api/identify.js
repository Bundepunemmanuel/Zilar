import { GoogleGenAI } from '@google/genai';
import { hashIp, getModeCount, recordEvent } from './_lib/ipLimit.js';
import { sanitizeShortText, sanitizeVersionCandidates, UNCERTAINTY_REASONS } from './_lib/sanitize.js';

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}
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
    const identifyUsed = await getModeCount({ ipHash, modes: ['identify'] });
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
1. First, in "visual_observation", describe only what is physically visible: shape, approximate size relative to a hand/body if one is shown, material, visible controls or mechanisms, and how it appears to be held or used. Actively HUNT for any printed or embossed model numbers, spec stickers, rating labels, or badges before guessing anything — these are often small, low-contrast, or tucked in a corner (a case-size badge embossed black-on-black, a spec sticker on the back of an appliance, a tiny model suffix near a logo), so deliberately scan for this kind of text rather than only noticing what's large or high-contrast. Do this before deciding what the item is, and do not let a caption, hashtag, on-screen text, brand name, or the user's own description influence this step — describe only what the pixels show. If, after actively searching, you find NO model number, brand mark, logo, or spec sticker anywhere on the visible surfaces, say so explicitly (e.g. "No model number, brand marking, or spec sticker is visible on any visible surface") — that absence is itself a useful finding, not a gap to quietly paper over with a guess.
2. Only then decide what category of product this is, and the specific product/model, based on step 1.
3. If the photo's caption/on-screen text, or the user's description below, CLAIMS a specific FUNCTION (e.g. "foot massager", "posture corrector") — treat that as a claim to verify against step 1, not a fact to repeat. A caption reflects what a seller wants to call something, not necessarily what it is. If the claimed function is physically implausible given the object's actual shape and scale (e.g. something sized and held like a one-hand device, claimed to be something that would need to be foot-sized), trust your own visual read over the claim, identify it as what it actually appears to be, and say so in "identification_caveat". If the claim and the visual evidence agree, leave "identification_caveat" as an empty string.

This claim-skepticism rule is specifically about FUNCTION, not about a MODEL OR GENERATION NAME the user states. If the user's own description names a specific model/generation (e.g. "iPhone 18 Pro") and the object is clearly a member of that general product family (e.g. clearly a modern phone of that brand's design language), trust the user's stated model over a guessed older generation that merely looks similar — your training data may simply predate that exact model's release, which is a real, common limitation, not a reason to override an owner's accurate statement about their own device with whichever older generation you happen to recognize more confidently.

4. Report how confident you are in the identification ITSELF — the product/model, separate from any individual spec — as "identification_confidence": "confirmed" if you clearly recognize this exact product/model AND visual_observation reports at least one real distinguishing mark or a shape/design distinctive enough to be identifiable without one, or "uncertain" if there's real doubt (e.g. it may be a product recent enough that you lack reliable training data on its exact appearance, it's generic/unbranded, visual_observation found no distinguishing marks at all, or the photo is too ambiguous to pin down a specific model). If visual_observation reports no distinguishing marks were found, default to "uncertain" unless the object's overall shape or design is so distinctive it's identifiable without any marking — if so, explain why in "identification_confidence_note".

When "uncertain", also set "uncertainty_reason" to whichever ONE of these actually applies:
- "training_cutoff" — this looks like a real, specific, branded product, but possibly one released after your training data, so you can't visually confirm the exact model
- "generic_or_unbranded" — there is no real brand/model identity here to find; it's a generic or unbranded item
- "ambiguous_photo" — the photo itself (angle, blur, distance, lighting) is the limiting factor, not a lack of knowledge
Briefly say why in "identification_confidence_note" (e.g. "this may be a newer model than I can visually confirm"). When "confirmed", leave "identification_confidence_note" as an empty string and "uncertainty_reason" as null.

${textDescription ? `Description from the user: ${textDescription}` : ''}

If there is REAL ambiguity about exactly which version or configuration this is (e.g. storage size, color, carrier-lock status, size, model year — whatever actually varies for THIS category of item) that would meaningfully change its price, list each plausible version as a separate entry in "version_candidates". If there is only ONE sensible version, return exactly one entry representing your best single identification — do not invent alternatives that aren't actually plausible just to populate the list.

Enumerating specific candidate values (e.g. "43-inch" / "50-inch" / "55-inch") is only valid when something actually anchors that SPECIFIC set of numbers — a visible model-number suffix, on-screen or packaging text, or the user's own description naming the options. If nothing in the photo or description points to any particular values at all, you have no real basis for which numbers to guess, and enumerating a menu of them is not "identifying ambiguity" — it is fabricating options, and it will not even be consistent with what you'd guess on a different attempt at the same photo. In that case, return exactly ONE version_candidate and include the attribute as a single specification with "confidence": "unknown" instead — that gets asked as an open question later, rather than presented as if it were a real, evidenced choice.

"search_query" must never bake in a specific value for any attribute whose specification confidence is "possible" or "unknown". If storage size, screen size, color, or any other variant is unresolved, write search_query at the level that IS confirmed — brand and model only — and leave the unresolved variant out entirely; it gets resolved in the next step, not guessed into the search string. Example: if storage is unconfirmed, search_query should read "Samsung Galaxy Tab A9", never "Samsung Galaxy Tab A9 128GB".

Every specification's "value" must be your actual best-guess text (e.g. "AMD Ryzen 7", "16GB") — NEVER literally write "unknown", "n/a", "not visible", or leave it blank as the value itself. The "confidence" field is what communicates you have no real basis for it; "value" is still where your single best real-looking guess goes, because it only works as an editable starting point to confirm or correct if it reads like a plausible answer, not like the word describing your own uncertainty.

List specifications for COMPLETENESS, not just for pricing relevance: once you are reasonably confident in the exact product/model, include every specification you actually know for that specific model from its real, known spec sheet (e.g. for a well-known phone: chip, display type and resolution, battery capacity, charging standard, camera specs, materials, water-resistance rating, biometric type — not only the handful that most affect price), each with its own honest "confirmed"/"likely"/"possible"/"unknown" label — a long list is fine as long as every row is truthfully labeled. This does NOT mean padding the list for items that genuinely don't have many specs: a single-edition book, a one-off handmade item, or a plain t-shirt may still have only a short list (e.g. size, color, fabric) — only include a specification if the product actually has that attribute; never invent a spec category (e.g. a "style" or "weave" row with no real basis) just to lengthen the list. The difference is "every real spec for this item" versus "only the specs that move the price" — give the former, not the latter, but only for attributes that genuinely exist for this kind of product.

Many products need few or no specifications at all (a single-edition book, a one-off handmade item, a plain t-shirt) — in that case "specifications" can be a short list or even empty.

Each version's "specifications" must be ONE final, deduplicated list for that version — never list the same real-world attribute twice under two different names (e.g. never a "GPU" row and a separate "Graphics Card" row for the same spec; pick one label and use it once).

Whatever it is that actually distinguishes one version_candidate from another (the spec(s) that differ between candidates) must be set to "confirmed" within that candidate's own "specifications" — picking a candidate already resolves that spec, so do not also leave it at a lower confidence level as if it were still an open question.

For every OTHER specification you include, set "confidence" to exactly one of:
- "confirmed" — actually visible in the photo or explicitly stated in the description
- "likely" — not directly shown or stated, but strongly implied (e.g. this exact model only ever shipped with this spec)
- "possible" — a reasonable guess with real uncertainty (e.g. a common configuration for this product line, but others exist)
- "unknown" — you are filling in a placeholder with no real basis for it

Use only plain ASCII text — standard digits (0-9) and ordinary letters, never stylized, decorative, or lookalike Unicode characters, even if the packaging or photo uses a decorative font.

Respond with ONLY valid JSON in exactly this shape:
{
  "visual_observation": string (your step-1 physical description, written before you decided what the item is),
  "identification_caveat": string (empty string "" if the claimed function and the visual evidence agree; otherwise one plain sentence explaining the mismatch and what you identified it as instead),
  "identification_confidence": "confirmed" | "uncertain",
  "uncertainty_reason": "training_cutoff" | "generic_or_unbranded" | "ambiguous_photo" | null (null when identification_confidence is "confirmed"),
  "identification_confidence_note": string (empty string "" when confidence is "confirmed"),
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

    const ai = getAiClient();
    if (!ai) {
      return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
    }

    const idResponse = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [{ role: 'user', parts: idParts }],
      // temperature/topP/topK are deprecated and silently ignored on this
      // model generation (Gemini 3.5 Flash-Lite and later) — the API
      // accepts them in the request but runs at the fixed default
      // (temperature 1.0) regardless, so setting them here would be a
      // no-op that misrepresents what's actually happening. Run-to-run
      // consistency and depth of visual reasoning on this model generation
      // are controlled by thinkingConfig, not sampling params.
      //
      // thinkingLevel 'high' gives the model more inference-time reasoning
      // budget than its default for this model ('minimal') — needed
      // because this prompt asks for multi-step visual verification (hunt
      // for small low-contrast markings, verify a claimed function against
      // the pixels, honestly judge its own confidence) rather than the
      // simple classification/extraction 'minimal' is tuned for. This is
      // also what was actually producing the run-to-run drift in guessed
      // screen sizes etc. that the old temperature setting was meant to
      // fix but structurally could not.
      //
      // responseMimeType guarantees valid JSON straight from the API, so
      // manual markdown-fence stripping is not needed — the try/catch
      // below stays anyway as a defensive backstop, not because it's
      // expected to fire.
      config: {
        thinkingConfig: { thinkingLevel: 'high' },
        responseMimeType: 'application/json',
      },
    });

    let idData;
    try {
      idData = JSON.parse(idResponse.text || '{}');
    } catch (e) {
      console.error('Could not parse identification response:', idResponse.text);
      return res.status(502).json({ error: 'Could not identify this item. Try a clearer photo or a more detailed description.' });
    }

    const versionCandidates = sanitizeVersionCandidates(idData.version_candidates);
    if (versionCandidates.length === 0) {
      return res.status(502).json({ error: 'Could not identify this item. Try a clearer photo or a more detailed description.' });
    }

    // Only recorded on success — a failed identification never reaches this line.
    await recordEvent({ ipHash, mode: 'identify' });

    // Defaults to 'uncertain' for anything unrecognized — same "understate
    // rather than overstate" rule as per-spec confidence: an invalid value
    // here should never silently read as a confident "confirmed".
    let identificationConfidence = idData.identification_confidence === 'confirmed' ? 'confirmed' : 'uncertain';

    // Grounding check: don't just trust the model's own "confirmed"
    // self-report. If visual_observation itself says no distinguishing
    // mark was found, the identification can't really be "confirmed" no
    // matter what label the model put on it — downgrade rather than pass
    // through a confidence claim the model's own description undercuts.
    const NO_MARK_PATTERN = /\bno (visible\s+)?(model number|brand mark(ing)?|logo|spec sticker|label)\b/i;
    if (identificationConfidence === 'confirmed' && NO_MARK_PATTERN.test(idData.visual_observation || '')) {
      identificationConfidence = 'uncertain';
      idData.uncertainty_reason = idData.uncertainty_reason || 'generic_or_unbranded';
      idData.identification_confidence_note =
        idData.identification_confidence_note ||
        'No distinguishing marks were found in the photo, so this is a visual guess rather than a confirmed read.';
    }

    // Same "never silently read as more certain than it is" rule applied
    // to the reason code: an unrecognized or missing value defaults to the
    // most conservative branch (the photo itself is the limiting factor)
    // rather than being dropped silently. UNCERTAINTY_REASONS is shared
    // with scan.js via sanitize.js (see import above) so both endpoints
    // enforce the same allowed set.
    const uncertaintyReason =
      identificationConfidence === 'uncertain'
        ? (UNCERTAINTY_REASONS.has(idData.uncertainty_reason) ? idData.uncertainty_reason : 'ambiguous_photo')
        : null;

    // visual_observation is a reasoning scaffold only (it exists to force the
    // model to commit to what it physically sees before naming the product,
    // and lets the grounding check above verify that against its own
    // confidence claim) — it's not forwarded to the client. identification_caveat
    // and the identification_confidence fields ARE forwarded: they're the
    // places a real claimed-vs-visual mismatch, or genuine doubt about the
    // product itself, surface to the person — not just a server log.
    return res.status(200).json({
      product_name: sanitizeShortText(idData.product_name),
      brand: idData.brand ? sanitizeShortText(idData.brand) : null,
      identification_caveat: idData.identification_caveat ? sanitizeShortText(idData.identification_caveat, 300) : null,
      identification_confidence: identificationConfidence,
      uncertainty_reason: uncertaintyReason,
      identification_confidence_note:
        identificationConfidence === 'uncertain' && idData.identification_confidence_note
          ? sanitizeShortText(idData.identification_confidence_note, 300)
          : null,
      version_candidates: versionCandidates,
    });
  } catch (err) {
    console.error('identify.js error:', err);
    if (err?.status === 429) {
      return res
        .status(429)
        .json({ error: 'Zilar hit its API usage limit for right now. Wait a few minutes and try again.' });
    }
    if (String(err?.message || '').includes('API_KEY_INVALID') || String(err?.message || '').includes('API key not valid')) {
      return res.status(500).json({ error: 'GEMINI_API_KEY is invalid or missing. Check Settings > Secrets.' });
    }
    return res.status(500).json({ error: 'Something went wrong identifying this item. Try again.' });
  }
}
