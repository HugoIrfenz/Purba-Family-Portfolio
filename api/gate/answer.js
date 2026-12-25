const { handle, method, sendJson, readJson, assertWebMutation } = require('../../server/http');
const { answerChallenge, createGateSession } = require('../../server/gate');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['POST'])) return;
  assertWebMutation(req);
  const result = await answerChallenge(await readJson(req));
  if (result.completed) await createGateSession(res);
  sendJson(res, 200, Object.assign(result, { gateUnlocked: result.completed }));
});
