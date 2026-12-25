import { getSupabaseClient } from './_lib/supabase.js';
import { hashIp, getModeCount, recordEvent } from './_lib/ipLimit.js';
import { getUserIdFromRequest } from './_lib/auth.js';
import { resolveCanonicalProductId } from './_lib/canonicalProduct.js';

const memoryPrices = [];

// Before this, this endpoint had NO rate limit at all — unlike scan.js and
// identify.js, which both check/record against scan_log before doing
// anything. This table has no user_id and (until now) no ip_hash either,
// so a single IP could submit unlimited price rows, each only checked
// against detectOutlier()'s single 50%-outside-range heuristic below,
// which is trivial to stay inside deliberately. A quiet per-IP ceiling,
// same pattern as IDENTIFY_LIMIT in identify.js: not shown to the user as
// a feature, not counted against the real 3/day scan quota (a different
// mode value, 'price_submit', in the same shared scan_log table) — it
// exists purely so this endpoint can't be used to flood
// crowdsourced_prices with fake submissions from one IP.
const PRICE_SUBMIT_LIMIT = 10;

// A submitted price is FLAGGED, never rejected, when it sits far outside the
// fair-price range the originating scan itself produced. "Far outside" means
// beyond this margin past either edge of that range. Flagging (instead of
// blocking) means a genuinely unusual price is still recorded — it's just
// marked for review rather than trusted silently into any future averages.
const OUTLIER_MARGIN = 0.5; // 50% beyond either edge of the scan's fair-price range

function detectOutlier(pricePaid, fairPriceLow, fairPriceHigh) {
  if (fairPriceLow == null || fairPriceHigh == null) {
    // Nothing to compare against — e.g. a "find the best price" scan (no
    // asking-price range at all) or a "check" scan that itself came back
    // insufficient_data. Nothing honest to flag it against, so let it
    // through unflagged rather than guess.
    return { flagged: false, flagReason: null };
  }

  const low = Number(fairPriceLow);
  const high = Number(fairPriceHigh);
  if (!Number.isFinite(low) || !Number.isFinite(high) || low > high) {
    return { flagged: false, flagReason: null };
  }

  const lowerBound = low * (1 - OUTLIER_MARGIN);
  const upperBound = high * (1 + OUTLIER_MARGIN);

  if (pricePaid < lowerBound) {
    return {
      flagged: true,
      flagReason: `price_paid ${pricePaid} is more than ${OUTLIER_MARGIN * 100}% below the scan's fair range (${low}-${high})`,
    };
  }
  if (pricePaid > upperBound) {
    return {
      flagged: true,
      flagReason: `price_paid ${pricePaid} is more than ${OUTLIER_MARGIN * 100}% above the scan's fair range (${low}-${high})`,
    };
  }
  return { flagged: false, flagReason: null };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const ipHash = hashIp(req);

    // Used only to ATTRIBUTE this submission to an account below (so a
    // future "your submitted prices" view is possible) — not to change
    // the rate limit itself, which stays IP-only on purpose: this is a
    // quiet anti-abuse ceiling, not the real account-aware scan quota in
    // scan.js, and there's no reason to let a signed-in user bypass it by
    // switching networks the way there is for the actual free-scan limit.
    const userId = await getUserIdFromRequest(req);

    // Fail open on a read error, same philosophy as scan.js's
    // getScanStatus — a broken limit check should not block a real,
    // legitimate submission; the record-after-success step below is what
    // actually enforces the ceiling over time.
    const submittedToday = await getModeCount({ ipHash, modes: ['price_submit'] });
    if (submittedToday != null && submittedToday >= PRICE_SUBMIT_LIMIT) {
      return res.status(429).json({ error: 'Too many price submissions from this network today. Try again tomorrow.' });
    }

    const {
      productName,
      brand,
      pricePaid,
      currency,
      city,
      country,
      lat,
      lng,
      fairPriceLow,
      fairPriceHigh,
    } = req.body || {};

    if (!productName || !pricePaid || !currency) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const priceNum = Number(pricePaid);
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      return res.status(400).json({ error: 'Enter a valid price.' });
    }

    const { flagged, flagReason } = detectOutlier(priceNum, fairPriceLow, fairPriceHigh);
    const productId = await resolveCanonicalProductId({
      productName,
      brand: brand || null,
      incrementScanCount: false,
    });

    const row = {
      product_name: productName,
      brand: brand || null,
      product_id: productId,
      price_paid: priceNum,
      currency,
      city: city || null,
      country: country || null,
      lat: lat ?? null,
      lng: lng ?? null,
      flagged,
      flag_reason: flagReason,
      user_id: userId,
    };

    const supabase = getSupabaseClient();
    if (!supabase) {
      memoryPrices.push({ ...row, created_at: new Date().toISOString() });
    } else {
      const { error } = await supabase.from('crowdsourced_prices').insert(row);
      if (error) throw error;
    }

    // Only recorded on success, same rule as every other counted action in
    // this app — a failed submission shouldn't count against the ceiling.
    await recordEvent({ ipHash, mode: 'price_submit' });

    return res.status(200).json({ success: true, flagged });
  } catch (err) {
    console.error('log-price.js error:', err);
    return res.status(500).json({ error: 'Could not save this price. Try again.' });
  }
}
