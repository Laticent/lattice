/**
 * Unit: a drawn diagram carries its natural size in labels, and the slide's fill rule fills the box.
 *
 * `stampNaturalSize` writes the viewBox size divided by Mermaid's root font size as `--mmd-labels-w/-h`; the read
 * article floors a re-hosted diagram at 12 px a label from it. On a slide the svg fills its box, the full height or the
 * full width, with no upscale cap (owner, 2026-12-08: "always fill the height", after a cap in labels left small
 * diagrams small).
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
	assert.match(out, /^<svg id="m" viewBox="0 0 264 95" style="--mmd-labels-w: 14\.749; --mmd-labels-h: 5\.307; max-width: 264px;">/);
	assert.match(stampNaturalSize(svg('id="m" viewBox="-8 -8 1.6e+3 32"', 16)), /style="--mmd-labels-w: 100; --mmd-labels-h: 2;"/);
});

// The two hosts set the root's background on either side of the stamp (the CLI before, the Studio's export after), and a
// style write makes the browser re-serialize the attribute: `name: value;`, joined by one space. A stamp already in that
// form survives the re-write byte for byte, so both hosts emit one stream (docs/e2e/player-host-parity.spec.ts).
test('the stamp is in the browser\'s own serialization, so a later style write leaves its bytes alone', () => {
	const out = stampNaturalSize(svg('id="m" viewBox="0 0 264 95" style="max-width: 264px;"'));
	const style = /\sstyle="([^"]*)"/.exec(out)[1];
	// The CSSOM's serialization of a declaration block, applied to what the stamp wrote.
	const reserialized = style.split(';').map((d) => d.trim()).filter(Boolean)
		.map((d) => `${d.slice(0, d.indexOf(':')).trim()}: ${d.slice(d.indexOf(':') + 1).trim()};`).join(' ');
	assert.equal(style, reserialized);
	// The failing arm: the compact form #3981 wrote is NOT stable under that re-write.
	const compact = '--mmd-labels-w:14.749;--mmd-labels-h:5.307;max-width: 264px;';
	assert.notEqual(compact.split(';').map((d) => d.trim()).filter(Boolean)
		.map((d) => `${d.slice(0, d.indexOf(':')).trim()}: ${d.slice(d.indexOf(':') + 1).trim()};`).join(' '), compact);
	// An empty style takes the stamp alone, with no stray space.
	assert.match(stampNaturalSize(svg('id="m" viewBox="0 0 264 95" style=""')), /style="--mmd-labels-w: 14\.749; --mmd-labels-h: 5\.307;"/);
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

test('the slide fill rule fills the box on both axes, with no upscale cap', () => {
	const rule = /section\.diagram > \.cell-stage > \.mermaid svg \{([^}]*)\}/.exec(CSS);
	assert.ok(rule, 'the slide fill rule is present');
	assert.match(rule[1], /width:100% !important; max-width:100% !important; height:100% !important; max-height:100% !important;/);
});

test('the failing arms: a cap in labels or in px is caught', () => {
	const fill = /max-width:100% !important; height:100% !important; max-height:100% !important;/;
	assert.doesNotMatch('max-width:min(100%, calc(var(--mmd-labels-w, 1e4) * var(--fs-body-compact))) !important; height:100% !important; max-height:min(100%, calc(var(--mmd-labels-h, 1e4) * var(--fs-body-compact))) !important;', fill);
	assert.doesNotMatch('max-width:min(100%, calc(var(--mmd-natural-w, 100vw) * 2)) !important; height:100% !important; max-height:100% !important;', fill);
});
