import { createHmac } from 'crypto';
import { getSupabaseClient } from './supabase.js';
import { startOfTodayUTC } from './ipLimit.js';

export const REFERRER_BONUS_SCANS = 3;
export const REFEREE_BONUS_SCANS = 2;
export const MAX_DAILY_REFERRAL_BONUS = 15;

const REFERRAL_CODE_REGEX = /^ZL[A-Z0-9]{6}$/;
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

// In-memory fallback when Supabase is not configured locally
const memoryCodes = new Map(); // code -> { code, user_id, ip_hash, created_at }
const memoryEvents = []; // { referral_code, event_type, referrer_user_id, referrer_ip_hash, referee_user_id, referee_ip_hash, bonus_scans, created_at }

// Cached detection so we don't repeatedly probe dedicated tables if they haven't been migrated yet
let dedicatedTablesAvailable = null;

function getCodeSecret() {
  return process.env.SUPABASE_SERVICE_KEY || process.env.REFERRAL_SECRET || 'zilar-referral-dev-salt';
}

export function normalizeReferralCode(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return REFERRAL_CODE_REGEX.test(cleaned) ? cleaned : '';
}

export function deriveReferralCode({ userId = null, ipHash = 'unknown' }) {
  const actor = userId ? `user:${userId}` : `ip:${ipHash || 'unknown'}`;
  const digest = createHmac('sha256', getCodeSecret()).update(actor).digest();
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += CODE_ALPHABET[digest[i] % CODE_ALPHABET.length];
  }
  return `ZL${suffix}`;
}

function isMissingTableError(error) {
  if (!error) return false;
  const msg = String(error.message || '');
  const code = String(error.code || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /does not exist|could not find the table/i.test(msg)
  );
}

