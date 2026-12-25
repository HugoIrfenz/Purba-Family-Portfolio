const { handle, method, sendJson, readJson, assertWebMutation, sendError } = require('../../server/http');
const { serviceClient, requireAdmin, safeAdmin } = require('../../server/supabase');
const {
  core, clone, fail, sanitizeMember, sanitizePatch, clientMember, clientRequest,
  getState, mutateState, newId, idValue,
} = require('../../server/core');

function memberDto(state, version) {
  return {
    version,
    members: (state.members || []).map(clientMember),
    changeRequests: (state.changeRequests || []).map(clientRequest),
  };
}

module.exports = handle(async (req, res) => {
  if (!method(req, res, ['POST'])) return;
  assertWebMutation(req);
  const admin = await requireAdmin(req, res);
  if (!admin) return;
  const body = await readJson(req);
  const action = typeof body.action === 'string' ? body.action : '';
  const service = serviceClient();

  if (action === 'addAdmin') {
    if (admin.role !== 'super_admin') { sendError(res, 403, 'Hanya super admin', 'ROLE'); return; }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const role = body.role === 'super_admin' ? 'super_admin' : 'admin';
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { sendError(res, 400, 'Nama dan email Google yang valid wajib diisi', 'VALIDATION'); return; }
    const memberId = body.memberId ? idValue(body.memberId) : '';
    const { data, error } = await service.from('admins').insert({ name, email, role, member_id: memberId, auth_user_id: null }).select('*').single();
    if (error) {
      if (error.code === '23505') { sendError(res, 409, 'Email sudah terdaftar', 'DUPLICATE'); return; }
      throw error;
    }
    sendJson(res, 200, { admin: safeAdmin(data) });
    return;
  }

  const allowedActions = ['patchMember', 'saveMember', 'deleteMember', 'createRequest', 'reviewRequest'];
  if (!allowedActions.includes(action)) { sendError(res, 400, 'Aksi tidak dikenal', 'VALIDATION'); return; }
  if (['patchMember', 'saveMember', 'deleteMember', 'reviewRequest'].includes(action) && admin.role !== 'super_admin') {
    sendError(res, 403, 'Hanya super admin dapat mengubah data langsung', 'ROLE'); return;
  }

  const mutation = await mutateState(service, body.expectedVersion, (draft) => {
    if (action === 'patchMember') {
      const memberId = idValue(body.memberId);
      const index = draft.members.findIndex((m) => m.id === memberId);
      if (index < 0) fail(404, 'Anggota tidak ditemukan', 'NOT_FOUND');
      const patch = sanitizePatch(body.fields);
      const updated = sanitizeMember(Object.assign({}, draft.members[index], patch, { id: memberId }), draft.members[index]);
      draft.members[index] = updated;
      return { memberId };
    }

    if (action === 'saveMember') {
      const input = body.member;
      if (!input || typeof input !== 'object') fail(400, 'Data anggota wajib diisi', 'VALIDATION');
      const existingIndex = input.id ? draft.members.findIndex((m) => m.id === input.id) : -1;
      if (existingIndex >= 0) {
        const id = draft.members[existingIndex].id;
        draft.members[existingIndex] = sanitizeMember(Object.assign({}, input, { id }), draft.members[existingIndex]);
        return { memberId: id };
      }
      // New members must omit id; the server, not the browser, allocates it.
      if (input.id) fail(404, 'Anggota tidak ditemukan', 'NOT_FOUND');
      const id = newId();
      const member = sanitizeMember(Object.assign({}, input, { id }), { id });
      draft.members.push(member);
      return { memberId: id };
    }

    if (action === 'deleteMember') {
      const memberId = idValue(body.memberId);
      if (!draft.members.some((m) => m.id === memberId)) fail(404, 'Anggota tidak ditemukan', 'NOT_FOUND');
      draft.members = core.applyChangeRequest(draft.members, { type: 'delete', memberId, payload: {} });
      return { memberId };
    }

    if (action === 'createRequest') {
      const type = body.type;
      if (!['add', 'edit', 'delete'].includes(type)) fail(400, 'Tipe permintaan tidak valid', 'VALIDATION');
      let memberId = body.memberId ? idValue(body.memberId) : newId();
      const existing = draft.members.find((m) => m.id === memberId);
      if (type !== 'add' && !existing) fail(404, 'Anggota tidak ditemukan', 'NOT_FOUND');
      if (type === 'add') {
        memberId = newId();
        const member = sanitizeMember(Object.assign({}, body.payload, { id: memberId }), { id: memberId });
        var payload = Object.assign({}, member);
        delete payload.id;
        var before = null;
      } else if (type === 'edit') {
        var payload = sanitizePatch(body.payload || {});
        var before = clone(existing);
      } else {
        var payload = {};
        var before = clone(existing);
      }
      const request = {
        id: newId(), type, memberId, before, payload,
        requestedBy: admin.name, requestedById: admin.id, requestedByEmail: admin.email,
        requestedAt: new Date().toISOString(), status: 'pending',
      };
      draft.changeRequests.push(request);
      return { request };
    }

    if (action === 'reviewRequest') {
      const requestId = typeof body.requestId === 'string' ? body.requestId : '';
      const decision = body.decision;
      if (!['approve', 'reject'].includes(decision)) fail(400, 'Keputusan tidak valid', 'VALIDATION');
      const request = draft.changeRequests.find((r) => r.id === requestId);
      if (!request || request.status !== 'pending') fail(409, 'Permintaan sudah ditinjau atau tidak ditemukan', 'REQUEST_STATE');
      if (decision === 'approve') {
        if (request.type === 'edit') {
          const index = draft.members.findIndex((m) => m.id === request.memberId);
          if (index < 0) fail(409, 'Anggota sudah tidak ada', 'REQUEST_STATE');
          const patch = sanitizePatch(request.payload || {});
          draft.members[index] = sanitizeMember(Object.assign({}, draft.members[index], patch, { id: request.memberId }), draft.members[index]);
        } else if (request.type === 'add') {
          if (draft.members.some((m) => m.id === request.memberId)) fail(409, 'ID anggota sudah dipakai', 'REQUEST_STATE');
          const member = sanitizeMember(Object.assign({}, request.payload, { id: request.memberId }), { id: request.memberId });
          draft.members.push(member);
        } else if (request.type === 'delete') {
          draft.members = core.applyChangeRequest(draft.members, { type: 'delete', memberId: request.memberId, payload: {} });
        }
      }
      request.status = decision === 'approve' ? 'approved' : 'rejected';
      request.reviewedBy = admin.name;
      request.reviewedById = admin.id;
      request.reviewedAt = new Date().toISOString();
      return { requestId };
    }
  });

  const dto = memberDto(mutation.state, mutation.version);
  if (admin.role !== 'super_admin') {
    dto.changeRequests = dto.changeRequests.filter((r) => r.requestedById === admin.id || r.requestedBy === admin.email || r.requestedBy === admin.name);
  }
  if (mutation.result && mutation.result.request) dto.request = clientRequest(mutation.result.request);
  if (mutation.result && mutation.result.memberId) dto.memberId = mutation.result.memberId;
  sendJson(res, 200, dto);
});
