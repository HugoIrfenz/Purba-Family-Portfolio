/* Synthetic server/API tests. No private family data, real gate answers, or
 * credentials are read or required. The in-memory double emulates only the
 * Supabase query shapes used by this project. */
const assert = require('assert');
const crypto = require('crypto');
const Module = require('module');
const { Readable } = require('stream');

const root = __dirname + '/..';
const core = require(root + '/server/core.js');
const familyUtils = require(root + '/server/family-utils.js');
const gateUtils = require(root + '/server/gate-utils.js');
const http = require(root + '/server/http.js');

function copy(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
function member(id, name, extra) {
  return Object.assign({
    id, name, nickname: '', photo: '', gender: 'unknown', birthDate: '', birthYear: '',
    birthPlace: '', isDeceased: null, deathDate: '', deathYear: '', maritalStatus: 'unknown',
    city: '', bio: '', branch: '', generation: 1, parents: [], spouses: [], children: [],
    source: 'html', provisional: false, reviewNotes: '',
  }, extra || {});
}
function familyFixture() {
  return {
    meta: { title: 'Synthetic Archive', subtitle: 'Test only', focusMemberId: 'parent', mainRootId: 'parent', focusScale: 0.95 },
    gate: { enabled: true, requiredCorrect: 3, questions: [{ q: 'Synthetic question', answers: ['synthetic-answer'] }] },
    members: [
      member('parent', 'Private Person', { generation: 1, city: 'Old City', children: ['child'] }),
      member('child', 'Private Child', { generation: 2, parents: ['parent'] }),
    ],
    changeRequests: [],
  };
}

class FakeQuery {
  constructor(db, table) {
    this.db = db; this.table = table; this.op = 'select'; this.filters = [];
    this.value = null; this.orderField = null; this.orderDescending = false;
  }
  select() { return this; }
  eq(field, value) { this.filters.push({ op: 'eq', field, value }); return this; }
  is(field, value) { this.filters.push({ op: 'is', field, value }); return this; }
  gt(field, value) { this.filters.push({ op: 'gt', field, value }); return this; }
  order(field, options) { this.orderField = field; this.orderDescending = !!(options && options.ascending === false); return this; }
  update(value) { this.op = 'update'; this.value = value; return this; }
  insert(value) { this.op = 'insert'; this.value = value; return this; }
  upsert(value) { this.op = 'upsert'; this.value = value; return this; }
  maybeSingle() { return this.execute(true); }
  single() { return this.execute(true); }
  then(resolve, reject) { return this.execute(false).then(resolve, reject); }
  matches(row) {
    return this.filters.every((f) => {
      const actual = row[f.field];
      if (f.op === 'eq') return actual === f.value;
      if (f.op === 'is') return f.value === null ? actual === null || actual === undefined : actual === f.value;
      if (f.op === 'gt') return actual > f.value;
      return false;
    });
  }
  async execute(single) {
    const rows = this.db.tables[this.table] || (this.db.tables[this.table] = []);
    if (this.db.beforeExecute) await this.db.beforeExecute(this);
    let selected = rows.filter((row) => this.matches(row));
    if (this.op === 'select') {
      if (this.orderField) selected = selected.slice().sort((a, b) => {
        const result = String(a[this.orderField]).localeCompare(String(b[this.orderField]));
        return this.orderDescending ? -result : result;
      });
      const data = copy(selected);
      return { data: single ? (data[0] || null) : data, error: null };
    }
    if (this.op === 'insert' || this.op === 'upsert') {
      const values = Array.isArray(this.value) ? this.value : [this.value];
      const inserted = [];
      for (const value of values) {
        let row = copy(value);
        if (this.op === 'upsert') {
          const conflict = this.db.conflictField[this.table] || 'id';
          const index = rows.findIndex((candidate) => candidate[conflict] === row[conflict]);
          if (index >= 0) { rows[index] = Object.assign({}, rows[index], row); row = rows[index]; }
          else { rows.push(row); }
        } else {
          if (this.table === 'gate_challenges') {
            row = Object.assign({ id: crypto.randomUUID(), current_index: 0, attempts: 0, completed: false, created_at: new Date().toISOString() }, row);
          } else if (this.table === 'admins') {
            row = Object.assign({ id: crypto.randomUUID(), auth_user_id: null, created_at: new Date().toISOString() }, row);
          }
          rows.push(row);
        }
        inserted.push(row);
      }
      const data = copy(inserted);
      return { data: single ? (data[0] || null) : data, error: null };
    }
    if (this.op === 'update') {
      const updated = [];
      for (const row of selected) { Object.assign(row, copy(this.value)); updated.push(row); }
      const data = copy(updated);
      return { data: single ? (data[0] || null) : data, error: null };
    }
    throw new Error('Unsupported fake query operation');
  }
}

class FakeDb {
  constructor(tables) {
    this.tables = copy(tables || {});
    this.conflictField = { admins: 'email', gate_questions: 'id', family_state: 'id' };
    this.beforeExecute = null;
  }
  from(table) { return new FakeQuery(this, table); }
  service() { return { from: (table) => this.from(table), storage: this.storage }; }
}

function familyDb() {
  return new FakeDb({ family_state: [{ id: 1, data: familyFixture(), version: 1, updated_at: new Date().toISOString() }] });
}
function googleUser(id, email) {
  return { id, email, app_metadata: { provider: 'google', providers: ['google'] }, email_confirmed_at: new Date().toISOString(), identities: [{ provider: 'google' }] };
}
function makeReq(options) {
  options = options || {};
  return {
    method: options.method || 'POST', url: options.url || '/api/test', body: options.body,
    headers: Object.assign({ host: 'localhost:3000', 'x-purba-client': 'web', origin: 'http://localhost:3000' }, options.headers || {}),
    query: options.query,
  };
}
function makeRes() {
  return {
    statusCode: 200, headers: {}, body: null, headersSent: false, writableEnded: false,
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    getHeader(key) { return this.headers[key.toLowerCase()]; },
    end(chunk) { this.body = chunk === undefined ? null : chunk; this.headersSent = true; this.writableEnded = true; },
  };
}
async function call(handler, req) {
  const res = makeRes();
  await handler(req, res);
  let body = res.body;
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string' && (res.headers['content-type'] || '').includes('application/json')) {
    try { body = JSON.parse(body); } catch (e) { /* retain raw body */ }
  }
  return { status: res.statusCode, body, headers: res.headers, res };
}
function mockModule(path, exports) {
  const resolved = require.resolve(path);
  const previous = require.cache[resolved];
  const cached = new Module(resolved);
  cached.filename = resolved; cached.loaded = true; cached.exports = exports;
  require.cache[resolved] = cached;
  return () => {
    if (previous) require.cache[resolved] = previous;
    else delete require.cache[resolved];
  };
}
function fresh(path) { const resolved = require.resolve(path); delete require.cache[resolved]; return require(resolved); }

