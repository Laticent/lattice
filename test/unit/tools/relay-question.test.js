/**
 * Unit: tools/relay-question.mjs, the relay menu built from parts. Every label it builds must be one the
 * relay gate (tools/relay-word.js) reads whole as a command, and anything that would add a word to a
 * label (the "(Rec.)" habit, a sentence) is refused before the owner sees it. The end-to-end pick through
 * checkRelay is in relay-word.test.js, beside the menu fixtures it reuses.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const path = require('node:path');

let rq;
before(async () => {
	rq = await import(path.join(__dirname, '..', '..', '..', 'tools', 'relay-question.mjs'));
});

const labels = (options) => rq.relayQuestion({ question: 'Who takes it?', options }).questions[0].options.map((o) => o.label);

test('labels are the gate\'s own forms: take over, release, finish, raise, go', () => {
	assert.deepEqual(labels([{ take: ['claude/a', '#12'] }, { verb: 'release', prs: [12] }, { verb: 'go', prs: [12, 13] }]), ['take over claude/a and #12', 'release #12', 'go #12 #13', rq.RELAY_NONE]);
	for (const v of ['release', 'finish', 'raise', 'go']) assert.ok(rq.gateReads(`${v} #4016`), v);
	assert.equal(rq.gateReads(rq.RELAY_NONE), false, 'the neutral option is not a command');
});

test('the recommendation goes in the description, never the label', () => {
	const q = rq.relayQuestion({ question: 'q', options: [{ take: ['claude/a'], why: 'gone', recommended: true }, { verb: 'release', prs: [7] }] }).questions[0];
	assert.equal(q.options[0].label, 'take over claude/a');
	assert.equal(q.options[0].description, 'Recommended: gone');
	assert.equal(q.multiSelect, false);
});

test('anything that would put an extra word in a label is refused', () => {
	const refused = (options, re) => assert.match(rq.relayQuestion({ question: 'q', options }).error, re);
	refused([{ take: ['#4348 (Rec.)'] }], /holds a separator/);
	refused([{ take: ['#4348(Rec.)'] }], /would not read/);
	refused([{ take: ['claude/a please'] }], /holds a separator/);
	refused([{ take: [] }], /name a branch/);
	refused([{ take: ['a, b'] }], /one branch or #N per entry/);
	refused([{ verb: 'release', prs: ['4348 (Rec.)'] }], /PR numbers/);
	refused([{ verb: 'merge', prs: [1] }], /an option is/);
	refused([{ take: ['a'], recommended: true }, { take: ['b'], recommended: true }], /at most one/);
	refused([{ take: ['a'] }, { take: ['a'] }], /listed twice/);
	refused([{ take: ['a'] }, { take: ['b'] }, { take: ['c'] }, { take: ['d'] }], /at most 3/);
	assert.match(rq.relayQuestion({ options: [{ take: ['a'] }] }).error, /question/);
});
