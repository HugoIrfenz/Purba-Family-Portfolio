const { handle, method, sendJson } = require('../server/http');
const { serviceClient, currentAdmin } = require('../server/supabase');
const { hasGateSession } = require('../server/gate');
const { getState, publicMeta, publicStats } = require('../server/core');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['GET'])) return;
  const service = serviceClient();
  const state = await getState(service);
  const admin = await currentAdmin(req, res);
  const gate = state.data.gate || { enabled: true, requiredCorrect: 3 };
  const gateEnabled = gate.enabled !== false;
  const gateUnlocked = !!admin || !gateEnabled || await hasGateSession(req);
  sendJson(res, 200, {
    meta: publicMeta(state.data.meta),
    stats: publicStats(state.data.members || []),
    gate: { enabled: gateEnabled, requiredCorrect: Number(gate.requiredCorrect) || 3 },
    gateUnlocked,
    admin,
  });
});