async function testHelpers() {
  assert.strictEqual(gateUtils.normalizeGateAnswer('  Héllo,   WORLD! '), 'hello world');
  assert.strictEqual(gateUtils.checkGateAnswer({ answers: ['North'] }, 'north'), true);
  assert.strictEqual(gateUtils.checkGateAnswer({ answers: ['North'] }, 'south'), false);
  assert.strictEqual(gateUtils.checkGateAnswer({ answers: ['8'] }, '8'), true);
  assert.throws(() => core.sanitizePatch({ name: 'Valid', role: 'super_admin' }), /Field tidak diizinkan/);
  const sanitized = core.sanitizeMember({ id: 'safe_id', name: 'Synthetic', role: 'super_admin', parents: ['parent'] });
  assert.strictEqual(sanitized.role, undefined);
  assert.throws(() => core.sanitizeMember({ id: 'bad id', name: 'Synthetic' }), /ID anggota/);
  assert.throws(() => core.validateGraph([core.sanitizeMember({ id: 'safe', name: 'Synthetic', parents: ['missing'] })]), /Relasi/);
  assert.strictEqual(core.photoValue('/api/photo?path=' + encodeURIComponent('members/_pending/photo.jpg')), 'storage:members/_pending/photo.jpg');
  assert.throws(() => core.photoValue('storage:members/../secret.jpg'), /Path foto/);
  assert.throws(() => core.photoValue('storage:outside.jpg'), /Path foto/);

  const linked = [member('parent', 'Parent'), member('child', 'Child', { parents: ['parent'] })];
  familyUtils.syncRelations(linked);
  assert.deepStrictEqual(linked[0].children, ['child']);
  const before = copy(linked);
  linked[1].parents = [];
  familyUtils.syncRelations(linked, before);
  assert.deepStrictEqual(linked[0].children, []);
  const removed = familyUtils.applyChangeRequest(copy(linked), { type: 'delete', memberId: 'parent' });
  assert.strictEqual(removed.length, 1);
  assert.deepStrictEqual(removed[0].parents, []);

  const stringBody = await http.readJson(makeReq({ body: '{"ok":true}' }));
  assert.deepStrictEqual(stringBody, { ok: true });
  const bufferBody = await http.readJson(makeReq({ body: Buffer.from('{"ok":true}') }));
  assert.deepStrictEqual(bufferBody, { ok: true });
  const stream = Readable.from([Buffer.from('{"stream":true}')]);
  stream.headers = {}; stream.method = 'POST'; stream.url = '/';
  assert.deepStrictEqual(await http.readJson(stream), { stream: true });
  await assert.rejects(() => http.readJson(makeReq({ body: '{"large":"abcdefghij"}' }), 10), (error) => error.statusCode === 413);
  assert.strictEqual(http.queryOf({ url: '/api/photo?path=members%2F_a%2Fb.jpg' }).path, 'members/_a/b.jpg');
}

