const { handle, method, sendJson } = require('../../server/http');
const { serviceClient, requireAdmin } = require('../../server/supabase');
const { getState, clientMember, clientRequest } = require('../../server/core');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['GET'])) return;
  const admin = await requireAdmin(req, res, ['super_admin']);
  if (!admin) return;
  const state = await getState(serviceClient());
  const output = {
    meta: state.data.meta,
    members: (state.data.members || []).map(clientMember),
    changeRequests: (state.data.changeRequests || []).map(clientRequest),
    exportedAt: new Date().toISOString(),
    version: state.version,
  };
  sendJson(res, 200, output, { 'Content-Disposition': 'attachment; filename="purba-family-backup.json"' });
});
