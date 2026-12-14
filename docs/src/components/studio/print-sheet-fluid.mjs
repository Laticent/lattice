// The print CSS for an engine that ignores `@page`: WebKitGTK, the Linux desktop app's engine.
// Split from print-sheet.mjs so only the Print drawer, which loads on demand, carries it: the
// shared module sits in the playground's and the Studio's startup bundle (#4138, +398 B gz).
// Same contract as lib/core/print-sheet.mjs: pure ESM, no DOM. It lives beside its one user (the
// structure gate's single-consumer rule).

import { PRINT_SAFE_PX, resolvePrintSheet } from '../../../../lib/core/print-sheet.mjs';

/** `buildPrintCss` for WebKitGTK: the same `@page`, then the fluid rules below. */
export function buildFluidPrintCss(gw, gh, opts) {
	const { paper, orientation, pageW, pageH } = resolvePrintSheet(gw, gh, opts || {});
	return `@page{size:${paper} ${orientation};margin:9mm;}` + fluidPrintRules(gw, gh, pageW, pageH);
}

// The fluid print rules — for an engine that ignores `@page` size and margin and lays the page out
// on whatever paper its print dialog holds: WebKitGTK, the Linux desktop app's engine (2.52,
// 2026-12-13; engineering/gotchas/browser-engine.md). There the paper is known only at print
// time, so a fixed `zoom` fitted to the drawer's sheet crops the slide the moment the paper
// differs. Instead each slide takes the page's full width and keeps its aspect: the slide is a
// size container, so its `cqi`/`cqh` type and geometry scale with it. Capped at the width whose
// height still fits the sheet, centered by padding (no margin, HARD RULE #20). `.lattice` is a
// plain block, because WebKitGTK does not break pages between flex or grid items: slides ran
// together across pages. The desktop app sets the dialog's paper and its 9mm margins itself
// (desktop/src-tauri/src/lib.rs `print_sheet`), since this engine reads neither from the CSS.
//
// The slide's own 1% (`--_sec-1cqi`, `--_sec-1cqh`) is a pixel stamp the engine and runtime write for
// the on-screen box (lib/engine/css.js geometryVarsCss), and every type token and spacing step is
// built from it, so on a narrower page the text kept its screen size and spilled out of the slide.
// Here `.lattice` is the size container and the two stamps are re-declared as `1cqi` of it, the
// slide's own width. They are registered lengths (`@property`), so each resolves to pixels ON THE
// SLIDE and descendants inherit that number; an unregistered `1cqi` would resolve again inside
// every nested container a component declares.
//
// No CSS filter survives either: WebKitGTK's print path paints every filtered box solid black
// (blur, grayscale, saturate, brightness, drop-shadow alike, 2.52 under Xvfb). The finish's clear
// layer (a canvas panel with a blurred edge, base.finish.css) turned each dark slide's backdrop
// black and left a white corner on the first page. Unfiltered, that panel matches the drawer's
// PDF; a filtered logo prints in its own colors.
//
// A canvas wider than 16:9 keeps the engine's design unit: the 1% of a 16:9 canvas of the same
// height, with half the extra width as `--_wide-gutter` (lib/engine/css.js orientationCss), both as
// shares of the printed width. A `<section>` nested inside a slide (bg-image.js and backdrop.js
// accept one) carries its own screen stamp, so it inherits the slide's printed unit instead.
//
// Each slide sits in the middle of its page, as the drawer's preview and PDF place it
// (fitSlideOnSheet). A margin cannot do it: WebKitGTK drops a top margin after a page break, and a
// fixed one pushed slides onto blank pages. So the slide is moved down with a transform, which
// leaves pagination alone, by half the sheet's spare height in the slide's own width units (`cqi`
// of `.lattice`). Measured against the drawer's sheet, it stays centered on any portrait paper
// picked in the dialog (every named GTK paper is portrait, and a landscape setup prints blank).
function fluidPrintRules(gw, gh, pageW, pageH) {
	// The widest slide whose height fits the sheet's printable height (2px guard, as above).
	const capW = Math.floor(((pageH - 2 * PRINT_SAFE_PX - 2) * gw) / gh);
	const contentW = pageW - 2 * PRINT_SAFE_PX;
	const contentH = pageH - 2 * PRINT_SAFE_PX;
	// The slide's width on the sheet, then half the spare height in 1% of it (0.5cqi under, for rounding).
	const slideW = Math.min(contentW, capW);
	const drop = Math.max(0, Number((Math.floor((((contentH / slideW) * 100 - (gh / gw) * 100) / 2) * 100) / 100 - 0.5).toFixed(2)));
	const ratio = (gh / gw).toFixed(6);
	const wf = printWideFactor(gw, gh);
	const unit = wf === 1 ? '1cqi' : `calc(1cqi * ${wf})`;
	const gutter = wf === 1 ? '' : `--_wide-gutter:calc(1cqi * ${Math.round((1 - wf) * 50 * 10000) / 10000})!important;`;
	return (
		"@property --_sec-1cqi{syntax:'<length>';inherits:true;initial-value:0px;}" +
		"@property --_sec-1cqh{syntax:'<length>';inherits:true;initial-value:0px;}" +
		(gutter ? "@property --_wide-gutter{syntax:'<length>';inherits:true;initial-value:0px;}" : '') +
		'@media print{html,body{padding:0;margin:0;background:#fff;}' +
		'.lattice{visibility:visible!important;height:auto!important;overflow:visible!important;filter:none!important;' +
		`display:block!important;padding-inline:max(0px,calc((100% - ${capW}px) / 2))!important;container-type:inline-size!important;}` +
		`.lattice>section{--_sec-1cqi:${unit}!important;--_sec-1cqh:calc(1cqi * ${ratio})!important;${gutter}` +
		`content-visibility:visible!important;transform:${drop > 0 ? `translateY(calc(1cqi * ${drop}))` : 'none'}!important;margin:0!important;zoom:1!important;` +
		`width:min(100%,${capW}px)!important;height:auto!important;aspect-ratio:${gw}/${gh}!important;` +
		'box-shadow:none!important;outline:none!important;break-after:page;break-inside:avoid;}' +
		'.lattice>section:last-child{break-after:auto;}' +
		`.lattice>section section{--_sec-1cqi:inherit!important;--_sec-1cqh:inherit!important;${gutter ? '--_wide-gutter:inherit!important;' : ''}}` +
		'.lattice *,.lattice *::before,.lattice *::after{filter:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;}}'
	);
}

// The engine's wide-canvas factor, `wideFactor` in lib/core/sizes.js (CommonJS, so not imported
// into this dependency-free module); test/unit/core/print-sheet.test.js holds the two equal.
export function printWideFactor(width, height) {
	if (!(width > 0 && height > 0)) return 1;
	const f = 16 / 9 / (width / height);
	return f < 0.995 ? Math.round(f * 10000) / 10000 : 1;
}
