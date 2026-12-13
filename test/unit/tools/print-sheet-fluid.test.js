// The Linux desktop app's print CSS (docs/src/components/studio/print-sheet-fluid.mjs): WebKitGTK ignores `@page`, so
// each slide takes the page width and the slide's own 1% follows it (#4138).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PRINT_SAFE_PX } = require('../../../lib/core/print-sheet.mjs');
const { buildFluidPrintCss, printWideFactor } = require('../../../docs/src/components/studio/print-sheet-fluid.mjs');

test('buildFluidPrintCss: each slide takes the page width, block flow, no fixed zoom (the WebKitGTK print)', () => {
	const fluid = buildFluidPrintCss(1280, 720, {});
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

test('buildFluidPrintCss keeps the engine design unit on a canvas wider than 16:9, and nested sections inherit it', () => {
	const { SIZES, wideFactor } = require('../../../lib/core/sizes.js');
	for (const geo of Object.values(SIZES)) {
		const w = parseFloat(geo.width);
		const h = parseFloat(geo.height);
		assert.equal(printWideFactor(w, h), wideFactor(w, h), `${w}x${h}: printWideFactor follows sizes.wideFactor`);
	}
	const wide = buildFluidPrintCss(1560, 720, {});
	const f = wideFactor(1560, 720);
	assert.ok(f < 1);
	assert.match(wide, new RegExp(`--_sec-1cqi:calc\\(1cqi \\* ${f}\\)!important`), 'the 1% of a 16:9 canvas of this height');
	assert.match(wide, /--_wide-gutter:calc\(1cqi \* [\d.]+\)!important/);
	assert.match(wide, /@property --_wide-gutter\{/);
	assert.match(wide, /\.lattice>section section\{--_sec-1cqi:inherit!important;--_sec-1cqh:inherit!important;--_wide-gutter:inherit!important;\}/);
	const hd = buildFluidPrintCss(1280, 720, {});
	assert.doesNotMatch(hd, /--_wide-gutter/, '16:9 has no gutter');
	assert.match(hd, /\.lattice>section section\{--_sec-1cqi:inherit!important;--_sec-1cqh:inherit!important;\}/);
});
