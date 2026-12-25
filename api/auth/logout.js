const { handle, method, sendJson, assertWebMutation } = require('../../server/http');
const { authClient } = require('../../server/supabase');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['POST'])) return;
  assertWebMutation(req);
  const auth = authClient(req, res);
  await auth.auth.signOut();
  sendJson(res, 200, { ok: true });
});
