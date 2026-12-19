/**
 * Unit: the words a merge-question label borrows from a PR title (tools/merge-question.mjs). The gate
 * (.claude/hooks/owner-merge-gate.mjs) reads a hold, a condition or a hedge near `merge #N` as no
 * approval, so a title word like "before" or "wait" used to make the question refuse to build: 35 of the
 * 1,114 carded PRs' adjacent pairs did on 2026-12-19. A label now keeps the title's leading words only up
 * to the first one that holds (relay-word's HOLD_WORDS) or that the gate would not read as approving every
 * answer, so it neither refuses nor says the opposite of its title; the gate itself is unchanged.
 */
const assert = require('node:assert/strict');
const { before, describe, test } = require('node:test');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
let mq;
let namedPrs;
before(async () => {
	mq = await import(path.join(ROOT, 'tools', 'merge-question.mjs'));
	({ namedPrs } = await import(path.join(ROOT, '.claude', 'hooks', 'owner-merge-gate.mjs')));
});

const pr = (number, title, level = 'VERY HIGH') => ({ number, title, level, head: 'abcdef1' });
const labelsOf = (prs) => {
	const r = mq.mergeQuestion(prs);
	assert.equal(r.error, undefined, r.error);
	return r.questions.flatMap((q) => q.options.map((o) => o.label));
};

describe('merge-question labels: a title word never trips the gate', () => {
	test('a hold, condition or hedge word in a title is left out, and the question builds', () => {
		const words = ['before', 'after', 'once', 'until', 'if', 'when', 'unless', 'maybe', 'later', 'wait', 'stop', 'hold', 'never', 'cancel', 'probably', 'tomorrow'];
		for (const w of words) {
			const [label] = labelsOf([pr(4341, `plan the proof ${w} the code`)]);
			assert.deepEqual([...namedPrs(label)], [4341], `${w}: ${label}`);
		}
		assert.equal(labelsOf([pr(4341, 'plan the proof before the code, so the first card is the last')])[0], 'merge #4341 plan proof, VERY HIGH');
		assert.equal(labelsOf([pr(9001, 'maybe later')])[0], 'merge #9001, VERY HIGH', 'nothing left: the number and level still ask');
	});

	test('a label never says the opposite of its title: words end at the first hold word (checker, 2026-12-19)', () => {
		for (const title of ['stop all merges', 'hold off until Monday then merge', 'don\u2019t ship yet', 'wait for #4341 first', 'never block the preview on fonts', 'no longer ship the old player']) {
			assert.equal(labelsOf([pr(4405, title, 'HIGH')])[0], 'merge #4405, HIGH', title);
		}
		// A negation ends the label rather than vanishing (checker, raise round 1).
		assert.equal(labelsOf([pr(4400, 'fonts: do not lazy-load the hero font', 'HIGH')])[0], 'merge #4400 fonts, HIGH');
		assert.equal(labelsOf([pr(4405, 'studio: keep the rail open, then close it', 'HIGH')])[0], 'merge #4405 studio keep rail, HIGH', 'a hold word later in the title is never reached');
	});

	test('a word safe alone but not beside its neighbor\'s label is left out (seen: #4267 and #4266)', () => {
		const labels = labelsOf([pr(4267, 'test(e2e): wait for the reload', 'VERY HIGH'), pr(4266, 'test(e2e): two tabs', 'HIGH')]);
		assert.ok(!labels.some((l) => /\bwait\b/.test(l)), labels.join(' | '));
		assert.deepEqual([...namedPrs(labels.slice(0, 2).join(', '))].sort(), [4266, 4267]);
	});

	test('an ordinary pair builds exactly what it built before (nothing in flight changes)', () => {
		const r = mq.mergeQuestion([
			{ number: 3628, head: '04e58ca', title: 'fix(vault): index hash lag on reload', level: 'VERY HIGH' },
			{ number: 3629, head: '1234567', title: 'docs: the owner profile', level: 'HIGH' },
		]);
		// Captured from main at b8479a4 before this change.
		assert.equal(
			JSON.stringify(r.questions),
			'[{"question":"Which PRs should merge?","header":"Merge","multiSelect":true,"options":[{"label":"merge #3628 fix vault index, VERY HIGH","description":"#3628 · head 04e58ca · card VERY HIGH"},{"label":"merge #3629 docs owner profile, HIGH","description":"#3629 · head 1234567 · card HIGH"},{"label":"merge #3628 and #3629","description":"#3628 #3629"},{"label":"None yet","description":"Leave them open for now."}]}]',
		);
	});
});
