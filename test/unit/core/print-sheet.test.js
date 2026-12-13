const test = require('node:test');
const assert = require('node:assert/strict');
// The print-sheet kernel is ESM (shared with the browser Print drawer); Node 22 `require`
// loads it directly, the same way lattice.js consumes it for `--paper` export.
const { resolvePrintSheet, fitSlideOnSheet, nUpCells, nUpGrid, handoutRegions, buildPrintCss, PRINT_SAFE_PX, printWideFactor } = require('../../../lib/core/print-sheet.mjs');

// This is the ONE source of truth for how a deck maps onto paper (HARD RULE #1). The docs
// Print drawer has its own vitest suite over the same module; this pins the Node/CLI side.

test('resolvePrintSheet auto-picks the least-wasteful sheet + orientation', () => {
	// 16:9 → US Legal landscape; 4:3 → Letter landscape; tall → portrait.
	assert.deepEqual(resolvePrintSheet(1280, 720), { paper: 'legal', orientation: 'landscape', pageW: 1344, pageH: 816 });
	assert.deepEqual(resolvePrintSheet(960, 720), { paper: 'letter', orientation: 'landscape', pageW: 1056, pageH: 816 });
	assert.deepEqual(resolvePrintSheet(1080, 1920), { paper: 'letter', orientation: 'portrait', pageW: 816, pageH: 1056 });
});

test('explicit paper/orientation override the auto pick (→ the CLI --paper MediaBox)', () => {
	assert.deepEqual(resolvePrintSheet(1280, 720, { paper: 'a4', orientation: 'portrait' }), { paper: 'a4', orientation: 'portrait', pageW: 794, pageH: 1123 });
	assert.deepEqual(resolvePrintSheet(1280, 720, { paper: 'letter', orientation: 'landscape' }), { paper: 'letter', orientation: 'landscape', pageW: 1056, pageH: 816 });
});

test('fitSlideOnSheet fits inside the 9mm safe margin, centered, never upscaled', () => {
	const { pageW, pageH } = resolvePrintSheet(1280, 720); // legal landscape 1344×816
	const r = fitSlideOnSheet(1280, 720, pageW, pageH, 'page');
	assert.ok(r.w <= pageW - 2 * PRINT_SAFE_PX + 1e-3);
	assert.ok(r.h <= pageH - 2 * PRINT_SAFE_PX + 1e-3);
	assert.ok(Math.abs(r.w / r.h - 1280 / 720) < 1e-6); // aspect preserved
	assert.ok(Math.abs(r.x - (pageW - r.w) / 2) < 1e-6); // centered
});

test('nUpCells nup=1 collapses to exactly fitSlideOnSheet; 2/4 stay inside the sheet', () => {
	const one = nUpCells(1280, 720, 1344, 816, 1, 'page');
	const fit = fitSlideOnSheet(1280, 720, 1344, 816, 'page');
	assert.equal(one.length, 1);
	assert.ok(Math.abs(one[0].x - fit.x) < 1e-6 && Math.abs(one[0].w - fit.w) < 1e-6);
	assert.deepEqual(nUpGrid(4, 1344, 816, 1280, 720), { cols: 2, rows: 2 });
	for (const c of nUpCells(1280, 720, 1344, 816, 4, 'page')) {
		assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= 1344 + 1e-3 && c.y + c.h <= 816 + 1e-3);
	}
});

test('handoutRegions bands the slide over its notes, both inside the sheet', () => {
	const { slide, notes } = handoutRegions(1280, 720, 816, 1056, 'page');
	assert.ok(notes.y >= slide.y + slide.h - 1e-3); // notes below the slide
	assert.ok(notes.y + notes.h <= 1056 - PRINT_SAFE_PX + 1e-3); // inside the safe margin
});

test('buildPrintCss emits the paper @page keyword + a fitted zoom', () => {
	const css = buildPrintCss(1280, 720, { paper: 'letter', orientation: 'landscape', fit: 'page' });
	assert.match(css, /@page\{size:letter landscape;margin:9mm;\}/);
	assert.match(css, /zoom:0\.\d+/); // scaled to fit, floored below 1
});

test('buildPrintCss fluid: each slide takes the page width, block flow, no fixed zoom (the WebKitGTK print)', () => {
	const fixed = buildPrintCss(1280, 720, {});
	const fluid = buildPrintCss(1280, 720, { fluid: true });
	assert.equal(buildPrintCss(1280, 720, { fluid: false }), fixed, 'off by default: the zoom print is unchanged');
	assert.match(fluid, /@page\{size:legal landscape;margin:9mm;\}/);
	assert.match(fluid, /\.lattice\{[^}]*display:block!important/, 'block flow: WebKitGTK breaks no page between flex items');
	assert.doesNotMatch(fluid, /display:flex/);
	assert.match(fluid, /zoom:1!important/);
	assert.match(fluid, /aspect-ratio:1280\/720!important/);
	// The slide's 1% follows the printed box: registered, so it resolves to px on the slide itself.
	assert.match(fluid, /@property --_sec-1cqi\{syntax:'<length>';inherits:true;initial-value:0px;\}/);
	assert.match(fluid, /--_sec-1cqi:1cqi!important;--_sec-1cqh:calc\(1cqi \* 0\.562500\)!important/);
	assert.match(fluid, /container-type:inline-size!important/);
	assert.match(fluid, /\.lattice \*,\.lattice \*::before,\.lattice \*::after\{filter:none!important;/, 'WebKitGTK prints a filtered box black');
	// Legal landscape is 816px tall: the widest 16:9 slide whose height fits inside the 9mm margins.
	const cap = Math.floor(((816 - 2 * PRINT_SAFE_PX - 2) * 1280) / 720);
	assert.match(fluid, new RegExp(`width:min\\(100%,${cap}px\\)!important`));
	assert.match(fluid, new RegExp(`padding-inline:max\\(0px,calc\\(\\(100% - ${cap}px\\) / 2\\)\\)!important`));
	assert.doesNotMatch(fluid.replace(/margin:0!important|margin:0;|margin:9mm/g, ''), /margin/, 'no margin past the resets (HARD RULE #20)');
});

test('buildPrintCss fluid keeps the engine design unit on a canvas wider than 16:9, and nested sections inherit it', () => {
	const { SIZES, wideFactor } = require('../../../lib/core/sizes.js');
	for (const geo of Object.values(SIZES)) {
		const w = parseFloat(geo.width);
		const h = parseFloat(geo.height);
		assert.equal(printWideFactor(w, h), wideFactor(w, h), `${w}x${h}: printWideFactor follows sizes.wideFactor`);
	}
	const wide = buildPrintCss(1560, 720, { fluid: true });
	const f = wideFactor(1560, 720);
	assert.ok(f < 1);
	assert.match(wide, new RegExp(`--_sec-1cqi:calc\\(1cqi \\* ${f}\\)!important`), 'the 1% of a 16:9 canvas of this height');
	assert.match(wide, /--_wide-gutter:calc\(1cqi \* [\d.]+\)!important/);
	assert.match(wide, /@property --_wide-gutter\{/);
	assert.match(wide, /\.lattice>section section\{--_sec-1cqi:inherit!important;--_sec-1cqh:inherit!important;--_wide-gutter:inherit!important;\}/);
	const hd = buildPrintCss(1280, 720, { fluid: true });
	assert.doesNotMatch(hd, /--_wide-gutter/, '16:9 has no gutter');
	assert.match(hd, /\.lattice>section section\{--_sec-1cqi:inherit!important;--_sec-1cqh:inherit!important;\}/);
});
