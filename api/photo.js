const { handle, method, sendError, queryOf } = require('../server/http');
const { serviceClient, currentAdmin } = require('../server/supabase');
const { hasGateSession } = require('../server/gate');
const { validatePhotoPath } = require('../server/core');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['GET'])) return;
  const admin = await currentAdmin(req, res);
  if (!admin && !await hasGateSession(req)) { sendError(res, 401, 'Akses ditolak', 'AUTH'); return; }
  const query = queryOf(req);
  const path = typeof query.path === 'string' ? query.path : '';
  validatePhotoPath(path);
  if (!path.startsWith('members/')) { sendError(res, 403, 'Path foto ditolak', 'VALIDATION'); return; }
  const { data, error } = await serviceClient().storage.from('family-photos').download(path);
  if (error || !data) { sendError(res, 404, 'Foto tidak ditemukan', 'NOT_FOUND'); return; }
  const buffer = Buffer.from(await data.arrayBuffer());
  res.statusCode = 200;
  res.setHeader('Content-Type', data.type || 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Content-Length', buffer.length);
  res.end(buffer);
});
