import { Jimp } from 'jimp';
import { getSupabaseClient } from './supabase.js';

// Bump this whenever identify.js prompts or model logic change so older cached
// identifications never shadow improved future results.
export const IDENTIFY_PROMPT_VERSION = 'v2-hybrid-2026-12-24';

// Maximum 64-bit dHash Hamming distance considered a match.
// Justification:
// - The same manufacturer stock photo saved/re-compressed across browsers
//   (JPEG quality 0.70–0.95, Chrome vs Safari canvas downsampling, color-profile
//   stripping) typically flips 0–3 bits out of 64.
// - Threshold <= 5 (>= 92.2% bit similarity) catches browser re-compression and
//   tiny metadata/gamma differences while staying well below the 15–32 bit
//   distances typical of visually distinct products.
export const DHASH_MAX_DISTANCE = 5;

// NOTE: Matching uses an in-code Hamming distance comparison across rows for
// the current prompt_version, NOT a Postgres/Supabase index lookup, because
// Postgres has no native index for arbitrary 64-bit Hamming distance search.
// This is a known, acceptable limit at current scale (bounded per lookup).
const CANDIDATE_FETCH_LIMIT = 1000;

const NIBBLE_POPCOUNT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
const HEX16_PATTERN = /^[0-9a-f]{16}$/;
const DEGENERATE_HASHES = new Set(['0000000000000000', 'ffffffffffffffff']);

// In-memory fallback used only when Supabase is unconfigured locally.
const memoryIdentifyCache = [];

export async function computeDHashFromBase64(imageBase64) {
  if (!imageBase64 || typeof imageBase64 !== 'string') return null;
  try {
    const buffer = Buffer.from(imageBase64, 'base64');
    if (buffer.length === 0) return null;

    // Pure-JS decode via Jimp (no sharp/native binary for serverless portability)
    const image = await Jimp.read(buffer);
    image.greyscale().resize({ w: 9, h: 8 });

    const data = image.bitmap.data;
    let hex = '';
    let nibble = 0;
    let bitIndex = 0;

    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const leftIdx = (y * 9 + x) * 4;
        const rightIdx = (y * 9 + (x + 1)) * 4;
        const bit = data[leftIdx] > data[rightIdx] ? 1 : 0;
        nibble = (nibble << 1) | bit;
        bitIndex++;

        if (bitIndex === 4) {
          hex += nibble.toString(16);
          nibble = 0;
          bitIndex = 0;
        }
      }
    }

    if (!HEX16_PATTERN.test(hex) || DEGENERATE_HASHES.has(hex)) {
      return null;
    }
    return hex;
  } catch (err) {
    console.warn('dHash computation failed (failing open):', err?.message || err);
    return null;
  }
}

export function hammingDistanceHex(hashA, hashB) {
  if (!HEX16_PATTERN.test(hashA) || !HEX16_PATTERN.test(hashB)) {
    return Infinity;
  }
  let distance = 0;
  for (let i = 0; i < 16; i++) {
    const a = parseInt(hashA[i], 16);
    const b = parseInt(hashB[i], 16);
    distance += NIBBLE_POPCOUNT[a ^ b];
  }
  return distance;
}

// Strict scope boundary: strip/pick ONLY identification fields so price,
// verdict, listings, or request metadata can never leak into this cache.
export function pickIdentificationPayload(payload) {
  if (!payload || typeof payload !== 'object') return null;
  return {
    product_name: payload.product_name ?? '',
    brand: payload.brand ?? null,
    identification_caveat: payload.identification_caveat ?? null,
    identification_confidence: payload.identification_confidence ?? 'uncertain',
    uncertainty_reason: payload.uncertainty_reason ?? null,
    identification_confidence_note: payload.identification_confidence_note ?? null,
    version_candidates: Array.isArray(payload.version_candidates) ? payload.version_candidates : [],
  };
}

