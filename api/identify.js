import { GoogleGenAI } from '@google/genai';
import { getAuthenticatedUserFromRequest, isAdminUser } from './_lib/auth.js';
import { hashIp, getModeCount, recordEvent } from './_lib/ipLimit.js';
import { sanitizeShortText, sanitizeVersionCandidates, UNCERTAINTY_REASONS } from './_lib/sanitize.js';
import { fetchProductLinkDetails } from './_lib/fetchProductLink.js';
import {
  IDENTIFY_PROMPT_VERSION,
  computeDHashFromBase64,
  findCachedIdentification,
  storeCachedIdentification,
} from './_lib/identifyCache.js';

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const IDENTIFY_LIMIT = 25;
const NO_MARK_PATTERN = /\bno (visible\s+)?(model number|brand mark(ing)?|logo|spec sticker|label)\b/i;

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

function extractJsonObject(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip markdown fences or leading prose if the grounded model emitted any
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch {}
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
      } catch {}
    }
    return null;
  }
}

function buildPass1Prompt(textDescription) {
  return `Identify this product as precisely as you can from the photo or description below — but identify the PHYSICAL OBJECT first, completely separate from any social-media UI, app overlay, username, caption, or claim attached to it.

Work strictly in this order:
1. First, check whether this image is a screenshot or has app/social-media UI overlays (TikTok, Instagram, YouTube, Amazon/Temu/AliExpress interface, play triangle, like/comment counts, search bar, account handle/username, or video caption). Set "is_screenshot_or_overlay" to true if ANY app UI or social overlay is present, otherwise false.
   CRITICAL: Account usernames, shop handles, watermarks, and video captions in a screenshot (e.g. a TikTok creator handle in the corner) are NOT printed on the physical product. NEVER treat an account name or screenshot caption as "physical_brand_printed" or a confirmed brand/model.
2. In "visual_observation", describe ONLY what is physically visible on the real-world object: exact shape, approximate size relative to a hand/fingers if shown, materials, buttons, ports, caps/lids (and whether a lid might hide the working end), and how it is held.
   Actively scan the object's physical shell/packaging/label for any text, model numbers, logos, icons, or instructions printed or embossed DIRECTLY on the object itself:
   - Put any brand or model name printed directly on the physical object in "physical_brand_printed" (or null if none is visible on the object).
   - Put any exact readable printed phrases, warnings, or model codes printed directly on the physical object into "printed_text_on_object" (array of strings; empty array if none). Note: describe tiny printed icons carefully at face value — do NOT over-interpret low-res button/finger icons as unrelated body parts.
   - If NO brand mark, logo, or model number is printed on the physical object itself, say so explicitly in "visual_observation" (e.g. "No model number, brand marking, or spec sticker is visible on the object itself").
3. Scale-vs-function sanity check: Verify that any guessed category physically fits the object's true size and hand-held ergonomics. A palm-sized object held between a user's fingers cannot be a floor appliance or full-body device unless it is clearly just a handheld remote/controller for one. If the user's description or on-screen text claims an implausible function given the object's scale, identify what it actually appears to be and explain in "identification_caveat".
${textDescription ? `\nDescription from the user: ${textDescription}\n` : ''}
4. Set "identification_confidence":
   - "confirmed" ONLY if you clearly recognize the exact branded product/model AND "physical_brand_printed" is present (or the physical design itself is unmistakably unique and iconic, like a specific branded console/phone/sneaker).
   - "uncertain" if "physical_brand_printed" is null, if the item looks generic/unbranded, if a cap/angle hides the functional mechanism, or if you had to guess from a screenshot caption.
   When "uncertain", set "uncertainty_reason" to one of: "training_cutoff", "generic_or_unbranded", or "ambiguous_photo", and briefly explain why in "identification_confidence_note".

5. Version / product candidates:
   - When identification is confident and only one configuration fits, return 1 entry in "version_candidates".
   - When multiple configurations of a confirmed model exist (e.g., storage/size explicitly evidenced in the photo/text), list each plausible candidate.
   - When "identification_confidence" is "uncertain" because the object is unbranded/generic or an angle/lid hides what it does, return 2 to 3 genuinely distinct plausible product interpretations in "version_candidates" (ordered most-likely first), each with its own "product_name", "brand" (null if generic), concise "label", "search_query", and "specifications". Do NOT fabricate fake brand names.

6. Specifications & search_query rules:
   - Never bake unconfirmed guesses into "search_query".
   - If the description includes details or "Listed specs" read directly from a product listing page, extract those specs accurately and mark their confidence as "confirmed".
   - For standard specs strongly implied by the exact named model (not explicitly stated on the listing or object), label them "likely".
   - Label uncertain or inferred specs as "possible" or "unknown" — never mark an unverified guess as "confirmed".
   - Every specification value must be a real best-guess (never literal "unknown" or "n/a") labeled honestly as "confirmed", "likely", "possible", or "unknown".
   - Use plain ASCII text only.

Respond with ONLY valid JSON matching:
{
  "is_screenshot_or_overlay": boolean,
  "physical_brand_printed": string | null,
  "printed_text_on_object": string[],
  "visual_observation": string,
  "identification_caveat": string,
  "identification_confidence": "confirmed" | "uncertain",
  "uncertainty_reason": "training_cutoff" | "generic_or_unbranded" | "ambiguous_photo" | null,
  "identification_confidence_note": string,
  "product_name": string,
  "brand": string | null,
  "version_candidates": [
    {
      "label": string,
      "product_name": string,
      "brand": string | null,
      "search_query": string,
      "specifications": [{"label": string, "value": string, "confidence": "confirmed" | "likely" | "possible" | "unknown"}]
    }
  ]
}`;
}

