const { handle, method, sendJson, sendError, assertWebMutation, queryOf } = require('../../server/http');
const { authClient, currentAdmin } = require('../../server/supabase');

module.exports = handle(async (req, res) => {
  const action = typeof queryOf(req).action === 'string' ? queryOf(req).action : 'logout';
  if (action === 'me') {
    if (!method(req, res, ['GET'])) return;
    sendJson(res, 200, { admin: await currentAdmin(req, res) });
    return;
  }
  if (action !== 'logout') {
    sendError(res, 400, 'Aksi autentikasi tidak dikenal', 'VALIDATION');
    return;
  }
  if (!method(req, res, ['POST'])) return;
  assertWebMutation(req);
  const auth = authClient(req, res);
  await auth.auth.signOut();
  sendJson(res, 200, { ok: true });
});
