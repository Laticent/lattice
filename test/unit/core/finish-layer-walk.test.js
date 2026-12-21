/**
 * Unit: the `.finish-layer` injector walks SLIDES, not open tags (followup 2329-p3).
 *
 * `applyFinishLayerToHtml` (lib/core/finish-layer.js) used to find sections with a global
 * `<section…>` regex. That stamped a wrapper inside an HTML comment that merely QUOTED a
 * finish section, and inside a `<section class="finish">` an author nested in a slide. It
 * now walks top-level sections through `mapSections`, and its DOM twin (`injectFinishLayers`
 * in lib/runtime/index.js) skips nested sections the same way. The parity arm below runs
 * the twin's own source in jsdom over the same fixtures, so the two paths cannot drift apart
 * without a red test.
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { applyFinishLayerToHtml } = require('../../../lib/core/finish-layer');
const { sectionIsFinish } = require('../../../lib/core/resolve-finish');

const FINISH_LAYER = '<div class="finish-layer" aria-hidden="true"><i class="finish-layer-mask"></i></div>';
const count = (s) => (s.match(/class="finish-layer"/g) || []).length;

const QUOTED = '<!-- an example: <section class="title finish"><h1>x</h1></section> -->';
const NESTED = '<section class="demo finish-atrium"><p>inner</p></section>';

describe('finish-layer injector: top-level sections only', () => {
	test('a finish section quoted in an HTML comment keeps the comment byte-identical', () => {
		const doc = `<section class="content finish">${QUOTED}<p>x</p></section>`;
		const out = applyFinishLayerToHtml(doc);
		assert.ok(out.includes(QUOTED), `the comment was rewritten: ${out}`);
		assert.equal(out, `<section class="content finish">${FINISH_LAYER}${QUOTED}<p>x</p></section>`);
	});

	test('a comment quoting a finish section BETWEEN slides is left alone, and both slides still get one wrapper', () => {
		const doc = `<section class="a finish"><p>1</p></section>${QUOTED}<section class="b finish"><p>2</p></section>`;
		const out = applyFinishLayerToHtml(doc);
		assert.ok(out.includes(QUOTED), `the comment was rewritten: ${out}`);
		assert.equal(count(out), 2);
	});

	test('a finish section nested inside a slide is not a slide, and gets no wrapper or class', () => {
		const doc = `<section class="content"><p>x</p>${NESTED}</section>`;
		assert.equal(applyFinishLayerToHtml(doc), doc);
	});

	test('a finish slide with a nested finish section gets exactly one wrapper, as its first child', () => {
		const doc = `<section class="content finish"><p>x</p>${NESTED}</section>`;
		const out = applyFinishLayerToHtml(doc);
		assert.equal(out, `<section class="content finish">${FINISH_LAYER}<p>x</p>${NESTED}</section>`);
	});
});

// The DOM twin, lifted out of the runtime source rather than re-typed here, so this arm tests
// the function that ships.
function runtimeInjectFinishLayers() {
	const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'lib', 'runtime', 'index.js'), 'utf8');
	const start = src.indexOf('function injectFinishLayers()');
	assert.notEqual(start, -1, 'lib/runtime/index.js must still define injectFinishLayers');
	let depth = 0;
	let end = src.indexOf('{', start);
	for (; end < src.length; end++) {
		if (src[end] === '{') depth++;
		else if (src[end] === '}' && --depth === 0) break;
	}
	return (document) => new Function('document', 'sectionIsFinish', `${src.slice(start, end + 1)}\ninjectFinishLayers();`)(document, sectionIsFinish);
}

describe('finish-layer injector: the DOM twin agrees', () => {
	const inject = runtimeInjectFinishLayers();
	for (const [name, doc] of [
		['nested finish in a plain slide', `<section class="content"><p>x</p>${NESTED}</section>`],
		['nested finish in a finish slide', `<section class="content finish"><p>x</p>${NESTED}</section>`],
		['a preset-only slide', '<section class="title finish-atrium"><h1>x</h1></section>'],
	]) {
		test(`${name}: the string and DOM paths wrap the same sections`, () => {
			const wrapped = (document) => [...document.querySelectorAll('section')].map((s) => [s.className, !!s.querySelector(':scope > .finish-layer')]);
			const fromString = new JSDOM(`<body>${applyFinishLayerToHtml(doc)}</body>`).window.document;
			const live = new JSDOM(`<body>${doc}</body>`).window.document;
			inject(live);
			assert.deepEqual(wrapped(live), wrapped(fromString));
		});
	}
});

// Deliberate, not an accident: a never-closed `<section>` ends the walk, so nothing after it is
// wrapped (the old regex stamped every finish open tag). That deck is already broken on every
// path — every other `mapSections` pass stops at the same byte, and the DOM nests the later
// slides inside the unclosed one. This arm makes the choice visible; change it only on purpose.
test('an author section left unclosed ends the walk: nothing after it is wrapped, the bytes pass through', () => {
	const doc = '<section class="a finish"><section class="note"><p>1</p></section><section class="b finish"><p>2</p></section>';
	assert.equal(applyFinishLayerToHtml(doc), doc);
});

describe('finish-layer injector: a tinted deck logo is stepped over', () => {
	// `applyDeckLogoToHtml` puts `<svg class="deck-logo-tint">` right after the logo img. The splitter
	// re-runs this pass over a document the engine already processed; LEAD_RE stopped at the img, so the
	// svg hid the existing wrapper and every finish slide grew a second one (found by the checker).
	const LOGO = '<img class="deck-logo" src="x" alt="" aria-hidden="true">';
	const TINT = '<svg class="deck-logo-tint" width="0" height="0" aria-hidden="true" focusable="false"><filter id="deck-logo-tint-0"><feFlood flood-color="currentColor"/><feComposite in2="SourceAlpha" operator="in"/></filter></svg>';
	test('img + tint svg + wrapper is already done: the pass adds nothing', () => {
		const done = `<section class="content finish">${LOGO}${TINT}${FINISH_LAYER}<p>x</p></section>`;
		assert.equal(applyFinishLayerToHtml(done), done);
	});
	test('a fresh finish slide with the tinted logo gets exactly one wrapper, after the svg', () => {
		const out = applyFinishLayerToHtml(`<section class="content finish">${LOGO}${TINT}<p>x</p></section>`);
		assert.equal(count(out), 1);
		assert.ok(out.indexOf('class="finish-layer"') > out.indexOf('</svg>'), 'the wrapper sits after the logo and its filter');
		assert.equal(applyFinishLayerToHtml(out), out, 'idempotent');
	});
});
