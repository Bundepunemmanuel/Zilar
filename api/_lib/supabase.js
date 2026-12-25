import { createClient } from '@supabase/supabase-js';

let cachedClient;

export function getSupabaseClient() {
  if (cachedClient !== undefined) return cachedClient;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;

  if (!url || !key) {
    cachedClient = null;
    return null;
  }

  try {
    cachedClient = createClient(url, key);
  } catch (err) {
    console.warn('[AI Studio] Supabase client init failed — using in-memory fallback:', err.message);
    cachedClient = null;
  }
  return cachedClient;
}
