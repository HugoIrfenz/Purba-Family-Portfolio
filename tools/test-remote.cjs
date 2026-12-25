/* Synthetic remote-adapter tests using a small VM DOM/fetch harness. This is
 * not a substitute for a real browser E2E test. */
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync(__dirname + '/../remote.js', 'utf8');
function response(body, status) {
  return { ok: (status || 200) < 400, status: status || 200, json: async () => body };
}
function harness(responses) {
  const scripts = [];
  const calls = [];
  const target = { textContent: '', classList: { remove() {}, add() {} } };
  const document = {
    body: { appendChild(script) { scripts.push(script); } },
    createElement() { return { src: '', onerror: null }; },
    getElementById() { return target; },
  };
  const window = {};
  const context = {
    window, document, console, Promise, JSON, Object, Array, Date, Math,
    setTimeout, clearTimeout, URL, Blob: function Blob() {},
    fetch: async (path, options) => {
      calls.push({ path, options });
      const value = responses[path];
      if (value instanceof Error) throw value;
      if (typeof value === 'function') return value(path, options);
      return response(value || {}, value && value.status ? value.status : 200);
    },
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return { window, document, scripts, calls, target };
}
async function flush() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

async function main() {
  const publicBootstrap = {
    meta: { title: 'Synthetic', subtitle: 'Public' },
    stats: { total: 2, byGeneration: [{ gen: 1, count: 2 }], branchCount: 1, cityCount: 1 },
    gate: { enabled: true, requiredCorrect: 3 }, gateUnlocked: false, admin: null,
  };
  const family = { meta: { title: 'Synthetic', subtitle: 'Private' }, members: [{ id: 'one', name: 'Fictional' }], version: 4 };
  const h = harness({ '/api/bootstrap': publicBootstrap, '/api/family': family });
  await flush();
  assert.strictEqual(h.scripts.length, 1);
  assert.strictEqual(h.scripts[0].src, 'app.js');
  assert.strictEqual(h.window.FAMILY_DATA.members.length, 0);
  assert.strictEqual(h.calls.filter((c) => c.path === '/api/family').length, 0);

  let applies = 0;
  let lastDto;
  h.window.PurbaRemoteApply = (dto) => { applies++; lastDto = dto; };
  await h.window.PurbaRemote.refreshFamily();
  assert.strictEqual(applies, 1, 'refreshFamily must apply exactly once');
  assert.strictEqual(lastDto.members.length, 1);
  assert.strictEqual(h.window.PurbaRemote.context.bootstrap.gateUnlocked, true);
  assert.strictEqual(h.calls.filter((c) => c.path === '/api/family').length, 1);

  // Commands are serialized and each uses the latest server version.
  const commandBodies = [];
  h.window.PurbaRemote.context.version = 4;
  const commandHandler = async (path, options) => {
    const body = JSON.parse(options.body);
    commandBodies.push(body);
    return response({ version: body.expectedVersion + 1, members: [], changeRequests: [], admins: [] });
  };
  const h2 = harness({ '/api/bootstrap': publicBootstrap, '/api/admin/command': commandHandler });
  await flush();
  h2.window.PurbaRemote.context.version = 4;
  const first = h2.window.PurbaRemote.command('patchMember', { memberId: 'one', fields: { city: 'A' } });
  const second = h2.window.PurbaRemote.command('patchMember', { memberId: 'one', fields: { city: 'B' } });
  await Promise.all([first, second]);
  assert.deepStrictEqual(commandBodies.map((b) => b.expectedVersion), [4, 5]);
  assert.strictEqual(commandBodies[0].action, 'patchMember');
  assert.strictEqual(h2.window.PurbaRemote.context.version, 6);

  // A data URL is uploaded before a member mutation; no data URL is sent in
  // the subsequent member payload.
  let uploaded = false;
  let savedBody;
  const h3 = harness({
    '/api/bootstrap': publicBootstrap,
    '/api/admin/photo': async (path, options) => {
      uploaded = true;
      const body = JSON.parse(options.body);
      assert.ok(body.dataUrl.startsWith('data:image/png;base64,'));
      return response({ photo: '/api/photo?path=members%2F_pending%2Fphoto.png' });
    },
    '/api/admin/command': async (path, options) => {
      savedBody = JSON.parse(options.body);
      return response({ version: 5, members: [], changeRequests: [], admins: [] });
    },
  });
  await flush();
  h3.window.PurbaRemote.context.version = 4;
  await h3.window.PurbaRemote.saveMember({ id: 'draft', name: 'Fictional', photo: 'data:image/png;base64,AA==' }, true);
  assert.strictEqual(uploaded, true);
  assert.strictEqual(savedBody.member.id, undefined, 'new member IDs are server-owned');
  assert.strictEqual(savedBody.member.photo.startsWith('data:'), false);

  console.log('SYNTHETIC REMOTE ADAPTER TESTS PASSED');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
