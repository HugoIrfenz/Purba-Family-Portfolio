const { handle, method, requestOrigin, appendCookie, queryOf } = require('../../../server/http');
const { authClient } = require('../../../server/supabase');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['GET'])) return;
  const query = queryOf(req);
  const next = typeof query.next === 'string' && /^#\/[A-Za-z0-9_\-/]*$/.test(query.next) ? query.next : '#/';
  appendCookie(res, 'purba_auth_next', next, { httpOnly: true, sameSite: 'lax', secure: requestOrigin(req).startsWith('https:'), path: '/', maxAge: 600 });
  const auth = authClient(req, res);
  const { data, error } = await auth.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: requestOrigin(req) + '/api/auth/google/callback', skipBrowserRedirect: true },
  });
  if (error) throw error;
  res.statusCode = 302;
  res.setHeader('Location', data.url);
  res.end();
});
