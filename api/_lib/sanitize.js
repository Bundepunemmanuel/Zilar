// ---------- Shared sanitizing / clamping ----------
// Used by both identify.js (sanitizing the model's own output) and scan.js
// (which, in the two-step flow, receives this same shape of data back from
// the CLIENT after the version-picker/wizard step — so these limits are
// also this app's only defense against a crafted payload being used to
// stuff an oversized or malicious prompt into the verdict call).

export function sanitizeText(value) {
  if (typeof value !== 'string') return value;
  return value.normalize('NFKC');
}

export function truncate(value, maxLen) {
  if (typeof value !== 'string') return value;
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

export const MAX_FIELD_LEN = 200;

export function sanitizeShortText(value, maxLen = MAX_FIELD_LEN) {
  return truncate(sanitizeText(value), maxLen);
}

export function sanitizeNames(list) {
  if (!Array.isArray(list)) return [];
  return list.map((s) => ({ ...s, name: sanitizeText(s.name) }));
}

export const SPEC_CONFIDENCE_LEVELS = new Set(['confirmed', 'likely', 'possible', 'unknown']);
const CONFIDENCE_RANK = { confirmed: 3, likely: 2, possible: 1, unknown: 0 };

// Raised from 20: identify.js now asks the model to list the FULL known
// spec sheet for a confirmed product (chip, display, battery, materials,
// water resistance, etc.), not just the handful of specs that move price,
// so a well-documented product (phone, laptop, appliance) can legitimately
// return more rows than before. This stays a sanity ceiling, not a
// practical one — real spec sheets essentially never exceed this — and it
// still does its original job of bounding a crafted/oversized payload (see
// the file header comment) for the client-resubmitted path in scan.js.
export const MAX_SPEC_COUNT = 40;

// Generic, cross-category spec-label synonyms. This list intentionally
// stays small and only covers labels that are genuinely the same concept
// under a different name (the GPU/Graphics Card and CPU/Processor cases
// that caused real duplicate rows) — it is NOT a product-category spec
// checklist, since most products (clothing, books, a single-SKU item)
// have specs the model names however fits that item and nothing here
// should assume a particular category.
const SPEC_LABEL_CANONICAL = [
  [/^(cpu|processor)$/i, 'Processor'],
  [/^(gpu|video card|graphics card)$/i, 'Graphics Card'],
  [/^(ram|memory)$/i, 'RAM'],
  [/^(storage|hard drive|hdd|disk space)$/i, 'Storage'],
];

function canonicalSpecLabel(label) {
  const trimmed = typeof label === 'string' ? label.trim() : '';
  for (const [re, canonical] of SPEC_LABEL_CANONICAL) {
    if (re.test(trimmed)) return canonical;
  }
  return trimmed;
}

export function sanitizeSpecs(list) {
  if (!Array.isArray(list)) return [];
  const cleaned = list.slice(0, MAX_SPEC_COUNT).map((s) => ({
    label: sanitizeShortText(s?.label),
    value: sanitizeShortText(s?.value),
    // Never trust an unrecognized value here — anything that isn't one of
    // the four real levels defaults to the most cautious label rather than
    // silently reading as "confirmed".
    confidence: SPEC_CONFIDENCE_LEVELS.has(s?.confidence) ? s.confidence : 'unknown',
  }));

  // Dedupe near-duplicate concepts the model sometimes emits as two
  // separate rows (e.g. a "GPU" row AND a "Graphics Card" row for the same
  // real-world spec). Normalize to a canonical label, then keep only the
  // single highest-confidence entry per canonical label — a product never
  // shows the same real-world spec twice.
  const byCanonical = new Map();
  for (const spec of cleaned) {
    if (!spec.label) continue;
    const canonical = canonicalSpecLabel(spec.label);
    const existing = byCanonical.get(canonical);
    if (!existing || CONFIDENCE_RANK[spec.confidence] > CONFIDENCE_RANK[existing.confidence]) {
      byCanonical.set(canonical, { ...spec, label: canonical });
    }
  }
  return Array.from(byCanonical.values());
}

export function mergeSpecs(baseSpecs, verifiedSpecs) {
  const base = sanitizeSpecs(baseSpecs);
  const extra = sanitizeSpecs(verifiedSpecs);
  if (extra.length === 0) return base;
  if (base.length === 0) return extra;

  const byCanonical = new Map();
  for (const spec of base) {
    byCanonical.set(canonicalSpecLabel(spec.label), spec);
  }
  for (const spec of extra) {
    const key = canonicalSpecLabel(spec.label);
    const existing = byCanonical.get(key);
    if (!existing) {
      byCanonical.set(key, spec);
      continue;
    }
    const existingRank = CONFIDENCE_RANK[existing.confidence] ?? 0;
    const incomingRank = CONFIDENCE_RANK[spec.confidence] ?? 0;
    // Upgrade confidence/value when live listings directly verify a spec; never downgrade an already-confirmed spec.
    if (incomingRank > existingRank) {
      byCanonical.set(key, spec);
    }
  }
  return Array.from(byCanonical.values()).slice(0, MAX_SPEC_COUNT);
}

// ---------- Identification-confidence vocabulary ----------
// Shared between identify.js (producing these values) and scan.js (which
// may receive them back from the client alongside the rest of the resolved
// identification — scan.js already has to re-clamp everything else the
// client sends for the same reason: a crafted payload is the only real
// threat model here, same as sanitizeSpecs above). Keeping the allowed
// values in one place means both endpoints enforce the exact same set
// rather than two independent copies silently drifting apart over time.
export const IDENTIFICATION_CONFIDENCE_LEVELS = new Set(['confirmed', 'uncertain']);
export const UNCERTAINTY_REASONS = new Set(['training_cutoff', 'generic_or_unbranded', 'ambiguous_photo']);

export const MAX_VERSION_CANDIDATES = 6;

export function sanitizeVersionCandidates(list) {
  if (!Array.isArray(list) || list.length === 0) return [];
  return list.slice(0, MAX_VERSION_CANDIDATES).map((c, i) => ({
    id: `v${i + 1}`,
    label: sanitizeShortText(c?.label, 120) || `Option ${i + 1}`,
    ...(c?.product_name ? { product_name: sanitizeShortText(c.product_name) } : {}),
    ...(c?.brand !== undefined ? { brand: c.brand ? sanitizeShortText(c.brand) : null } : {}),
    search_query: sanitizeShortText(c?.search_query, MAX_FIELD_LEN),
    specifications: sanitizeSpecs(c?.specifications),
  }));
}
