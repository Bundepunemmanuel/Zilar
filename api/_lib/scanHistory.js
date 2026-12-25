import { getSupabaseClient } from './supabase.js';

const memoryScanHistory = [];

const ALLOWED_PHOTO_MIMES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);
const MAX_STORED_PHOTO_BYTES = 5 * 1024 * 1024;
const SCAN_PHOTOS_BUCKET = 'scan-photos';

async function uploadScanPhoto({ supabase, userId, scanId, photoBase64, photoMimeType }) {
  if (!supabase || !userId || !scanId || !photoBase64 || !photoMimeType) return null;
  const ext = ALLOWED_PHOTO_MIMES.get(photoMimeType.toLowerCase());
  if (!ext) return null;

  try {
    const buffer = Buffer.from(photoBase64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_STORED_PHOTO_BYTES) return null;

    const storagePath = `${userId}/${scanId}.${ext}`;
    const { error: uploadErr } = await supabase.storage
      .from(SCAN_PHOTOS_BUCKET)
      .upload(storagePath, buffer, {
        contentType: photoMimeType.toLowerCase(),
        upsert: true,
      });

    if (uploadErr) {
      console.warn('scan photo upload error (failing open):', uploadErr.message);
      return null;
    }

    const { error: updateErr } = await supabase
      .from('scans')
      .update({ photo_path: storagePath })
      .eq('id', scanId);

    if (updateErr) {
      console.warn('scans.photo_path update error:', updateErr.message);
      return null;
    }

    return storagePath;
  } catch (err) {
    console.warn('uploadScanPhoto failed (failing open):', err?.message || err);
    return null;
  }
}

// Persists the full result of a successful scan (product, specs, prices
// found, optional canonical product_id, and optional private photo for
// signed-in users) to the `scans` table. Failure here must NEVER break the
// actual scan response the user is waiting on.
export async function recordScanResult({
  ipHash,
  userId = null,
  mode,
  condition = 'new',
  productName,
  brand = null,
  productId = null,
  identificationConfidence = null,
  uncertaintyReason = null,
  specifications = [],
  askingPrice = null,
  currency,
  fairPriceLow = null,
  fairPriceHigh = null,
  verdict = null,
  priceConfidence,
  bestPrice = null,
  listings = [],
  city = null,
  country = null,
  photoBase64 = null,
  photoMimeType = null,
}) {
  try {
    const record = {
      user_id: userId,
      ip_hash: ipHash,
      mode,
      condition,
      product_name: productName,
      brand,
      product_id: productId,
      identification_confidence: identificationConfidence,
      uncertainty_reason: uncertaintyReason,
      specifications,
      asking_price: askingPrice,
      currency,
      fair_price_low: fairPriceLow,
      fair_price_high: fairPriceHigh,
      verdict,
      price_confidence: priceConfidence,
      best_price: bestPrice,
      listings,
      city,
      country,
    };

    const supabase = getSupabaseClient();
    if (!supabase) {
      memoryScanHistory.push({ ...record, photo_path: null, created_at: new Date().toISOString() });
      if (memoryScanHistory.length > 100) memoryScanHistory.shift();
      return { saved: true, scanId: null };
    }

    const optionalRetryCols = ['condition', 'product_id', 'identification_confidence', 'uncertainty_reason'];
    let insertPayload = { ...record };
    let data = null;
    let error = null;

    for (let attempt = 0; attempt <= optionalRetryCols.length; attempt++) {
      const res = await supabase
        .from('scans')
        .insert(insertPayload)
        .select('id')
        .single();
      data = res.data;
      error = res.error;
      if (!error) break;

      const msg = String(error.message || '');
      const isMissingColumn = error.code === 'PGRST204' || error.code === '42703' || /column .* does not exist|could not find the .* column/i.test(msg);
      if (!isMissingColumn) break;

      const missingCol = optionalRetryCols.find((col) => col in insertPayload && msg.includes(col));
      if (!missingCol) break;

      console.warn(`scans insert retrying without missing column "${missingCol}":`, msg);
      const nextPayload = { ...insertPayload };
      delete nextPayload[missingCol];
      insertPayload = nextPayload;
    }

    if (error) {
      console.error('scans insert error:', error.code, error.message);
      return { saved: false, scanId: null };
    }

    if (userId && data?.id && photoBase64 && photoMimeType) {
      await uploadScanPhoto({
        supabase,
        userId,
        scanId: data.id,
        photoBase64,
        photoMimeType,
      });
    }
    return { saved: true, scanId: data?.id || null };
  } catch (e) {
    console.error('recordScanResult failed:', e?.message || e);
    return { saved: false, scanId: null };
  }
}
