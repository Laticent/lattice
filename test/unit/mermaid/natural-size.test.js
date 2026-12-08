/**
 * Unit: a drawn diagram carries its natural size in labels, and the slide's fill rule stops at it.
 *
 * On a slide a Mermaid svg fills its box. A three-box block diagram (viewBox 264 x 95, laid out at 17.9 px) filled a
 * 1152 x 446 box and printed its labels at 66 px. `stampNaturalSize` writes the viewBox size divided by Mermaid's root
 * font size as `--mmd-labels-w/-h`, and mermaid.styles.css caps the svg at those x `--fs-body-compact`: labels print at
 * the slide's diagram label size and no larger (owner, 2026-12-08, label-first; it was 2 x until then). The cap is in labels, not px, so a 4K slide (whose token is three times a 1280 one's)
 * fills its box as a 1280 slide does; a px cap held a 4K diagram to a third of it (checker, 2026-12-08).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stampNaturalSize } = require('../../../lib/plugins/mermaid/shared/baked-figure.js');

const CSS = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'lib', 'plugins', 'mermaid', 'mermaid.styles.css'), 'utf8');
const svg = (open, font = 17.9) => `<svg ${open}><style>#m{font-family:x;font-size:${font}px;fill:#000;}</style><g/></svg>`;

test('the viewBox size, in labels, lands on the root ahead of Mermaid\'s own style', () => {
	const out = stampNaturalSize(svg('id="m" viewBox="0 0 264 95" style="max-width: 264px;"'));
	assert.match(out, /^<svg id="m" viewBox="0 0 264 95" style="--mmd-labels-w:14\.749;--mmd-labels-h:5\.307;max-width: 264px;">/);
	assert.match(stampNaturalSize(svg('id="m" viewBox="-8 -8 1.6e+3 32"', 16)), /--mmd-labels-w:100;--mmd-labels-h:2;/);
});

test('an svg without an id, a usable viewBox or a root font size, or already stamped, comes back byte for byte', () => {
	for (const s of [
		'<svg viewBox="0 0 10 10"><g/></svg>',
		svg('id="m"'),
		svg('id="m" viewBox="0 0 0 10"'),
		'<svg id="m" viewBox="0 0 10 10"><g/></svg>',
		'<div>no svg</div>',
	]) assert.equal(stampNaturalSize(s), s);
	const once = stampNaturalSize(svg('id="m" viewBox="0 0 10 10"'));
	assert.equal(stampNaturalSize(once), once);
});

test('only the root is stamped, not a nested icon svg', () => {
	const out = stampNaturalSize(`<svg id="m" viewBox="0 0 400 300"><style>#m{font-size:16px}</style><svg viewBox="0 0 24 24"/></svg>`);
	assert.equal(out.match(/--mmd-labels-w/g).length, 1);
});

test('the slide fill rule caps both axes at the natural size, in the slide\'s own label size', () => {
	const rule = /section\.diagram > \.cell-stage > \.mermaid svg \{([^}]*)\}/.exec(CSS);
	assert.ok(rule, 'the slide fill rule is present');
	assert.match(rule[1], /max-width:min\(100%, calc\(var\(--mmd-labels-w, 1e4\) \* var\(--fs-body-compact\)\)\)/);
	assert.match(rule[1], /max-height:min\(100%, calc\(var\(--mmd-labels-h, 1e4\) \* var\(--fs-body-compact\)\)\)/);
});

test('the failing arms: an uncapped rule, a cap in absolute px, and the old 2x cap, are caught', () => {
	const shape = /max-width:min\(100%, calc\(var\(--mmd-labels-w, 1e4\) \* var\(--fs-body-compact\)\)\)/;
	assert.doesNotMatch('width:100% !important; max-width:100% !important;', shape);
	assert.doesNotMatch('max-width:min(100%, calc(var(--mmd-natural-w, 100vw) * 2)) !important;', shape);
	assert.doesNotMatch('max-width:min(100%, calc(var(--mmd-labels-w, 1e4) * 2 * var(--fs-body-compact))) !important;', shape);
});
