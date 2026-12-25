const crypto = require('crypto');
const { handle, method, sendJson, readJson, assertWebMutation, sendError } = require('../../server/http');
const { serviceClient, requireAdmin } = require('../../server/supabase');
const { idValue, validatePhotoPath } = require('../../server/core');

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['POST'])) return;
  assertWebMutation(req);
  const admin = await requireAdmin(req, res);
  if (!admin) return;
  const body = await readJson(req, 3 * 1024 * 1024);
  const memberId = idValue(body.memberId);
  const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
  const match = dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) { sendError(res, 400, 'Format foto harus JPEG, PNG, atau WebP', 'VALIDATION'); return; }
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > 2 * 1024 * 1024) { sendError(res, 413, 'Ukuran foto maksimal 2 MB', 'VALIDATION'); return; }
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  // Upload before the member save/request so a browser-generated draft ID never
  // becomes the permanent storage identity. The member ID is still validated
  // and required for the authorized upload request.
  const path = `members/_pending/${crypto.randomUUID()}.${ext}`;
  validatePhotoPath(path);
  const contentType = `image/${match[1]}`;
  const { error } = await serviceClient().storage.from('family-photos').upload(path, buffer, { contentType, upsert: false });
  if (error) throw error;
  sendJson(res, 200, { photo: '/api/photo?path=' + encodeURIComponent(path), path });
});
