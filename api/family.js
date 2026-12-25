const { handle, method, sendJson, sendError } = require('../server/http');
const { serviceClient, currentAdmin } = require('../server/supabase');
const { hasGateSession } = require('../server/gate');
const { getState, clientMember } = require('../server/core');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['GET'])) return;
  const admin = await currentAdmin(req, res);
  if (!admin && !await hasGateSession(req)) {
    sendError(res, 401, 'Verifikasi gate atau login admin diperlukan', 'AUTH');
    return;
  }
  const state = await getState(serviceClient());
  sendJson(res, 200, {
    meta: state.data.meta,
    members: (state.data.members || []).map(clientMember),
    version: state.version,
  });
});
