const { handle, method, sendJson, assertWebMutation } = require('../../server/http');
const { clearGateSession } = require('../../server/gate');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['POST'])) return;
  assertWebMutation(req);
  clearGateSession(res);
  sendJson(res, 200, { ok: true });
});