function buildPass2HeliumPrompt({ textDescription, pass1Data }) {
  return `You are doing a deep second-opinion visual + Google-Search-grounded product identification. A fast initial pass flagged this item as either unbranded, screenshot-overlaid, or uncertain.

Initial observation:
- Physical observation: ${pass1Data.visual_observation || 'Not provided'}
- Screenshot / social overlay detected: ${Boolean(pass1Data.is_screenshot_or_overlay)}
- Physical brand printed directly on object: ${pass1Data.physical_brand_printed || 'None visible'}
- Exact text printed on object: ${
    Array.isArray(pass1Data.printed_text_on_object) && pass1Data.printed_text_on_object.length > 0
      ? pass1Data.printed_text_on_object.join(' | ')
      : 'None'
  }
${textDescription ? `- User description: ${textDescription}\n` : ''}
Instructions:
1. Ignore all social-media UI chrome (account usernames, video captions, play triangles, like/comment counters). Focus strictly on the physical object in the photo, its hand-held scale, buttons/slots/caps, and any text printed directly on its casing.
2. Use Google Search to verify any exact text printed on the device or match its exact form factor (e.g., dual-button handheld gadgets, safety-lock instructions, distinctive silhouette). Never guess a floor/full-body device for a palm-sized handheld object.
3. If search or unmistakable features pin down the true product category/type (even if unbranded, like "Electric Automatic Nail Clipper"), use that accurate product name as the primary "product_name" and keep "brand" as null (unless a real brand name is printed on the product itself). Set "identification_confidence" to "uncertain" with "uncertainty_reason": "generic_or_unbranded" if no brand/model is printed on the physical shell, or "ambiguous_photo" if the photo leaves genuine doubt.
4. Keep "identification_confidence_note" to 1 short user-friendly sentence (under 200 characters). Leave "identification_caveat" as "" unless a user claim or screenshot caption contradicts what the object physically is — never mention internal search steps.
5. If genuine ambiguity remains about what the object is (for example, closed cap with no distinctive printed text), return 2 to 3 genuinely distinct plausible product interpretations in "version_candidates" (most likely first), each with its own "product_name", "brand", "label", "search_query", and "specifications". If the product category is clearly verified, return 1 clean candidate (or 2 meaningfully distinct interpretations if relevant).
6. Use plain ASCII text only. Output ONLY valid JSON (no markdown commentary outside the JSON object) in this exact shape:
{
  "physical_brand_printed": string | null,
  "visual_observation": string,
  "identification_caveat": string,
  "identification_confidence": "confirmed" | "uncertain",
  "uncertainty_reason": "training_cutoff" | "generic_or_unbranded" | "ambiguous_photo" | null,
  "identification_confidence_note": string,
  "product_name": string,
  "brand": string | null,
  "version_candidates": [
    {
      "label": string,
      "product_name": string,
      "brand": string | null,
      "search_query": string,
      "specifications": [{"label": string, "value": string, "confidence": "confirmed" | "likely" | "possible" | "unknown"}]
    }
  ]
}`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const ipHash = hashIp(req);
  const authUser = await getAuthenticatedUserFromRequest(req);
  const isAdmin = isAdminUser(authUser);

  try {
    if (!isAdmin) {
      const identifyUsed = await getModeCount({ ipHash, userId: authUser?.id || null, modes: ['identify'] });
      if (identifyUsed != null && identifyUsed >= IDENTIFY_LIMIT) {
        return res.status(429).json({ error: 'Too many identification attempts right now. Try again in a bit.' });
      }
    }

    const { imageBase64, mimeType, textDescription, productUrl } = req.body || {};

    const trimmedText = typeof textDescription === 'string' ? textDescription.trim() : '';
    const trimmedUrl = typeof productUrl === 'string' ? productUrl.trim() : '';

    if (!imageBase64 && !trimmedText && !trimmedUrl) {
      return res.status(400).json({ error: "Add a photo, paste a product link, or describe what you're buying." });
    }
    if (!imageBase64 && !trimmedUrl && trimmedText.length < 3) {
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

    let linkDetails = null;
    if (trimmedUrl) {
      linkDetails = await fetchProductLinkDetails(trimmedUrl);
      if (!linkDetails.ok) {
        return res.status(linkDetails.invalidUrl ? 400 : 422).json({
          error: linkDetails.error || 'Could not read that product link. Try pasting the product name or taking a photo.',
        });
      }
    }

    const effectiveDescriptionParts = [];
    if (linkDetails) {
      const labelTitle = linkDetails.title || linkDetails.urlSlugHint || '';
      if (labelTitle) effectiveDescriptionParts.push(`Product page title: ${labelTitle}`);
      if (linkDetails.brand) effectiveDescriptionParts.push(`Listed brand: ${linkDetails.brand}`);
      if (linkDetails.condition) effectiveDescriptionParts.push(`Listed condition: ${linkDetails.condition}`);
      if (linkDetails.description) effectiveDescriptionParts.push(`Listing summary: ${linkDetails.description}`);
      if (Array.isArray(linkDetails.specs) && linkDetails.specs.length > 0) {
        const formattedSpecs = linkDetails.specs
          .slice(0, 20)
          .map((s) => `${s.label}: ${s.value}`)
          .join('; ');
        effectiveDescriptionParts.push(`Listed specs: ${formattedSpecs}`);
      }
      if (!linkDetails.title && linkDetails.urlSlugHint) {
        effectiveDescriptionParts.push(`Store URL keywords: ${linkDetails.urlSlugHint}`);
      }
    }
    if (trimmedText) {
      effectiveDescriptionParts.push(trimmedText);
    }
    const effectiveDescription = effectiveDescriptionParts.length
      ? sanitizeShortText(effectiveDescriptionParts.join(' | '), 1400)
      : '';

    const hasImage = Boolean(imageBase64 && mimeType);
    const hasTextOrLink = Boolean(trimmedText || linkDetails);

    // Cache strictly pure-photo identifications (no user-supplied text or link)
    // so custom notes/conditions never get overridden or written into shared cache.
    const photoDHash = hasImage && !hasTextOrLink ? await computeDHashFromBase64(imageBase64) : null;
    if (photoDHash) {
      const cached = await findCachedIdentification(photoDHash, IDENTIFY_PROMPT_VERSION);
      if (cached?.identification) {
        return res.status(200).json(cached.identification);
      }
    }

    const ai = getAiClient();
    if (!ai) {
      return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
    }

    const buildInput = (promptText) =>
      hasImage
        ? [
            { type: 'image', mime_type: mimeType, data: imageBase64 },
            { type: 'text', text: promptText },
          ]
        : promptText;

    const deadlineAt = Date.now() + 45_000;

    // ---- Pass 1: Fast identification with gemini-3.5-flash-lite ----
    // Link/text inputs already spell out the item name and do not need heavy visual reasoning.
    const pass1Interaction = await withTimeout(
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: buildInput(buildPass1Prompt(effectiveDescription)),
        generation_config: { thinking_level: hasImage ? 'high' : 'low' },
        response_format: { type: 'text', mime_type: 'application/json' },
        store: false,
      }),
      22_000,
      'Pass 1 identification'
    );

    let idData = extractJsonObject(pass1Interaction.output_text);
    if (!idData) {
      console.error('Could not parse Pass 1 identification response:', pass1Interaction.output_text);
      return res.status(502).json({ error: 'Could not identify this item. Try a clearer photo or a more detailed description.' });
    }

    // ---- Pass 2 (Hybrid Escalation): gemini-helium + native Google Search grounding ----
    // Escalate ONLY when Pass 1 returned no valid candidates OR when a photo has a
    // screenshot overlay / missing printed brand / uncertainty. Never run slow helium
    // search just because a blocked link fell back to a readable URL slug — /api/scan
    // performs the live web search right after. Always stay well inside Vercel's 60s cap.
    const pass1BrandPrinted =
      typeof idData.physical_brand_printed === 'string' && idData.physical_brand_printed.trim()
        ? idData.physical_brand_printed.trim()
        : null;
    const pass1NoMark = NO_MARK_PATTERN.test(idData.visual_observation || '');
    const needsEscalation =
      sanitizeVersionCandidates(idData.version_candidates).length === 0 ||
      (hasImage &&
        (Boolean(idData.is_screenshot_or_overlay) ||
          !pass1BrandPrinted ||
          idData.identification_confidence !== 'confirmed' ||
          pass1NoMark));

    if (needsEscalation && deadlineAt - Date.now() > 8_000) {
      const pass2Prompt = buildPass2HeliumPrompt({
        textDescription: effectiveDescription,
        pass1Data: idData,
      });

      let pass2Parsed = null;
      const searchBudgetMs = Math.min(20_000, Math.max(5_000, deadlineAt - Date.now() - 4_000));
      try {
        // Primary Pass 2: gemini-helium + built-in Google Search grounding
        const pass2Interaction = await withTimeout(
          ai.interactions.create({
            model: 'gemini-helium',
            input: buildInput(pass2Prompt),
            generation_config: { thinking_level: 'medium' },
            tools: [{ type: 'google_search' }],
            store: false,
          }),
          searchBudgetMs,
          'Pass 2 identification'
        );
        pass2Parsed = extractJsonObject(pass2Interaction.output_text);
      } catch (err) {
        console.warn('Pass 2 google_search call failed, checking remaining budget:', err?.message);
      }

      const fallbackBudgetMs = deadlineAt - Date.now();
      if (!pass2Parsed && fallbackBudgetMs > 10_000) {
        try {
          // Fallback Pass 2: gemini-helium with strict JSON schema
          const pass2Fallback = await withTimeout(
            ai.interactions.create({
              model: 'gemini-helium',
              input: buildInput(pass2Prompt),
              generation_config: { thinking_level: 'low' },
              response_format: { type: 'text', mime_type: 'application/json' },
              store: false,
            }),
            fallbackBudgetMs - 2_000,
            'Pass 2 fallback identification'
          );
          pass2Parsed = extractJsonObject(pass2Fallback.output_text);
        } catch (err) {
          console.warn('Pass 2 fallback helium call failed, keeping Pass 1 result:', err?.message);
        }
      }

      if (pass2Parsed && Array.isArray(pass2Parsed.version_candidates) && pass2Parsed.version_candidates.length > 0) {
        idData = {
          ...pass2Parsed,
          // Keep screenshot signal from Pass 1 for downstream grounding guards
          is_screenshot_or_overlay: Boolean(idData.is_screenshot_or_overlay),
        };
      }
    }

    const versionCandidates = sanitizeVersionCandidates(idData.version_candidates);
    if (versionCandidates.length === 0) {
      return res.status(502).json({ error: 'Could not identify this item. Try a clearer photo or a more detailed description.' });
    }

    await recordEvent({ ipHash, userId: authUser?.id || null, mode: 'identify' });

    let identificationConfidence = idData.identification_confidence === 'confirmed' ? 'confirmed' : 'uncertain';
    const finalBrandPrinted =
      typeof idData.physical_brand_printed === 'string' && idData.physical_brand_printed.trim()
        ? idData.physical_brand_printed.trim()
        : null;

    if (
      identificationConfidence === 'confirmed' &&
      (NO_MARK_PATTERN.test(idData.visual_observation || '') ||
        (Boolean(idData.is_screenshot_or_overlay) && !finalBrandPrinted))
    ) {
      identificationConfidence = 'uncertain';
      idData.uncertainty_reason = idData.uncertainty_reason || 'generic_or_unbranded';
      idData.identification_confidence_note =
        idData.identification_confidence_note ||
        'No brand or model number is printed on the object itself — verify the item name or pick the closest match.';
    }

    const uncertaintyReason =
      identificationConfidence === 'uncertain'
        ? UNCERTAINTY_REASONS.has(idData.uncertainty_reason)
          ? idData.uncertainty_reason
          : 'ambiguous_photo'
        : null;

    const responsePayload = {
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
      ...(linkDetails
        ? {
            product_image: linkDetails.image || null,
            extracted_from_link: {
              title: linkDetails.title || linkDetails.urlSlugHint || null,
              price: linkDetails.price ?? null,
              currency: linkDetails.currency || null,
              condition: linkDetails.condition || null,
              host: linkDetails.host || null,
              image: linkDetails.image || null,
              specs_count: Array.isArray(linkDetails.specs) ? linkDetails.specs.length : 0,
            },
          }
        : {}),
    };

    if (photoDHash) {
      await storeCachedIdentification(photoDHash, responsePayload, IDENTIFY_PROMPT_VERSION);
    }

    return res.status(200).json(responsePayload);
  } catch (err) {
    console.error('identify.js error:', err);
    if (err?.isTimeout) {
      return res.status(504).json({ error: 'Identifying that took too long — try again or type the product name.' });
    }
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