async function useDedicatedTables(supabase) {
  if (!supabase) return false;
  if (dedicatedTablesAvailable !== null) return dedicatedTablesAvailable;
  try {
    const { error } = await supabase.from('referral_codes').select('code').limit(1);
    if (error && isMissingTableError(error)) {
      dedicatedTablesAvailable = false;
      return false;
    }
    if (!error) {
      dedicatedTablesAvailable = true;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isSameActor(owner, { userId, ipHash }) {
  if (!owner) return false;
  if (userId && owner.user_id && owner.user_id === userId) return true;
  if (ipHash && owner.ip_hash && owner.ip_hash === ipHash) return true;
  return false;
}

export async function getOrCreateReferralInfo({ ipHash, userId = null }) {
  const code = deriveReferralCode({ userId, ipHash });
  const supabase = getSupabaseClient();

  if (!supabase) {
    if (!memoryCodes.has(code)) {
      memoryCodes.set(code, {
        code,
        user_id: userId || null,
        ip_hash: ipHash,
        created_at: new Date().toISOString(),
      });
    }
    const todayStart = startOfTodayUTC();
    const referralsToday = memoryEvents.filter(
      (ev) =>
        ev.event_type === 'rewarded' &&
        ev.created_at >= todayStart &&
        (userId ? ev.referrer_user_id === userId : ev.referrer_ip_hash === ipHash)
    ).length;
    return {
      code,
      referralsToday,
      referrerBonus: REFERRER_BONUS_SCANS,
      refereeBonus: REFEREE_BONUS_SCANS,
    };
  }

  try {
    if (await useDedicatedTables(supabase)) {
      await supabase.from('referral_codes').upsert(
        {
          code,
          user_id: userId || null,
          ip_hash: ipHash,
        },
        { onConflict: 'code', ignoreDuplicates: true }
      );

      const todayStart = startOfTodayUTC();
      let q = supabase
        .from('referral_events')
        .select('id', { count: 'exact', head: true })
        .eq('event_type', 'rewarded')
        .gte('created_at', todayStart);
      q = userId ? q.eq('referrer_user_id', userId) : q.eq('referrer_ip_hash', ipHash);
      const { count } = await q;

      return {
        code,
        referralsToday: count || 0,
        referrerBonus: REFERRER_BONUS_SCANS,
        refereeBonus: REFEREE_BONUS_SCANS,
      };
    }

    // Fallback via scan_log (no migration required)
    const ownerMode = `ref_owner:${code}`;
    const { data: existingOwner } = await supabase
      .from('scan_log')
      .select('id')
      .eq('mode', ownerMode)
      .limit(1)
      .maybeSingle();

    if (!existingOwner) {
      await supabase.from('scan_log').insert({
        ip_hash: ipHash,
        user_id: userId || null,
        mode: ownerMode,
      });
    }

    const todayStart = startOfTodayUTC();
    let countQ = supabase
      .from('scan_log')
      .select('id', { count: 'exact', head: true })
      .eq('mode', 'ref_rewarded_owner')
      .gte('created_at', todayStart);
    countQ = userId ? countQ.eq('user_id', userId) : countQ.eq('ip_hash', ipHash);
    const { count } = await countQ;

    return {
      code,
      referralsToday: count || 0,
      referrerBonus: REFERRER_BONUS_SCANS,
      refereeBonus: REFEREE_BONUS_SCANS,
    };
  } catch (err) {
    console.warn('getOrCreateReferralInfo warning:', err?.message || err);
    return {
      code,
      referralsToday: 0,
      referrerBonus: REFERRER_BONUS_SCANS,
      refereeBonus: REFEREE_BONUS_SCANS,
    };
  }
}

export async function getReferralBonusToday({ ipHash, userId = null }) {
  const supabase = getSupabaseClient();
  const todayStart = startOfTodayUTC();

  if (!supabase) {
    const total = memoryEvents.reduce((sum, ev) => {
      if (ev.created_at < todayStart) return sum;
      if (ev.event_type === 'claimed') {
        const match = userId ? ev.referee_user_id === userId : ev.referee_ip_hash === ipHash;
        return match ? sum + (ev.bonus_scans || 0) : sum;
      }
      if (ev.event_type === 'rewarded') {
        const match = userId ? ev.referrer_user_id === userId : ev.referrer_ip_hash === ipHash;
        return match ? sum + (ev.bonus_scans || 0) : sum;
      }
      return sum;
    }, 0);
    return Math.min(MAX_DAILY_REFERRAL_BONUS, total);
  }

  try {
    if (await useDedicatedTables(supabase)) {
      let claimedQ = supabase
        .from('referral_events')
        .select('bonus_scans')
        .eq('event_type', 'claimed')
        .gte('created_at', todayStart);
      claimedQ = userId ? claimedQ.eq('referee_user_id', userId) : claimedQ.eq('referee_ip_hash', ipHash);

      let rewardedQ = supabase
        .from('referral_events')
        .select('bonus_scans')
        .eq('event_type', 'rewarded')
        .gte('created_at', todayStart);
      rewardedQ = userId ? rewardedQ.eq('referrer_user_id', userId) : rewardedQ.eq('referrer_ip_hash', ipHash);

      const [claimedRes, rewardedRes] = await Promise.all([claimedQ, rewardedQ]);
      let total = 0;
      for (const row of claimedRes.data || []) total += Number(row.bonus_scans) || 0;
      for (const row of rewardedRes.data || []) total += Number(row.bonus_scans) || 0;
      return Math.min(MAX_DAILY_REFERRAL_BONUS, total);
    }

    // Fallback via scan_log: each bonus credit row has mode = 'ref_bonus'
    let bonusQ = supabase
      .from('scan_log')
      .select('id', { count: 'exact', head: true })
      .eq('mode', 'ref_bonus')
      .gte('created_at', todayStart);
    bonusQ = userId ? bonusQ.eq('user_id', userId) : bonusQ.eq('ip_hash', ipHash);
    const { count } = await bonusQ;
    return Math.min(MAX_DAILY_REFERRAL_BONUS, count || 0);
  } catch (err) {
    console.warn('getReferralBonusToday warning:', err?.message || err);
    return 0;
  }
}

async function resolveReferralOwner(supabase, code) {
  if (!supabase) {
    return memoryCodes.get(code) || null;
  }
  if (await useDedicatedTables(supabase)) {
    const { data } = await supabase
      .from('referral_codes')
      .select('code, user_id, ip_hash')
      .eq('code', code)
      .maybeSingle();
    return data || null;
  }
  const { data } = await supabase
    .from('scan_log')
    .select('user_id, ip_hash')
    .eq('mode', `ref_owner:${code}`)
    .limit(1)
    .maybeSingle();
  return data ? { code, user_id: data.user_id || null, ip_hash: data.ip_hash } : null;
}

export async function claimReferralCode({ code: rawCode, ipHash, userId = null }) {
  const code = normalizeReferralCode(rawCode);
  if (!code) {
    return { ok: false, claimed: false, bonusAdded: 0, reason: 'invalid_code', message: 'Invalid invite code.' };
  }

  const ownCode = deriveReferralCode({ userId, ipHash });
  if (code === ownCode) {
    return { ok: false, claimed: false, bonusAdded: 0, reason: 'self_referral', message: 'You cannot use your own invite link.' };
  }

  const supabase = getSupabaseClient();
  const owner = await resolveReferralOwner(supabase, code);
  if (!owner) {
    return { ok: false, claimed: false, bonusAdded: 0, reason: 'not_found', message: 'Invite code was not found.' };
  }

  if (isSameActor(owner, { userId, ipHash })) {
    return { ok: false, claimed: false, bonusAdded: 0, reason: 'self_referral', message: 'You cannot claim an invite from the same device or account.' };
  }

  const nowIso = new Date().toISOString();

  if (!supabase) {
    const alreadyClaimed = memoryEvents.some(
      (ev) =>
        ev.event_type === 'claimed' &&
        (ev.referee_ip_hash === ipHash || (userId && ev.referee_user_id === userId))
    );
    if (alreadyClaimed) {
      return {
        ok: true,
        claimed: false,
        bonusAdded: 0,
        reason: 'already_claimed',
        message: 'Welcome invite already claimed on this device.',
      };
    }

    memoryEvents.push({
      referral_code: code,
      event_type: 'claimed',
      referrer_user_id: owner.user_id || null,
      referrer_ip_hash: owner.ip_hash,
      referee_user_id: userId || null,
      referee_ip_hash: ipHash,
      bonus_scans: REFEREE_BONUS_SCANS,
      created_at: nowIso,
    });

    return {
      ok: true,
      claimed: true,
      bonusAdded: REFEREE_BONUS_SCANS,
      reason: 'claimed',
      message: `Invite unlocked! +${REFEREE_BONUS_SCANS} bonus checks added for today.`,
    };
  }

  try {
    if (await useDedicatedTables(supabase)) {
      const orFilter = userId
        ? `referee_ip_hash.eq.${ipHash},referee_user_id.eq.${userId}`
        : `referee_ip_hash.eq.${ipHash}`;
      const { data: existingClaim } = await supabase
        .from('referral_events')
        .select('id')
        .eq('event_type', 'claimed')
        .or(orFilter)
        .limit(1)
        .maybeSingle();

      if (existingClaim) {
        return {
          ok: true,
          claimed: false,
          bonusAdded: 0,
          reason: 'already_claimed',
          message: 'Welcome invite already claimed on this device.',
        };
      }

      const { error: insertErr } = await supabase.from('referral_events').insert({
        referral_code: code,
        event_type: 'claimed',
        referrer_user_id: owner.user_id || null,
        referrer_ip_hash: owner.ip_hash,
        referee_user_id: userId || null,
        referee_ip_hash: ipHash,
        bonus_scans: REFEREE_BONUS_SCANS,
      });

      if (insertErr) {
        console.warn('referral_events claim insert error:', insertErr.message);
        return { ok: false, claimed: false, bonusAdded: 0, reason: 'error', message: 'Could not apply invite right now.' };
      }

      return {
        ok: true,
        claimed: true,
        bonusAdded: REFEREE_BONUS_SCANS,
        reason: 'claimed',
        message: `Invite unlocked! +${REFEREE_BONUS_SCANS} bonus checks added for today.`,
      };
    }

    // Fallback via scan_log
    const orFilter = userId ? `ip_hash.eq.${ipHash},user_id.eq.${userId}` : `ip_hash.eq.${ipHash}`;
    const { data: existingClaim } = await supabase
      .from('scan_log')
      .select('id')
      .eq('mode', 'ref_claimed')
      .or(orFilter)
      .limit(1)
      .maybeSingle();

    if (existingClaim) {
      return {
        ok: true,
        claimed: false,
        bonusAdded: 0,
        reason: 'already_claimed',
        message: 'Welcome invite already claimed on this device.',
      };
    }

    const rows = [
      { ip_hash: ipHash, user_id: userId || null, mode: 'ref_claimed' },
      { ip_hash: ipHash, user_id: userId || null, mode: `ref_pending:${code}` },
    ];
    for (let i = 0; i < REFEREE_BONUS_SCANS; i++) {
      rows.push({ ip_hash: ipHash, user_id: userId || null, mode: 'ref_bonus' });
    }
    const { error: logErr } = await supabase.from('scan_log').insert(rows);
    if (logErr) {
      console.warn('scan_log referral claim error:', logErr.message);
      return { ok: false, claimed: false, bonusAdded: 0, reason: 'error', message: 'Could not apply invite right now.' };
    }

    return {
      ok: true,
      claimed: true,
      bonusAdded: REFEREE_BONUS_SCANS,
      reason: 'claimed',
      message: `Invite unlocked! +${REFEREE_BONUS_SCANS} bonus checks added for today.`,
    };
  } catch (err) {
    console.warn('claimReferralCode error:', err?.message || err);
    return { ok: false, claimed: false, bonusAdded: 0, reason: 'error', message: 'Could not apply invite right now.' };
  }
}

export async function awardReferrerOnFirstScan({ ipHash, userId = null }) {
  const supabase = getSupabaseClient();
  const todayStart = startOfTodayUTC();
  const nowIso = new Date().toISOString();

  if (!supabase) {
    const claim = memoryEvents.find(
      (ev) =>
        ev.event_type === 'claimed' &&
        (ev.referee_ip_hash === ipHash || (userId && ev.referee_user_id === userId))
    );
    if (!claim) return { rewarded: false };

    const alreadyRewarded = memoryEvents.some(
      (ev) =>
        ev.event_type === 'rewarded' &&
        (ev.referee_ip_hash === ipHash || (userId && ev.referee_user_id === userId))
    );
    if (alreadyRewarded) return { rewarded: false };

    const referrerTodayBonus = await getReferralBonusToday({
      ipHash: claim.referrer_ip_hash,
      userId: claim.referrer_user_id,
    });
    const bonusToGrant = Math.max(
      0,
      Math.min(REFERRER_BONUS_SCANS, MAX_DAILY_REFERRAL_BONUS - referrerTodayBonus)
    );

    memoryEvents.push({
      referral_code: claim.referral_code,
      event_type: 'rewarded',
      referrer_user_id: claim.referrer_user_id || null,
      referrer_ip_hash: claim.referrer_ip_hash,
      referee_user_id: userId || claim.referee_user_id || null,
      referee_ip_hash: ipHash,
      bonus_scans: bonusToGrant,
      created_at: nowIso,
    });

    return { rewarded: bonusToGrant > 0, bonusAdded: bonusToGrant };
  }

  try {
    if (await useDedicatedTables(supabase)) {
      const orFilter = userId
        ? `referee_ip_hash.eq.${ipHash},referee_user_id.eq.${userId}`
        : `referee_ip_hash.eq.${ipHash}`;

      const [claimRes, rewardedRes] = await Promise.all([
        supabase
          .from('referral_events')
          .select('referral_code, referrer_user_id, referrer_ip_hash, referee_user_id')
          .eq('event_type', 'claimed')
          .or(orFilter)
          .limit(1)
          .maybeSingle(),
        supabase
          .from('referral_events')
          .select('id')
          .eq('event_type', 'rewarded')
          .or(orFilter)
          .limit(1)
          .maybeSingle(),
      ]);

      const claim = claimRes.data;
      if (!claim || rewardedRes.data) return { rewarded: false };

      const referrerTodayBonus = await getReferralBonusToday({
        ipHash: claim.referrer_ip_hash,
        userId: claim.referrer_user_id,
      });
      const bonusToGrant = Math.max(
        0,
        Math.min(REFERRER_BONUS_SCANS, MAX_DAILY_REFERRAL_BONUS - referrerTodayBonus)
      );

      await supabase.from('referral_events').insert({
        referral_code: claim.referral_code,
        event_type: 'rewarded',
        referrer_user_id: claim.referrer_user_id || null,
        referrer_ip_hash: claim.referrer_ip_hash,
        referee_user_id: userId || claim.referee_user_id || null,
        referee_ip_hash: ipHash,
        bonus_scans: bonusToGrant,
      });

      return { rewarded: bonusToGrant > 0, bonusAdded: bonusToGrant };
    }

    // Fallback via scan_log
    const orFilter = userId ? `ip_hash.eq.${ipHash},user_id.eq.${userId}` : `ip_hash.eq.${ipHash}`;
    const [pendingRes, rewardedRes] = await Promise.all([
      supabase
        .from('scan_log')
        .select('mode')
        .like('mode', 'ref_pending:%')
        .or(orFilter)
        .limit(1)
        .maybeSingle(),
      supabase
        .from('scan_log')
        .select('id')
        .eq('mode', 'ref_rewarded')
        .or(orFilter)
        .limit(1)
        .maybeSingle(),
    ]);

    if (!pendingRes.data || rewardedRes.data) return { rewarded: false };
    const code = String(pendingRes.data.mode || '').replace('ref_pending:', '');
    const owner = await resolveReferralOwner(supabase, code);
    if (!owner) return { rewarded: false };

    const referrerTodayBonus = await getReferralBonusToday({
      ipHash: owner.ip_hash,
      userId: owner.user_id,
    });
    const bonusToGrant = Math.max(
      0,
      Math.min(REFERRER_BONUS_SCANS, MAX_DAILY_REFERRAL_BONUS - referrerTodayBonus)
    );

    const rows = [
      { ip_hash: ipHash, user_id: userId || null, mode: 'ref_rewarded' },
      { ip_hash: owner.ip_hash, user_id: owner.user_id || null, mode: 'ref_rewarded_owner' },
    ];
    for (let i = 0; i < bonusToGrant; i++) {
      rows.push({ ip_hash: owner.ip_hash, user_id: owner.user_id || null, mode: 'ref_bonus' });
    }
    await supabase.from('scan_log').insert(rows);
    return { rewarded: bonusToGrant > 0, bonusAdded: bonusToGrant };
  } catch (err) {
    console.warn('awardReferrerOnFirstScan warning:', err?.message || err);
    return { rewarded: false };
  }
}
