import { getSupabaseClient } from './supabase.js';

// Optional authentication helper — login never blocks core scanning.
// Returns the authenticated Supabase user ID when a valid Bearer token is
// provided and Supabase is configured, or null otherwise (fail open).
export async function getUserIdFromRequest(req) {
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
      console.warn('getUserIdFromRequest getUser error:', error.message);
      return null;
    }
    if (!data?.user?.id) return null;
    return data.user.id;
  } catch (err) {
    console.warn('getUserIdFromRequest failed:', err.message);
    return null;
  }
}
