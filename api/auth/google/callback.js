const { handle, method, requestOrigin, parseCookies, appendCookie, queryOf } = require('../../../server/http');
const { authClient, serviceClient, adminForUser } = require('../../../server/supabase');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['GET'])) return;
  const query = queryOf(req);
  const code = typeof query.code === 'string' ? query.code : '';
  if (!code) {
    res.statusCode = 302; res.setHeader('Location', '/?auth_error=missing_code#/'); res.end(); return;
  }
  const auth = authClient(req, res);
  const { data, error } = await auth.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    res.statusCode = 302; res.setHeader('Location', '/?auth_error=oauth#/'); res.end(); return;
  }
  const admin = await adminForUser(serviceClient(), data.user);
  const cookies = parseCookies(req);
  const requested = typeof cookies.purba_auth_next === 'string' ? cookies.purba_auth_next : '#/';
  const next = /^#\/[A-Za-z0-9_\-/]*$/.test(requested) ? requested : '#/';
  appendCookie(res, 'purba_auth_next', '', { httpOnly: true, sameSite: 'lax', secure: requestOrigin(req).startsWith('https:'), path: '/', maxAge: 0 });
  if (!admin) {
    await auth.auth.signOut();
    res.statusCode = 302; res.setHeader('Location', '/?auth_error=not_admin#/'); res.end(); return;
  }
  res.statusCode = 302;
  res.setHeader('Location', '/' + next);
  res.end();
});
