// The kit's motion rules an outside app gets from tokens.css (engineering/motion.md §3 and rule 13), found missing by
// the ui-kit inbox motion test (2026-12-23): no press recipe, and a button whose fade ran on Tailwind's curve.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../docs/src/components/ui/tokens.css'), 'utf8');
const block = (selector) => {
	const i = CSS.indexOf(`${selector} {`);
	assert.ok(i >= 0, `no ${selector} rule`);
	return CSS.slice(i, CSS.indexOf('}', i) + 1);
};

test('a transition that names no curve gets --ease-out', () => {
	const statik = CSS.slice(CSS.indexOf('@theme static {'), CSS.indexOf('}', CSS.indexOf('@theme static {')));
	assert.match(statik, /--default-transition-timing-function:\s*var\(--ease-out\);/);
});

test('lx-press shrinks a held control to 0.97 over --dur-press and keeps its color fade', () => {
	const rule = block('.lx-press');
	const props = rule.match(/transition-property:\s*([^;]+);/)[1].split(',').map((s) => s.trim());
	const durs = rule.match(/transition-duration:\s*([^;]+);/)[1].split(/,\s*(?![^(]*\))/).map((s) => s.trim());
	assert.deepEqual(props, ['color', 'background-color', 'border-color', 'box-shadow', 'opacity', 'scale']);
	assert.equal(durs.length, props.length, 'one duration per property, so none repeats onto the wrong one');
	assert.equal(durs.at(-1), 'var(--dur-press)');
	assert.match(rule, /transition-timing-function:\s*var\(--ease-out\)/);
});

test('a press shrinks only where motion is welcome, and never on a disabled control', () => {
	// Every rule that scales a pressed lx-press sits inside `prefers-reduced-motion: no-preference`. (A reduce-block
	// override first shipped here and lost to the press selector's :not() weight: a held button still shrank.)
	const scaling = [...CSS.matchAll(/([^{}]*\.lx-press[^{}]*)\{[^{}]*scale:\s*0\.97/g)].map((m) => m.index);
	assert.ok(scaling.length >= 1, 'no press rule');
	for (const at of scaling) {
		const before = CSS.slice(0, at);
		const open = before.lastIndexOf('@media (prefers-reduced-motion: no-preference) {');
		assert.ok(open >= 0 && !/\n\}/.test(before.slice(open)), 'a press scale outside the no-preference block');
	}
	assert.match(CSS, /\.lx-press:active:not\(:disabled, \[aria-disabled="true"\], \[data-disabled\]\) \{\s*scale: 0\.97;/);
});
