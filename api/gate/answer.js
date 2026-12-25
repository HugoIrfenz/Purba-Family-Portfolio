const { handle, method, sendJson, sendError, readJson, assertWebMutation, queryOf } = require('../../server/http');
const { startChallenge, answerChallenge, createGateSession, clearGateSession } = require('../../server/gate');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['POST'])) return;
  assertWebMutation(req);
  const action = typeof queryOf(req).action === 'string' ? queryOf(req).action : 'answer';
  if (!['start', 'answer', 'logout'].includes(action)) {
    sendError(res, 400, 'Aksi gate tidak dikenal', 'VALIDATION');
    return;
  }
  if (action === 'start') {
    sendJson(res, 200, await startChallenge());
    return;
  }
  if (action === 'logout') {
    clearGateSession(res);
    sendJson(res, 200, { ok: true });
    return;
  }
  const result = await answerChallenge(await readJson(req));
  if (result.completed) await createGateSession(res);
  sendJson(res, 200, Object.assign(result, { gateUnlocked: result.completed }));
});
