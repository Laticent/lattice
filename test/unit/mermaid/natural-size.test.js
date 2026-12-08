/**
 * Unit: a drawn diagram carries its natural size, and the slide's fill rule stops at twice it.
 *
 * On a slide a Mermaid svg fills its box. A three-box block diagram (viewBox 264 x 95) filled a 1152 x 446 box and
 * printed its labels at 66 px. `stampNaturalSize` writes the viewBox size on the root as `--mmd-natural-w/-h`, and
 * mermaid.styles.css caps the svg's `max-width` / `max-height` at 2x those (owner, 2026-12-07: "2x natural").
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stampNaturalSize } = require('../../../lib/plugins/mermaid/shared/baked-figure.js');

const CSS = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'lib', 'plugins', 'mermaid', 'mermaid.styles.css'), 'utf8');

test('the viewBox size lands on the root, ahead of Mermaid\'s own style', () => {
	assert.equal(
		stampNaturalSize('<svg id="m" viewBox="0 0 264 95" style="max-width: 264px;"><g/></svg>'),
		'<svg id="m" viewBox="0 0 264 95" style="--mmd-natural-w:264px;--mmd-natural-h:95px;max-width: 264px;"><g/></svg>',
	);
	assert.equal(
		stampNaturalSize('<svg viewBox="-8 -8 100.5 40.25"><g/></svg>'),
		'<svg style="--mmd-natural-w:100.5px;--mmd-natural-h:40.25px;" viewBox="-8 -8 100.5 40.25"><g/></svg>',
	);
});

test('an svg without a usable viewBox, or already stamped, comes back byte for byte', () => {
	for (const svg of ['<svg><g/></svg>', '<svg viewBox="0 0 0 10"><g/></svg>', '<div>no svg</div>']) assert.equal(stampNaturalSize(svg), svg);
	const once = stampNaturalSize('<svg viewBox="0 0 10 10"><g/></svg>');
	assert.equal(stampNaturalSize(once), once);
});

test('only the root is stamped, not a nested icon svg', () => {
	const out = stampNaturalSize('<svg viewBox="0 0 400 300"><svg viewBox="0 0 24 24"/></svg>');
	assert.equal(out.match(/--mmd-natural-w/g).length, 1);
});

test('the slide fill rule caps both axes at twice the natural size', () => {
	const rule = /section\.diagram > \.cell-stage > \.mermaid svg \{([^}]*)\}/.exec(CSS);
	assert.ok(rule, 'the slide fill rule is present');
	assert.match(rule[1], /max-width:min\(100%, calc\(var\(--mmd-natural-w, 100vw\) \* 2\)\)/);
	assert.match(rule[1], /max-height:min\(100%, calc\(var\(--mmd-natural-h, 100vh\) \* 2\)\)/);
});

test('the failing arm: an uncapped fill rule is caught', () => {
	const uncapped = 'section.diagram > .cell-stage > .mermaid svg { width:100% !important; max-width:100% !important; }';
	const rule = /section\.diagram > \.cell-stage > \.mermaid svg \{([^}]*)\}/.exec(uncapped);
	assert.doesNotMatch(rule[1], /--mmd-natural-w/);
});
