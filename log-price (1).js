import { createClient } from '@supabase/supabase-js';

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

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

    const { error } = await supabase.from('crowdsourced_prices').insert({
      product_name: productName,
      brand: brand || null,
      price_paid: priceNum,
      currency,
      city: city || null,
      country: country || null,
      lat: lat ?? null,
      lng: lng ?? null,
      flagged,
      flag_reason: flagReason,
    });

    if (error) throw error;

    return res.status(200).json({ success: true, flagged });
  } catch (err) {
    console.error('log-price.js error:', err);
    return res.status(500).json({ error: 'Could not save this price. Try again.' });
  }
}
