import { createHash } from 'crypto';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

// ---------- Per-IP event counting (shared by scan.js and identify.js) ----------
// One table, scan_log, with a free-text "mode" column ('check' | 'best' |
// 'identify'). Each endpoint counts and limits only its OWN mode(s) — this
// is what keeps the real, user-facing 3/day quota (check + best) completely
// separate from the quiet per-IP ceiling on the identify step. Never count
// across modes unless that's deliberately what's wanted.

export function hashIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim()
    || req.socket?.remoteAddress
    || 'unknown';
  return createHash('sha256').update(ip).digest('hex');
}

export function startOfTodayUTC() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

export function nextMidnightUTC() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
}

// Returns null on a read error (caller decides how to fail open), otherwise
// the count of matching rows for this IP today.
export async function getModeCount(ipHash, modes) {
  const { count, error } = await supabase
    .from('scan_log')
    .select('id', { count: 'exact', head: true })
    .eq('ip_hash', ipHash)
    .in('mode', modes)
    .gte('created_at', startOfTodayUTC());

  if (error) {
    console.error('scan_log count error:', error);
    return null;
  }
  return count || 0;
}

export async function recordEvent(ipHash, mode) {
  const { error } = await supabase.from('scan_log').insert({ ip_hash: ipHash, mode });
  if (error) console.error('scan_log insert error:', error);
}
