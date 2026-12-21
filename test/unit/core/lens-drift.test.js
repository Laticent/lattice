/**
 * Unit: the #2053 comparison's pure half (lib/core/lens-drift.mjs): pairing, the entries a difference becomes, and the
 * digest an approval binds (engineering/decisions/2026-12-11-lente-deck-state-machine.md §12). The browser half,
 * `readSections`, runs through the real CLI (test/integration/export/lens-export.test.js) and the Studio.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareReads, driftDigest, pairedIndices, pairSections, STYLES_DIGEST } from '../../../lib/core/lens-drift.mjs';

/** One element as `readSections` writes it. */
const el = (name, { display = 'block', visibility = 'visible', opacity = '1.00', size = '300x20', before = 'none', after = 'none' } = {}) =>
	`${name}|display:${display}|visibility:${visibility}|opacity:${opacity}|size:${size}|before:${before}|after:${after}`;
/** One kept slide on both sides: the full deck's reading `a`, the lens deck's `b`. */
const one = (a, b) => compareReads([0], [a], [b]);

describe('lens-drift: entries and the digest (§12)', () => {
	it('equal readings drift nothing and have no digest', () => {
		const s = [el('section'), el('p')];
		const r = one(s, s);
		assert.deepEqual(r.drift, []);
		assert.equal(driftDigest(r.drift), null);
		assert.equal(r.compared, 1);
	});

	it("#2053's hidden sentence: display none → block is one entry, with its element's ordinal", () => {
		const r = one([el('section'), el('p', { display: 'none', size: '0x0' })], [el('section'), el('p', { size: '770x36' })]);
		assert.deepEqual(r.drift[0].entries, [
			[1, 'p', 'display', 'none', 'block'],
			[1, 'p', 'size', '0', 'nonzero'],
		]);
		assert.match(driftDigest(r.drift), new RegExp(`^${STYLES_DIGEST}[0-9a-f]{64}$`));
	});

	it('pixel sizes are not bound, only whether a box has area: font noise keeps the digest', () => {
		const a = one([el('p', { size: '300x20' })], [el('p', { size: '310x22' })]);
		const b = one([el('p', { size: '300x20' })], [el('p', { size: '280x19' })]);
		assert.equal(driftDigest(a.drift), driftDigest(b.drift));
	});

	it('an approved resize does not cover a later collapse to nothing (the plan review)', () => {
		const resize = one([el('p', { size: '300x20' })], [el('p', { size: '200x20' })]);
		const collapse = one([el('p', { size: '300x20' })], [el('p', { size: '0x0' })]);
		assert.notEqual(driftDigest(resize.drift), driftDigest(collapse.drift));
	});

	it('two elements of the same name stay apart: the same change on the second is another digest', () => {
		const base = [el('section'), el('p'), el('p')];
		const onFirst = one(base, [el('section'), el('p', { visibility: 'hidden' }), el('p')]);
		const onSecond = one(base, [el('section'), el('p'), el('p', { visibility: 'hidden' })]);
		assert.notEqual(driftDigest(onFirst.drift), driftDigest(onSecond.drift));
	});

	it('a confidential mark that vanishes (`::after` content) keeps its value in the digest', () => {
		const gone = one([el('div', { after: '"CONFIDENTIAL"' })], [el('div', { after: 'none' })]);
		const other = one([el('div', { after: '"DRAFT"' })], [el('div', { after: 'none' })]);
		assert.deepEqual(gone.drift[0].entries, [[0, 'div', 'after', '"CONFIDENTIAL"', 'none']]);
		assert.notEqual(driftDigest(gone.drift), driftDigest(other.drift));
	});

	it('an element on one side only is an entry, never a silent pass', () => {
		const r = one([el('section'), el('p')], [el('section')]);
		assert.deepEqual(r.drift[0].entries, [[1, 'p', 'element', 'present', 'absent']]);
	});

	it('the digest is order-independent over slides and entries, and changes with any discrete value', () => {
		// A seeded generator (HARD RULE #32): 300 random drifts, each reversed and each with one value changed.
		let seed = 2053;
		const rand = (n) => {
			seed = (seed * 1103515245 + 12345) % 2147483648;
			return seed % n;
		};
		const pick = (xs) => xs[rand(xs.length)];
		const values = ['none', 'block', 'hidden', '0.50', '"X"'];
		const entry = () => {
			const a = pick(values);
			const b = pick(values.filter((v) => v !== a));
			return [rand(10), pick(['p', 'div', 'h2']), pick(['display', 'visibility', 'opacity', 'before', 'after']), a, b];
		};
		for (let run = 0; run < 300; run++) {
			const d = Array.from({ length: 1 + rand(4) }, () => ({ page: 1 + rand(9), entries: Array.from({ length: 1 + rand(4) }, entry) }));
			const shuffled = [...d].reverse().map((x) => ({ ...x, entries: [...x.entries].reverse() }));
			assert.equal(driftDigest(shuffled), driftDigest(d));
			const i = rand(d.length);
			const changed = d.map((x, j) => (j === i ? { ...x, entries: [[...x.entries[0].slice(0, 4), `${x.entries[0][4]}!`], ...x.entries.slice(1)] } : x));
			assert.notEqual(driftDigest(changed), driftDigest(d));
		}
	});
});

describe('lens-drift: pairing', () => {
	it('pairs each kept section with its full section by markup, the positional numbers removed', () => {
		const full = ['<section id="1">A</section>', '<section id="2">B</section>', '<section id="3">C</section>'];
		const cut = ['<section id="1">A</section>', '<section id="2">C</section>'];
		const pairs = pairSections(full, cut);
		assert.deepEqual(pairs, [0, 2]);
		assert.deepEqual(pairedIndices(pairs), { full: [0, 2], cut: [0, 1] });
	});

	it('a section with no match is unpaired and not compared', () => {
		const pairs = pairSections(['<section>A</section>'], ['<section>A</section>', '<section>Agenda</section>']);
		const r = compareReads(pairs, [[el('section')]], [[el('section')]]);
		assert.deepEqual(r.unpaired, [2]);
		assert.equal(r.compared, 1);
	});
});

describe('lens-drift: both hosts read the same elements (the trio on the Lente plan PR 8)', () => {
	it('an element the slide sanitizer removes, and what it holds, is skipped, so it shifts no ordinal', async () => {
		const { JSDOM } = await import('jsdom');
		const { CHROME_SELECTOR, readSections } = await import('../../../lib/core/lens-drift.mjs');
		// The CLI's page keeps a slide's <style> and a chart's <foreignObject>; the Studio's frame has them stripped.
		const cli = new JSDOM('<main id="deck"><section><style>p{}</style><svg><foreignObject><div>x</div></foreignObject></svg><p>a</p></section></main>');
		const studio = new JSDOM('<main id="deck"><section><svg></svg><p>a</p></section></main>');
		const read = (dom) => readSections([0], CHROME_SELECTOR, dom.window.document)[0].map((line) => line.split('|')[0]);
		assert.deepEqual(read(cli), read(studio));
		assert.deepEqual(read(cli), ['section', 'svg', 'p']);
	});
});
