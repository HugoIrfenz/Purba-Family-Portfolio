const { handle, method, sendJson } = require('../../server/http');
const { serviceClient, requireAdmin, safeAdmin } = require('../../server/supabase');
const { getState, clientRequest } = require('../../server/core');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['GET'])) return;
  const admin = await requireAdmin(req, res);
  if (!admin) return;
  const service = serviceClient();
  const state = await getState(service);
  let admins = [];
  if (admin.role === 'super_admin') {
    const { data, error } = await service.from('admins').select('*').order('created_at');
    if (error) throw error;
    admins = (data || []).map(safeAdmin);
  }
  const requests = (state.data.changeRequests || []).filter((r) => admin.role === 'super_admin' || r.requestedById === admin.id || r.requestedBy === admin.email || r.requestedBy === admin.name);
  sendJson(res, 200, { admin, admins, changeRequests: requests.map(clientRequest), version: state.version });
});
