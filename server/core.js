const crypto = require('crypto');

const MEMBER_FIELDS = [
  'name', 'nickname', 'gender', 'birthDate', 'birthYear', 'birthPlace',
  'isDeceased', 'deathDate', 'deathYear', 'maritalStatus', 'city', 'branch',
  'generation', 'bio', 'reviewNotes', 'photo', 'parents', 'spouses', 'children',
  'source', 'provisional',
];
const PATCH_FIELDS = [
  'name', 'nickname', 'gender', 'birthDate', 'birthYear', 'birthPlace',
  'isDeceased', 'deathDate', 'deathYear', 'maritalStatus', 'city', 'branch',
  'generation', 'bio', 'reviewNotes', 'photo', 'parents', 'spouses', 'children',
];
const GENDERS = new Set(['male', 'female', 'unknown']);
const MARITAL = new Set(['married', 'single', 'divorced', 'widowed', 'partnered', 'unknown']);
const core = require('./family-utils');

function clone(value) { return JSON.parse(JSON.stringify(value)); }
function fail(statusCode, message, code) { throw Object.assign(new Error(message), { statusCode, code }); }
function text(value, max) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') fail(400, 'Field harus berupa teks', 'VALIDATION');
  if (value.length > (max || 5000)) fail(400, 'Teks terlalu panjang', 'VALIDATION');
  return value;
}
function idValue(value) {
  const id = text(value, 120).trim();
  if (!/^[A-Za-z0-9_-]+$/.test(id)) fail(400, 'ID anggota tidak valid', 'VALIDATION');
  return id;
}
function stringArray(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 500) fail(400, 'Relasi tidak valid', 'VALIDATION');
  return [...new Set(value.map(idValue))];
}
function photoValue(value) {
  const photo = text(value, 2500).trim();
  if (!photo) return '';
  if (photo.startsWith('data:')) fail(400, 'Upload foto melalui endpoint foto', 'PHOTO_UPLOAD_REQUIRED');
  if (photo.startsWith('storage:')) {
    const path = photo.slice(8);
    validatePhotoPath(path);
    return photo;
  }
  if (photo.startsWith('/api/photo?path=')) {
    let path;
    try { path = new URL(photo, 'http://local').searchParams.get('path'); } catch (e) { path = null; }
    validatePhotoPath(path);
    return 'storage:' + path;
  }
  if (/^https:\/\//i.test(photo)) return photo;
  fail(400, 'URL foto tidak valid', 'VALIDATION');
}
function validatePhotoPath(path) {
  if (!path || typeof path !== 'string' || path.length > 500 || path.includes('..') || !/^members\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.(jpg|jpeg|png|webp)$/i.test(path)) {
    fail(400, 'Path foto tidak valid', 'VALIDATION');
  }
}

function sanitizeMember(input, base) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'Data anggota tidak valid', 'VALIDATION');
  const out = {
    id: base && base.id ? base.id : '', name: '', nickname: '', photo: '', gender: 'unknown', birthDate: '', birthYear: '',
    birthPlace: '', isDeceased: null, deathDate: '', deathYear: '', maritalStatus: 'unknown',
    city: '', bio: '', branch: '', generation: 1, parents: [], spouses: [], children: [],
    source: 'html', provisional: false, reviewNotes: '',
  };
  // Rebuild from the whitelist instead of cloning an entire existing object;
  // unknown legacy/client fields must not round-trip through the API.
  for (const field of MEMBER_FIELDS) {
    if (base && base[field] !== undefined) out[field] = clone(base[field]);
  }
  if (input.id !== undefined) out.id = idValue(input.id);
  for (const field of MEMBER_FIELDS) {
    if (input[field] === undefined) continue;
    const value = input[field];
    if (['parents', 'spouses', 'children'].includes(field)) out[field] = stringArray(value);
    else if (field === 'photo') out.photo = photoValue(value);
    else if (field === 'generation') {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 20) fail(400, 'Generasi tidak valid', 'VALIDATION');
      out.generation = n;
    } else if (field === 'isDeceased') {
      if (value !== null && typeof value !== 'boolean') fail(400, 'Status hidup tidak valid', 'VALIDATION');
      out.isDeceased = value;
    } else if (field === 'gender') {
      if (!GENDERS.has(value)) fail(400, 'Gender tidak valid', 'VALIDATION');
      out.gender = value;
    } else if (field === 'maritalStatus') {
      if (!MARITAL.has(value)) fail(400, 'Status pernikahan tidak valid', 'VALIDATION');
      out.maritalStatus = value;
    } else if (field === 'provisional') out.provisional = value === true;
    else if (field === 'source') {
      if (!['html', 'app'].includes(value)) fail(400, 'Sumber tidak valid', 'VALIDATION');
      out.source = value;
    } else out[field] = text(value, field === 'bio' || field === 'reviewNotes' ? 10000 : 500);
  }
  out.id = idValue(out.id);
  out.name = text(out.name, 300).trim();
  if (!out.name) fail(400, 'Nama wajib diisi', 'VALIDATION');
  out.parents = out.parents || []; out.spouses = out.spouses || []; out.children = out.children || [];
  return out;
}

