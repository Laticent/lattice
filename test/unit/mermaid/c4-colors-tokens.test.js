/**
 * C4's box colors go to Mermaid as TOKENS, not resolved hex (engineering/decisions/2026-12-12-a11y-dark-side.md).
 * Mermaid writes each `c4.<kind>_bg_color` into the box's inline `!important` style verbatim, so a hex froze
 * every C4 box at the scheme it was baked in: under the player's dark toggle a light box sat under the dark
 * side's white ink, in every palette. A `var()` keeps resolving against the slide.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { engineInitConfig } = require('../../../lib/plugins/mermaid/shared/init-directive');

test('C4 box fills and borders are tokens, slot by kind', () => {
	const { c4 } = engineInitConfig({
		fillType0: '#e8e8e8', fillType1: '#dedede', fillType2: '#d5d5d5', fillType3: '#cccccc', primaryBorderColor: '#111111',
	});
	const kinds = ['person', 'system', 'container', 'component'];
	kinds.forEach((kind, i) => {
		for (const k of [kind, `external_${kind}`]) {
			for (const shape of ['', '_db', '_queue']) {
				assert.equal(c4[`${k}${shape}_bg_color`], `var(--cat-${i + 1}-pale)`, `${k}${shape} fill`);
				assert.equal(c4[`${k}${shape}_border_color`], 'var(--mermaid-stroke)', `${k}${shape} border`);
			}
		}
	});
	assert.ok(!Object.values(c4).some((v) => typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v)), 'no baked hex color');
});

test('a key the palette did not resolve is still not sent', () => {
	const { c4 } = engineInitConfig({ primaryColor: '#ffffff' });
	assert.equal(c4.person_bg_color, undefined);
	assert.equal(c4.person_border_color, undefined);
});
