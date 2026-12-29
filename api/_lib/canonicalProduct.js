import { getSupabaseClient } from './supabase.js';
import { SEO_STARTER_CATALOG } from './seoCatalog.js';

// Words that don't distinguish one core product identity from another when
// matching naming variants across scans (e.g. "Apple iPhone 15 Pro (Unlocked)"
// vs "iPhone 15 Pro").
const NOISE_TOKENS = new Set([
  'the', 'a', 'an', 'with', 'for', 'and', 'or', 'of', 'in', 'new', 'brand',
  'official', 'authentic', 'original', 'genuine', 'edition', 'series', 'model',
  'version', 'variant', 'standard', 'unlocked', 'sealed',
]);

// Extra descriptive category words stripped ONLY when matching against our
// fixed SEO_STARTER_CATALOG so "Sony WH-1000XM5" matches
// "Sony WH-1000XM5 Wireless Headphones" without collapsing distinct models.
const STARTER_DESC_TOKENS = new Set([
  'wireless', 'headphones', 'headphone', 'earbuds', 'speaker', 'portable',
  'bluetooth', 'laptop', 'gaming', 'smartphone', 'smartwatch', 'phone',
  'camera', 'mirrorless', 'vlogging', 'kit', 'console', 'controller', 'vr',
  'headset', 'gps', 'watch', 'inch', 'disc', 'shoes', 'sneakers', 'tablet',
]);

// Similarity threshold for collapsing two slightly different product strings
// into the same canonical product row.
const TOKEN_JACCARD_THRESHOLD = 0.85;
const STARTER_MATCH_THRESHOLD = 0.78;
const CANDIDATE_FETCH_LIMIT = 400;

// In-memory fallback when Supabase is not configured locally.
const memoryProducts = [];
const memoryAliases = new Map(); // normalized_key -> product_id

function cleanRawString(value) {
  if (typeof value !== 'string') return '';
  return value.normalize('NFKC').replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();
}