async function testMutateState() {
  const db = familyDb();
  const service = db.service();
  await assert.rejects(() => core.mutateState(service, 99, async () => ({})), (error) => error.code === 'VERSION_CONFLICT');
  assert.strictEqual(db.tables.family_state[0].version, 1);

  const result = await core.mutateState(service, 1, async (draft) => {
    draft.members.find((m) => m.id === 'child').parents = [];
    return { ok: true };
  });
  assert.strictEqual(result.version, 2);
  assert.deepStrictEqual(result.state.members.find((m) => m.id === 'parent').children, []);
  await assert.rejects(() => core.mutateState(service, 2, async (draft) => {
    draft.members[0].parents = ['does-not-exist'];
  }), /Relasi menunjuk/);
  assert.strictEqual(db.tables.family_state[0].version, 2);

  // Force two requests to read the same version before either CAS update.
  const concurrentDb = familyDb();
  let entered = 0;
  let release;
  const barrier = new Promise((resolve) => { release = resolve; });
  const mutator = async (draft) => {
    entered += 1;
    if (entered === 2) release();
    await barrier;
    draft.members[0].city = entered === 1 ? 'First' : 'Second';
  };
  const outcomes = await Promise.allSettled([
    core.mutateState(concurrentDb.service(), 1, mutator),
    core.mutateState(concurrentDb.service(), 1, mutator),
  ]);
  assert.strictEqual(outcomes.filter((x) => x.status === 'fulfilled').length, 1);
  assert.strictEqual(outcomes.filter((x) => x.status === 'rejected').length, 1);
  assert.strictEqual(outcomes.find((x) => x.status === 'rejected').reason.code, 'VERSION_CONFLICT');
}

async function testAdminLinking() {
  const supabasePath = root + '/server/supabase.js';
  const actual = require(supabasePath);
  const db = new FakeDb({ admins: [{ id: 'admin-row', auth_user_id: null, email: 'person@example.test', name: 'Allowlisted', role: 'admin', member_id: '' }] });
  const user = googleUser('auth-1', 'person@example.test');
  const linked = await actual.adminForUser(db.service(), user);
  assert.strictEqual(linked.role, 'admin');
  assert.strictEqual(db.tables.admins[0].auth_user_id, 'auth-1');
  assert.strictEqual(await actual.adminForUser(db.service(), googleUser('auth-2', 'person@example.test')), null);
  assert.strictEqual(await actual.adminForUser(db.service(), { id: 'auth-3', email: 'person@example.test', app_metadata: { provider: 'email' } }), null);
  assert.strictEqual(actual.isAllowedGoogleUser({ id: 'x', email: 'x@example.test', app_metadata: { provider: 'google' }, email_confirmed_at: null }), false);
}

