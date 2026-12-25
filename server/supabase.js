const { createClient } = require('@supabase/supabase-js');
const { createServerClient } = require('@supabase/ssr');
const { parseCookies, appendCookie, sendError } = require('./http');

function config() {
  const url = process.env.SUPABASE_URL;
  const publishable = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !publishable || !service) {
    throw Object.assign(new Error('Supabase environment variables are not configured'), { statusCode: 503, code: 'CONFIG' });
  }
  return { url, publishable, service };
}

function serviceClient() {
  const c = config();
  return createClient(c.url, c.service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function authClient(req, res) {
  const c = config();
  const secure = (process.env.PUBLIC_APP_URL || '').startsWith('https:') || process.env.VERCEL === '1';
  return createServerClient(c.url, c.publishable, {
    cookieOptions: { httpOnly: true, sameSite: 'lax', secure, path: '/' },
    cookies: {
      getAll() {
        return Object.entries(parseCookies(req)).map(([name, value]) => ({ name, value }));
      },
      setAll(cookies) {
        for (const c of cookies) appendCookie(res, c.name, c.value, c.options);
      },
    },
  });
}

function safeAdmin(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    memberId: row.member_id || '',
  };
}

// The application deliberately supports Google SSO only. Do not let another
// enabled Supabase provider claim an allowlisted email without verification.
function isAllowedGoogleUser(user) {
  if (!user || !user.email) return false;
  const metadata = user.app_metadata || {};
  const identities = Array.isArray(user.identities) ? user.identities : [];
  const providers = Array.isArray(metadata.providers) ? metadata.providers : [];
  const google = metadata.provider === 'google' || providers.includes('google') ||
    identities.some((identity) => identity && identity.provider === 'google');
  if (!google) return false;
  if (metadata.provider && metadata.provider !== 'google' && !providers.includes('google') &&
      !identities.some((identity) => identity && identity.provider === 'google')) return false;
  const verified = user.email_verified === true || user.email_confirmed_at ||
    (user.user_metadata && user.user_metadata.email_verified === true);
  return !!verified;
}

async function adminForUser(service, user) {
  if (!isAllowedGoogleUser(user)) return null;
  let { data: row, error } = await service.from('admins').select('*').eq('auth_user_id', user.id).maybeSingle();
  if (error) throw error;
  if (!row) {
    const email = user.email.trim().toLowerCase();
    const result = await service.from('admins').select('*').eq('email', email).maybeSingle();
    row = result.data;
    if (result.error) throw result.error;
    if (row && row.auth_user_id && row.auth_user_id !== user.id) return null;
    if (row && !row.auth_user_id) {
      const linked = await service.from('admins').update({ auth_user_id: user.id })
        .eq('id', row.id).is('auth_user_id', null).select('*').maybeSingle();
      if (linked.error) throw linked.error;
      if (linked.data) {
        row = linked.data;
      } else {
        // Another request may have linked the row first. Re-read and require
        // this exact Auth user before returning any role.
        const fresh = await service.from('admins').select('*').eq('id', row.id).maybeSingle();
        if (fresh.error) throw fresh.error;
        row = fresh.data;
      }
    }
  }
  if (!row || row.auth_user_id !== user.id) return null;
  return safeAdmin(row);
}

async function currentAdmin(req, res) {
  const auth = authClient(req, res);
  const { data, error } = await auth.auth.getUser();
  if (error || !data.user) return null;
  return adminForUser(serviceClient(), data.user);
}

async function requireAdmin(req, res, roles) {
  const admin = await currentAdmin(req, res);
  if (!admin) {
    sendError(res, 401, 'Login admin diperlukan', 'AUTH');
    return null;
  }
  if (roles && !roles.includes(admin.role)) {
    sendError(res, 403, 'Peran tidak memiliki akses', 'ROLE');
    return null;
  }
  return admin;
}

module.exports = {
  config, serviceClient, authClient, safeAdmin, isAllowedGoogleUser,
  adminForUser, currentAdmin, requireAdmin,
};
