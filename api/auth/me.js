const { handle, method, sendJson } = require('../../server/http');
const { currentAdmin } = require('../../server/supabase');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['GET'])) return;
  sendJson(res, 200, { admin: await currentAdmin(req, res) });
});