async function testGate() {
  const supabasePath = root + '/server/supabase.js';
  const actualSupabase = require(supabasePath);
  const db = new FakeDb({
    gate_questions: [1, 2, 3, 4].map((n) => ({ id: 'q' + n, prompt: 'Question ' + n, answers: ['answer-' + n], active: true, position: n })),
    gate_challenges: [], gate_sessions: [],
  });
  const restore = mockModule(supabasePath, Object.assign({}, actualSupabase, { serviceClient: () => db.service() }));
  let gate;
  try { gate = fresh(root + '/server/gate.js'); } finally { restore(); }

  const challenge = await gate.startChallenge();
  assert.strictEqual(challenge.questions.length, 3);
  assert.strictEqual(new Set(challenge.questions.map((q) => q.id)).size, 3);
  assert.strictEqual(JSON.stringify(challenge).includes('answers'), false);
  const first = challenge.questions[0];
  const wrong = await gate.answerChallenge({ challengeId: challenge.challengeId, questionId: first.id, answer: 'wrong' });
  assert.strictEqual(wrong.correct, false);
  assert.strictEqual(wrong.attemptsLeft, 11);
  const correct = await gate.answerChallenge({ challengeId: challenge.challengeId, questionId: first.id, answer: 'answer-' + first.id.slice(1) });
  assert.strictEqual(correct.correct, true);
  assert.strictEqual(correct.nextIndex, 1);

  // Complete the remaining questions and verify the server-issued session.
  let current = await db.from('gate_challenges').select('*').eq('id', challenge.challengeId).maybeSingle();
  while (!current.data.completed) {
    const id = current.data.question_ids[current.data.current_index];
    const result = await gate.answerChallenge({ challengeId: challenge.challengeId, questionId: id, answer: 'answer-' + id.slice(1) });
    if (result.completed) break;
    current = await db.from('gate_challenges').select('*').eq('id', challenge.challengeId).maybeSingle();
  }
  const res = makeRes();
  await gate.createGateSession(res);
  const setCookie = res.getHeader('set-cookie');
  assert.ok(setCookie && String(setCookie).includes('purba_gate='));
  const token = String(Array.isArray(setCookie) ? setCookie[0] : setCookie).match(/purba_gate=([^;]+)/)[1];
  assert.strictEqual(await gate.hasGateSession(makeReq({ method: 'GET', headers: { cookie: 'purba_gate=' + token } })), true);

  const expired = await gate.startChallenge();
  await db.from('gate_challenges').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', expired.challengeId);
  await assert.rejects(() => gate.answerChallenge({ challengeId: expired.challengeId, questionId: expired.questions[0].id, answer: 'x' }), (error) => error.statusCode === 410);

  const concurrent = await gate.startChallenge();
  const qid = concurrent.questions[0].id;
  const answers = await Promise.allSettled([
    gate.answerChallenge({ challengeId: concurrent.challengeId, questionId: qid, answer: 'answer-' + qid.slice(1) }),
    gate.answerChallenge({ challengeId: concurrent.challengeId, questionId: qid, answer: 'answer-' + qid.slice(1) }),
  ]);
  assert.strictEqual(answers.filter((x) => x.status === 'fulfilled').length, 1);
  assert.strictEqual(answers.filter((x) => x.status === 'rejected').length, 1);
}

async function testCommandApi() {
  const supabasePath = root + '/server/supabase.js';
  const actualSupabase = require(supabasePath);
  const db = familyDb();
  let admin = { id: 'super-1', name: 'Super', email: 'super@example.test', role: 'super_admin', memberId: '' };
  const restore = mockModule(supabasePath, Object.assign({}, actualSupabase, {
    serviceClient: () => db.service(), requireAdmin: async () => admin,
  }));
  let handler;
  try { handler = fresh(root + '/api/admin/command.js'); } finally { restore(); }

  let response = await call(handler, makeReq({ body: { action: 'saveMember', expectedVersion: 1, member: { name: 'New Person', generation: 2 } } }));
  assert.strictEqual(response.status, 200);
  assert.match(response.body.memberId, /^[0-9a-f-]{36}$/);
  assert.strictEqual(db.tables.family_state[0].data.members.some((m) => m.id === response.body.memberId), true);
  const versionAfterAdd = db.tables.family_state[0].version;

  response = await call(handler, makeReq({ body: { action: 'saveMember', expectedVersion: versionAfterAdd, member: { id: 'missing', name: 'Should Not Copy' } } }));
  assert.strictEqual(response.status, 404);
  assert.strictEqual(db.tables.family_state[0].version, versionAfterAdd);

  response = await call(handler, makeReq({ body: { action: 'patchMember', expectedVersion: 0, memberId: 'parent', fields: { city: 'Nope' } } }));
  assert.strictEqual(response.status, 409);
  assert.strictEqual(response.body.code, 'VERSION_CONFLICT');

  // Branch admins may propose but may not directly mutate members.
  admin = { id: 'branch-1', name: 'Branch', email: 'branch@example.test', role: 'admin', memberId: '' };
  const beforeBranch = db.tables.family_state[0].version;
  response = await call(handler, makeReq({ body: { action: 'patchMember', expectedVersion: beforeBranch, memberId: 'parent', fields: { city: 'Nope' } } }));
  assert.strictEqual(response.status, 403);
  response = await call(handler, makeReq({ body: { action: 'createRequest', expectedVersion: beforeBranch, type: 'edit', memberId: 'parent', payload: { city: 'Proposed City' } } }));
  assert.strictEqual(response.status, 200);
  assert.strictEqual(response.body.changeRequests.length, 1);
  assert.strictEqual(response.body.changeRequests[0].requestedById, 'branch-1');
  const requestId = response.body.request.id;
  assert.strictEqual(db.tables.family_state[0].data.members.find((m) => m.id === 'parent').city, 'Old City');

  // Super-admin approval changes the member and request in one CAS update.
  admin = { id: 'super-1', name: 'Super', email: 'super@example.test', role: 'super_admin', memberId: '' };
  const beforeReview = db.tables.family_state[0].version;
  response = await call(handler, makeReq({ body: { action: 'reviewRequest', expectedVersion: beforeReview, requestId, decision: 'approve' } }));
  assert.strictEqual(response.status, 200);
  const reviewed = db.tables.family_state[0];
  assert.strictEqual(reviewed.version, beforeReview + 1);
  assert.strictEqual(reviewed.data.members.find((m) => m.id === 'parent').city, 'Proposed City');
  assert.strictEqual(reviewed.data.changeRequests.find((r) => r.id === requestId).status, 'approved');

  response = await call(handler, makeReq({ body: { action: 'reviewRequest', expectedVersion: reviewed.version, requestId, decision: 'reject' } }));
  assert.strictEqual(response.status, 409);
}

