/**
 * Unit: both hosts pick their Lattice Symbols slices from one text (lib/fonts/symbol-faces.js `exportSymbolText`).
 *
 * The CLI scanned the slides, the title, the deck's `style:` CSS and the glyphs its sheet draws on those slides; the
 * Studio's Webpage export scanned the slides and the title only. A theme that draws a glyph in CSS (an a11y theme's ✓
 * before a status chip) then shipped the slice from the CLI and not from the Studio, and the two files differed
 * (docs/e2e/player-host-parity.spec.ts, the `a11y` corpus deck).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { exportSymbolText, symbolSlicesFor } = require('../../../lib/fonts/symbol-faces.js');

const slides = '<section><p class="chart-status" data-s="done">Shipped</p></section>';
const sheetCss = 'section .chart-status[data-s=done]:before{content:"✓ ";content:"✓ "/""}';

test('a glyph the sheet draws on these slides picks its slice', () => {
	assert.deepEqual(symbolSlicesFor(exportSymbolText({ slidesHtml: slides, title: 'Status', sheetCss })), ['lattice-symbols-inter']);
});

test('the failing arm: the slides and the title alone pick no slice', () => {
	assert.deepEqual(symbolSlicesFor(`${slides}\nStatus`), []);
});

test('a sheet rule for classes the slides do not carry picks nothing', () => {
	assert.deepEqual(symbolSlicesFor(exportSymbolText({ slidesHtml: '<section><p>Plain</p></section>', sheetCss })), []);
});

test('the deck style CSS and the title count, as they always did on the CLI', () => {
	assert.deepEqual(symbolSlicesFor(exportSymbolText({ slidesHtml: '<p>x</p>', globalCss: 'h1::after{content:"→"}' })).length > 0, true);
	assert.deepEqual(symbolSlicesFor(exportSymbolText({ slidesHtml: '<p>x</p>', title: 'Left ← right' })).length > 0, true);
});

test('classHtml selects the sheet rules when it differs from the scanned slides', () => {
	assert.deepEqual(symbolSlicesFor(exportSymbolText({ slidesHtml: '<p>x</p>', classHtml: slides, sheetCss })), ['lattice-symbols-inter']);
});

// The wiring, read from the source: the unit tests above drive exportSymbolText directly, so a Studio revert to
// `buildFontEmbedCss(text, fonts)` would leave them green. font-embed.js loads its faces through Vite asset imports
// and cannot run under node, so this reads both call sites instead (the player-host-parity corpus run is the
// behavioral check).
test('the Studio export passes the CLI text, and font-embed picks symbol slices from it', () => {
	const fs = require('node:fs');
	const path = require('node:path');
	const root = path.join(__dirname, '..', '..', '..');
	const share = fs.readFileSync(path.join(root, 'docs/src/components/studio/share-export.ts'), 'utf8');
	const embed = fs.readFileSync(path.join(root, 'docs/src/playground/font-embed.js'), 'utf8');
	assert.match(share, /const symbolText = fontMod\.exportSymbolText\(/);
	assert.match(share, /buildFontEmbedCss\([^)]*\{ symbolText \}\)/);
	assert.match(embed, /symbolCore\.symbolSlicesFor\(symbolText\)/);
});
