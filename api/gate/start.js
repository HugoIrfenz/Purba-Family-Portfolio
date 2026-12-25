const { handle, method, sendJson, assertWebMutation } = require('../../server/http');
const { startChallenge } = require('../../server/gate');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['POST'])) return;
  assertWebMutation(req);
  sendJson(res, 200, await startChallenge());
});
