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
  if (!Array.isArray(list)) return list;
  return list.map((s) => ({ ...s, name: sanitizeText(s.name) }));
}

export const SPEC_CONFIDENCE_LEVELS = new Set(['confirmed', 'likely', 'possible', 'unknown']);
export const MAX_SPEC_COUNT = 20;

export function sanitizeSpecs(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_SPEC_COUNT).map((s) => ({
    label: sanitizeShortText(s?.label),
    value: sanitizeShortText(s?.value),
    // Never trust an unrecognized value here — anything that isn't one of
    // the four real levels defaults to the most cautious label rather than
    // silently reading as "confirmed".
    confidence: SPEC_CONFIDENCE_LEVELS.has(s?.confidence) ? s.confidence : 'unknown',
  }));
}

export const MAX_RISK_CHECKLIST_ITEMS = 5;

export function sanitizeRiskChecklist(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && typeof item.item === 'string' && item.item.trim())
    .slice(0, MAX_RISK_CHECKLIST_ITEMS)
    .map((item) => ({
      item: sanitizeShortText(item.item, 300),
      why: sanitizeShortText(item.why || '', 300),
    }));
}

export const MAX_VERSION_CANDIDATES = 6;

export function sanitizeVersionCandidates(list) {
  if (!Array.isArray(list) || list.length === 0) return [];
  return list.slice(0, MAX_VERSION_CANDIDATES).map((c, i) => ({
    id: `v${i + 1}`,
    label: sanitizeShortText(c?.label, 120) || `Option ${i + 1}`,
    search_query: sanitizeShortText(c?.search_query, MAX_FIELD_LEN),
    specifications: sanitizeSpecs(c?.specifications),
  }));
}