export function normalizeProductKey(productName, brand = null) {
  let text = cleanRawString(productName).toLowerCase();
  const cleanBrand = cleanRawString(brand).toLowerCase();

  // Strip parenthetical descriptors like "(2nd Generation)" only carefully?
  // Better: flatten parentheses to spaces and keep meaningful version tokens
  // like "2nd", "gen", "pro", "max", "ultra", "usb", "c" so distinct models
  // (e.g. AirPods Pro 1 vs AirPods Pro 2) do NOT collapse together.
  text = text.replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();

  if (cleanBrand) {
    const brandTokens = cleanBrand
      .replace(/[^a-z0-9\s]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    const brandPrefix = brandTokens.join(' ');
    if (brandPrefix && !text.startsWith(brandPrefix + ' ') && text !== brandPrefix) {
      text = `${brandPrefix} ${text}`.trim();
    }
  }

  return text;
}

export function tokenizeProductKey(normalizedKey) {
  const tokens = normalizedKey
    .split(/\s+/)
    .filter((t) => t.length > 0 && !NOISE_TOKENS.has(t));
  // Deduplicate tokens while keeping digits/model codes intact
  return new Set(tokens);
}

export function slugifyProductName(productName, brand = null) {
  const key = normalizeProductKey(productName, brand);
  const slug = key.replace(/\s+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);
  return slug || 'product';
}

function tokenJaccard(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

// Guard against collapsing two different numeric generations (e.g. "iphone 14 pro"
// vs "iphone 15 pro", or "128gb" vs "256gb"). Numeric tokens must match exactly.
function numericTokensMatch(setA, setB) {
  const numsA = [...setA].filter((t) => /\d/.test(t)).sort().join('|');
  const numsB = [...setB].filter((t) => /\d/.test(t)).sort().join('|');
  return numsA === numsB;
}

function formatCanonicalDisplayName(productName, brand) {
  const cleanName = cleanRawString(productName);
  const cleanBrand = cleanRawString(brand);
  if (!cleanBrand) return cleanName;
  if (cleanName.toLowerCase().startsWith(cleanBrand.toLowerCase())) return cleanName;
  return `${cleanBrand} ${cleanName}`.trim();
}

function tokenizeForStarterMatch(normalizedKey) {
  return new Set(
    normalizedKey
      .split(/\s+/)
      .filter((t) => t.length > 0 && !NOISE_TOKENS.has(t) && !STARTER_DESC_TOKENS.has(t))
  );
}

const STARTER_INDEX = SEO_STARTER_CATALOG.map((item) => {
  const norm = normalizeProductKey(item.name, item.brand);
  return {
    item,
    slug: item.slug,
    norm,
    tokens: tokenizeForStarterMatch(norm),
  };
});

export function findMatchingStarterProduct(productName, brand = null) {
  const cleanName = cleanRawString(productName);
  const cleanBrand = cleanRawString(brand) || null;
  if (!cleanName) return null;

  const incomingSlug = slugifyProductName(cleanName, cleanBrand);
  const incomingNorm = normalizeProductKey(cleanName, cleanBrand);
  const incomingTokens = tokenizeForStarterMatch(incomingNorm);
  if (incomingTokens.size === 0) return null;

  let best = null;
  let bestScore = 0;

  for (const entry of STARTER_INDEX) {
    if (entry.slug === incomingSlug || entry.norm === incomingNorm) {
      return entry.item;
    }
    if (
      cleanBrand &&
      entry.item.brand &&
      entry.item.brand.toLowerCase() !== cleanBrand.toLowerCase()
    ) {
      continue;
    }
    if (!numericTokensMatch(incomingTokens, entry.tokens)) continue;
    const score = tokenJaccard(incomingTokens, entry.tokens);
    if (score >= STARTER_MATCH_THRESHOLD && score > bestScore) {
      bestScore = score;
      best = entry.item;
    }
  }
  return best;
}

export async function resolveCanonicalProductId({
  productName,
  brand = null,
  incrementScanCount = false,
}) {
  const cleanName = cleanRawString(productName);
  const cleanBrand = cleanRawString(brand) || null;
  if (!cleanName || cleanName.length < 2) return null;

  const normalizedKey = normalizeProductKey(cleanName, cleanBrand);
  if (!normalizedKey) return null;
  const incomingTokens = tokenizeProductKey(normalizedKey);
  if (incomingTokens.size === 0) return null;
  const starterMatch = findMatchingStarterProduct(cleanName, cleanBrand);

  try {
    const supabase = getSupabaseClient();

    if (!supabase) {
      // 1. Exact alias hit
      const exactId = memoryAliases.get(normalizedKey);
      if (exactId) {
        const prod = memoryProducts.find((p) => p.id === exactId);
        if (prod && incrementScanCount) {
          prod.scan_count = (prod.scan_count || 0) + 1;
          prod.updated_at = new Date().toISOString();
        }
        return exactId;
      }

      // 2. Fuzzy token match
      let bestMatch = null;
      let bestScore = 0;
      for (const prod of memoryProducts) {
        if (cleanBrand && prod.brand && prod.brand.toLowerCase() !== cleanBrand.toLowerCase()) continue;
        const candTokens = tokenizeProductKey(normalizeProductKey(prod.canonical_name, prod.brand));
        if (!numericTokensMatch(incomingTokens, candTokens)) continue;
        const score = tokenJaccard(incomingTokens, candTokens);
        if (score >= TOKEN_JACCARD_THRESHOLD && score > bestScore) {
          bestScore = score;
          bestMatch = prod;
        }
      }

      if (bestMatch) {
        memoryAliases.set(normalizedKey, bestMatch.id);
        if (incrementScanCount) {
          bestMatch.scan_count = (bestMatch.scan_count || 0) + 1;
          bestMatch.updated_at = new Date().toISOString();
        }
        return bestMatch.id;
      }

      // 3. Prefer starter catalog canonical slug/name if matched
      const baseSlug = starterMatch ? starterMatch.slug : slugifyProductName(cleanName, cleanBrand);
      if (starterMatch) {
        const existingStarter = memoryProducts.find((p) => p.canonical_slug === starterMatch.slug);
        if (existingStarter) {
          memoryAliases.set(normalizedKey, existingStarter.id);
          if (incrementScanCount) {
            existingStarter.scan_count = (existingStarter.scan_count || 0) + 1;
            existingStarter.updated_at = new Date().toISOString();
          }
          return existingStarter.id;
        }
      }
      const id = `mem-prod-${memoryProducts.length + 1}`;
      const slug = memoryProducts.some((p) => p.canonical_slug === baseSlug)
        ? `${baseSlug}-${memoryProducts.length + 1}`
        : baseSlug;
      memoryProducts.push({
        id,
        canonical_slug: slug,
        canonical_name: starterMatch ? starterMatch.name : formatCanonicalDisplayName(cleanName, cleanBrand),
        brand: starterMatch?.brand || cleanBrand,
        scan_count: incrementScanCount ? 1 : 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      memoryAliases.set(normalizedKey, id);
      return id;
    }

    // ---- Supabase path ----
    // 1. Exact alias lookup (O(1) unique index on product_aliases.normalized_key)
    const { data: aliasHit, error: aliasErr } = await supabase
      .from('product_aliases')
      .select('product_id')
      .eq('normalized_key', normalizedKey)
      .maybeSingle();

    if (aliasErr) {
      console.warn('product_aliases lookup error (failing open):', aliasErr.message);
      return null;
    }

    let matchedProductId = aliasHit?.product_id || null;

    // 2. If this scan maps to a starter catalog guide, check its exact canonical slug first
    if (!matchedProductId && starterMatch) {
      const { data: starterProd } = await supabase
        .from('products')
        .select('id')
        .eq('canonical_slug', starterMatch.slug)
        .maybeSingle();
      if (starterProd?.id) {
        matchedProductId = starterProd.id;
        await supabase.from('product_aliases').upsert(
          {
            normalized_key: normalizedKey,
            raw_name: cleanName,
            brand: cleanBrand,
            product_id: matchedProductId,
          },
          { onConflict: 'normalized_key' }
        );
      }
    }

    // 3. Fuzzy token match against recent canonical products when alias misses
    if (!matchedProductId) {
      let query = supabase
        .from('products')
        .select('id, canonical_name, brand, scan_count')
        .order('updated_at', { ascending: false })
        .limit(CANDIDATE_FETCH_LIMIT);
      if (cleanBrand) {
        query = query.ilike('brand', cleanBrand);
      }

      const { data: candidates, error: candErr } = await query;
      if (candErr) {
        console.warn('products candidate fetch error (failing open):', candErr.message);
        return null;
      }

      let bestCand = null;
      let bestScore = 0;
      for (const cand of candidates || []) {
        const candTokens = tokenizeProductKey(normalizeProductKey(cand.canonical_name, cand.brand));
        if (!numericTokensMatch(incomingTokens, candTokens)) continue;
        const score = tokenJaccard(incomingTokens, candTokens);
        if (score >= TOKEN_JACCARD_THRESHOLD && score > bestScore) {
          bestScore = score;
          bestCand = cand;
        }
      }

      if (bestCand) {
        matchedProductId = bestCand.id;
        await supabase.from('product_aliases').upsert(
          {
            normalized_key: normalizedKey,
            raw_name: cleanName,
            brand: cleanBrand,
            product_id: matchedProductId,
          },
          { onConflict: 'normalized_key' }
        );
      }
    }

    // 4. Create new canonical product if no existing match found (preferring starter slug/name)
    if (!matchedProductId) {
      const baseSlug = starterMatch ? starterMatch.slug : slugifyProductName(cleanName, cleanBrand);
      const uniqueSlug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;
      let canonicalSlug = baseSlug;

      const { data: existingSlug } = await supabase
        .from('products')
        .select('id')
        .eq('canonical_slug', baseSlug)
        .maybeSingle();
      if (existingSlug?.id) {
        canonicalSlug = uniqueSlug;
      }

      const { data: created, error: createErr } = await supabase
        .from('products')
        .insert({
          canonical_slug: canonicalSlug,
          canonical_name: starterMatch ? starterMatch.name : formatCanonicalDisplayName(cleanName, cleanBrand),
          brand: starterMatch?.brand || cleanBrand,
          scan_count: incrementScanCount ? 1 : 0,
        })
        .select('id')
        .single();

      if (createErr || !created?.id) {
        console.warn('products insert error (failing open):', createErr?.message);
        return null;
      }

      matchedProductId = created.id;
      await supabase.from('product_aliases').upsert(
        {
          normalized_key: normalizedKey,
          raw_name: cleanName,
          brand: cleanBrand,
          product_id: matchedProductId,
        },
        { onConflict: 'normalized_key' }
      );
      return matchedProductId;
    }

    if (incrementScanCount) {
      const { data: prod } = await supabase
        .from('products')
        .select('scan_count')
        .eq('id', matchedProductId)
        .maybeSingle();
      if (prod) {
        await supabase
          .from('products')
          .update({
            scan_count: (prod.scan_count || 0) + 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id', matchedProductId);
      }
    }

    return matchedProductId;
  } catch (err) {
    console.warn('resolveCanonicalProductId failed (failing open):', err?.message || err);
    return null;
  }
}

export function getCanonicalDedupStats() {
  return {
    memoryProductsCount: memoryProducts.length,
    memoryAliasesCount: memoryAliases.size,
  };
}
