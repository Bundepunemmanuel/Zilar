import { getSupabaseClient } from './supabase.js';

// Returns verified { id, email, emailConfirmed } when a valid Supabase Bearer token
// is provided and Supabase is configured, or null otherwise.
export async function getAuthenticatedUserFromRequest(req) {
  const authHeader = req?.headers?.authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  const token = match[1].trim();
  if (!token) return null;

  const supabase = getSupabaseClient();
  if (!supabase) return null;

  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error) {
      console.warn('getAuthenticatedUserFromRequest getUser error:', error.message);
      return null;
    }
    const user = data?.user;
    if (!user?.id) return null;
    return {
      id: user.id,
      email: typeof user.email === 'string' ? user.email.trim().toLowerCase() : null,
      emailConfirmed: Boolean(user.email_confirmed_at || user.confirmed_at),
    };
  } catch (err) {
    console.warn('getAuthenticatedUserFromRequest failed:', err.message);
    return null;
  }
}

// Optional authentication helper — login never blocks core scanning.
export async function getUserIdFromRequest(req) {
  const user = await getAuthenticatedUserFromRequest(req);
  return user?.id || null;
}

export function getAdminEmailsSet() {
  const raw = process.env.ADMIN_EMAILS || '';
  const list = raw
    .split(/[,;\n]+/)
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.includes('@') && item.length <= 254);
  return new Set(list);
}

export function isAdminUser(user) {
  if (!user?.email || !user.emailConfirmed) return false;
  const admins = getAdminEmailsSet();
  if (admins.size === 0) return false;
  return admins.has(user.email);
}