async function testPublicAndPhotoApi() {
  const supabasePath = root + '/server/supabase.js';
  const gatePath = root + '/server/gate.js';
  const actualSupabase = require(supabasePath);
  const actualGate = require(gatePath);
  const db = familyDb();
  let unlocked = false;
  const restoreSupabase = mockModule(supabasePath, Object.assign({}, actualSupabase, {
    serviceClient: () => db.service(), currentAdmin: async () => null,
  }));
  const restoreGate = mockModule(gatePath, Object.assign({}, actualGate, { hasGateSession: async () => unlocked }));
  let bootstrap, family, photo;
  try {
    bootstrap = fresh(root + '/api/bootstrap.js');
    family = fresh(root + '/api/family.js');
    photo = fresh(root + '/api/photo.js');
  } finally { restoreGate(); restoreSupabase(); }

  let response = await call(bootstrap, makeReq({ method: 'GET', url: '/api/bootstrap' }));
  assert.strictEqual(response.status, 200);
  assert.strictEqual(response.body.stats.total, 2);
  const publicText = JSON.stringify(response.body);
  assert.strictEqual(publicText.includes('Private Person'), false);
  assert.strictEqual(publicText.includes('synthetic-answer'), false);
  assert.strictEqual(publicText.includes('changeRequests'), false);
  assert.strictEqual(publicText.includes('focusMemberId'), false);
  assert.strictEqual(response.body.members, undefined);

  response = await call(family, makeReq({ method: 'GET', url: '/api/family' }));
  assert.strictEqual(response.status, 401);
  unlocked = true;
  response = await call(family, makeReq({ method: 'GET', url: '/api/family' }));
  assert.strictEqual(response.status, 200);
  assert.strictEqual(response.body.members.length, 2);

  db.storage = { from: () => ({ download: async () => ({ data: { type: 'image/jpeg', arrayBuffer: async () => Uint8Array.from([1, 2, 3]).buffer }, error: null }) }) };
  unlocked = false;
  response = await call(photo, makeReq({ method: 'GET', url: '/api/photo?path=members%2F_parent%2Fphoto.jpg' }));
  assert.strictEqual(response.status, 401);
  unlocked = true;
  response = await call(photo, makeReq({ method: 'GET', url: '/api/photo?path=members%2F..%2Fsecret.jpg' }));
  assert.strictEqual(response.status, 400);
  response = await call(photo, makeReq({ method: 'GET', url: '/api/photo?path=members%2F_parent%2Fphoto.jpg' }));
  assert.strictEqual(response.status, 200);
  assert.strictEqual(response.headers['cache-control'], 'private, max-age=300');
}

async function main() {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = 'http://localhost:3000';
  try {
    await testHelpers();
    await testMutateState();
    await testAdminLinking();
    await testGate();
    await testCommandApi();
    await testPublicAndPhotoApi();
    console.log('SYNTHETIC SERVER/API TESTS PASSED');
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