export async function findCachedIdentification(dhash, promptVersion = IDENTIFY_PROMPT_VERSION) {
  if (!dhash || !HEX16_PATTERN.test(dhash)) return null;

  try {
    const supabase = getSupabaseClient();

    if (!supabase) {
      let best = null;
      let bestDist = Infinity;
      for (const row of memoryIdentifyCache) {
        if (row.prompt_version !== promptVersion) continue;
        const dist = hammingDistanceHex(dhash, row.dhash);
        if (dist <= DHASH_MAX_DISTANCE && dist < bestDist) {
          bestDist = dist;
          best = row;
        }
      }
      if (!best) return null;
      best.hit_count = (best.hit_count || 0) + 1;
      best.last_hit_at = new Date().toISOString();
      return {
        identification: pickIdentificationPayload(best.identification_json),
        distance: bestDist,
      };
    }

    // In-code Hamming distance scan over rows for the active prompt_version
    // (Postgres/Supabase has no native index for arbitrary bit-difference search).
    const { data: rows, error } = await supabase
      .from('identification_cache')
      .select('id, dhash, prompt_version, identification_json, hit_count')
      .eq('prompt_version', promptVersion)
      .order('created_at', { ascending: false })
      .limit(CANDIDATE_FETCH_LIMIT);

    if (error) {
      console.warn('identification_cache lookup error (failing open):', error.message);
      return null;
    }

    if (!Array.isArray(rows) || rows.length === 0) return null;

    let bestRow = null;
    let bestDist = Infinity;
    for (const row of rows) {
      if (row.prompt_version !== promptVersion) continue;
      const dist = hammingDistanceHex(dhash, row.dhash);
      if (dist <= DHASH_MAX_DISTANCE && dist < bestDist) {
        bestDist = dist;
        bestRow = row;
        if (dist === 0) break;
      }
    }

    if (!bestRow) return null;

    // Best-effort hit counter update; never block returning the cached identification
    supabase
      .from('identification_cache')
      .update({
        hit_count: (bestRow.hit_count || 0) + 1,
        last_hit_at: new Date().toISOString(),
      })
      .eq('id', bestRow.id)
      .then(({ error: updateErr }) => {
        if (updateErr) console.warn('identification_cache hit update error:', updateErr.message);
      });

    return {
      identification: pickIdentificationPayload(bestRow.identification_json),
      distance: bestDist,
    };
  } catch (err) {
    console.warn('findCachedIdentification failed (failing open):', err?.message || err);
    return null;
  }
}

export async function storeCachedIdentification(
  dhash,
  identificationPayload,
  promptVersion = IDENTIFY_PROMPT_VERSION
) {
  if (!dhash || !HEX16_PATTERN.test(dhash)) return;
  const cleanPayload = pickIdentificationPayload(identificationPayload);
  if (!cleanPayload || !cleanPayload.product_name || cleanPayload.version_candidates.length === 0) return;

  try {
    const supabase = getSupabaseClient();

    if (!supabase) {
      const existing = memoryIdentifyCache.find(
        (r) => r.dhash === dhash && r.prompt_version === promptVersion
      );
      if (existing) {
        existing.identification_json = cleanPayload;
        return;
      }
      memoryIdentifyCache.unshift({
        dhash,
        prompt_version: promptVersion,
        identification_json: cleanPayload,
        hit_count: 0,
        created_at: new Date().toISOString(),
        last_hit_at: null,
      });
      if (memoryIdentifyCache.length > CANDIDATE_FETCH_LIMIT) {
        memoryIdentifyCache.pop();
      }
      return;
    }

    const { error } = await supabase.from('identification_cache').upsert(
      {
        dhash,
        prompt_version: promptVersion,
        identification_json: cleanPayload,
      },
      { onConflict: 'dhash,prompt_version' }
    );

    if (error) {
      console.warn('identification_cache store error:', error.message);
    }
  } catch (err) {
    console.warn('storeCachedIdentification failed:', err?.message || err);
  }
}
