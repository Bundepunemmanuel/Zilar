import { getUserIdFromRequest } from './_lib/auth.js';
import { getSupabaseClient } from './_lib/supabase.js';

const SCAN_PHOTOS_BUCKET = 'scan-photos';
const ALLOWED_ACTIONS = new Set(['delete_scan', 'delete_submitted_price', 'delete_account']);
const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function isValidId(value) {
  return typeof value === 'string' && SAFE_ID_PATTERN.test(value.trim());
}

async function removeUserPhotos(supabase, userId) {
  try {
    const { data: files, error: listError } = await supabase.storage
      .from(SCAN_PHOTOS_BUCKET)
      .list(userId, { limit: 100 });
    if (listError || !Array.isArray(files) || files.length === 0) return;

    const paths = files
      .map((f) => f?.name)
      .filter((name) => typeof name === 'string' && name.length > 0 && !name.includes('/') && !name.includes('..'))
      .map((name) => `${userId}/${name}`);

    if (paths.length > 0) {
      await supabase.storage.from(SCAN_PHOTOS_BUCKET).remove(paths);
    }
  } catch (err) {
    console.warn('removeUserPhotos warning:', err?.message || err);
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const userId = await getUserIdFromRequest(req);
  if (!userId) {
    return res.status(401).json({ error: 'Sign in to manage your account.' });
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return res.status(503).json({ error: 'Database service is unavailable right now.' });
  }

  const { action, scanId, entryId } = req.body || {};
  if (typeof action !== 'string' || !ALLOWED_ACTIONS.has(action)) {
    return res.status(400).json({ error: 'Unsupported account action.' });
  }

  try {
    if (action === 'delete_scan') {
      if (!isValidId(scanId)) {
        return res.status(400).json({ error: 'Invalid scan ID.' });
      }
      const cleanId = scanId.trim();

      const { data: existing, error: fetchErr } = await supabase
        .from('scans')
        .select('id, photo_path')
        .eq('id', cleanId)
        .eq('user_id', userId)
        .maybeSingle();

      if (fetchErr) {
        console.error('delete_scan lookup error:', fetchErr.message);
        return res.status(500).json({ error: 'Could not delete this scan right now.' });
      }
      if (!existing) {
        return res.status(404).json({ error: 'Scan not found.' });
      }

      if (
        typeof existing.photo_path === 'string' &&
        existing.photo_path.startsWith(`${userId}/`) &&
        !existing.photo_path.includes('..')
      ) {
        await supabase.storage.from(SCAN_PHOTOS_BUCKET).remove([existing.photo_path]).catch(() => {});
      }

      const { error: deleteErr } = await supabase
        .from('scans')
        .delete()
        .eq('id', cleanId)
        .eq('user_id', userId);

      if (deleteErr) {
        console.error('delete_scan error:', deleteErr.message);
        return res.status(500).json({ error: 'Could not delete this scan right now.' });
      }

      return res.status(200).json({ ok: true, deletedId: cleanId });
    }

    if (action === 'delete_submitted_price') {
      if (!isValidId(entryId)) {
        return res.status(400).json({ error: 'Invalid price entry ID.' });
      }
      const cleanId = entryId.trim();

      const { data: deleted, error: deleteErr } = await supabase
        .from('crowdsourced_prices')
        .delete()
        .eq('id', cleanId)
        .eq('user_id', userId)
        .select('id');

      if (deleteErr) {
        console.error('delete_submitted_price error:', deleteErr.message);
        return res.status(500).json({ error: 'Could not delete this price right now.' });
      }
      if (!deleted || deleted.length === 0) {
        return res.status(404).json({ error: 'Price entry not found.' });
      }

      return res.status(200).json({ ok: true, deletedId: cleanId });
    }

    if (action === 'delete_account') {
      await removeUserPhotos(supabase, userId);

      const { error: scansErr } = await supabase.from('scans').delete().eq('user_id', userId);
      if (scansErr) {
        console.error('delete_account scans error:', scansErr.message);
        return res.status(500).json({ error: 'Could not remove your saved scans right now.' });
      }

      const { error: pricesErr } = await supabase.from('crowdsourced_prices').delete().eq('user_id', userId);
      if (pricesErr) {
        console.error('delete_account prices error:', pricesErr.message);
        return res.status(500).json({ error: 'Could not remove your submitted prices right now.' });
      }

      try {
        await supabase.from('scan_log').delete().eq('user_id', userId);
      } catch {
        // Optional table cleanup — continue account deletion
      }

      const { error: authErr } = await supabase.auth.admin.deleteUser(userId);
      if (authErr) {
        console.error('delete_account auth error:', authErr.message);
        return res.status(500).json({ error: 'Could not finish deleting your account right now.' });
      }

      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'Unsupported account action.' });
  } catch (err) {
    console.error('account-action error:', err?.message || err);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}