function sanitizePatch(fields) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) fail(400, 'Patch tidak valid', 'VALIDATION');
  const out = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!PATCH_FIELDS.includes(key)) fail(400, 'Field tidak diizinkan: ' + key, 'VALIDATION');
    out[key] = value;
  }
  if (!Object.keys(out).length) fail(400, 'Tidak ada field untuk diubah', 'VALIDATION');
  return out;
}

function validateGraph(members) {
  const ids = new Set();
  for (const m of members) {
    if (ids.has(m.id)) fail(400, 'ID anggota duplikat', 'VALIDATION');
    ids.add(m.id);
  }
  for (const m of members) {
    for (const list of [m.parents, m.spouses, m.children]) {
      if (!Array.isArray(list)) fail(400, 'Relasi tidak valid', 'VALIDATION');
      for (const id of list) {
        if (id === m.id) fail(400, 'Anggota tidak dapat berelasi dengan dirinya sendiri', 'VALIDATION');
        if (!ids.has(id)) fail(400, 'Relasi menunjuk anggota yang tidak ada', 'VALIDATION');
      }
    }
  }
  return members;
}

function clientPhoto(photo) {
  if (typeof photo === 'string' && photo.startsWith('storage:')) {
    return '/api/photo?path=' + encodeURIComponent(photo.slice(8));
  }
  return photo || '';
}
function clientMember(member) {
  const out = clone(member);
  out.photo = clientPhoto(out.photo);
  return out;
}
function clientRequest(request) {
  const out = clone(request);
  if (out.before) out.before = clientMember(out.before);
  if (out.payload) {
    // Request payloads for edits are partial; do not invent empty fields that
    // would appear as unrelated changes in the review diff.
    if (Object.prototype.hasOwnProperty.call(out.payload, 'photo')) out.payload.photo = clientPhoto(out.payload.photo);
    delete out.payload.id;
  }
  return out;
}
function publicMeta(meta) {
  // Only the public brand and aggregate statistics are available before the
  // gate. Private subtitles, focus IDs, and other metadata stay in /api/family.
  return {
    title: text(meta && meta.title, 200) || 'Purba Sidagambir',
    subtitle: 'Arsip Keluarga & Silsilah',
  };
}
function publicStats(members) {
  const st = core.computeStats(members);
  return { total: st.total, byGeneration: st.byGeneration, branchCount: st.branchCount, cityCount: st.cityCount };
}
function safeAdmin(row) {
  return row ? { id: row.id, name: row.name, email: row.email, role: row.role, memberId: row.member_id || row.memberId || '' } : null;
}

async function getState(service) {
  const { data, error } = await service.from('family_state').select('data,version,updated_at').eq('id', 1).maybeSingle();
  if (error) throw error;
  if (!data) fail(503, 'Family state belum dimigrasikan', 'CONFIG');
  return data;
}

async function mutateState(service, expectedVersion, mutator) {
  const current = await getState(service);
  if (expectedVersion !== undefined && Number(expectedVersion) !== Number(current.version)) {
    fail(409, 'Data berubah di perangkat lain. Muat ulang lalu coba lagi.', 'VERSION_CONFLICT');
  }
  const draft = clone(current.data);
  draft.members = draft.members || [];
  draft.changeRequests = draft.changeRequests || [];
  const result = await mutator(draft, current);
  core.syncRelations(draft.members, current.data.members || []);
  validateGraph(draft.members);
  const nextVersion = Number(current.version) + 1;
  const { data, error } = await service.from('family_state')
    .update({ data: draft, version: nextVersion, updated_at: new Date().toISOString() })
    .eq('id', 1).eq('version', current.version).select('data,version');
  if (error) throw error;
  if (!data || !data.length) fail(409, 'Data berubah bersamaan. Muat ulang lalu coba lagi.', 'VERSION_CONFLICT');
  return { state: data[0].data, version: data[0].version, result };
}

function newId() { return crypto.randomUUID(); }
function hashToken(token) { return crypto.createHash('sha256').update(token).digest('hex'); }

module.exports = {
  core, clone, fail, text, idValue, photoValue, validatePhotoPath,
  sanitizeMember, sanitizePatch, validateGraph, clientMember, clientRequest,
  publicMeta, publicStats, safeAdmin, getState, mutateState, newId, hashToken,
  MEMBER_FIELDS, PATCH_FIELDS,
};
