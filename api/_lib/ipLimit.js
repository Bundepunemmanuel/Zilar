import { createHash } from 'crypto';
import { getSupabaseClient } from './supabase.js';

// MOCKED in-memory fallback when Supabase is not configured — data resets on container sleep
const memoryEvents = [];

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
// the count of matching rows today.
//
// userId is optional. When present, the count follows the ACCOUNT, not the
// IP — this is what makes quota survive a network switch for a signed-in
// user, and stops a logged-in user from sharing a quota with strangers on
// the same NAT'd/shared IP. When absent (anonymous request), behavior is
// exactly what it always was: counted by ip_hash alone.
export async function getModeCount({ ipHash, userId = null, modes }) {
  const supabase = getSupabaseClient();
  const todayStart = startOfTodayUTC();

  if (!supabase) {
    return memoryEvents.filter((ev) => {
      if (ev.created_at < todayStart) return false;
      if (!modes.includes(ev.mode)) return false;
      return userId ? ev.user_id === userId : ev.ip_hash === ipHash;
    }).length;
  }

  let query = supabase
    .from('scan_log')
    .select('id', { count: 'exact', head: true })
    .in('mode', modes)
    .gte('created_at', todayStart);

  query = userId ? query.eq('user_id', userId) : query.eq('ip_hash', ipHash);

  const { count, error } = await query;
  if (error) {
    console.error('scan_log count error:', error);
    return null;
  }
  return count || 0;
}

// ip_hash is always recorded, signed in or not — useful for abuse
// investigation regardless of account — but the COUNTING query above only
// ever filters by one or the other, never both, so a signed-in user's
// quota isn't being tracked twice under two different keys.
export async function recordEvent({ ipHash, userId = null, mode }) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    memoryEvents.push({
      ip_hash: ipHash,
      user_id: userId,
      mode,
      created_at: new Date().toISOString(),
    });
    return;
  }

  const { error } = await supabase.from('scan_log').insert({ ip_hash: ipHash, user_id: userId, mode });
  if (error) console.error('scan_log insert error:', error);
}
