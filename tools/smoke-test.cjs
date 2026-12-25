/* Public synthetic tests. This file intentionally contains no family dataset,
 * gate answer key, credentials, or private member identifiers. */
const assert = require('assert');
const core = require('../app.js');

function member(id, name, extra) {
  return Object.assign({
    id, name, nickname: '', gender: 'unknown', birthDate: '', birthYear: '',
    birthPlace: '', isDeceased: null, deathDate: '', deathYear: '',
    maritalStatus: 'unknown', city: '', branch: '', generation: 1,
    parents: [], spouses: [], children: [], photo: '', bio: '', reviewNotes: '',
  }, extra || {});
}
function copy(value) { return JSON.parse(JSON.stringify(value)); }

const alpha = member('alpha', 'Alpha Example', { generation: 1, city: 'North', branch: 'One', gender: 'male', maritalStatus: 'married', isDeceased: false, birthYear: '1950' });
const beta = member('beta', 'Beta Example', { generation: 2, city: 'South', branch: 'Two', gender: 'female', isDeceased: true, deathYear: '2020' });
const gamma = member('gamma', 'Gamma Example', { generation: 2, city: 'South', branch: 'Two' });
const members = [alpha, beta, gamma];

assert.strictEqual(core.normalize('  Héllo,   WORLD! '), 'hello world');
assert.strictEqual(core.statusOf(alpha), 'hidup');
assert.strictEqual(core.statusOf(beta), 'meninggal');
assert.strictEqual(core.statusOf(gamma), 'unknown');
assert.strictEqual(core.initials('Alpha Beta Gamma'), 'AG');
assert.strictEqual(core.extractYear('12 March 1987'), '1987');
assert.strictEqual(core.extractYear('unknown'), '');

const stats = core.computeStats(members);
assert.strictEqual(stats.total, 3);
assert.strictEqual(stats.living, 1);
assert.strictEqual(stats.deceased, 1);
assert.strictEqual(stats.unknown, 1);
assert.strictEqual(stats.branchCount, 2);
assert.strictEqual(stats.cityCount, 2);
assert.deepStrictEqual(stats.byGeneration, [{ gen: 1, count: 1 }, { gen: 2, count: 2 }]);

const questions = [{ q: 'One', answers: ['one'] }, { q: 'Two', answers: ['two'] }, { q: 'Three', answers: ['three'] }];
const picked = core.pickGateQuestions(questions, 2, () => 0);
assert.strictEqual(picked.length, 2);
assert.strictEqual(new Set(picked.map((q) => q.q)).size, 2);
assert.strictEqual(core.checkGateAnswer({ answers: ['North'] }, 'north'), true);
assert.strictEqual(core.checkGateAnswer({ answers: ['North'] }, 'south'), false);
assert.strictEqual(core.checkGateAnswer({ answers: ['8'] }, '8'), true);

assert.deepStrictEqual(core.diffMember(alpha, Object.assign({}, alpha, { city: 'East' })), ['Kota']);
assert.deepStrictEqual(core.diffMember(alpha, copy(alpha)), []);
assert.strictEqual(core.isCompleteMember(alpha), true);
assert.strictEqual(core.isCompleteMember(gamma), false);
assert.deepStrictEqual(core.relationSuggestions(members, 'alpha', ['beta'], '', 8).map((m) => m.id), ['gamma']);

// Adding a relation creates its reverse link.
const linked = [member('parent', 'Parent Example'), member('child', 'Child Example', { parents: ['parent'] })];
core.syncRelations(linked);
assert.deepStrictEqual(linked[0].children, ['child']);

// Removing it from the edited card also removes the stale reverse link.
const beforeRemoval = copy(linked);
linked[1].parents = [];
core.syncRelations(linked, beforeRemoval);
assert.deepStrictEqual(linked[0].children, []);

const spouses = [member('left', 'Left Example', { spouses: ['right'] }), member('right', 'Right Example')];
core.syncRelations(spouses);
assert.deepStrictEqual(spouses[1].spouses, ['left']);
const beforeSpouseRemoval = copy(spouses);
spouses[0].spouses = [];
core.syncRelations(spouses, beforeSpouseRemoval);
assert.deepStrictEqual(spouses[1].spouses, []);

const requested = [member('person', 'Person Example'), member('other', 'Other Example')];
core.applyChangeRequest(requested, { type: 'edit', memberId: 'person', payload: { spouses: ['other'] } });
assert.deepStrictEqual(requested[1].spouses, ['person']);
core.applyChangeRequest(requested, { type: 'delete', memberId: 'other' });
assert.strictEqual(requested.length, 1);
assert.deepStrictEqual(requested[0].spouses, []);

console.log('PUBLIC SYNTHETIC TESTS PASSED');
