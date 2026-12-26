// Serves ONLY public client-side configuration for Supabase Auth & RLS reads.
// NEVER reads or returns SUPABASE_SERVICE_KEY or any private API key.
export default function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawUrl = (process.env.SUPABASE_URL || '').trim();
  const rawAnonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();

  const isValidUrl = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(rawUrl) || /^https:\/\//i.test(rawUrl);
  const configured = Boolean(
    isValidUrl &&
      rawAnonKey &&
      !rawUrl.startsWith('https://YOUR_PROJECT') &&
      rawAnonKey !== 'YOUR_ANON_KEY'
  );

  // Guard against accidentally placing a service-role JWT in SUPABASE_ANON_KEY.
  let looksLikeServiceRole = false;
  if (configured && rawAnonKey.startsWith('eyJ')) {
    try {
      const parts = rawAnonKey.split('.');
      if (parts.length === 3) {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        if (payload?.role === 'service_role') {
          looksLikeServiceRole = true;
        }
      }
    } catch {
      // Ignore parse failures (e.g. non-JWT sb_publishable_* keys)
    }
  }

  const rawEmail = (process.env.SUPPORT_EMAIL || '').trim();
  const supportEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : null;

  res.setHeader('Cache-Control', 'public, max-age=300');
  if (!configured || looksLikeServiceRole) {
    if (looksLikeServiceRole) {
      console.error('Refusing to expose SUPABASE_ANON_KEY because it has role=service_role.');
    }
    return res.status(200).json({ supabaseUrl: null, supabaseAnonKey: null, supportEmail });
  }

  return res.status(200).json({
    supabaseUrl: rawUrl,
    supabaseAnonKey: rawAnonKey,
    supportEmail,
  });
}
