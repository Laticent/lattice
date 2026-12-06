/**
 * Unit: the Studio's welcome deck (`docs/src/components/studio/decks.ts`,
 * `DECKS[0]`) states counts about the engine — and it is the deck the LANDING
 * PAGE points every visitor at ("This is the deck the Studio opens on"), so a
 * stale number here is a stale number on the conversion path.
 *
 * It had exactly that defect: the "What's in the box" slide read `53
 * components` while the engine shipped 61. Nothing caught it, because the deck
 * is a hand-written string and the catalog is generated — two sources of truth
 * with no link between them. This test is that link.
 *
 * The counts policy (2026-07-02-website-copy-positioning.md §7.3) says an exact
 * count may appear only where it is generated from the manifests. This deck
 * can't generate one — it's a static module the client imports — so the number
 * stays hand-written and this test holds it to the live catalog instead.
 *
 * If this fails: update the number in `decks.ts` to the live count. Do NOT
 * relax the assertion — the whole point is that the two cannot drift apart.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DECKS_TS = path.join(__dirname, '..', '..', '..', 'docs', 'src', 'components', 'studio', 'decks.ts');

/** The deck is TypeScript the CommonJS test runner can't import — read it as text. */
const source = fs.readFileSync(DECKS_TS, 'utf8');

/**
 * A component's family is the catalog folder it lives in: a chart kind under the chart family plugin,
 * anything else under `lib/components/<family>/<name>/`. Manifests don't all carry a `bucket` field.
 */
const ROOT = path.join(__dirname, '..', '..', '..');
const FAMILIES = fs
	.readdirSync(path.join(ROOT, 'lib', 'components'), { withFileTypes: true })
	.filter((d) => d.isDirectory())
	.map((d) => d.name);
function familyOf(name) {
	if (fs.existsSync(path.join(ROOT, 'lib', 'plugins', 'chart-family', 'kinds', name))) return 'chart';
	const family = FAMILIES.find((f) => fs.existsSync(path.join(ROOT, 'lib', 'components', f, name, `${name}.manifest.json`)));
	assert.ok(family, `no catalog folder holds the component "${name}"`);
	return family;
}

describe('studio welcome deck — stated counts', () => {
	test('the layout count matches the live manifest catalog', () => {
		// The "Why Lattice" table's Layout row reads `| Layout | … | <n> layouts, already designed |`.
		const hit = source.match(/\| (\d+) layouts, already designed \|/);
		assert.ok(hit, 'could not find the "<n> layouts, already designed" cell in decks.ts — did the slide change shape?');

		const { loadAll } = require('../../../lib/components/index.js');
		const live = loadAll().length;

		assert.equal(
			Number(hit[1]),
			live,
			`the welcome deck says ${hit[1]} layouts but the engine ships ${live}. ` +
				'The landing page points visitors at this deck, so update the number in ' +
				'docs/src/components/studio/decks.ts.',
		);
	});

	test('the "chart kinds" stat matches the live chart family', () => {
		// The "Why Lattice" table's Charts row reads `| Charts | … | <n> kinds, drawn from your numbers |`.
		const hit = source.match(/\| (\d+) kinds, drawn from your numbers \|/);
		assert.ok(hit, 'could not find the "<n> kinds, drawn from your numbers" cell in decks.ts — did the slide change shape?');

		const { loadAll } = require('../../../lib/components/index.js');
		const live = loadAll().filter((c) => familyOf(c.name) === 'chart').length;

		assert.equal(Number(hit[1]), live, `the welcome deck says ${hit[1]} chart kinds but the engine ships ${live}.`);
	});

	test('the catalog bar chart plots the live components per family', () => {
		// The columns slide shows the same six rows twice: once as source in a fence, once as the chart.
		// Lists is `inventory`, Compare is `comparison`, Text is `statement`; the last row is the rest.
		const families = [
			['Charts', 'chart'],
			['Lists', 'inventory'],
			['Compare', 'comparison'],
			['Legal', 'legal'],
			['Text', 'statement'],
		];
		const { loadAll } = require('../../../lib/components/index.js');
		const all = loadAll();
		const count = (fn) => all.filter((c) => familyOf(c.name) === fn).length;
		const named = families.reduce((sum, [, fn]) => sum + count(fn), 0);
		const otherFamilies = new Set(all.map((c) => familyOf(c.name))).size - families.length;
		const words = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];

		const expected = [
			...families.map(([label, fn]) => `- ${label} \\\`${count(fn)}\\\``),
			`- ${words[otherFamilies]} others \\\`${all.length - named}\\\``,
		].join('\\n');
		const copies = source.split(expected).length - 1;
		assert.equal(
			copies,
			2,
			`the welcome deck's catalog chart should read, in the fence and in the chart:\n${expected.replaceAll('\\n', '\n')}\n` +
				'Update both copies in docs/src/components/studio/decks.ts, and the line count in its heading if it changes.',
		);
	});

	test('carries none of the retired auto-generation vocabulary', () => {
		// §5.13 / §7.1: the positioning is AGAINST auto-generation. This deck used
		// to say "composes itself", "designs itself" and "instantly" — the exact
		// register the copy review retired everywhere else on the site.
		const banned = /designs itself|builds itself|assembles itself|composes itself|\binstantly\b|\bmagic\b/gi;
		const found = source.match(banned);
		assert.equal(
			found,
			null,
			`retired auto-generation vocabulary in the Studio's demo decks: ${found ? found.join(', ') : ''}. ` +
				'The engine does the composing — say so with the engine as the actor.',
		);
	});
});
