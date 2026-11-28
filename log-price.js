import { createClient } from '@supabase/supabase-js';

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { productName, brand, pricePaid, currency, city, country, lat, lng } = req.body || {};

    if (!productName || !pricePaid || !currency) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const { error } = await supabase.from('crowdsourced_prices').insert({
      product_name: productName,
      brand: brand || null,
      price_paid: pricePaid,
      currency,
      city: city || null,
      country: country || null,
      lat: lat ?? null,
      lng: lng ?? null,
    });

    if (error) throw error;

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('log-price.js error:', err);
    return res.status(500).json({ error: 'Could not save this price. Try again.' });
  }
}
