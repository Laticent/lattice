/**
 * HARD RULE #36's ratchet: internal `!important` in engine CSS may only fall (tools/check-ownership.js
 * `checkImportantBudget`). The counter must see a declaration however it is spelled, and never one in a comment;
 * the tree as committed must sit exactly on its budget, which is what makes the ratchet bite in both directions.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { checkImportantBudget, countImportant, IMPORTANT_BUDGET, IMPORTANT_EXEMPT } = require('../../../tools/check-ownership.js');

describe('the !important ratchet (HARD RULE #36)', () => {
	it('counts each declaration, however it is spelled', () => {
		assert.equal(countImportant('a{color:red!important}b{fill:x !important;stroke:y ! important}c{top:0 !IMPORTANT}'), 4);
	});

	it('ignores `!important` inside a comment', () => {
		assert.equal(countImportant('/* never !important here */a{color:red}'), 0);
	});

	it('is not fooled by a `/*` inside a string, or a quote inside a comment', () => {
		assert.equal(countImportant('a{content:"/*"} b{color:red!important} /* */'), 1);
		assert.equal(countImportant("/* don't !important */a{x:1 ! important}"), 1);
	});

	it('budgets the themes too: an accessibility palette is a layer', () => {
		assert.ok('palettes/a11y-base/a11y-base.css' in IMPORTANT_BUDGET);
	});

	it('holds the committed tree exactly on budget', () => {
		const errors = [];
		checkImportantBudget(errors);
		assert.deepEqual(errors, []);
	});

	it('budgets only files that hold some, and never an external-markup sheet', () => {
		for (const [file, { n }] of Object.entries(IMPORTANT_BUDGET)) {
			assert.ok(n > 0, `${file} has a zero budget: delete the entry`);
			assert.ok(!/^lib\/plugins\/(mermaid|function-plot)\/|\/vendor\//.test(file), `${file} is an external-markup sheet`);
		}
	});

	it('every file that may hold !important says why, in words', () => {
		for (const [file, { why }] of Object.entries(IMPORTANT_BUDGET)) assert.ok(why && why.length >= 20, `${file} carries no reason`);
		for (const { match, why } of IMPORTANT_EXEMPT) assert.ok(why && why.length >= 20, `${match} carries no reason`);
	});

	it('refuses an entry with no reason', () => {
		const file = Object.keys(IMPORTANT_BUDGET)[0];
		const kept = IMPORTANT_BUDGET[file].why;
		IMPORTANT_BUDGET[file].why = '';
		try {
			const errors = [];
			checkImportantBudget(errors);
			assert.ok(errors.some((e) => e.includes('carries no reason')), 'a reasonless entry must fail the gate');
		} finally {
			IMPORTANT_BUDGET[file].why = kept;
		}
	});
});
