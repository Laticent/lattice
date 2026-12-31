const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
// A real matcher for the one arm that asks WHICH SLIDES a selector reaches. Hand-parsing
// `:where(:not(a):not(b), c, d)` was tried first and got it wrong twice — the browser's own
// matcher is the only honest judge of a selector, and this file already ships jsdom.
const { JSDOM } = require('jsdom');
const {
	buildPlayerHtml,
	fileToDataUri,
	subsetEmbeddedFonts,
	collectBaseSelectors,
	prunePlayerCss,
	prunePlayerFontFaces,
	normalizeFamily,
} = require('../../../lib/export/html-player.js');
const { READ_ALONG_VERSION, parseEnvelope } = require('../../../lib/core/feybon-doc.js');

// `minifyCss` moved to the pure player-core (ESM) when the assembler was extracted
// (2026-07-08-studio-html-player-export.md, P1). Loaded via dynamic import before the
// suite runs — the adapter no longer re-exports it (a CJS module can't sync-forward an
// ESM binding), so the tests read it from its new home.
let minifyCss;
let resolveLightDark;
let themeDualMode;
let playerCss;
let playerJs;
let resolveCanvas;
let hoistInlineLightDark;
let hoistRuleLightDark;
let dropUnusedMarksRules;
test.before(async () => {
	({ minifyCss, resolveLightDark, themeDualMode, playerCss, playerJs, resolveCanvas, hoistInlineLightDark, hoistRuleLightDark, dropUnusedMarksRules } =
		await import('../../../lib/export/player-core.mjs'));
});

test('minifyCss never collapses a descendant combinator into a compound', () => {
	// Whitespace to the LEFT of a `:` is a descendant combinator wherever the colon opens a
	// pseudo, and tightening it re-means the selector into a compound that can never match —
	// silently, because the output is still valid CSS. 59 rules in dist/feybon.css were
	// re-meant this way, so they did not apply in ANY exported player: the code/pre chip
	// inside a section, list styling on cards-grid / cards-stack / closing, and the
	// split-panel chrome ink, which is how a `watermark` slide's running header ended up
	// painting the canvas's muted ink on the accent rail at 1.45:1 (#1642). The CSS prune
	// then dropped them as unused — correctly, since by then they matched nothing.
	assert.equal(minifyCss('section.split-panel.watermark :is(header, footer) { color: red; }'), 'section.split-panel.watermark :is(header,footer){color:red}');
	assert.equal(minifyCss('.a :not(.b){color:red}'), '.a :not(.b){color:red}');
	assert.equal(minifyCss('.a ::before{color:red}'), '.a ::before{color:red}');
	// A compound that was ALREADY compound stays compound — the gap is what carries meaning.
	assert.equal(minifyCss('.a:hover{color:red}'), '.a:hover{color:red}');
	// The right side of a `:` still tightens, in declarations and in at-rule preludes alike.
	assert.equal(minifyCss('@media (min-width: 100px){a{color: red}}'), '@media (min-width:100px){a{color:red}}');
});

// ── light-dark() → engine-independent dual-mode transform (pure kernel) ──────────
test('resolveLightDark picks the right arm, respecting nested parens and recursion', () => {
	// Top-level comma only — a var() fallback's own comma must NOT split the pair.
	assert.equal(resolveLightDark('--x:light-dark(var(--a,#fff), #000)', 0), '--x:var(--a,#fff)');
	assert.equal(resolveLightDark('--x:light-dark(var(--a,#fff), #000)', 1), '--x:#000');
	// Multiple pairs in one string, both resolved.
	assert.equal(resolveLightDark('a light-dark(1,2) b light-dark(3,4)', 1), 'a 2 b 4');
	// Single-argument form maps to both sides.
	assert.equal(resolveLightDark('light-dark(red)', 0), 'red');
	assert.equal(resolveLightDark('light-dark(red)', 1), 'red');
	// A nested light-dark inside the chosen arm is resolved too.
	assert.equal(resolveLightDark('light-dark(light-dark(a,b), c)', 0), 'a');
	// No light-dark → untouched.
	assert.equal(resolveLightDark('color:var(--x,#fff)', 0), 'color:var(--x,#fff)');
});

test('resolveLightDark never rewrites light-dark() inside a string, url(), or comment', () => {
	// A content string that literally contains the token text must survive verbatim.
	assert.equal(resolveLightDark('content:"light-dark(a,b)"', 0), 'content:"light-dark(a,b)"');
	assert.equal(resolveLightDark("content:'light-dark(a,b)'", 1), "content:'light-dark(a,b)'");
	// A data-URI (url()) is opaque — even an unbalanced-looking paren inside must not
	// derail the scanner into rewriting the real token that follows.
	assert.equal(
		resolveLightDark('background:url("data:image/svg+xml,light-dark(x,y)");--t:light-dark(#fff,#000)', 1),
		'background:url("data:image/svg+xml,light-dark(x,y)");--t:#000',
	);
	// A comment with an UNBALANCED paren must not run the paren scanner off the end and
	// corrupt the real declaration after it.
	assert.equal(resolveLightDark('/* light-dark(a */--t:light-dark(#fff,#000)', 0), '/* light-dark(a */--t:#fff');
});

test('themeDualMode splits a light base + a dark override, FLATTENING var() indirection to literals', () => {
	// --bg's dark arm is `var(--scheme-dark-bg)` → must be FLATTENED to the literal
	// #001D33 (the on-device fix: an older WebKit couldn't resolve a custom property
	// pointing at another custom property across <style> blocks, leaving --bg unset →
	// white). --code's dark arm is `var(--accent)` → must be KEPT as a var, because
	// --accent is itself a dark token redefined in this same block (flattening it would
	// wrongly pin the LIGHT accent).
	const css = ':root{--scheme-dark-bg:#001D33;--brand:#4338ca;--bg: light-dark(#FFFFFF, var(--scheme-dark-bg)); --accent: light-dark(var(--brand), #82C8E5); --code: light-dark(#006599, var(--accent))}';
	const { base, darkBlock } = themeDualMode(css);
	assert.doesNotMatch(base, /light-dark\(/, 'no light-dark() survives in the base');
	assert.match(base, /--bg: #FFFFFF/);
	const attrRule = darkBlock.split('@media')[0];
	assert.match(attrRule, /--bg:#001D33/, 'cross-block var(--scheme-dark-bg) is flattened to its literal');
	assert.doesNotMatch(attrRule, /var\(--scheme-dark/, 'no var(--scheme-dark-*) indirection remains');
	assert.match(attrRule, /--accent:#82C8E5/, 'the accent dark arm is its literal');
	assert.match(attrRule, /--code:var\(--accent\)/, 'a var() pointing at a same-block dark token is KEPT (resolves within the dark block)');
	// The tokens are set on :root AND directly on the slide sections (belt-and-suspenders
	// for an engine that repaints :root but doesn't re-propagate to deep section subtrees).
	assert.match(attrRule, /:root\[data-lp-scheme=dark\],:root\[data-lp-scheme=dark\] section\[data-feybon-slide\]:not\(\.dark\):not\(\.light\):not\(\.color-light\):not\(\.cover-light\):not\(\.print\)\{/, 'the dark tokens are set on :root AND directly on every UNPINNED slide section');
	// The @media block is the SYSTEM-scheme rule (a deck exported with the author's
	// 'system' choice follows the receiver's OS). It keys on =system — NOT :not([=light]) —
	// so a pinned light/dark export is never touched by the receiver's OS. Note the space
	// after @media for old parsers.
	assert.match(darkBlock, /@media \(prefers-color-scheme:dark\)\{:root\[data-lp-scheme=system\],:root\[data-lp-scheme=system\] section\[data-feybon-slide\]:not\(\.dark\)[^{]*\{--bg:#001D33/);
});

test('themeDualMode flattens a MULTI-HOP var chain to a literal (no residual cross-block indirection)', () => {
	// --on-accent's dark arm is var(--bg-inverse), which is var(--brand-canvas),
	// which is a literal — a two-hop chain. The whole chain must collapse to the literal
	// so no surface token depends on cross-block var resolution (the on-device failure).
	const css =
		':root{--brand-canvas:#0A1628;--bg-inverse:var(--brand-canvas);' +
		'--on-accent:light-dark(#FFF, var(--bg-inverse,#000));' +
		'--accent:light-dark(#4338ca,#82C8E5);--code:light-dark(#069, var(--accent))}';
	const attr = themeDualMode(css).darkBlock.split('@media')[0];
	assert.match(attr, /--on-accent:#0A1628/, 'the two-hop chain resolves to the final literal');
	assert.doesNotMatch(attr, /var\(--bg-inverse|var\(--brand-canvas/, 'no intermediate var indirection remains');
	assert.match(attr, /--code:var\(--accent\)/, 'a same-block dark token ref is still kept (cycle-safe, block-local)');
});

test('themeDualMode flattens against `:root` ONLY — a layout-scoped decl never wins (#1637)', () => {
	// The bug this pins: the flatten map was built by scanning the whole sheet, last
	// declaration wins, and the last `--bg-inverse` in the real bundle is
	// `section.print`'s. `--on-accent` then flattened its dark arm to the print band's ink
	// and `examples/accent-on-accent.md` shipped its headline at 1.24:1 on the accent rail.
	// The layout declaration is LAST here on purpose — that is what made it win.
	const css =
		':root{--brand-canvas:#0A1628;--bg-inverse:var(--brand-canvas);' +
		'--on-accent:light-dark(#FFF, var(--bg-inverse,#000))}' +
		'section.print{--bg-inverse:#ECECEC}';
	const attr = themeDualMode(css).darkBlock.split('@media')[0];
	assert.match(attr, /--on-accent:#0A1628/, "the theme's :root value wins, not the print band's");
	assert.doesNotMatch(attr, /#ECECEC/, 'the layout-scoped declaration is not in the flatten map at all');
	// And the light BASE is untouched either way — only the dark arm was ever at risk.
	assert.match(themeDualMode(css).base, /section\.print\{--bg-inverse:#ECECEC\}/);
});

// The hole `themeDualMode` could not see: it only ever read <style> BLOCKS, and two chart
// layouts write their gradient stops as an inline `style` ATTRIBUTE. Those shipped with
// `light-dark()` intact, so the fill was decided by the element's `color-scheme` while the
// page was decided by `data-lp-scheme` — the same two signals agreeing only because the
// player's script writes an inline color-scheme onto <html>. Reported from a real iPad:
// gantt bars and state-chart nodes dark on a light page.
// The restore-to-light selector the player emits for each pin, spelled out rather than
// imported from player-core: an expectation derived from the code under test follows that
// code anywhere it goes.
//
// THE CARVE-OUT DIFFERS BY PIN, and that asymmetry is the assertion. The engine's force-dark
// set is `section:is(.title, .closing):not(.print)` PLUS `section.divider:not(.light):not(.print)`,
// so which slides must NOT restore depends on the pin doing the restoring:
//   · `.light`       — a `divider light` is the bright variant, genuinely light, so it restores.
//                      Only the bookends are held back.
//   · `.color-light` — `divider:not(.light)` still matches, so a `divider color-light` is a dark
//                      panel and must be held back too.
//   · `.print`       — nothing is held back; a printed panel IS paper.
// Spelling `.color-light` the same as `.light` left a 1.61:1 divider in the player's dark
// scheme — 11.29:1 once carved out.
//
// THE PRECONDITION TOOK TWO TRIES TO STATE, and both wrong versions are worth recording.
// The first said "on any `color-mode: light` deck" — the one deck mode that is IMMUNE, because
// there `applyDeckMode` strips the class when the viewer picks dark AND the export bakes
// `data-lp-scheme="light"`. The second narrowed it to a deck with no deck-wide `color-mode:`
// at all, which excluded the worse case.
//
// What actually reaches it: a slide carrying `color-light` as a PER-SLIDE class on any deck
// whose mode is not `light`.
//   · `color-mode: dark`      — `pinsOpposite` skips a slide that pins the opposite scheme, so
//                               the class is never stripped, and the export bakes `dark`. The
//                               defect is in the as-exported bytes, with no interaction at all.
//   · `system` / `inherited`  — `deckModeClass` is empty for these, so nothing manages the
//                               class; reachable with JavaScript switched off.
// `lint:deck` warns about that spelling, which is a fair reason to call the case rare and no
// reason at all to describe it wrongly — twice.
const restoreSel = (pin) => {
	if (pin === '.print') return `section[data-feybon-slide]${pin}`;
	const carve = pin === '.light'
		? ':not(.title):not(.closing)'
		: ':not(.title):not(.closing):not(.divider)';
	return `section[data-feybon-slide]${pin}${carve}`;
};

test('hoistInlineLightDark collapses an inline style to its light arm and re-applies the dark one', () => {
	const { JSDOM } = require('jsdom');
	const dom = new JSDOM(
		'<svg><defs><linearGradient><stop style="stop-color:light-dark(color-mix(in oklab, var(--h) var(--top-l), var(--bg)),color-mix(in oklab, var(--h) var(--top-d), black))"/></linearGradient></defs></svg>',
	);
	const css = hoistInlineLightDark(dom.window.document);
	const stop = dom.window.document.querySelector('stop');
	// The BASE is now scheme-free — the light arm, inline, where its own tokens still resolve.
	assert.equal(stop.getAttribute('style'), 'stop-color:color-mix(in oklab, var(--h) var(--top-l), var(--bg))');
	assert.match(stop.getAttribute('class'), /lp-sd-0/);
	// The dark arm comes back as scoped rules, `!important` because it competes with the
	// element's own inline style, which nothing else can outrank.
	assert.match(css, /:root\[data-lp-scheme=dark\] \.lp-sd-0\{stop-color:color-mix\(in oklab, var\(--h\) var\(--top-d\), black\)!important\}/);
	// Every scope the token block carries: the viewer's choice, a pinned-dark slide in ANY
	// scheme, the no-JS system fallback, and the restore for a slide pinned light or to print.
	assert.match(css, /section\[data-feybon-slide\]\.dark:not\(\.print\):not\(\.light\):not\(\.color-light\):not\(\.cover-light\) \.lp-sd-0\{/);
	assert.match(css, /@media \(prefers-color-scheme:dark\)\{:root\[data-lp-scheme=system\] \.lp-sd-0\{/);
	for (const pin of ['.light', '.color-light', '.print']) {
		assert.ok(
			css.includes(`:root[data-lp-scheme=dark] ${restoreSel(pin)} .lp-sd-0{stop-color:color-mix(in oklab, var(--h) var(--top-l), var(--bg))!important}`),
			`a slide pinned ${pin} keeps the light arm while the player is dark`,
		);
	}
});

test('hoistInlineLightDark leaves a document with no inline light-dark() untouched', () => {
	const { JSDOM } = require('jsdom');
	const dom = new JSDOM('<p style="color:red">x</p><div>y</div>');
	assert.equal(hoistInlineLightDark(dom.window.document), '');
	assert.equal(dom.window.document.querySelector('p').getAttribute('style'), 'color:red');
	assert.equal(dom.window.document.querySelector('p').getAttribute('class'), null, 'and marks nothing');
});

test('hoistInlineLightDark dedupes identical pairs onto one class', () => {
	const { JSDOM } = require('jsdom');
	const dom = new JSDOM(
		'<i style="fill:light-dark(#fff,#000)"></i><b style="fill:light-dark(#fff,#000)"></b><u style="fill:light-dark(#eee,#111)"></u>',
	);
	const css = hoistInlineLightDark(dom.window.document);
	const doc = dom.window.document;
	assert.equal(doc.querySelector('i').getAttribute('class'), doc.querySelector('b').getAttribute('class'));
	assert.notEqual(doc.querySelector('i').getAttribute('class'), doc.querySelector('u').getAttribute('class'));
	assert.equal((css.match(/:root\[data-lp-scheme=dark\] \.lp-sd-\d\{/g) || []).length, 2, 'one rule per distinct pair');
});

// ── light-dark() in a REAL property of a rule (#1645) ───────────────────────────
// The third sink. `themeDualMode` rebuilds dark from CUSTOM-PROPERTY declarations only and
// the base is everything collapsed to the light arm, so a pair in `box-shadow` / `fill` /
// `background-image` kept light and lost dark with nothing to restore it.

// The chart-finish rules repaint through light-dark(), so every one the deck cannot use would
// be copied into #feybon-dual-mode once per scheme scope. They go first, and nothing else moves.
test('dropUnusedMarksRules cuts the finish rules the deck cannot use, byte for byte', () => {
	const css = [
		'/* c */ .a{x:1}',
		'section.chart-finish-tone :where(.m), figure.chart-finish-tone :where(.m) { fill: light-dark(red, blue) }',
		'@supports (color: oklch(from red l c h)) { section.chart-finish-tone .z { color: red } }',
		'@media screen { }',
		'section.chart-finish-pigment :where(:is(.k, .j)) { content: "}" }',
		'.b{z:2}',
	].join('\n');
	// Only the pigment rule matches; the tone rule, and the @supports group it emptied, go.
	assert.equal(
		dropUnusedMarksRules(css, (sel) => sel.includes('.k')),
		'/* c */ .a{x:1}\n@media screen { }\nsection.chart-finish-pigment :where(:is(.k, .j)) { content: "}" }\n.b{z:2}',
	);
	// A selector the host cannot test is kept, and a sheet with no finish rule is returned as is.
	assert.equal(dropUnusedMarksRules(css, () => { throw new Error('unsupported'); }), css);
	const plain = '.marks-tonal{a:1}';
	assert.equal(dropUnusedMarksRules(plain, () => false), plain);
});

// Checker findings: the prelude runs from the last `}`, so a comment in front of a rule rode
// in its selector. A comment naming a finish class made a plain rule a candidate (and cut it),
// and a comma in one split off a selector that threw and kept a finish rule on doubt. And
// `\b` matched after a hyphen, so a class merely ending in a finish name was a candidate.
test('dropUnusedMarksRules reads a selector without its comment, and a finish class whole', () => {
	const noMatch = (sel) => {
		if (/[^\w\s.:()[\]="*>-]/.test(sel)) throw new Error(`unparseable: ${sel}`);
		return false;
	};
	assert.equal(dropUnusedMarksRules('/* like .chart-finish-tone */ .lp-state{color:red}', noMatch), '/* like .chart-finish-tone */ .lp-state{color:red}');
	assert.equal(dropUnusedMarksRules('/* a, b */ section.chart-finish-tone .m{fill:red}', noMatch), '');
	const custom = '.my-chart-finish-tone{a:1}';
	assert.equal(dropUnusedMarksRules(custom, () => false), custom);
});

test('hoistRuleLightDark routes a real-property pair through a private token, in place', () => {
	const { css, darkBlock } = hoistRuleLightDark('.card{color:red;box-shadow:0 1px light-dark(#eee,#111)}');
	// The declaration does not move and does not change property — only its VALUE gains an
	// indirection, with the LIGHT-resolved whole value as the var() fallback, so light mode
	// reads no token at all. The whole value, not just the pair: the two arms of a `box-shadow`
	// can differ in layer count and geometry, not only in color.
	assert.match(css, /\.card\{color:red;box-shadow:var\(--lp-ld-0-0,0 1px #eee\)\}/);
	assert.match(darkBlock, /:root\[data-lp-scheme=dark\] \.card\{--lp-ld-0-0:0 1px #111\}/);
	// Untouched: a `:root` token is themeDualMode's job, not this one's.
	assert.equal(hoistRuleLightDark(':root{--x:light-dark(#eee,#111)}').darkBlock, '');
	// A token declared anywhere ELSE is this one's: the flat `:root` block cannot beat it.
	const local = hoistRuleLightDark('.card{--x:light-dark(#eee,#111)}');
	assert.match(local.css, /\.card\{--x:var\(--lp-ld-0-0,#eee\)\}/);
	assert.match(local.darkBlock, /:root\[data-lp-scheme=dark\] \.card\{--lp-ld-0-0:#111\}/);
});

test('themeDualMode switches a layout-scoped token on its own element', () => {
	// The heatmap shape: the theme sets the hue at `:root`, the layout mixes a pole from it
	// on its own section. Hoisted onto `:root`, the dark pole lost to the section's light base,
	// and the ramp's top steps printed their dark-canvas ink on a light-canvas fill (2.1:1).
	const css = ':root{--hue:light-dark(#2E7AAE,#5AA0D0)}'
		+ 'section.heatmap{--pole:light-dark(var(--hue),color-mix(in oklab,var(--hue) 50%,white))}';
	const { base, darkBlock } = themeDualMode(css);
	assert.doesNotMatch(base, /light-dark\(/);
	assert.match(base, /section\.heatmap\{--pole:var\(--lp-ld-0-0,var\(--hue\)\)\}/);
	assert.match(darkBlock, /:root\[data-lp-scheme=dark\] section\.heatmap\{--lp-ld-0-0:color-mix\(in oklab,var\(--hue\) 50%,white\)\}/);
	// And it is NOT also hoisted onto `:root`, where it would define --pole everywhere in dark.
	assert.doesNotMatch(darkBlock, /(^|[{;])--pole:/);
});

test('themeDualMode gives no dark copies to a layout token the deck never renders', () => {
	const css = 'section.used{--a:light-dark(#fff,#000)}section.unused{--b:light-dark(#fff,#000)}'
		+ 'section.unused:hover{--c:light-dark(#fff,#000)}';
	const { base, darkBlock } = themeDualMode(css, { matches: (sel) => sel === 'section.used' });
	assert.match(darkBlock, /section\.used\{--lp-ld-\d+-0:#000\}/);
	assert.doesNotMatch(darkBlock, /section\.unused\{/, 'an unrendered rule gets no copies');
	assert.match(base, /section\.unused\{--b:#fff\}/, 'and its base is the light arm, as before');
	assert.doesNotMatch(darkBlock, /--b:#000/, 'nor does it fall back to the :root block');
	// A selector the static DOM cannot answer is kept on doubt.
	assert.match(darkBlock, /section\.unused:hover\{--lp-ld-\d+-0:#000\}/);
});

test('themeDualMode gives no dark copies to a real-property pair the deck never renders', () => {
	// A chart finish's placing rule writes the pair straight into `fill` (css-architecture §4.1). In a deck with no pie,
	// its wedge rule matches nothing, so it keeps its light arm and takes no scoped copies.
	const css = 'section.used .mark{fill:light-dark(#fff,#000)}section.unused .wedge{fill:light-dark(#eee,#111)}'
		+ 'section.unused .wedge:hover{fill:light-dark(#ddd,#222)}';
	const { base, darkBlock } = themeDualMode(css, { matches: (sel) => sel === 'section.used .mark' });
	assert.match(base, /section\.used \.mark\{fill:var\(--lp-ld-\d+-0,#fff\)\}/);
	assert.match(darkBlock, /section\.used \.mark\{--lp-ld-\d+-0:#000\}/);
	assert.doesNotMatch(darkBlock, /section\.unused \.wedge\{/, 'an unrendered rule gets no copies');
	assert.match(base, /section\.unused \.wedge\{fill:#eee\}/, 'and its base is the light arm');
	// A selector the static DOM cannot answer is kept on doubt.
	assert.match(darkBlock, /section\.unused \.wedge:hover\{--lp-ld-\d+-0:#222\}/);
});

test('themeDualMode falls back to the :root block for a token pair the in-place route cannot scope', () => {
	// Three shapes from review, each of which kept its dark arm before the in-place route existed.
	const darkOf = (css) => themeDualMode(css).darkBlock;
	// A statement at-rule ahead of the rule used to ride into its prelude and hide it.
	assert.match(darkOf('@layer a,b;section.x{--t:light-dark(#fff,#000)}'), /section\.x\{--lp-ld-0-0:#000\}/);
	// A selector naming the root cannot be re-scoped under `:root[data-lp-scheme=dark]`.
	for (const sel of ['html', ':where(:root)', ':root section']) {
		const dark = darkOf(`${sel}{--t:light-dark(#fff,#000)}`);
		assert.match(dark, /--t:#000/, sel);
		assert.doesNotMatch(dark, /--lp-ld-/, sel);
	}
	// A rule the walk does not enter keeps its pair for the flat block.
	assert.match(darkOf('@starting-style{section.x{--t:light-dark(#fff,#000)}}'), /--t:#000/);
});

test('themeDualMode lets a later plain :root declaration override an earlier pair, as the cascade does', () => {
	// onyx curates `--on-pass-mark: light-dark(#FFFFFF, #FFFFFF)`; a11y-base, which extends it,
	// re-declares `--on-pass-mark: var(--on-mark)` with the one a11y ink. A pair-only scan kept
	// onyx's white on the dark scope, where the browser shows #1A1A1A (#3312).
	const css = ':root{--on-mark:light-dark(#FFFFFF,#1A1A1A);--on-pass-mark:light-dark(#FFFFFF,#FFFFFF)}'
		+ ':root{--on-pass-mark:var(--on-mark)}';
	const { darkBlock } = themeDualMode(css);
	assert.match(darkBlock, /--on-mark:#1A1A1A/);
	assert.match(darkBlock, /--on-pass-mark:var\(--on-mark\)/, darkBlock.slice(0, 300));
	assert.doesNotMatch(darkBlock, /--on-pass-mark:#FFFFFF/);
	// A later declaration that is NOT at :root does not override a root pair.
	const scoped = themeDualMode(':root{--x:light-dark(#111,#eee)}.card{--x:red}').darkBlock;
	assert.match(scoped, /--x:#eee/);
});

test('themeDualMode keeps the @supports light-dark() feature probe and flattens every declaration', () => {
	// The picked-ink guard tests a relative color over `light-dark(red, red)`. In the player that is a
	// feature probe: an engine without light-dark() reads it as false and takes the plain ink. Chromium
	// 119-122 have relative color but no light-dark() and crash on a relative color over color-mix(),
	// so flattening the probe to `red` handed them the crash (#3312).
	const guard = '@supports (color:color(from light-dark(red,red) xyz-d65 x y z))';
	const { base, darkBlock } = themeDualMode(`${guard}{.n{fill:light-dark(#fff,#000)}} :root{--a:light-dark(#111,#eee)}`);
	assert.ok(base.includes(guard), base);
	assert.match(darkBlock, /@supports \(color:color\(from light-dark\(red,red\) xyz-d65 x y z\)\)\{/, darkBlock.slice(0, 400));
	// A COMMENT that mentions @supports protects nothing: `[^{]*` ran past the comment, a `;` and a `}`
	// and shielded a real declaration, which then shipped as light-dark() with no dark arm (#3312 review).
	const commented = themeDualMode(':root{/* uses @supports */ --x: light-dark(#111,#eee)} .a{color:red}');
	assert.doesNotMatch(commented.base, /light-dark\(/, commented.base);
	assert.match(commented.darkBlock, /--x:#eee/);
	// A `/*` inside a string is not a comment: the probe swap runs on masked text, so it neither cuts
	// the string nor the rules between it and a later real comment.
	const stringy = themeDualMode(`.q{content:"/*"} ${guard}{.n{fill:light-dark(#fff,#000)}} /* note */ :root{--y:light-dark(#111,#eee)}`);
	assert.match(stringy.base, /content:"\/\*"/, stringy.base);
	assert.ok(stringy.base.includes(guard), stringy.base);
	assert.match(stringy.darkBlock, /--y:#eee/);
	// Everywhere else, no light-dark() survives.
	const strip = (css) => css.replace(/@supports[^{};]*\{/g, '');
	assert.doesNotMatch(strip(base), /light-dark\(/, base);
	assert.doesNotMatch(strip(darkBlock), /light-dark\(/, darkBlock.slice(0, 400));
});

test('hoistRuleLightDark keeps a declaration\'s !important OUTSIDE the var() fallback', () => {
	// `fill: light-dark(a, b) !important` is what every marks rule is. With the flag left inside
	// the fallback (`var(--lp-ld-0-0,a !important)`) the engine drops the whole declaration at parse time:
	// the rule matched, set nothing, and the player showed the shipped paint under a finished deck's ink
	// (tower share values 2.45:1 on onyx, against 8.33:1 in the HTML export).
	const { css, darkBlock } = hoistRuleLightDark('.m{fill:light-dark(#eee,#111) !important;color:red}');
	assert.match(css, /\.m\{fill:var\(--lp-ld-0-0,#eee\) !important;color:red\}/);
	assert.doesNotMatch(css, /!important\)/, 'no flag inside a var() fallback');
	assert.match(darkBlock, /--lp-ld-0-0:#111\}/);
	// A declaration without the flag is untouched by the change.
	assert.match(hoistRuleLightDark('.m{fill:light-dark(#eee,#111)}').css, /\.m\{fill:var\(--lp-ld-0-0,#eee\)\}/);
});

test('hoistRuleLightDark emits no COPY of the rule — the cascade for that property is untouched', () => {
	// The whole reason for the indirection. A scoped copy (`:root[…=dark] .card{box-shadow:…}`)
	// gains specificity as well as a scheme condition, so every rule that legitimately beat the
	// original by less than the prefix is worth loses to it in dark mode only. Measured on
	// `examples/kanban-chart-redesign.md`: `section.kanban.keyline .kanban-card{box-shadow:none}`
	// is what makes a keyline card FLAT, and a copy under the pinned-dark scope outranked it, so
	// every keyline card came back elevated on a dark slide — a defect the fix would introduce.
	const { darkBlock } = hoistRuleLightDark('.card{box-shadow:0 1px light-dark(#eee,#111)}');
	assert.doesNotMatch(darkBlock, /box-shadow/, 'the scoped rules carry the token, never the property');
});

test('hoistRuleLightDark splices a slide pin INTO a section-subject selector, not above it', () => {
	// `section.title.spectrum::before` has no section ancestor to hang `.dark` on, so a
	// descendant prefix would ask for a section inside a section and match nothing. Same trap
	// one step along: `section.kanban .card` would look for a kanban section nested in a dark one.
	const { darkBlock } = hoistRuleLightDark('section.title.spectrum::before{background:light-dark(#eee,#111)}');
	assert.match(
		darkBlock,
		new RegExp(
			[
				String.raw`section\[data-feybon-slide\]\.dark:not\(\.print\):not\(\.light\):not\(\.color-light\):not\(\.cover-light\)\.title\.spectrum::before`,
				String.raw`section\[data-feybon-slide\]\.dark:not\(\.print\)\.title:not\(\.cover-light\)\.title\.spectrum::before`,
				String.raw`section\[data-feybon-slide\]\.dark:not\(\.print\)\.closing:not\(\.cover-light\)\.title\.spectrum::before\{`,
			].join(','),
		),
		'the pin is spliced into EVERY arm, not just the last — a comma list carries no suffix',
	);
	assert.doesNotMatch(darkBlock, /\.dark:not\(\.light\):not\(\.color-light\):not\(\.print\) section\.title/, 'never a section inside a section');
	// An arm that does NOT open on `section` keeps the descendant form — which is also what
	// themes a figure Read·Article re-hosts outside any section.
	const { darkBlock: descendant } = hoistRuleLightDark('.card{background:light-dark(#eee,#111)}');
	assert.match(
		descendant,
		new RegExp(
			[
				String.raw`section\[data-feybon-slide\]\.dark:not\(\.print\):not\(\.light\):not\(\.color-light\):not\(\.cover-light\) \.card`,
				String.raw`section\[data-feybon-slide\]\.dark:not\(\.print\)\.title:not\(\.cover-light\) \.card`,
				String.raw`section\[data-feybon-slide\]\.dark:not\(\.print\)\.closing:not\(\.cover-light\) \.card\{`,
			].join(','),
		),
		'the descendant form reaches every arm',
	);
});

test('hoistRuleLightDark restores the light arm on a slide pinned against the player scheme', () => {
	const { darkBlock } = hoistRuleLightDark('.card{background:light-dark(#eee,#111)}');
	for (const pin of ['.light', '.color-light', '.print']) {
		assert.ok(
			darkBlock.includes(`:root[data-lp-scheme=dark] ${restoreSel(pin)} .card{--lp-ld-0-0:#eee}`),
			`a ${pin} slide keeps the light arm while the player is dark`,
		);
	}
	// And the no-JS system fallback carries the same pair of rules inside the media query.
	assert.match(darkBlock, /@media \(prefers-color-scheme:dark\)\{:root\[data-lp-scheme=system\] \.card\{--lp-ld-0-0:#111\}\}/);
});

test('hoistRuleLightDark re-emits a conditional rule INSIDE its own at-rule, not hoisted out', () => {
	// Hoisting a conditional rule to top level is the failure mode that would be invisible: it
	// would apply everywhere, always. Nothing in the bundle needs this today — which is exactly
	// why it has to be pinned before something does.
	const { darkBlock } = hoistRuleLightDark('@media print{.card{background:light-dark(#eee,#111)}}');
	assert.match(darkBlock, /^@media print\{:root\[data-lp-scheme=dark\] \.card\{--lp-ld-0-0:#111\}\}/);
	assert.match(darkBlock, /@media print\{@media \(prefers-color-scheme:dark\)\{/, 'the scheme query nests inside the original condition');
});

test('hoistRuleLightDark leaves a one-armed pair, a comment, and a string alone', () => {
	// `light-dark(x)` switches nothing, so it costs no token and no rule.
	assert.equal(hoistRuleLightDark('.card{color:light-dark(red)}').darkBlock, '');
	// A comment between two rules is glued to the front of the next prelude unless it is
	// dropped before the scan — `/* … */ .card` is not a selector, and prefixing it yields one
	// that matches nothing.
	const { darkBlock } = hoistRuleLightDark('/* a light-dark( in prose */\n.card{color:light-dark(red,blue)}');
	assert.match(darkBlock, /:root\[data-lp-scheme=dark\] \.card\{--lp-ld-0-0:blue\}/);
	// A `{`/`;` inside a quoted string must not split a rule or a declaration.
	const quoted = hoistRuleLightDark('.card::after{content:"a;b{c";color:light-dark(red,blue)}');
	assert.match(quoted.css, /content:"a;b\{c"/, 'the string survives the scan verbatim');
	assert.match(quoted.darkBlock, /\.card::after\{--lp-ld-0-0:blue\}/);
});

test('hoistRuleLightDark splits a selector list on TOP-LEVEL commas only', () => {
	// A functional pseudo-class takes a selector list of its own, so a naive `split(',')` makes
	// two invalid arms — and the second silently drops out of the re-scoped rule.
	const { darkBlock } = hoistRuleLightDark(':is(section.kanban, figure.kanban).keyline .card{color:light-dark(red,blue)}');
	assert.match(darkBlock, /^:root\[data-lp-scheme=dark\] :is\(section\.kanban, figure\.kanban\)\.keyline \.card\{/);
});

test('hoistRuleLightDark keeps a url() intact in a value that also carries a pair', () => {
	// `resolveLightDark` masks its own input and strips stray placeholder sentinels first, so
	// handing it ALREADY-masked text erases the fences and leaves bare index digits where the
	// url used to be.
	const { css, darkBlock } = hoistRuleLightDark('.a{background:url("x;y{z.png") light-dark(red,blue)}');
	assert.equal(css, '.a{background:var(--lp-ld-0-0,url("x;y{z.png") red)}');
	assert.match(darkBlock, /--lp-ld-0-0:url\("x;y\{z\.png"\) blue/);
});

test('hoistRuleLightDark names one token per declaration, so two pairs in a rule stay independent', () => {
	const { css, darkBlock } = hoistRuleLightDark('.card{background:light-dark(#eee,#111);fill:light-dark(#ddd,#222)}');
	assert.match(css, /background:var\(--lp-ld-0-0,#eee\);fill:var\(--lp-ld-0-1,#ddd\)/);
	assert.match(darkBlock, /:root\[data-lp-scheme=dark\] \.card\{--lp-ld-0-0:#111;--lp-ld-0-1:#222\}/);
});

test('themeDualMode flattens a real-property dark arm through the same :root map the tokens use', () => {
	// No shipped value may resolve one custom property through another (the pre-17.5 WebKit
	// failure this whole machine exists for), so the arms take the same deepFlatten the token
	// block takes: a `:root` token becomes a literal, and a token the dark block ITSELF
	// redefines stays a reference — it has to, or the arm would freeze at the light value.
	const { base, darkBlock } = themeDualMode(
		':root{--ink:light-dark(#111,#eee);--edge:#808080}.card{box-shadow:0 1px light-dark(var(--edge),var(--edge));background:light-dark(#fff,var(--ink))}',
	);
	assert.match(base, /background:var\(--lp-ld-0-0,#fff\)/, 'the light arm rides the fallback in the base');
	assert.match(darkBlock, /--lp-ld-0-0:var\(--ink\)/, 'a token the dark block redefines stays a reference');
	assert.doesNotMatch(base, /light-dark\(/, 'nothing shipped in the base depends on the function');
	// `--edge` is scheme-blind, so both arms flatten to the same value: the pair costs no token,
	// and its declaration is left in the base exactly as the plain light collapse left it.
	assert.match(base, /box-shadow:0 1px var\(--edge\)/, 'a pair whose arms resolve alike emits no token');
	assert.equal((darkBlock.match(/--lp-ld-/g) || []).length, 18, 'one token per scheme scope: dark, four light pins (`.light`, `.color-light`, `.cover-light`, `.print`), the dark-slide pin, the first five again under the system media query, and the seven no-JS flip scopes (dark + four pins, light, system light)');
});

test('themeDualMode is a no-op (empty dark block) when the CSS has no light-dark()', () => {
	const { base, darkBlock } = themeDualMode('section{color:red}');
	assert.equal(base, 'section{color:red}');
	assert.equal(darkBlock, '');
});

test('the color-system logo rules reach ONLY slides whose ground follows the OS', () => {
	// THE REGRESSION THIS PINS, and it is #2156 rebuilt one register over. `color-system` is a
	// DECK-WIDE stamp, so the engine puts it on the bookends and dividers too. The first cut of
	// these rules excluded only `.print`, and at (0,5,1) they steamroll the engine's own
	// (0,2,1) force-dark rule — so in the player's LIGHT scheme the mark was reset to its
	// light-canvas treatment on a panel that is permanently rgb(0,61,102). Measured by an
	// independent checker: mean |ΔL| of the mark against its ground collapsed 19.15 -> 2.07,
	// and the player surface went from 2 failing cells to 6.
	//
	// IT WAS MISSED BECAUSE THE PROBE DECK COULD NOT SHOW IT — one `_class: content` slide and
	// no bookend, swept across all six OS-by-toggle cells. A matrix is only as wide as the deck
	// under it, which is why this arm asks the matcher about the classes that deck lacked.
	const { darkBlock } = themeDualMode(':root{--bg:light-dark(#FFFFFF,#001D33)}');
	const sel = darkBlock.match(/:root\[data-lp-scheme=dark\] (section\[data-feybon-slide\]\.color-system[^{]*)\{/)[1];
	const { document } = new JSDOM('<section data-feybon-slide="1"></section>').window;
	const el = document.querySelector('section');
	const reaches = (classes) => { el.className = classes.join(' '); return el.matches(sel); };

	// Follows the OS, so the rules must reach it.
	assert.ok(reaches(['color-system', 'content']), 'an ordinary system slide follows the receiver');
	// Permanently dark whatever the OS says — the engine forces color-scheme: dark on these.
	assert.ok(!reaches(['color-system', 'title']), 'a title bookend is a dark panel, not a system canvas');
	assert.ok(!reaches(['color-system', 'closing']), 'a closing bookend is a dark panel');
	assert.ok(!reaches(['color-system', 'divider']), 'a divider is a dark panel');
	// Permanently LIGHT — a pin, or the bright divider variant that replaces the canvas.
	assert.ok(!reaches(['color-system', 'light']), 'a pinned-light slide is light whatever the OS says');
	assert.ok(!reaches(['color-system', 'color-light']), 'a color-light slide is light whatever the OS says');
	assert.ok(!reaches(['color-system', 'divider', 'light']), 'divider.light keeps the light scheme it declares');
	assert.ok(!reaches(['color-system', 'print']), 'the print band is paper');
	// Permanently dark BY THE AUTHOR'S OWN PIN. `DARK_SLIDE_SEL` hands a `.dark` slide the dark
	// token block in every player scheme, so a `dark color-system` section has a ground that does
	// NOT follow the OS — and without this exclusion the light scheme reset its mark to the
	// light-canvas treatment on a permanently dark panel. #2156, one class over.
	//
	// `slidePinEvictsDeckToken` stops front matter producing the pair, exactly as it does for
	// `light` and `color-light` two lines up; hand-authored markup still can, which is why all
	// three are guards rather than reachable cases. This arm exists because the pin was the
	// ONLY behavior change in the commit that added it and nothing tested it: reverting
	// `:not(.dark)` alone left 9,509 unit tests and 156 integration tests green.
	assert.ok(!reaches(['color-system', 'dark']), 'an author-pinned dark slide is dark whatever the OS says');
});

test('every ALWAYS_DARK `unless` is single-class and space-free', () => {
	// THE CARVE-OUT FILTER IS A STRING TEST, and it is right for today's data only. It asks
	// whether an entry's `unless` contains `:not(<pin>)`. The trailing paren defeats the
	// obvious substring hazard — `:not(.color-light)` is correctly NOT dropped for `.light` —
	// but two re-spellings CSS would happily accept break it in the unsafe direction:
	// `:not(.light, .bright)` and `:not( .light )` both fail to match, so `.divider` stays in
	// the `.light` carve-out and a bright divider takes the dark token block in the player's
	// dark scheme. Measured, that is a FIDELITY break, not an illegibility one: the player
	// renders it 17.16:1 white-on-dark where the engine renders 18.13:1 dark-on-white. A draft
	// of this comment said "over its own white canvas", which is wrong —
	// `section.divider.light` sets `background: var(--bg)`, so the ground moves with the ink.
	//
	// Nothing else pins this, and the failure is silent. So the grammar is the assertion.
	const { darkBlock } = themeDualMode(':root{--bg:light-dark(#FFFFFF,#001D33)}');
	// Recover the entries from the emitted unconditional block rather than importing them —
	// an expectation derived from the code under test follows that code anywhere it goes.
	// The recovery regex assumes `.title` leads the block. Reordering ALWAYS_DARK is harmless
	// and would make this return null, so it says so rather than dying on a bare null deref —
	// a test whose failure names nothing costs the next reader the same hour twice.
	const found = darkBlock.match(/\}(section\[data-feybon-slide\]\.title[^{]*)\{/);
	assert.ok(found,
		'could not find the unconditional always-dark block by its leading `.title` arm — if '
		+ 'ALWAYS_DARK was reordered this regex needs updating, not the source');
	const arms = found[1].split(',');
	assert.ok(arms.length >= 2, `expected several always-dark arms, got ${arms.length}`);
	for (const arm of arms) {
		const unless = arm.replace(/^section\[data-feybon-slide\]\.[a-z-]+/, '').replace(':not(.print)', '');
		assert.match(unless, /^(:not\(\.[a-zA-Z0-9_-]+\))*$/,
			`an ALWAYS_DARK \`unless\` must be a chain of single-class, space-free :not() — got '${unless}' in '${arm}'`);
	}
});

test('the color-system rules carry a light-scheme RESET, not just a dark arm', () => {
	// THE ARM WITH NO COVERAGE. Deleting the `:root[data-lp-scheme=light]` reset passed the
	// ENTIRE unit tier as it then stood — 9507 tests, not one moved — which is how an
	// independent checker found it rather than the suite. It is the arm that fixes the one cell the engine rule alone
	// gets wrong: a viewer on a DARK OS who picks light. The engine's
	// `@media (prefers-color-scheme: dark)` cannot see the player's attribute, so it keeps
	// firing; without this reset the mark wears the inverse treatment on a white ground, which
	// is #2149's shape.
	const { darkBlock } = themeDualMode(':root{--bg:light-dark(#FFFFFF,#001D33)}');
	assert.match(darkBlock,
		/:root\[data-lp-scheme=light\] section\[data-feybon-slide\]\.color-system[^{]*\{--deck-logo-filter:initial;--deck-logo-opacity:initial\}/,
		'a viewer who picks light must get the light mark even on a dark OS');
	// And the dark arms, so the pair is pinned together rather than one side at a time.
	assert.match(darkBlock,
		/:root\[data-lp-scheme=dark\] section\[data-feybon-slide\]\.color-system[^{]*\{--deck-logo-filter:var\(--deck-logo-filter-inverse\)/,
		'a viewer who picks dark must get the inverse mark even on a light OS');
	assert.match(darkBlock,
		/@media \(prefers-color-scheme:dark\)\{:root\[data-lp-scheme=system\] section\[data-feybon-slide\]\.color-system[^{]*\{--deck-logo-filter:var\(--deck-logo-filter-inverse\)/,
		'a viewer who defers follows the OS');
});

test('the unconditional dark block mirrors the engine force-dark set WHOLE', () => {
	// The engine forces color-scheme: dark on `section:is(.title, .closing):not(.print)` AND
	// on `section.divider:not(.light):not(.print)`. The first cut of the unconditional block
	// copied the two bookends and dropped the divider, so a divider kept the 1.61:1 ink the
	// block exists to fix — measured on a real --player export, default scheme.
	const { darkBlock } = themeDualMode(':root{--bg:light-dark(#FFFFFF,#001D33)}');
	const sel = darkBlock.match(/\}(section\[data-feybon-slide\]\.title[^{]*)\{/)[1];
	const { document } = new JSDOM('<section data-feybon-slide="1"></section>').window;
	const el = document.querySelector('section');
	const reaches = (classes) => { el.className = classes.join(' '); return el.matches(sel); };

	assert.ok(reaches(['title']), 'a title is a dark panel in every scheme');
	assert.ok(reaches(['closing']), 'a closing is a dark panel in every scheme');
	assert.ok(reaches(['divider']), 'a divider is a dark panel in every scheme');
	assert.ok(!reaches(['divider', 'light']), 'divider.light replaces the canvas and stays light');
	assert.ok(!reaches(['title', 'print']), 'a printed bookend is paper');
	assert.ok(!reaches(['content']), 'an ordinary slide is not forced dark');
});

test('a BOOKEND keeps the dark canvas even when it is also pinned light', () => {
	// THE REGRESSION THIS PINS, and it shipped a blank slide. The engine has a rule the player
	// does not model: `section:is(.title, .closing):not(.print)` forces `color-scheme: dark`
	// and the on-dark panel EVEN WITH `.light` present, because a bookend IS a dark panel.
	// Subtracting the whole pin set from the dark rule therefore stripped --bg and every ink
	// from a `title light dark` slide while its ink stayed on-dark: white on white, 1.00:1,
	// measured by tools/check-player-contrast.js as two NEW below-AA runs in the AS-EXPORTED
	// view — the one a recipient opens.
	//
	// Asserted by MATCHING A REAL ELEMENT, not by reading the selector text. The text was
	// already asserted above and still shipped the defect; what matters is which slides the
	// rule reaches, and the browser's own matcher is the only honest judge of that.
	const { darkBlock } = themeDualMode(':root{--bg:light-dark(#FFFFFF,#001D33)}');
	const sel = darkBlock.match(/^(section\[data-feybon-slide\][^{]*)\{/)[1];
	const { document } = new JSDOM('<section data-feybon-slide="1"></section>').window;
	const el = document.querySelector('section');
	const reaches = (classes) => { el.className = classes.join(' '); return el.matches(sel); };

	assert.ok(reaches(['dark']), 'a plain .dark slide must get the dark tokens');
	assert.ok(reaches(['dark', 'light', 'title']), 'a `title light dark` bookend must stay dark');
	assert.ok(reaches(['dark', 'light', 'closing']), 'a `closing light dark` bookend must stay dark');
	assert.ok(!reaches(['dark', 'light']), 'an ordinary `dark light` slide must be pinned light');
	assert.ok(!reaches(['dark', 'color-light']), 'an ordinary `dark color-light` slide must be pinned light');
	assert.ok(!reaches(['dark', 'print']), 'the print band always wins, bookend or not');
	assert.ok(!reaches(['dark', 'title', 'print']), 'a PRINTED bookend is paper, not a dark panel');
});

test('a LIGHT COVER (`cover-light`) is never forced dark, and is restored to light in the dark scheme', () => {
	// `cover-layout: light` (lib/core/resolve-cover-layout.js) paints title and closing on the light canvas in
	// every scheme, as `divider light` does. The engine carves `.cover-light` out of its force-dark
	// bookend rule; the player must too, or a light cover takes the dark token block (dark ground,
	// on-light ink). Asserted with the browser's matcher, as the bookend test above is.
	const { darkBlock } = themeDualMode(':root{--bg:light-dark(#FFFFFF,#001D33)}');
	const { document } = new JSDOM('<section data-feybon-slide="1"></section>').window;
	const el = document.querySelector('section');
	const ruleSel = (re) => darkBlock.match(re)[1];
	const reaches = (sel, classes) => { el.className = classes.join(' '); return el.matches(sel); };
	// The unconditional always-dark block (light scheme too).
	const alwaysDark = ruleSel(/\}(section\[data-feybon-slide\]\.title[^{]*)\{/);
	assert.ok(reaches(alwaysDark, ['title']), 'a plain title is still a dark panel');
	assert.ok(!reaches(alwaysDark, ['title', 'cover-light']), 'a light title cover is not forced dark');
	assert.ok(!reaches(alwaysDark, ['closing', 'cover-light']), 'a light closing cover is not forced dark');
	assert.ok(reaches(alwaysDark, ['title', 'light']), '`title light` keeps its meaning: still a dark panel');
	// The pinned-dark block (a `.dark` slide, or every slide of a deck-wide dark deck).
	const darkSlide = ruleSel(/^(section\[data-feybon-slide\][^{]*)\{/);
	assert.ok(reaches(darkSlide, ['dark', 'title']), 'a dark title stays dark');
	assert.ok(!reaches(darkSlide, ['dark', 'title', 'cover-light']), 'a dark-deck light cover is not dark');
	// The dark scheme: the blanket rule skips it and the restore gives it the light values.
	const restore = darkBlock.match(/(:root\[data-lp-scheme=dark\] section\[data-feybon-slide\]\.light[^{]*)\{--bg:#FFFFFF;\}/)[1];
	const inScheme = (sel, classes) => sel.split(',').some((arm) => reaches(arm.replace(/^:root\[data-lp-scheme=dark\] /, ''), classes));
	assert.ok(inScheme(restore, ['title', 'cover-light']), 'a light cover is restored to light when the viewer picks dark');
	assert.ok(inScheme(restore, ['closing', 'cover-light']), 'and so is the closing');
	assert.ok(!inScheme(restore, ['title']), 'a plain title is not restored to light');
	assert.ok(!inScheme(restore, ['cover-light', 'print']), 'the print band keeps its own remap');
});

test('themeDualMode honors a slide-level color-scheme PIN in both player schemes', () => {
	// `light-dark()` resolves against the ELEMENT's color-scheme, and Feybon pins that per
	// slide: `section.dark` (a `_class: dark` slide — and EVERY slide of a `color-mode: dark`
	// deck) is dark, `.light`/`.color-light` are light, `.print` carries its own band.
	// Collapsing light-dark() away erased those pins, so a viewer toggling a dark-authored
	// deck to light got light SURFACES under ink that is a constant #FFFFFF (no light-dark()
	// pair, so nothing here rewrites it) — white on white, every title/divider/closing blank.
	// It read fine in dark only by luck: the page behind it was dark too.
	const css = ':root{--bg:light-dark(#FFFFFF,#001D33)}';
	const { darkBlock } = themeDualMode(css);
	// A `.dark` section is dark unconditionally — outside the attribute rule AND the media query.
	assert.match(
		darkBlock,
		new RegExp(
			'^' +
				[
					String.raw`section\[data-feybon-slide\]\.dark:not\(\.print\):not\(\.light\):not\(\.color-light\):not\(\.cover-light\)`,
					String.raw`section\[data-feybon-slide\]\.dark:not\(\.print\)\.title:not\(\.cover-light\)`,
					String.raw`section\[data-feybon-slide\]\.dark:not\(\.print\)\.closing:not\(\.cover-light\)\{--bg:#001D33;`,
				].join(','),
		),
		'a .dark slide carries the dark values in EVERY player scheme, on all three arms',
	);
	// THE EXCLUSION SET IS THE WHOLE PIN SET, not just the print band. `:not(.print)` was
	// never decoration: without it this rule outranks `section.print` (0,1,1), so a
	// `_class: dark` slide in a `color-mode: print` deck took the dark canvas under the
	// print band's near-black ink — 1.10:1, measured, where it had been 18.88:1.
	//
	// The same argument reaches `.light` and `.color-light`, and until #2158 it had not
	// been made there. The restore rules that would have corrected them are emitted ONLY
	// inside the `:root[data-lp-scheme=dark|system]` scopes, so in the player's LIGHT
	// scheme no restore exists and this rule simply won. Measured on a real export: a
	// `dark light` slide and a `divider light dark` slide both came back `rgb(0,29,51)`
	// where the PDF renders them `rgb(255,255,255)`. The engine has no such contest —
	// `section.light` follows `section.dark` in source order and wins on `color-scheme`.
	// …and the bookends are re-admitted, because the engine keeps a `title`/`closing` panel
	// dark even when the slide is pinned light. Subtracting the pin set WITHOUT that carve-out
	// shipped a blank `title light dark` slide — white ink on white, 1.00:1.
	for (const arm of [
		String.raw`\.dark:not\(\.print\):not\(\.light\):not\(\.color-light\):not\(\.cover-light\)`,
		String.raw`\.dark:not\(\.print\)\.title:not\(\.cover-light\)`,
		String.raw`\.dark:not\(\.print\)\.closing:not\(\.cover-light\)`,
	]) {
		assert.match(darkBlock, new RegExp(arm),
			'the .dark pin yields to a pinned-light slide and the print band, but not to a bookend');
	}
	// WHICH SLIDES that reaches is asserted separately, against a real matcher — see
	// 'a BOOKEND keeps the dark canvas even when it is also pinned light'. This arm only
	// checks the text, and the text was already right once while the behavior was wrong.

	// The blanket dark rule skips every pinned section, so a pin is never overridden…
	assert.match(darkBlock, /section\[data-feybon-slide\]:not\(\.dark\):not\(\.light\):not\(\.color-light\):not\(\.cover-light\):not\(\.print\)/, 'the blanket dark rule applies only to UNPINNED sections');
	// …and a light-pinned section is restored to the LIGHT literals when the player is dark.
	// These carry `:not(.print)` for the same reason the `.dark` rule above does: a slide can
	// hold BOTH classes (a `color-mode: print` deck with a `_class: … light` slide renders
	// `class="light print …"`, which the engine allows because print is non-droppable), and at
	// (0,4,1) this rule outranks `section.print` (0,1,1) — so without the exclusion a toggle to
	// dark silently replaced the B&W-safe print band with the theme's light colors.
	assert.match(
		darkBlock,
		/:root\[data-lp-scheme=dark\] section\[data-feybon-slide\]\.light:not\(\.title\):not\(\.closing\):not\(\.print\),:root\[data-lp-scheme=dark\] section\[data-feybon-slide\]\.color-light:not\(\.title\):not\(\.closing\):not\(\.divider\):not\(\.print\),:root\[data-lp-scheme=dark\] section\[data-feybon-slide\]\.cover-light:not\(\.divider\):not\(\.print\)\{--bg:#FFFFFF;\}/,
		'a light-pinned slide keeps light values while the player is dark, without overriding the print band',
	);
	// `.print` gets no restore rule of its own: `section.print` already remaps the whole band
	// to `--print-*` literals, so being left out of the blanket rule is all it needs.
	assert.doesNotMatch(darkBlock, /\.print\{/, 'the print band is excluded, not re-declared');
	// Written without `:is()` / `:where()` / `:not(a,b)` — those forms are Safari-14-era, and an
	// engine that cannot parse one drops the WHOLE rule, which here would un-theme dark mode.
	//
	// `:where()` IS IN THIS ASSERTION BECAUSE IT WAS MISSING FROM IT. The alternation used to
	// read `/:is\(|:not\([^)]*,/`, which cannot see `:where(` at all — and the `:not\([^)]*,`
	// arm cannot even see a list spanning two `:not()`s, because `[^)]*` stops at the first
	// `)`. A change shipped `:where(:not(.light):not(.color-light), .title, .closing)` into this
	// very block — a selector list, in the banned position — and this test stayed green, while
	// the paragraph in `player-core.mjs` that bars `:where()` by name stood four hundred lines
	// away, unamended. A gate that names a hazard class and then checks a proper subset of it
	// is worse than no gate: it is an assurance nobody re-derives.
	//
	// `:where()` and `:is()` shipped in the same browser generation, so there is no version of
	// this policy where one is safe and the other is not.
	//
	// THE ONE EXCEPTION IS THE NO-JS FLIP, and it is safe for the reason the ban exists. Those
	// rules key on `:has()` (a checkbox's state, read from the root), which has no pre-:has
	// spelling, and they sit inside `:where()` so they keep the specificity of the rules they
	// mirror. An engine that cannot parse them drops them, and only them: every one is its own
	// rule with every arm on the flip, so no legacy arm shares a rule with it. The assertion is
	// that property, not the absence of the form.
	const selectors = darkBlock
		.split('}')
		.map((chunk) => chunk.split('{'))
		.filter((parts) => parts.length >= 2)
		.map((parts) => parts[parts.length - 2]);
	const flipRules = selectors.filter((sel) => sel.includes('lp-nj-flip'));
	assert.ok(flipRules.length > 0, 'the no-JS flip ships in the dark block');
	for (const sel of flipRules) {
		for (const arm of sel.split(/,(?![^(]*\))/)) {
			assert.ok(arm.includes('lp-nj-flip'), `a flip rule carries no legacy arm an old engine would lose with it: ${arm}`);
		}
	}
	for (const form of [':is(', ':where(']) {
		assert.ok(!selectors.filter((sel) => !sel.includes('lp-nj-flip')).some((sel) => sel.includes(form)), `no ${form}) — the target engines might not parse it`);
	}
	assert.doesNotMatch(darkBlock, /:not\([^)]*,/, 'no selector-list :not(a, b)');
});

test('themeDualMode carries DERIVED tokens onto the pinned scope, transitively', () => {
	// A theme defines tokens in terms of the dual-mode ones — `--on-cat-pale:
	// var(--text-heading)`, `--status-*: var(--pass)`, the `--seq-*`/`--diagram-*` families.
	// A custom property is substituted where it is DECLARED, so those resolve against the
	// LIGHT value at `:root` and the section inherits an already-resolved light ink — pinning
	// the surface dark while the ink on it stays light. Measured on a categorical `.dark`
	// slide in light scheme: 11.97:1 before, 2.80:1 after.
	//
	// They are re-emitted VERBATIM, not resolved: re-declaring them on the pinned section
	// moves the substitution there, so the var() lookup finds the pinned value and any depth
	// of chain follows for free.
	const css = ':root{--text-heading:light-dark(#0A1628,#FFFFFF);--on-cat-pale:var(--text-heading);--badge-ink:var(--on-cat-pale);--unrelated:#123456}';
	const { darkBlock } = themeDualMode(css);
	assert.match(darkBlock, /--on-cat-pale:var\(--text-heading\)/, 'a token derived from a dual-mode token is re-declared at the pinned scope');
	assert.match(darkBlock, /--badge-ink:var\(--on-cat-pale\)/, 'and transitively — a token derived from a derived one');
	assert.doesNotMatch(darkBlock, /--unrelated/, 'a token that depends on nothing dual-mode is left alone');
});

test('themeDualMode reads DERIVED tokens from :root only — a layout-local one is never hoisted', () => {
	// The hoist drops the original selector, which is sound ONLY for `:root` tokens (see the
	// function's docblock). The engine also declares custom properties inside LAYOUT rules
	// — `--elevation-card` on `section.card-lift-on`, `--pill-border` on an nth-child arm, the whole
	// `--fs-*` scale on size classes. Scanning the WHOLE sheet lifted those onto every slide
	// at (0,7,1), outranking the rules they were read from: `_class: card-lift-off` got the card-lift-on
	// card's shadow back, and a pill border recolored to a categorical mark. Measured on
	// dist/feybon.css + palettes/indaco/indaco.css, 281 of 435 candidate tokens were affected.
	const css = [
		':root{--text-heading:light-dark(#0A1628,#FFFFFF);--on-cat-pale:var(--text-heading)}',
		'section.card-lift-on{--elevation-card:var(--text-heading)}',
		':root[data-feybon-view="fluid"] .feybon-bg{--bg-local:var(--text-heading)}',
	].join('');
	const { darkBlock } = themeDualMode(css);
	assert.match(darkBlock, /--on-cat-pale:var\(--text-heading\)/, 'the :root-declared derived token still comes along');
	assert.doesNotMatch(darkBlock, /--elevation-card/, 'a layout-local token is NOT hoisted onto every section');
	assert.doesNotMatch(darkBlock, /--bg-local/, 'nor one whose selector merely mentions :root but has a descendant subject');
});

test('themeDualMode takes the LAST declaration of a derived token, as the cascade does', () => {
	// A theme may re-declare a token at `:root` later in the sheet (an override block). The
	// first pass walked source order and kept the FIRST match, taking the losing value —
	// 203 tokens carry more than one declaration in the real stylesheet.
	const css = ':root{--text-heading:light-dark(#0A1628,#FFFFFF);--ink:var(--text-heading)}:root{--ink:var(--text-heading) /* override */}';
	const { darkBlock } = themeDualMode(css);
	// ONCE PER SCOPE, NOT TWICE PER SCOPE — asserted as that property rather than as a
	// magic total, because the total is not a fact about the cascade and moves whenever a
	// scope is added. It moved once already: #2201 added the unconditional BOOKEND scope, a
	// bookend being a dark panel in every player scheme, and a bare `5` would have been
	// "corrected" to `6` with nothing left saying why either number was right.
	const blocks = darkBlock.split('}').filter((b) => b.includes('--ink:'));
	for (const b of blocks) {
		assert.equal((b.match(/--ink:/g) || []).length, 1, `a scope emits --ink once: ${b}`);
	}
	assert.equal(blocks.length, 10,
		'ten scopes carry it: the .dark pin, the bookends, dark-root, dark-root restore, '
		+ 'the two inside the system media query, and the four no-JS flip rules '
		+ '(flip-to-dark, its restore, flip-to-light, and flip-to-light inside the system query)');
});

// The self-contained .html PLAYER assembler (lib/export/html-player.js) — P2 slice 3
// of 2026-07-07-html-feybon-player.md. These pin the §Security v1 gate: the shipped
// file is offline (no file://), the slide DOM is sanitized, the ONE player script is
// covered by a sha256 CSP, and the verbatim source round-trips.

// A tiny on-disk SVG so we can exercise real file:// image inlining.
const tmpSvg = path.join(os.tmpdir(), `lp-test-${process.pid}.svg`);
fs.writeFileSync(tmpSvg, '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4"/></svg>');
const imgUrl = pathToFileURL(tmpSvg).href;

const source = '---\npalette: indaco\n---\n\n# Deck\n\nA `code` span and a <!-- note -->.\n';

// A minimal emulator-style cleanDocHtml: embedded-fonts style, a stray file:// KaTeX
// link (no math → should be dropped), two slides (one carrying a hostile onerror +
// a file:// image), and an authoring inline <script> (should be stripped).
const docHtml = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Deck</title>
<style id="feybon-embedded-fonts">@font-face{font-family:X;src:url(data:font/woff2;base64,AA)}</style>
<link rel="stylesheet" href="file:///nonexistent/katex.min.css">
<style>section[data-feybon-slide]{color:red}@font-face{font-family:Playfair;src:url('fonts/playfair-400.woff2')}</style>
</head><body>
<section data-feybon-slide="1" id="1" class="title"><h1>Deck</h1><p>Intro paragraph.</p>
<img src="${imgUrl}"><img src="x" onerror="steal(localStorage.k)"></section>
<section data-feybon-slide="2" id="2" class="content"><h2>Second</h2><ul><li>a<ul><li>nested</li></ul></li></ul></section>
<script>/* overflow watcher */ document.title='watched';</script>
</body></html>`;

test('produces a self-contained file — no file:// survives', async () => {
	const { html } = await buildPlayerHtml({ docHtml, source, title: 'Deck', now: 0 });
	assert.doesNotMatch(html, /file:\/\//, 'no file:// references may remain');
});

// The no-JS moon is a checkbox whose flip CSS can swap tokens but cannot restamp a class
// on every section, which is how a deck-wide `color-mode` re-themes. So such a deck ships
// no checkbox and no label, and the view controls still ship. Here rather than in the
// browser-driven player-no-js integration test because it needs no render, and an export
// there costs integration-tier minutes.
test('a deck-wide color-mode ships no no-JS moon; other decks do', async () => {
	const pinned = (await buildPlayerHtml({ docHtml, source: '---\npalette: indaco\ncolor-mode: dark\n---\n\n# A\n', now: 0 })).html;
	assert.doesNotMatch(pinned, /id="lp-nj-flip"/, 'no checkbox: only the script can restamp the section class');
	assert.doesNotMatch(pinned, /for="lp-nj-flip"/, 'and no label for it');
	assert.match(pinned, /id="lp-nj-present"/, 'the view controls still ship');
	const plain = (await buildPlayerHtml({ docHtml, source: '---\npalette: indaco\n---\n\n# A\n', now: 0 })).html;
	assert.match(plain, /id="lp-nj-flip"/, 'a deck with no deck-wide mode gets the checkbox');
	assert.match(plain, /for="lp-nj-flip"/, 'and its label');
});

// ── HARD RULE #22, stylesheet channel — the ROUND TRIP the assembler owns ────────
// What arrives here is a PARSED DOM, so a raw `</style>` in `docHtml` was already
// resolved by the parser: the assembler cannot un-break it, which is why the CLI's fix
// lives at the emulator's assembly (upstream of parseHtml) and the browser's at
// share-export's `buildSelfContainedDoc`. What this file DOES own is the CSS it takes
// back out of that DOM, runs through themeDualMode + minifyCss, and re-serializes into a
// FRESH <style> element — a transform is entitled to normalize an escape away, and the
// document that guarded the text has no say over a string that left it. These pin the
// property that actually matters on the way out: no style element's text ever carries a
// LIVE terminator, so an upstream guard is not silently undone here.
//
// The safe outcomes are two, not one, and asserting only the first is how a test like this
// goes vacuous: the escape may survive (a string, a declaration) OR the text may be deleted
// outright (a comment — `minifyCss` strips comments in the same pass). Both leave nothing
// live; what is NOT safe is the sequence reappearing unescaped. So each case declares which
// outcome it expects, and every case asserts the invariant.
{
	// Every context the guard's docblock claims `<\/` is inert in.
	const cases = [
		{ where: 'a CSS comment', outcome: 'dropped', css: 'section{color:red}/* theme note <\\/style><img src=x> */section{outline:0}' },
		{ where: 'a content string', outcome: 'escaped', css: 'section::after{content:"<\\/style>"}section{outline:0}' },
		{ where: 'a dual-mode declaration (themeDualMode rewrites this line)', outcome: 'escaped', css: 'section{--t:light-dark(#fff,#000);--n:"<\\/style>"}section{outline:0}' },
	];
	for (const { where, outcome, css } of cases) {
		test(`no live </style survives assembly from inside ${where} (HARD RULE #22)`, async () => {
			const doc = docHtml.replace('<style>section[data-feybon-slide]{color:red}', `<style>${css}`);
			const { html } = await buildPlayerHtml({ docHtml: doc, source, now: 0 });
			// THE invariant: every `</style` in the output is an element closer and nothing
			// more. An unescaped terminator inside a block adds one closer with no opener.
			const openers = (html.match(/<style[\s>]/gi) || []).length;
			const terminators = (html.match(/<\/style/gi) || []).length;
			assert.equal(terminators, openers, `a live </style broke out of a <style> element (${where})`);
			if (outcome === 'escaped') {
				assert.match(html, /<\\\/style/, `the escape was normalized away rather than kept (${where})`);
			} else {
				assert.doesNotMatch(html, /<\\?\/style>?<img/, `the payload text should have been dropped with its comment (${where})`);
			}
			assert.match(html, /section\{outline:0\}/, 'the declarations after it must still ship — safety must not cost the stylesheet');
		});
	}

	test('assembly is identity for CSS that does not carry the terminator — the export bytes are unmoved', async () => {
		// The whole reason this was safe to land without changing a single shipped artifact:
		// no stylesheet in the 179-sheet committed corpus contains `</style`.
		const { html: a } = await buildPlayerHtml({ docHtml, source, now: 0 });
		const { html: b } = await buildPlayerHtml({ docHtml, source, now: 0 });
		assert.equal(a, b, 'assembly is deterministic at now: 0');
		assert.doesNotMatch(a, /<\\\/style/, 'nothing in the ordinary fixture should have been escaped');
	});
}

test('sanitizes the slide DOM — hostile onerror is stripped (the #616 gate)', async () => {
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.doesNotMatch(html, /onerror/i, 'onerror handler must be stripped');
	assert.doesNotMatch(html, /steal\(/, 'the injected payload must be gone');
});

test('ships exactly ONE executable script + the non-exec envelope; watcher stripped', async () => {
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	const execScripts = html.match(/<script(?![^>]*type="application\/feybon\+json")[^>]*>/gi) || [];
	assert.equal(execScripts.length, 1, 'only the single hashed player script may execute');
	assert.doesNotMatch(html, /overflow watcher|watched/, 'the authoring watcher must be stripped');
	assert.match(html, /<script type="application\/feybon\+json"/, 'the envelope node is present');
});

test('the CSP sha256 actually covers the shipped player script (freeze-surviving)', async () => {
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	const cspHash = (html.match(/script-src 'sha256-([^']+)'/) || [])[1];
	assert.ok(cspHash, 'a sha256 script-src must be present');
	// Extract the executable player script body and hash it — must match the CSP.
	// (Case-insensitive so an upper-case tag can't slip past — CodeQL js/bad-tag-filter.)
	const body = html.match(/<script>([\s\S]*?)<\/script>/i);
	assert.ok(body, 'the player script block is present');
	const actual = crypto.createHash('sha256').update(body[1], 'utf8').digest('base64');
	assert.equal(actual, cspHash, 'CSP hash must match the exact shipped script — else it is blocked or a hole');
	assert.match(html, /default-src 'none'/, 'default-src none locks down the file');
});

test('a scene deck injects the Anima bundle under the SAME sha256 CSP; a scene-less deck does not', async () => {
	// The security-critical invariant of the export-hydration path (Stage 6b slice C): the
	// Anima bundle rides in the ONE hashed <script>, and the sha256 CSP still covers it — a
	// future refactor that appends the bundle AFTER the hash (or the ascii pass) would leave a
	// hash the browser rejects, dead on iOS. This pins hash-covers-bundle permanently.
	const spec = Buffer.from(
		JSON.stringify({ source: 'built', duration: 1000, hero: 0.5, elements: [{ id: 'a', shape: 'cone', motion: [{ verb: 'spin', axis: 'y', period: 1000 }] }] }),
	).toString('base64');
	const sceneDoc = docHtml.replace(
		'<section data-feybon-slide="1" id="1" class="title"><h1>Deck</h1><p>Intro paragraph.</p>',
		`<section data-feybon-slide="1" id="1" class="scene" data-scene-spec="${spec}"><div class="scene-figure"><svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="3"/></svg></div><p>Intro paragraph.</p>`,
	);
	const { html } = await buildPlayerHtml({ docHtml: sceneDoc, source, now: 0 });
	assert.match(html, /__feybonAnima/, 'the Anima bundle must be injected for a scene deck');
	assert.match(html, /hydrateScenes\(document\)/, 'the hydrate call must be present');
	const cspHash = (html.match(/script-src 'sha256-([^']+)'/) || [])[1];
	const body = html.match(/<script>([\s\S]*?)<\/script>/i);
	assert.ok(body, 'the player script block is present');
	const actual = crypto.createHash('sha256').update(body[1], 'utf8').digest('base64');
	assert.equal(actual, cspHash, 'CSP hash must cover the script WITH the Anima bundle appended');
	// Byte-identity gate: a scene-LESS deck must NOT carry the backends.
	const { html: plain } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.doesNotMatch(plain, /__feybonAnima/, 'a scene-less export must not ship the ~58 KB backends');
});

test('a collage deck inlines the lightbox under the SAME sha256 CSP, stays ASCII; a deck without one is untouched', async () => {
	// The collage lightbox rides in the ONE hashed <script>, gated on the grid's own marker on a
	// real <ul> tag, so a collage-less export stays byte-identical (the golden's rule).
	const tile = '<li class="collage-tile" data-label="A \u2014 photo"><img src="data:image/png;base64,iVBORw0KGgo=" alt="A photo"></li>';
	const collageDoc = docHtml.replace(
		'<p>Intro paragraph.</p>',
		`<p>Intro paragraph.</p><ul class="collage-list" data-collage="packed" data-collage-n="1">${tile}</ul>`,
	);
	assert.notEqual(collageDoc, docHtml, 'the fixture must actually carry the collage');
	const { html } = await buildPlayerHtml({ docHtml: collageDoc, source, now: 0 });
	const body = html.match(/<script>([\s\S]*?)<\/script>/i)[1];
	assert.match(body, /var openCollageLightbox=function/, 'the opener must be inlined for a collage deck');
	assert.match(body, /useDialog:true/, 'the player hosts it in a native <dialog>');
	const cspHash = (html.match(/script-src 'sha256-([^']+)'/) || [])[1];
	assert.equal(crypto.createHash('sha256').update(body, 'utf8').digest('base64'), cspHash, 'the hash must cover the script WITH the lightbox');
	assert.equal([...body].filter((c) => c.codePointAt(0) > 0x7f).length, 0, 'the script stays pure ASCII');
	// Byte-identity gate, and the code-fence case: a deck that only DOCUMENTS the attribute has the
	// tag's `<` escaped, so it must not ship an opener it will never use.
	const { html: plain } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.doesNotMatch(plain, /openCollageLightbox/, 'a collage-less export must not carry the lightbox');
	const fenced = docHtml.replace('<p>Intro paragraph.</p>', '<pre><code>&lt;ul class="collage-list" data-collage="packed"&gt;</code></pre>');
	const { html: documented } = await buildPlayerHtml({ docHtml: fenced, source, now: 0 });
	assert.doesNotMatch(documented, /openCollageLightbox/, 'a fenced mention must not trip the gate');
});

test('the CSP-hashed script is pure ASCII (WebKit hashes non-ASCII differently → blocks it)', async () => {
	// iOS WebKit (Safari + every iOS webview) computes the sha256 CSP hash over a different
	// byte encoding than Chromium/Node for non-ASCII, so a glyph or em-dash in the script
	// makes the shipped hash mismatch and WebKit REFUSES the script — the player is dead on
	// iOS. The script must stay pure ASCII (glyphs escaped to \uXXXX). Regression guard.
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	const body = html.match(/<script>([\s\S]*?)<\/script>/i)[1];
	const nonAscii = [...body].filter((c) => c.codePointAt(0) > 0x7f);
	assert.equal(nonAscii.length, 0, `the player script must be pure ASCII; found: ${[...new Set(nonAscii)].map((c) => 'U+' + c.codePointAt(0).toString(16)).join(', ')}`);
});

test('embeds the verbatim source envelope, round-tripping byte-exact', async () => {
	const { html } = await buildPlayerHtml({ docHtml, source, title: 'Deck', now: 0 });
	assert.equal(parseEnvelope(html).source, source);
});

test('a math-less deck drops the KaTeX file:// link entirely', async () => {
	const { html, report } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.doesNotMatch(html, /katex/i, 'no KaTeX link/style for a deck with no math');
	assert.equal(report.math, false);
});

test('a math deck whose KaTeX sheet is ALREADY inline keeps it, and gets the article overflow guard', async () => {
	// The CLI document carries KaTeX inline since the moved-export fix (followups.d/2439): rules in
	// `#feybon-katex`, faces as data: URIs in the font block — no link for the assembler to swap.
	const mathDoc = docHtml
		.replace(/<link rel="stylesheet" href="file:\/\/\/nonexistent\/katex\.min\.css">\n/, '<style id="feybon-katex">.katex{font:normal 1.21em KaTeX_Main}</style>\n')
		.replace('<p>Intro paragraph.</p>', '<p>Intro <span class="katex">x</span></p>');
	const { html, report } = await buildPlayerHtml({ docHtml: mathDoc, source, now: 0 });
	assert.equal(report.math, true);
	assert.match(html, /\.katex\{font:normal 1\.21em KaTeX_Main\}/, 'the inline KaTeX rules ship');
	assert.match(html, /#lp-article \.lp-figure \.katex-display\{overflow-x:auto/, 'the Read·Article overflow guard ships with it');
	assert.deepEqual(report.missing, [], 'nothing is reported missing — the sheet was already here');
});

test('inlines a real file:// image to a data: URI and reports the count', async () => {
	const { html, report } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.match(html, /data:image\/svg\+xml/, 'the file:// image is inlined as a data: URI');
	assert.equal(report.images, 1, 'exactly one image inlined');
	assert.deepEqual(report.missing, [], 'no un-inlinable assets for this fixture');
});

test('carries the three view controls + the Typora TOC shell', async () => {
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	for (const v of ['present', 'read-slides', 'read-article']) {
		assert.match(html, new RegExp(`data-lp-btn="${v}"`), `view control ${v} present`);
	}
	assert.match(html, /id="lp-toc"/, 'the article TOC shell is present');
});

test('present ships visible prev/next controls wired to the shared transport', async () => {
	// Mirrors the Studio's audio-present overlay chevrons (PresentOverlay.tsx), giving
	// Present a click-target nav affordance alongside keyboard/swipe — some third-party
	// iOS HTML viewers don't reliably deliver keydown to the page. Wired to the SAME
	// transport object (t.prev()/t.next()) the keyboard/swipe handlers already use, not
	// a hand-rolled clamp, so bounds/nav logic stays single-sourced (HARD RULE #1).
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.match(html, /id="lp-prev"[^>]*aria-label="Previous slide"/, 'a labeled previous-slide button is present');
	assert.match(html, /id="lp-next"[^>]*aria-label="Next slide"/, 'a labeled next-slide button is present');
	assert.match(html, /prevBtn\.onclick=function\(\)\{t\.prev\(\);\}/, 'prev is wired to the shared transport');
	assert.match(html, /nextBtn\.onclick=function\(\)\{t\.next\(\);\}/, 'next is wired to the shared transport');
	assert.match(html, /prevBtn\.disabled=i===0/, 'prev disables at the first slide');
	assert.match(html, /nextBtn\.disabled=i===slides\.length-1/, 'next disables at the last slide');
});

test('the view-switcher tabs carry an icon + text label at tablet/desktop, icon-only (sr-only text) on phone', async () => {
	// Regression, three rounds on the same real-device loop: (1) "Read · Slides" /
	// "Read · Article" wrapped to two lines on a real iPhone, blowing out the bar's
	// height — "fixed" by hiding the text below 560px and showing icon-only. (2) That
	// regressed the OTHER way — the user wanted the label legible at every width, so
	// the bar compacted (smaller font/icon/padding) instead of dropping the text, both
	// surviving together. (3) On the real "Welcome to Feybon" seed deck at real phone
	// width, that compacted icon+text bar crowded the notes/fullscreen/mode controls
	// to within single-digit pixels of the viewport edge — visibly cramped, read as
	// "cut off." Icon-only on phone (<560px) is the durable fix: the text is NEVER
	// removed from the DOM (still a real child, still the accessible name via
	// aria-label) — only visually sr-only-clipped below 560px, so nothing regresses
	// for assistive tech, only sighted phone users get the tighter icon-only bar.
	// Tablet/desktop (≥560px) keep icon + visible text, unchanged from round (2).
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	for (const [v, label] of [['present', 'Present'], ['read-slides', 'Read · Slides'], ['read-article', 'Read · Article']]) {
		const btn = (html.match(new RegExp(`<button data-lp-btn="${v}"[^>]*>[\\s\\S]*?</button>`)) || [])[0];
		assert.ok(btn, `${v} button present`);
		assert.match(btn, new RegExp(`aria-label="${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`), `${v} carries its own aria-label`);
		assert.match(btn, new RegExp(`class="lp-tab-text">${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}<`), `${v}'s text label is real DOM content, not removed`);
	}
	assert.match(html, /class="lp-tab-icon"/, 'each tab carries an icon');
	assert.doesNotMatch(html, /lp-tab-text\{display:none\}/, 'the text label is sr-only clipped, never display:none (which some assistive tech also drops)');
	assert.match(html, /#lp-bar \.lp-tab-text\{position:absolute;width:1px;height:1px/, 'below 560px the tab text is visually clipped to icon-only, sr-only');
});

test('the fullscreen/notes/mode buttons use SVG icons, not emoji glyphs', async () => {
	// Regression: these three carried literal Unicode glyphs (notes "☰", fullscreen
	// "⛶", mode "☾"/"☀") — visually inconsistent with the SVG icon language used
	// everywhere else in the bar, and the mode glyph's swap changed the character's
	// intrinsic width, making the button visibly SHIFT size on toggle.
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	for (const glyph of ['☰', '⛶', '☾', '☀']) assert.doesNotMatch(html, new RegExp(glyph), `no leftover "${glyph}" emoji glyph`);
	assert.match(html, /id="lp-notes-btn"[^>]*aria-label="Speaker notes"[^>]*><svg/, 'notes uses an SVG icon');
	assert.match(html, /id="lp-full"[^>]*aria-label="Toggle fullscreen"[^>]*><svg/, 'fullscreen uses an SVG icon');
	assert.match(html, /id="lp-mode"[^>]*aria-label="Toggle dark \/ light theme"[^>]*><svg/, 'mode uses an SVG icon');
});

test('dark/light mode swaps a fixed-size icon (never a shifting text glyph)', async () => {
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.match(html, /var MOON_ICON=/, 'the moon icon is a stable var');
	assert.match(html, /var SUN_ICON=/, 'the sun icon is a stable var');
	assert.match(html, /function applyScheme\(\)\{root\.setAttribute\('data-lp-scheme',isDark\?'dark':'light'\)/, 'toggling drives a data-lp-scheme attribute (not the light-dark()-only color-scheme)');
	assert.match(html, /mode\.innerHTML=isDark\?SUN_ICON:MOON_ICON/, 'the icon swaps innerHTML, not textContent');
	// Both icon markups declare the SAME width/height, so the button's box never resizes.
	const moon = (html.match(/MOON_ICON='([^']*)'/) || [])[1] || '';
	const sun = (html.match(/SUN_ICON='([^']*)'/) || [])[1] || '';
	assert.match(moon, /width="16" height="16"/);
	assert.match(sun, /width="16" height="16"/);
});

test('dark/light mode seeds from the BAKED scheme (document fidelity), deferring to the OS only for system', async () => {
	// The toggle drives a data-lp-scheme ATTRIBUTE the export's CSS keys on — NOT the
	// CSS light-dark() function, which older in-app WebKit lacks (that was the whole
	// reason the toggle did nothing on the user's phone). isDark now seeds from the
	// scheme the EXPORT baked onto <html> (the author's light/dark/system choice), so a
	// shared file opens the way the sender made it: pinned dark → dark on a light-OS
	// device; only 'system' defers to matchMedia. color-scheme is set for native controls.
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.match(html, /var baked=root\.getAttribute\('data-lp-scheme'\)/, 'the effective mode reads the baked scheme attribute');
	assert.match(html, /var following=baked==='system'/, "a 'system' export live-follows the OS; a pinned export never does");
	assert.match(html, /var isDark=baked==='dark'\|\|\(following&&sysDark\(\)\)/, 'pinned dark → dark; following (system) → OS; pinned light → light');
	// CRUX of the on-device fix: ALWAYS stamp a CONCRETE attribute at load (even for system),
	// so dark tokens ride the reliable ATTRIBUTE selector, never the @media gate the user's
	// older WebKit ignored while matchMedia still read dark. applyScheme is called
	// unconditionally — NOT gated behind a `baked==='system'` branch that left it on @media.
	assert.match(html, /\napplyScheme\(\);\n/, 'the concrete scheme is stamped at load for every mode, driven by matchMedia — content never depends on the @media query');
	assert.doesNotMatch(html, /if\(baked==='system'\)\{/, 'no media-gated system branch remains (that left content on the unreliable @media query)');
	assert.match(html, /root\.style\.setProperty\('color-scheme',isDark\?'dark':'light'\)/, 'color-scheme is set via setProperty (cross-engine safe), for native controls');
	// While following, an OS change re-stamps the concrete attribute (guarded for old WebKit).
	assert.match(html, /if\(following&&window\.matchMedia\)\{try\{matchMedia\('\(prefers-color-scheme:dark\)'\)\.addEventListener\('change',function\(e\)\{if\(following\)\{isDark=e\.matches;applyScheme\(\);\}/, 'a system export re-stamps on an OS change while still following');
	// `chose` (#4063) marks the tap as the viewer's own choice, which a --lenses file carries to the next view.
	assert.match(html, /if\(mode\)mode\.onclick=function\(\)\{following=false;chose=true;isDark=!isDark;applyScheme\(\);\}/, 'one tap stops live-following and commits a concrete mode');
});

test('the baked scheme rides onto <html> from the authored mode (light default, dark/system honored)', async () => {
	// The author's document-fidelity choice — light | dark | system — is baked as the
	// data-lp-scheme attribute the player CSS + JS key on. An unset/unknown mode falls
	// back to 'light' (a shared deck without an explicit mode opens light, never surprise-dark).
	const light = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.match(light.html, /<html lang="en" data-lp-scheme="light">/, 'no mode → baked light');
	const dark = await buildPlayerHtml({ docHtml, source, now: 0, theme: { name: 't', mode: 'dark' } });
	assert.match(dark.html, /<html lang="en" data-lp-scheme="dark">/, 'theme.mode dark is baked');
	const system = await buildPlayerHtml({ docHtml, source, now: 0, theme: { name: 't', mode: 'system' } });
	assert.match(system.html, /<html lang="en" data-lp-scheme="system">/, 'theme.mode system is baked');
	// A standalone player has no host to inherit from, so `inherited` bakes as `system`.
	const inherited = await buildPlayerHtml({ docHtml, source, now: 0, theme: { name: 't', mode: 'inherited' } });
	assert.match(inherited.html, /<html lang="en" data-lp-scheme="system">/, 'theme.mode inherited bakes as system in a standalone player');
});

test('the export carries NO light-dark() and ships an explicit dark-mode block (works on WebKit < 17.5)', async () => {
	// The root cause of "color mode does not work" on the user's real phone: every theme
	// token is authored as `--t: light-dark(L, D)`, a CSS function that only exists on
	// Safari/WebKit 17.5+ (mid-2024). On an older in-app browser it is invalid → tokens
	// unset → the deck loses its colors AND the toggle (which only flipped color-scheme,
	// which nothing but light-dark() reads) is inert. themeDualMode resolves the pairs at
	// export time into a light base + an explicit dark override gated by a manual attribute
	// and a prefers-color-scheme media query — plain CSS supported for a decade. So the
	// SHIPPED file must contain no light-dark() in its styles, and must carry the dark block.
	// A fixture whose deck CSS carries light-dark() tokens the way a real theme does.
	const themed = docHtml.replace(
		'<style>section[data-feybon-slide]{color:red}@font-face{font-family:Playfair;src:url(\'fonts/playfair-400.woff2\')}</style>',
		'<style>:root{--bg:light-dark(#FFFFFF, #001D33);--accent:light-dark(var(--brand,#4338ca), #82C8E5)}section[data-feybon-slide]{background:var(--bg)}</style>',
	);
	const { html } = await buildPlayerHtml({ docHtml: themed, source, now: 0 });
	// Strip the inlined <script> (its comments legitimately mention the function name).
	const styleOnly = html.replace(/<script>[\s\S]*?<\/script>/gi, '');
	assert.doesNotMatch(styleOnly, /light-dark\(/, 'no shipped CSS depends on the light-dark() function');
	assert.match(html, /:root\[data-lp-scheme=dark\],:root\[data-lp-scheme=dark\] section\[data-feybon-slide\]:not\(\.dark\):not\(\.light\):not\(\.color-light\):not\(\.cover-light\):not\(\.print\)\{--bg:#001D33;--accent:#82C8E5\}/, 'the manual-dark override carries the DARK arm on :root AND every UNPINNED slide section');
	assert.match(html, /@media \(prefers-color-scheme:dark\)\{:root\[data-lp-scheme=system\],:root\[data-lp-scheme=system\] section\[data-feybon-slide\]:not\(\.dark\)[^{]*\{--bg:#001D33/, 'the system-scheme rule follows the OS (keyed on =system, so a pinned export is never touched), with a space after @media for old parsers');
	// The light base kept the LIGHT arm (nested var() fallback comma respected).
	assert.match(html, /:root\{--bg:#FFFFFF;--accent:var\(--brand,#4338ca\)\}/, 'the base resolves each pair to its light arm, splitting on the TOP-LEVEL comma only');
});

test('fullscreen is feature-detected and the button hides when the API is unavailable', async () => {
	// iOS/iPadOS Safari has historically shipped no Fullscreen API for arbitrary
	// elements (only native video) — a click there silently no-oped forever, reading
	// as "broken." Hide the control entirely rather than leave a dead affordance.
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.match(html, /var canFullscreen=!!\(fsEl\.requestFullscreen\|\|fsEl\.webkitRequestFullscreen\)&&document\.fullscreenEnabled!==false&&document\.webkitFullscreenEnabled!==false;/, 'fullscreen support is feature-detected up front, and a document the permission denies hides it too');
	assert.match(html, /if\(full&&!canFullscreen\)full\.style\.display='none'/, 'the button hides itself when unsupported');
});

test('the player is a flex column (bar + app) sized to the visible viewport (100svh)', async () => {
	// The player shell is a flex column at 100svh (small viewport = the visible area with
	// the browser chrome shown), so Present's stage is a flex child sized to real visible
	// space and centers correctly on a mobile in-app browser — no position:fixed, no
	// JS-measured height. 100vh is the pre-svh fallback. Scoped to .lp-js; the no-JS floor
	// keeps the old scrolling document.
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.match(html, /\.lp-js body\{display:flex;flex-direction:column;height:100vh;height:100svh;overflow:hidden\}/, 'the JS shell is a flex column at the visible viewport height');
	// Relative, not static (#4063): the bar is still an in-flow flex child, and it anchors the progress line along its
	// bottom edge and the View menu under its trigger.
	assert.match(html, /\.lp-js #lp-bar\{position:relative;flex:none\}/, 'the bar is a flex child, not fixed, on the JS path');
	assert.match(html, /\.lp-js #lp-app\{flex:1;min-height:0;display:flex;flex-direction:column/, 'the app fills the rest of the column');
	// Read·Slides + Read·Article are the column's scrolling children (no bar-clearance
	// padding — the flex bar reserves its own space).
	assert.match(html, /\.lp-js \[data-lp-view=read-slides\] #lp-stage\{flex:1;min-height:0;overflow:auto\}/, 'read-slides scrolls internally below the flex bar');
	assert.match(html, /html:not\(\.lp-js\) #lp-stage\{padding-top:48px\}/, 'the base bar-clearance padding is scoped to the NO-JS floor only');
});

test('Present centers via a flex child (flex:1 + place-items:center), not position:fixed', async () => {
	// Regression: Present used a JS-measured `--lp-vh` height, then `position:fixed;bottom:0`
	// — both misbehaved on a mobile in-app browser (layout viewport taller than visible),
	// pushing the slide DOWN. It is now the flex column's growing child, so the browser
	// sizes it to real visible space and place-items:center centers in what the eye sees.
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.match(html, /\.lp-js \[data-lp-view=present\] #lp-stage\{flex:1;min-height:0;[^}]*place-items:center/, 'the present stage is a flex child that centers its slide');
	assert.doesNotMatch(html, /--lp-vh/, 'no JS-measured viewport-height variable');
	assert.doesNotMatch(html, /\[data-lp-view=present\] #lp-stage\{position:fixed/, 'the present stage is no longer position:fixed');
});

test('the player inlines the transport kernel and fits the FRAME to the measured stage box', async () => {
	// fit() measures the stage's own clientWidth/clientHeight and publishes the scale as a
	// CSS var (--lp-fit-present) that sizes the ACTIVE FRAME to the scaled footprint — so
	// place-items:center centers a box that FITS the stage at any height. (A fixed 720px
	// frame overflowed a short phone stage; grid top-aligned it and pushed the slide down.)
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.match(html, /function fitScale\(/, 'the transport kernel is inlined into the player script');
	assert.match(html, /var st=lpEl\('lp-stage'\);if\(!st\)return/, 'fit measures the stage element directly');
	assert.match(html, /LP_NW=1280,LP_NH=720[\s\S]*setProperty\('--lp-fit-present',fitScale\(\{stageW:st\.clientWidth,stageH:st\.clientHeight,slideW:lpCW,slideH:lpCH,insetX:40,insetY:40\}\)\)/, 'the scale is published as a CSS var the frame sizes to');
	// The active frame + its section size to that var — the frame is the scaled footprint.
	assert.match(html, /\[data-lp-view=present\] \.lp-frame\.lp-active\{display:block;\s*width:calc\(var\(--lp-cw,1280px\) \* var\(--lp-fit-present,\.5\)\);height:calc\(var\(--lp-ch,720px\) \* var\(--lp-fit-present,\.5\)\)/, 'the active frame sizes to the scaled footprint, so it fits+centers at any stage height');
	assert.match(html, /createTransport\(\{count:slides\.length/, 'nav runs on the shared transport');
});

test('prev/next dock in a bottom nav row (#lp-nav), not over the slide', async () => {
	// The arrows moved from fixed side-overlays (which crowded the slide edges) into a
	// flex:none row BELOW the stage, so they never sit over slide content and the slide
	// keeps a symmetric centering box.
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.match(html, /<div id="lp-nav">\s*<button id="lp-prev"/, 'prev/next are wrapped in a bottom nav row');
	assert.match(html, /\.lp-js \[data-lp-view=present\] #lp-nav\{display:flex;flex:none;[^}]*justify-content:center/, 'the nav row is a centered flex row shown in present');
	assert.doesNotMatch(html, /#lp-prev\{left:/, 'the arrows are no longer edge-anchored side overlays');
});

test('every player view frames the slide with the shared lift and hands the engine its scale, never its own corner', async () => {
	// The frame carries the edge + shadow, not the scaled section: on the section a 1px
	// border shrinks to a sub-pixel hairline. And it carries them as the ONE slide-frame
	// filter (lib/core/slide-frame.mjs), because a frame border + its own 12px radius
	// rounded every slide of a SQUARE deck and, in the no-JS floor, cut the section's
	// border at each corner (the gapped corners seen on a phone). The EDGE is the engine's
	// (base.modifiers.css) and needs only --slide-edge-k; the frame adds the lift shadow.
	const { slideFrameShadow } = await import('../../../lib/core/slide-frame.mjs');
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	const rule = (re) => (html.match(re) || [])[0] || '';
	const views = {
		'read-slides frame': rule(/\[data-lp-view=read-slides\] \.lp-frame\{[^}]*\}/),
		'present frame': rule(/\.lp-js \[data-lp-view=present\] \.lp-frame\.lp-active\{[^}]*\}/),
		'no-JS frame': rule(/html:not\(\.lp-js\) \.lp-frame\{[^}]*\}/),
	};
	const lift = { 'read-slides frame': 'card', 'present frame': 'stage', 'no-JS frame': 'card' };
	for (const [name, r] of Object.entries(views)) {
		assert.ok(r, `${name} rule is present`);
		assert.ok(r.includes(`box-shadow:${slideFrameShadow(lift[name])}`), `${name} uses the shared lift`);
		assert.match(r, /--slide-edge-k:calc\(100 \/ \((?:var\(--lp-cwn,1280\)|1280) \* var\(--lp-fit/, `${name} tells the engine its on-screen scale`);
		assert.doesNotMatch(r, /border-radius|filter:|border:/, `${name} sets no radius, border or filter of its own`);
	}
	// flex:none is load-bearing: #lp-stage is a flex COLUMN, so without it each fixed-height
	// frame would flex-shrink to fit the stage — squishing the frame while the scaled section
	// stays full height and overflows (clipped). flex:none keeps the height; the stage scrolls.
	assert.match(views['read-slides frame'], /\.lp-frame\{flex:none;/, 'the frame does not shrink (the stage scrolls instead of squishing the slides)');
	for (const re of [/\[data-lp-view=read-slides\] section\[data-feybon-slide\]\{[^}]*\}/, /html:not\(\.lp-js\) section\[data-feybon-slide\]\{[^}]*\}/, /\[data-lp-view=present\] \.lp-frame\.lp-active section\[data-feybon-slide\]\{[^}]*\}/]) {
		assert.doesNotMatch(rule(re), /border-radius|box-shadow|border:/, 'the scaled section keeps the engine\'s own corner and carries no frame chrome');
	}
});

test('the embedded faces are font-display:fallback, so a cold player never shows the fallback solve', async () => {
	// Every engine face is `swap`, which laid a player's titles out in the fallback face and
	// re-laid them out a beat later when the real face decoded (the "text shifts after first
	// render" report, on an iPhone). The player's faces are data URIs already in the file.
	const withFaces = docHtml.replace(
		'<head>',
		'<head><style id="feybon-embedded-fonts">@font-face{font-family:X;font-display:swap;src:url(data:font/woff2;base64,AA)}</style>',
	);
	const { html } = await buildPlayerHtml({ docHtml: withFaces, source, now: 0 });
	const block = html.match(/<style id="feybon-embedded-fonts">[\s\S]*?<\/style>/)?.[0] ?? '';
	assert.match(block, /font-display:fallback/, 'the embedded faces use a short block period');
	assert.doesNotMatch(block, /font-display:\s*swap/, 'no embedded face still swaps');
});

test('present mode ships a speaker-notes sheet reading the baked asides (P3d)', async () => {
	// The player's docHtml carries a hidden aside.feybon-notes per slide (materialized
	// by the emulator). The sheet reads THAT — it creates no new note copy.
	const withNote = docHtml.replace(
		'<h1>Deck</h1>',
		'<h1>Deck</h1><aside class="feybon-notes" hidden data-slide="1">Pause and breathe.</aside>',
	);
	const { html } = await buildPlayerHtml({ docHtml: withNote, source, now: 0 });
	assert.match(html, /id="lp-notes-btn"/, 'the notes toggle control is present');
	assert.match(html, /id="lp-notes"/, 'the notes sheet shell is present');
	assert.match(html, /aside\.feybon-notes/, 'the sheet reads the existing note aside (no new copy)');
	assert.match(html, /toggleNotes/, 'the sheet has toggle wiring');
	assert.match(html, /Pause and breathe\./, 'the note aside rides in the baked DOM');
});

test('the player ships the Marp-equivalent chrome CSS (pagination + notes hide + sr-only description), not just the CLI docHtml', async () => {
	// Regression: the CLI's own docHtml bakes in a marpSystemCss block (pagination
	// content:attr(), aside.feybon-notes{display:none}, .feybon-description sr-only) —
	// but the Studio's browser-built docHtml (share-export.ts's buildSelfContainedDoc)
	// never included it. A Studio-exported deck carrying a `describe:` comment shipped
	// its accessible-description <p> fully VISIBLE — an extra, unstyled paragraph
	// duplicating the slide's own heading/body text, in Present AND Read Article — and
	// every deck's page-number span had no content:attr() binding to read from. Landing
	// this CSS in the ONE shared assembler (player-core.mjs's playerCss) closes the gap
	// for every host, CLI included, instead of leaving the CLI's copy as the only one.
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.match(html, /section\[data-feybon-pagination\]::after\{content:attr\(data-feybon-pagination\)\}/, 'page numbers render even when the host docHtml carries no pagination CSS of its own');
	assert.match(html, /aside\.feybon-notes,aside\.feybon-handout\{display:none!important\}/, 'speaker-note and handout asides stay hidden regardless of host docHtml');
	assert.match(html, /\.feybon-description\{position:absolute!important/, 'the accessible description is sr-only, never a visible extra paragraph on the slide');
});

test('present mode ships swipe, fullscreen, and flex-child viewport fill (P3c)', async () => {
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.match(html, /function swipeAction\(/, 'the swipe kernel is inlined');
	assert.match(html, /pointerdown/, 'the stage is wired for touch/swipe');
	assert.match(html, /swipeAction\(\{dx:/, 'a decisive horizontal drag turns the slide');
	assert.match(html, /id="lp-full"/, 'the fullscreen control is present');
	assert.match(html, /requestFullscreen/, 'fullscreen is wired (feature-detected)');
	// The present stage fills the flex column (flex:1) and centers — the browser sizes the
	// box to real visible space (100svh column − bar), not a JS-measured height. A mobile
	// in-app browser reports a layout height taller than the visible area, which is why the
	// old JS/fixed approaches pushed the centered slide DOWN (the reported "not centered").
	assert.match(html, /\.lp-js \[data-lp-view=present\] #lp-stage\{flex:1;min-height:0/, 'the present stage fills the flex column');
	assert.doesNotMatch(html, /--lp-vh/, 'the fragile JS viewport-height variable is gone entirely');
	assert.doesNotMatch(html, /function setStageHeight/, 'no JS viewport-height measurement remains');
	assert.match(html, /place-items:center;justify-content:center/, 'the oversized slide is centered in the flex stage box');
	assert.match(html, /addEventListener\('orientationchange',onResize\)/, 'the fit re-runs on orientation change');
	assert.match(html, /function onResize\(\)\{fit\(\);fitRead\(\);\}/, 'onResize just refits (present via fit, read-slides via fitRead) — no viewport remeasure');
});

test('the inlined transport kernel binds STABLE names (survives a minifying bundler)', async () => {
	// Regression: the kernel was inlined as bare `${createTransport.toString()}` — a
	// `function createTransport(){…}` DECLARATION. That works unminified (CLI), but the
	// docs-site PRODUCTION build minifies player-core and renames the module functions
	// (createTransport→Q, keyAction→G, PRESENT_KEYMAP→P). Their `.toString()` then no
	// longer declares the name the player code calls, so the Studio-exported player threw
	// `createTransport is not defined`, stripped `.lp-js`, and showed only the no-JS floor
	// on every browser. Binding to a fixed `var` decouples the call sites from the emitted
	// function name; passing the keymap explicitly avoids keyAction's renamed default.
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	for (const name of ['createTransport', 'fitScale', 'keyAction', 'swipeAction']) {
		assert.match(html, new RegExp(`var ${name}=`), `${name} is bound to a stable var, not a bare declaration`);
	}
	assert.match(html, /keyAction\(e\.key,PRESENT_KEYMAP\)/, 'the keymap is passed explicitly so the renamed default is never evaluated');
});

test('slides keep display:flex in every view so vertical centering survives (no "content rides high")', async () => {
	// Regression: the player views once forced `display:block` on the section, which
	// overrode the engine's base `section{display:flex;flex-direction:column}`. That made
	// `section.title{justify-content:center}` inert, so a cover slide's content flowed to
	// the TOP instead of centering — the "content rides high" / "title slide tiny" bug seen
	// on a real iPhone. Present must re-show the active slide as flex; read-slides + the
	// no-JS floor must NOT re-assert block (they inherit base flex).
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.doesNotMatch(html, /\[data-lp-view=read-slides\] section\[data-feybon-slide\]\{[^}]*display:block/, 'read-slides never forces block (keeps base flex)');
	assert.doesNotMatch(html, /html:not\(\.lp-js\) section\[data-feybon-slide\]\{[^}]*display:block/, 'the no-JS floor never forces block (keeps base flex)');
});

test('read-slides + the no-JS floor scale each slide with a wrapped transform, never CSS zoom', async () => {
	// Regression: switching Read·Slides + the no-JS floor to CSS `zoom` (to collapse the
	// layout footprint the way `transform` doesn't) reintroduced a KNOWN, previously
	// REJECTED bug: iOS WebKit does not re-resolve `container-type:size` + cqi/cqh — the
	// engine's whole typography/spacing scale — against a zoom-scaled container, so cqi
	// collapses to near-zero and the type renders illegibly tiny. Confirmed on a real
	// iPhone (engineering/gotchas.md "Preview slides collapse … CSS zoom", decision doc
	// 2026-07-02-preview-scale-zoom.md, REJECTED — headless Chromium cannot reproduce this,
	// so it silently looked fine in every CI gate). Fix: each slide is wrapped in a
	// `.lp-frame` sized to the SCALED footprint (so the flex column still packs tight
	// without zoom's layout-collapse), and the section inside is scaled with `transform`
	// (immune — cqi resolves once against its own intrinsic 1280x720 box).
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.doesNotMatch(html, /zoom:/, 'no view scales with CSS zoom (WebKit cqi/cqh collapse)');
	assert.match(html, /class="lp-frame"/, 'every slide is wrapped in a sizeable .lp-frame');
	assert.match(html, /\[data-lp-view=read-slides\] \.lp-frame\{flex:none;width:calc\(var\(--lp-cw,1280px\) \* var\(--lp-fit,\.28\)\)/, 'the frame carries the scaled footprint so the flex gap packs tight');
	assert.match(html, /\[data-lp-view=read-slides\] section\[data-feybon-slide\]\{width:var\(--lp-cw,1280px\)!important;height:var\(--lp-ch,720px\)!important;transform:scale\(var\(--lp-fit,\.28\)\);transform-origin:0 0/, 'read-slides scales the native canvas with transform, not zoom');
	assert.match(html, /html:not\(\.lp-js\) \.lp-frame\{width:calc\(1280px \* var\(--lp-fit\)\)/, 'the no-JS floor frame also carries the scaled footprint');
	assert.match(html, /html:not\(\.lp-js\) section\[data-feybon-slide\]\{width:1280px!important;height:720px!important;transform:scale\(var\(--lp-fit\)\)/, 'the no-JS floor scales with transform, not zoom');
	assert.match(html, /function fitRead\(\)/, 'the script fits the read-slides miniatures fluidly to the column');
	assert.match(html, /var frames=lpStage\?\[\]\.slice\.call\(lpStage\.querySelectorAll\(':scope > \.lp-frame'\)\)/, 'present toggles visibility on the frame wrapper, not the section');
});

// ── the deck's own canvas reaches the player (#1577) ─────────────────────────
//
// The player hardcoded 1280x720 in nine places, so a deck declaring any other `size:` was laid
// out by the engine for its real canvas — the type scale rides `--_sec-1cqi`, derived from that
// canvas — and then forced into an HD box. A 4K deck rendered every token at 3x: headings over
// body copy, slides cut off mid-word. Silently, because the same run's PDF was correct. 35 of
// the committed decks that declare a `size:` reproduce it.
//
// The geometry is THREADED from the host rather than derived from the document: both hosts
// already resolve it, and parsing it back out of our own emitted CSS would mean reading two
// different shapes with no rule at all in some fixtures.

test('a non-default canvas reaches every sizing site in the player CSS (#1577)', async () => {
	const css = playerCss(false, false, { w: 3840, h: 2160 });
	// Present frame + slide, read-slides frame + slide, and the no-JS floor: five sites, and a
	// miss in any one of them is a differently-broken deck rather than a smaller bug.
	assert.match(css, /\.lp-frame\.lp-active\{[^}]*width:calc\(var\(--lp-cw,3840px\) \* var\(--lp-fit-present/, 'present frame');
	assert.match(css, /\.lp-frame\.lp-active section\[data-feybon-slide\]\{width:var\(--lp-cw,3840px\)!important;height:var\(--lp-ch,2160px\)!important/, 'present slide');
	assert.match(css, /\[data-lp-view=read-slides\] \.lp-frame\{flex:none;width:calc\(var\(--lp-cw,3840px\) \*/, 'read-slides frame');
	assert.match(css, /\[data-lp-view=read-slides\] section\[data-feybon-slide\]\{width:var\(--lp-cw,3840px\)!important;height:var\(--lp-ch,2160px\)!important/, 'read-slides slide');
	assert.match(css, /html:not\(\.lp-js\) section\[data-feybon-slide\]\{width:3840px!important;height:2160px!important/, 'no-JS floor slide');
	assert.doesNotMatch(css, /1280px!important/, 'no HD literal survives for a 4K deck');
});

test('the fit math divides by the deck canvas, not by 1280x720 (#1577)', async () => {
	const js = await playerJs('', null, false, { w: 1080, h: 1920 });
	// The deck canvas is the fit's native divisor (LP_NW/LP_NH); the fit itself divides by the canvas the screen chose
	// (lpCW/lpCH, lib/core/screen-canvas.mjs), which is the deck's own for every canvas but a 4K one on a small screen.
	assert.match(js, /LP_NW=1080,LP_NH=1920/, 'the deck canvas is the native divisor');
	assert.match(js, /slideW:lpCW,slideH:lpCH,insetX:40,insetY:40/, 'present fit');
	assert.match(js, /slideW:lpCW,slideH:lpCH,insetX:40,insetY:0/, 'read-slides fit');
	assert.doesNotMatch(js, /slideW:1280/, 'no HD divisor survives');
});

test('the page turns off the text enlarging of Safari on an iPhone (#4699)', () => {
	// With captions and a guide or without: a slide is wider than a phone's screen in every one, so Safari enlarges its long text.
	for (const css of [playerCss(), playerCss(true, true), playerCss(false, false, { w: 1080, h: 1920 }, true)])
		assert.match(css, /^html\{-webkit-text-size-adjust:100%;text-size-adjust:100%\}$/m);
});

test("the no-JS floor's scale ladder follows the canvas, keeping the frame the same width", async () => {
	// The ladder shipped as fixed fractions of 1280 — a literal no find-and-replace over "1280"
	// would catch, because the number is not there. Unscaled, a 1080-wide story deck sits 778px
	// wide at the top rung instead of 922. The floor is a scrolling column, so the width is what
	// matters and the fraction is derived from it.
	const hd = playerCss(false, false);
	const story = playerCss(false, false, { w: 1080, h: 1920 });
	// ALL FOUR RUNGS, from the module — not just rung 0, and not literal arithmetic. An earlier
	// version of this cell asserted `Math.abs(1080*0.3319 - 1280*0.28) < 1`, which references
	// nothing under test and cannot fail for any edit: it documented the reasoning instead of
	// gating it. Corrupting any of the upper three rungs was invisible to the whole suite.
	const rungs = (css) => [...css.matchAll(/--lp-fit:(\.\d+)\}/g)].map((m) => Number.parseFloat(m[1]));
	const hdRungs = rungs(hd);
	const storyRungs = rungs(story);
	assert.deepEqual(hdRungs, [0.28, 0.4, 0.56, 0.72], 'an HD deck keeps the historical literals');
	assert.equal(storyRungs.length, 4, 'a non-default canvas still emits four rungs');
	// Each rung must put the frame at the SAME physical width as the HD deck's — that is what
	// the ladder means, and it is the property the derivation exists to preserve.
	storyRungs.forEach((r, i) => {
		assert.ok(Math.abs(1080 * r - 1280 * hdRungs[i]) < 1, `rung ${i}: 1080×${r} should match HD's 1280×${hdRungs[i]}`);
	});
});

test('the HD literals and the derived ladder cannot drift apart', () => {
	// Two arrays state the same ladder — the target widths and the byte-frozen HD literals — and
	// nothing made them agree. Re-tune one and the other silently disagrees, and because the
	// HD path takes the literal branch, no default export ever exercises the derived code.
	const derivedAtHd = playerCss(false, false, { w: 1280, h: 720 });
	const asIfNotHd = playerCss(false, false, { w: 1280.0001, h: 720 });
	const rungs = (css) => [...css.matchAll(/--lp-fit:(\.?\d*\.?\d+)\}/g)].map((m) => Number.parseFloat(m[1]));
	rungs(derivedAtHd).forEach((r, i) => {
		assert.ok(Math.abs(r - rungs(asIfNotHd)[i]) < 0.0002, `rung ${i}: the literal and the derivation disagree`);
	});
});

test('the canvas is taken from the host, DERIVED from the document, then defaulted (#1577)', () => {
	// Threading alone left the defect armed for any caller outside this repo — `lib/*` is a
	// published export, and the Tauri wrapper calls this from another tree. Each route is pinned
	// because each one silently produced a wrong-but-plausible player before.
	const doc = '<style>section{--_sec-1cqi:10.800px;--_sec-1cqh:19.200px}</style>';
	assert.deepEqual(resolveCanvas({ width: 3840, height: 2160, docHtml: doc }), { w: 3840, h: 2160 }, 'the host wins when it speaks');
	assert.deepEqual(resolveCanvas({ docHtml: doc }), { w: 1080, h: 1920 }, 'the document is read when it does not');
	// The CSS-string shape is what the engine's own resolveSize returns; a host wiring the
	// obvious object used to get a silent 1280x720.
	assert.deepEqual(resolveCanvas({ width: '1080px', height: '1920px', docHtml: doc }), { w: 1080, h: 1920 }, 'a CSS-string geometry falls through rather than defaulting');
	// One axis is worse than none: it asserts an aspect nobody stated and clips every slide.
	assert.deepEqual(resolveCanvas({ width: 1080, docHtml: doc }), { w: 1080, h: 1920 }, 'a half-stated geometry is not half-applied');
	assert.deepEqual(resolveCanvas({}), { w: 1280, h: 720 }, 'and only then the historical default');
});

test('a deck with NO declared size is byte-identical — the fallback is the historical canvas', async () => {
	// The whole class of decks that worked before this existed must not move a byte, which is
	// what lets the frozen-artifact golden stay put. Omitting the geometry is a supported call:
	// third-party callers and fixtures rely on it, so it defaults rather than throwing.
	const withOut = await buildPlayerHtml({ docHtml, source, now: 0, build: 'X', playerVersion: 'X' });
	const withHd = await buildPlayerHtml({ docHtml, source, now: 0, build: 'X', playerVersion: 'X', width: 1280, height: 720 });
	assert.equal(withOut.html, withHd.html, 'omitting the canvas is the same as passing the default');
});

test('assemblePlayer threads a declared canvas end to end (#1577)', async () => {
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0, width: 1080, height: 1350 });
	assert.match(html, /width:1080px!important;height:1350px!important/, 'the CSS carries the portrait canvas');
	assert.match(html, /LP_NW=1080,LP_NH=1350/, 'and so does the fit math');
});

test('Read·Slides is unified onto Present\'s frame, with a floating Home/End overlay + Present mouse wheel', async () => {
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	// fitRead now uses the SAME fitScale as Present (over ~86% of the stage height) so the
	// first slide matches Present and the next peeks — NOT the old fill-the-width math.
	assert.match(html, /function fitRead\(\)\{var st=lpEl\('lp-stage'\);if\(!st\)return;[\s\S]*?fitScale\(\{stageW:st\.clientWidth,stageH:st\.clientHeight\*0\.86,slideW:lpCW,slideH:lpCH,insetX:40,insetY:0\}\)/, 'read-slides fits to Present\'s footprint (86% height, 40px inset), reserving a peek');
	assert.doesNotMatch(html, /avail\/1280/, 'the old fill-the-width read-slides fit is gone');
	// The floating Home/End overlay: markup, view-scoped CSS, and the smooth-scroll handlers.
	assert.match(html, /<div id="lp-read-nav">/, 'the floating read-slides nav is in the markup');
	assert.match(html, /<button id="lp-top"[^>]*aria-label="Jump to first slide"/, 'a Home (top) button');
	assert.match(html, /<button id="lp-bottom"[^>]*aria-label="Jump to last slide"/, 'an End (bottom) button');
	assert.match(html, /\.lp-js \[data-lp-view=read-slides\] #lp-read-nav\{[^}]*position:absolute;right:calc\(16px \+ env\(safe-area-inset-right,0px\)\);bottom:calc\(16px \+ env\(safe-area-inset-bottom,0px\)\)/, 'the overlay is absolute bottom-right with SAFE-AREA insets, only in read-slides — the scroll flow is unobstructed');
	assert.match(html, /if\(topBtn\)topBtn\.onclick=function\(\)\{scrollStage\(0\);\}/, 'Home scrolls the stage to the top');
	assert.match(html, /if\(bottomBtn\)bottomBtn\.onclick=function\(\)\{var st=lpEl\('lp-stage'\);if\(st\)scrollStage\(st\.scrollHeight\);\}/, 'End scrolls the stage to the bottom');
	// AUTO-HIDE: starts hidden (opacity:0), reveals on scroll (.lp-show), idle-hides after
	// 1.5s, and each button hides via the `hidden` attr when its direction isn't actionable.
	assert.match(html, /\.lp-js \[data-lp-view=read-slides\] #lp-read-nav\{[^}]*opacity:0;transform:translateY\(6px\);pointer-events:none/, 'the overlay starts hidden (fades in on reveal)');
	assert.match(html, /#lp-read-nav\.lp-show\{opacity:1;transform:none;pointer-events:auto\}/, '.lp-show reveals it');
	assert.match(html, /#lp-top\[hidden\],#lp-bottom\[hidden\]\{display:none\}/, 'a button hides when its edge is reached');
	assert.match(html, /@media\(prefers-reduced-motion:reduce\)\{\.lp-js \[data-lp-view=read-slides\] #lp-read-nav\{transition:none/, 'reduced-motion snaps visibility');
	assert.match(html, /rStage\.addEventListener\('scroll',revealReadNav,\{passive:true\}\)/, 'scrolling reveals the control');
	// iOS/in-app WebKit coalesces the overflow container's scroll event during momentum, so
	// touch-drag never fired the reveal on mobile — touchstart/touchmove drive it reliably
	// (touchstart also = tap-to-summon). Regression guard for "auto reveal not working on mobile".
	assert.match(html, /rStage\.addEventListener\('touchstart',revealReadNav,\{passive:true\}\)/, 'touch (and a plain tap) reveals the control on mobile');
	assert.match(html, /rStage\.addEventListener\('touchmove',revealReadNav,\{passive:true\}\)/, 'a touch-drag scroll reveals the control on mobile');
	assert.match(html, /if\(navIdle\)clearTimeout\(navIdle\);if\(!navEngaged\)navIdle=setTimeout\(hideReadNav,1500\)/, 'it idle-hides after 1.5s unless engaged');
	// Present mouse wheel — one decisive notch = one slide (debounced), present-only.
	assert.match(html, /addEventListener\('wheel',function\(e\)\{if\(view!=='present'\)return;[\s\S]*?if\(wheelBusy\)return;[\s\S]*?t\[d>0\?'next':'prev'\]\(\);e\.preventDefault\(\);\},\{passive:false\}\)/, 'present advances/reverses on a decisive wheel delta, debounced, present-only');
	// A TRACKPAD PINCH arrives as ctrl+wheel and must be declined BEFORE the debounce, and
	// without preventDefault so the browser zooms instead (#1558's trackpad arm — the Studio
	// got this in #1555 and the player did not).
	assert.match(html, /if\(e\.ctrlKey\|\|e\.metaKey\)return;/, 'a trackpad pinch is not a wheel notch');
});

test('fileToDataUri returns null for a missing file (feeds the honesty report)', () => {
	assert.equal(fileToDataUri('/no/such/file.png'), null);
});

test('a runtime-inflated file:// <script> is REPORTED as stripped, not counted as an image', async () => {
	// Finding 1 regression: the script strip must run BEFORE image inlining, else the
	// script's file:// src gets data-URI'd and the honesty report silently lies.
	const withRuntime = docHtml.replace(
		'</body>',
		'<script src="file:///some/state-chart-runtime.js"></script></body>',
	);
	const { html, report } = await buildPlayerHtml({ docHtml: withRuntime, source, now: 0 });
	assert.equal(report.strippedScripts.length, 1, 'the runtime script is reported');
	assert.match(report.strippedScripts[0], /state-chart-runtime\.js/);
	assert.equal(report.images, 1, 'still exactly one real image — the script is not miscounted');
	assert.doesNotMatch(html, /state-chart-runtime/, 'the runtime script is gone from the output');
});

test('sanitizing at the section level also cleans the section element attributes', async () => {
	// Finding 2: an on* handler on the <section> itself must be stripped (outerHTML
	// sanitize), not survive because only innerHTML was cleaned.
	const evilSection = docHtml.replace(
		'<section data-feybon-slide="1" id="1" class="title">',
		'<section data-feybon-slide="1" id="1" class="title" onmouseover="steal()">',
	);
	const { html } = await buildPlayerHtml({ docHtml: evilSection, source, now: 0 });
	assert.doesNotMatch(html, /onmouseover/i, 'a handler on the section element is stripped');
});

// ── frozen-artifact golden ────────────────────────────────────────────────────
// The player is a FROZEN, shared artifact and its assembler is refactored across
// slices (player-core extraction, prune-kernel extraction). The property tests above
// each pin ONE aspect; this pins the WHOLE output byte-for-byte for a fixed, external-
// file-free fixture at now:0, so any unintended byte drift (attribute order, block
// order, whitespace, report shape) fails loudly and forces intent. Re-bless ONLY with
// a deliberate player change: update the sha in the SAME commit and say why.
test('the assembled player is byte-for-byte stable (frozen-artifact golden)', async () => {
	const goldenDoc = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Golden</title>
<style id="feybon-embedded-fonts">@font-face{font-family:X;src:url(data:font/woff2;base64,AA)}</style>
<style>section[data-feybon-slide]{color:red}.unused-x{color:blue}</style>
</head><body>
<section data-feybon-slide="1" id="1" class="title"><h1>Golden deck</h1><aside class="feybon-notes" hidden data-slide="1">A note.</aside><p>Body.</p></section>
<section data-feybon-slide="2" id="2" class="content"><h2>Two</h2><ul><li>a</li></ul></section>
</body></html>`;
	const goldenSource = '---\npalette: indaco\n---\n\n# Golden deck\n\nBody.\n';
	const { html } = await buildPlayerHtml({ docHtml: goldenDoc, source: goldenSource, title: 'Golden', now: 0, build: 'GOLDEN', playerVersion: 'GOLDEN' });
	const sha = crypto.createHash('sha256').update(html, 'utf8').digest('hex');
	// Re-blessed for the US-English sweep (2026-08-30). The player inlines its own
	// source COMMENTS, so a one-word prose fix moves the artifact: `analogue` →
	// `analog` in a comment in the wheel handler. Diffed before/after — exactly two
	// lines move, and the second is forced by the first: the CSP `script-src`
	// sha256 is derived from the script text, so it MUST change when the script
	// does. No markup, attribute, block order or behavior moved.
	// Re-blessed for the live FLOW-HEIGHT charts in Read·Article: the article CSS gained the
	// Re-blessed for the player's LANDMARK skeleton (semantic-html ADR §15.1, §17.3). Four
	// deliberate edits, and nothing else moved — verified by diffing the assembled output:
	//   · `div#lp-app` → `main#lp-app` — the player discards the deck container, so §4A's
	//     deck-level landmark does not survive into it; the shell has to supply its own. It
	//     wraps all three views, so the `main` is stable as the view switches.
	//   · `nav#lp-toc` gains `aria-label="Slides"` — it was a NAMELESS landmark, which §8-#3
	//     bars: a screen reader could reach it but not say what it was.
	//   · `#lp-count` gains `aria-live="polite"` and a spelled-out `aria-label` ("Slide 2 of
	//     7") set alongside the visible "2 / 7" — gap G3. The visible text is unchanged.
	// Re-blessed AGAIN for the ARIA best-practice pass: the player's 12 decorative chrome
	// icons (the inline 24x24 viewBox SVGs in the tab bar, nav arrows and toggles) gained
	// `aria-hidden="true" focusable="false"`. Their buttons already carry aria-labels, so
	// the icons never corrupted an accessible NAME — but an un-hidden inline SVG can still
	// surface in an AT graphics rotor as noise, and `focusable="false"` keeps legacy
	// engines from tabbing into them. Attribute-only: no CSS, no layout, no script.
	// Re-blessed AGAIN for the G10 follow-up: `#lp-bar` is now a `<header>` (axe's `region`
	// rule caught the deck TITLE sitting outside every landmark, so a screen reader
	// navigating by landmark skipped the one string naming the deck), and every
	// `role="img"` chart svg now references its own `<title>`/`<desc>` by id
	// (`aria-labelledby`/`aria-describedby`) instead of relying on a bare child `<title>`,
	// which VoiceOver/Safari and older JAWS drop. Tag + attribute only — `#lp-bar` is
	// styled by id, so the retag costs no CSS, no layout and no script.
	// Re-blessed for the adversarial-review round: `#lp-count` splits into a visible,
	// aria-hidden numeral plus an sr-only live region carrying "Slide N of M". The prior
	// shape put `aria-label` on a bare <span> (role `generic`), where ARIA prohibits it —
	// and a live region announces its changed TEXT, not its name, so a screen reader got
	// "2 / 7" regardless. Adds one <span> + one sr-only rule; the visible counter is
	// unchanged. Re-hosted charts in the Read view also get suffixed ids so the clone
	// stops duplicating the originals' ARIA-referenced ids (axe duplicate-id-aria).
	// The sr-only rule uses `clip-path: inset(50%)` rather than the classic
	// `clip` + `margin:-1px` pair: the box is already out of flow, so the negative margin
	// buys nothing, and HARD RULE #20 keeps margins out of this engine's CSS on principle
	// (this file is not in the gate's scan path, which is not a reason to write one).
	// A pure-attribute + tag change plus that one hidden-utility rule: no layout, no
	// script behavior. Deliberate.
	// (Prior bless: the `.lp-chart` width-container rules for flow-height chart re-hosts.)
	// Re-blessed for #1462 item 3 — the player now resolves ALL of its chrome through one
	// scoped `lpEl(id)` helper instead of bare `getElementById`. The document body IS deck
	// content and `id` survives sanitization, so a slide carrying `id="lp-next"` won tree
	// order and left the shipped Next button with no handler at all (observed on a real
	// exported artifact; keyboard nav still worked, so nothing looked wrong until someone
	// clicked it). Every real chrome node sits on a direct-child chain from `#lp-bar` or
	// `#lp-app`, while authored content is always a descendant of `#lp-stage` — so a child
	// combinator is a boundary a deck structurally cannot cross. Script-only: adds the
	// CHROME map plus the helper, rewrites 21 lookups and roots the `#lp-toc a` /
	// `#lp-article [id^=lp-sec-]` collection queries at the resolved element. No markup, no
	// CSS, no layout. Re-blessed AGAIN in the same PR: scoping the SELECTOR was not enough. The
	// adversarial trio broke it before merge — a descendant selector matches a chain a slide
	// builds itself, so twelve lookups still resolved to deck content. The lookups are now
	// ANCHORED at roots resolved via `body > #lp-app` / `body > #lp-bar`, which a slide can
	// never be a child of, and queried relative to those with `:scope`. Script-only.
	// Re-blessed for #1558 — the present stage's swipe rule now COUNTS THE FINGERS. A
	// two-finger pinch used to turn the slide, and worse than on the Studio surfaces this
	// mirrors: being pointer-based, the second finger's pointerdown overwrote the single
	// sx/sy, so the first finger's pointerup was measured against the OTHER finger's start —
	// a dx of roughly the whole inter-finger span, the strongest swipe signal there is.
	// #lp-stage carries touch-action:none, so the browser's own pinch-zoom was suppressed too
	// and the gesture did the wrong thing instead of the right one. Script-only: a pointer-id
	// list plus a pinch flag, a window-level release for contacts that end off the stage, and
	// a pointercancel handler. No markup, no CSS, no layout, and the one-finger swipe, the
	// keyboard and every control behave exactly as before. Signed off with a demo deck
	// exported in both schemes per CLAUDE.md's export gate.
	// Re-blessed AGAIN in the same PR, after the adversarial trio: counting contacts on the
	// STAGE left the player's own chrome (#lp-bar above, #lp-nav below — 119px, 14% of a phone
	// screen) outside the count, so a pinch with one finger there counted as ONE contact and
	// still turned the deck, at every width. Contacts are counted on the WINDOW now, plus an
	// e.isPrimary re-sync so a release the platform eats cannot latch the guard. Still
	// script-only.
	// Re-blessed a THIRD time, after a second trio round found three things wrong with that:
	// (1) a TRACKPAD pinch still turned the deck on every laptop — it arrives as ctrl+wheel,
	// which no finger count can see, so the wheel handler now declines it (and does NOT
	// preventDefault, so the browser zooms instead); (2) the re-sync was type-blind, and
	// isPrimary is per pointer type — a mouse click or stylus tap wiped fingers that were still
	// down and re-armed the very cross-contact measurement this change exists to kill; (3) the
	// guard had three overlapping reads, none individually killable by a mutation, so it was
	// reshaped to one. Script-only throughout: no markup, no CSS, no layout.
	// Re-blessed for the DECK-MODE toggle. The player script gained `applyDeckMode`, which adds
	// and removes the deck's own color-mode class on every section when the viewer flips the
	// toggle — the fix for a `color-mode: dark` deck rendering as a dark slide marooned on a
	// light page, because the old toggle re-themed the chrome and left the pinned slides. The
	// only other movement is conditional and absent here: `data-lp-deck-mode` is stamped on
	// <html> ONLY when the deck declares a pinning `color-mode:`, and this fixture's source
	// declares none, so the golden's markup is unchanged and the delta is script bytes alone.
	// Re-blessed for three review fixes, all script-or-CSS, no markup change here.
	// (1) `applyDeckMode` now SKIPS a slide pinned to the opposite scheme. Stamping the
	//     deck-wide `dark` class onto a `_class: … light` slide left the token rules to
	//     restore the light values correctly while every CLASS-keyed engine rule still fired —
	//     and `section.dark …{color:var(--on-bg-inverse-secondary)}` uses a constant with no
	//     light/dark pair, so nothing could undo it: white on white, 1.0:1, in the exported
	//     file's DEFAULT state, on examples/mermaid-diagram-surface.md slide 4.
	// (2) The two `pinned()` restore rules gained `:not(.print)`, matching the `.dark` rule
	//     beside them. A slide can hold both classes, and at (0,4,1) these outranked
	//     `section.print` (0,1,1), so a toggle to dark replaced the B&W-safe print band.
	// (3) Diagram paint that equals a scheme-varying token now rides as that TOKEN, so a baked
	//     diagram follows the viewer's toggle instead of freezing at export.
	// This fixture declares no pinning `color-mode:` and carries no diagram, so (1) and (3)
	// contribute script bytes only and (2) contributes two selector fragments.
	// Re-blessed for the notes-affordance gate (#1833). The player hid the notes BUTTON when a
	// file carried no notes, but left the 'n' key live and the panel in the layout — so a deck
	// exported with `--strip-notes` still slid up a sheet reading "No notes for this slide.",
	// telling the recipient the deck HAD notes, which is the disclosure the flag exists to
	// prevent. `hasNotes` now gates the panel and the key as well as the button. Diffed
	// before/after: THREE script lines move, plus the CSP `script-src` sha256, which is derived
	// from the script text and so is forced by them. No markup, attribute or block order moved —
	// this fixture's `aside.feybon-notes` means `hasNotes` is true here, so the gated branches
	// contribute bytes, not behavior, to the golden.
	// RE-BLESSED 2026-09-06: `playerCss` gained three `#lp-article .lp-roster` rules so a
	// team-profile roster's portraits render at 1.9em in Read·Article instead of natural
	// size. team-profile is the first layout to emit `<img>` from a transform, so the
	// article had no rule for one. Bytes move for EVERY deck because this is the shared
	// stylesheet — that is what this golden is for, and it is the only reason it moved.
	// RE-BLESSED 2026-09-07. The roster rules, over four rounds. What they do now:
	//   .lp-roster>li            flex row — portrait, then the words
	//   .lp-roster>li>img        the portrait: 1.9em circle, align-self:flex-start
	//   .lp-roster>li>div        the words, flex:1 min-width:0
	//   .lp-roster>li>div img    DESCENDANT — caps any image the author put in the row
	//   .lp-roster>li>div :is(ul,ol)  DESCENDANT — a nested list at any depth
	//
	// The COORDINATES below are measured on a NAMED deck, and the naming is the point: an
	// earlier version of this note carried numbers from a deck it did not identify, a
	// checker rebuilt the shape and got different x/w, and a later version carried a y
	// value forward across a change that had moved it. Both were caught by review, not by
	// this test — a sha pins bytes, never geometry.
	//
	// Deck: `## T` then `- Ada Okafor / - \`Sponsor\` / - Owns three things: / - staffing /
	// - budget`. NO portrait, which is why the row is full width. Chromium, 1440px viewport,
	// Read·Article opened by clicking the real control. Measured on the rules above:
	//   row       x=475   y=190.1  w=740  h=109
	//   sub-list  x=475   y=226.5  w=740  h=67.3   margin 5.4px 0 0
	// Before the wrapper the sub-list sat at y=190.1 — the row's own baseline, floated to
	// its right at w=105 — because it was a flex ITEM of the row. y is the claim; x and w
	// move with whether the row carries a photo.
	// RE-BLESSED 2026-09-08 — one CSS rule added to `#lp-article`, lifting the
	// `guards: strict` line clamp inside the Read column. The projection clones the
	// live slide DOM, so a trimmed paragraph arrived here carrying its inline
	// `-webkit-line-clamp`, and a reader who opened Read view precisely to get the
	// full text was handed the slide's seven-line truncation instead. Un-clamping is
	// lossless: `-webkit-line-clamp` truncates visually and removes nothing, so the
	// whole paragraph is already in this DOM. The rule uses `display:revert`, not
	// `display:block`: `list-item` is a trimmable role, so it lands on `<li>`, and
	// `block` demotes the item out of `display:list-item` — the bullet vanishes and an
	// `<ol>` stops incrementing. Found by two independent reviews; see
	// `engineering/decisions/2026-09-07-overflow-guards-trim.md`.
	// RE-BLESSED — setView now mirrors the CSS view-hide onto the inactive pane's HIDDEN
	// ATTRIBUTE, so a text extractor stops reading the deck twice. The player ships the deck
	// in two places at once (the slide stack in #lp-stage, the prose article in #lp-doc) and
	// Readability's visibility check never consults COMPUTED style, so both were extracted
	// whichever view was open: measured 2255 words for a 1080-word deck, every sentence
	// duplicated. Diffed the assembled golden before and after — EXACTLY TWO hunks move, and
	// the second is forced by the first: 14 lines enter the inline script, and the CSP
	// `script-src` sha256 is derived from that script text. No markup, CSS, attribute, block
	// order or shipped-DOM change. Verified on the real artifact in Chromium across all three
	// views: extraction drops to 1080/1080/1040 words with no duplication, the reader-mode
	// gate still passes in every view, and the screenshots are pixel-identical before/after.
	// RE-BLESSED AGAIN, same branch, because driving a REAL Firefox contradicted the note
	// above. `#lp-doc` now ships with the `hidden` ATTRIBUTE in the markup rather than
	// getting it from setView alone. A reader-mode extractor reaches this file by one of two
	// paths and they disagree about JavaScript: Firefox for iOS readerizes the LIVE DOM (it
	// calls readerize() inside the webview), but Firefox on the desktop reaches
	// about:reader?url= by RE-FETCHING the URL and parsing the server HTML with NO SCRIPTS
	// RUN. Measured against Firefox 142 with a purpose-built probe page: a paragraph added by
	// page JS never appears in the reader, and a `hidden` attribute set by page JS is ignored
	// outright. So on that path nothing setView does is visible, and this player still handed
	// the reader both copies of the deck — 2291 words for a 1080-word deck, exactly the
	// duplication the previous commit claimed to have fixed. With the attribute shipped it
	// reads 1099, single copy.
	// #lp-doc and not #lp-stage is forced: the no-JS floor needs the slides laid out when no
	// script runs, so the stack can never ship hidden. Verified in Firefox with scripting
	// disabled — 16 of 16 slides still visible, #lp-stage display:flex. Visually a no-op:
	// screenshots of all three views are pixel-identical to the pre-change build, and the
	// default view is present, where the CSS already set #lp-doc to display:none.
	// RE-BLESSED — the Read·Article's diagram sizing moved out of `feybon.css` and into this
	// file. IN THIS GOLDEN exactly ONE thing moves: the string
	// `#lp-article .lp-figure svg[aria-roledescription]{width:auto;max-width:100%}` enters the
	// stylesheet. Nothing else — removing just that string from the assembled artifact
	// reproduces the previous sha byte for byte, and the fixture carries no diagram, no
	// mermaid CSS and `now: 0`, so neither the reverted kernel rule nor a timestamp is in it.
	// No markup, script, attribute or block-order change, so the CSP sha is untouched.
	// (Separately, on a five-family diagram deck the whole shipped artifact moves by two CSS
	// hunks — that rule in, the reverted `figure>svg[aria-roledescription]` arm out — plus the
	// embedded `generatedAt`. That deck is not this fixture.)
	// WHY: forcing the figure band onto a diagram maximizes it — a 238x67 flowchart drew at
	// 1100x310 with labels 4x the body text beside it. `width:auto` takes the diagram's own
	// viewBox size and `max-width:100%` scales it DOWN to the column, never up; the axis that
	// binds follows from the aspect with no per-family rule. Keyed on `aria-roledescription`
	// so it cannot reach a chart, which is token-driven and must keep filling its band.
	// The rule sits HERE rather than in `mermaid.css` because the Studio's article pane ships
	// no `feybon.css` at all, and because a kernel rule at (0,1,2) loses to the generic
	// `#lp-article .lp-figure svg` (1,1,1) above — which is what the reverted arm's
	// `!important` was paying for. `mermaid.css` § THE RE-HOSTED FIGURE has the long form.
	// Re-blessed for the DIAGRAM FLOOR (2026-09-24): a long Mermaid diagram (2:1 or more
	// either way) in the article stops shrinking at 12/14 of its natural size and its figure
	// scrolls sideways, so a 1409x67 LR flowchart keeps 12px labels at 390px instead of
	// 3.4px. Three CSS blocks land in the article stylesheet — `#lp-article .lp-figure.lp-diagram`
	// (the property defaults + overflow-x), its `[style] svg[aria-roledescription]` width
	// clamp, and an `@media print` block that lets the floor give way on paper. Deleting
	// exactly those three blocks' text from the assembled output reproduces the
	// previous sha (1b4e1756…) byte for byte. The fixture carries no diagram, so the kernel's
	// new figure attributes are not in it; no script, markup or CSP change.
	// Re-blessed for the reader view's SUBTITLE (followup 2350-p1): the article CSS gained one rule,
	// `#lp-article .lp-subtitle`, for the line the masthead seats under a heading. Diffed the
	// assembled output before/after: that declaration is the only thing that moved.
	// Re-blessed for the reader view's VIDEO CARD (followup 2350-p3): the article CSS gained the
	// `#lp-article .lp-video*` rules, then `margin:0` on `.lp-video` once driving a real player
	// export showed the UA figure margin indenting the card 40px. Diffed before/after: those rules
	// are the only thing that moved. Then once more after driving a video WITH a poster: the thumbnail
	// became a background tile (the player's `img-src data:` CSP turned a remote `<img>` poster into a
	// broken-image icon) and the card's figcaption left-aligns under the card. Only
	// `.lp-video-thumb` and `.lp-video figcaption` moved.
	// Merged with the diagram floor above: both only ADD article CSS rules, and the assembled output
	// differs from main's by exactly the `.lp-subtitle` and `.lp-video*` rules.
	// Then the video card's width: the link card sized to its content, so a card with a poster tile
	// and one without sat at different widths down the article (seen on an iPhone). `.lp-video-link`
	// now fills the column up to 24em; only that rule moved.
	// Re-blessed for the ONE slide frame (2026-09-25-one-slide-frame.md): the three
	// frame rules (present, read-slides, no-JS) drop their own 12px radius, border and
	// box-shadow for the shared drop-shadow filter from lib/core/slide-frame.mjs, and the
	// no-JS section loses its own radius + border. CSS only: no markup or script moved.
	// Re-blessed again for the ENGINE-owned edge: the frames trade the drop-shadow filter
	// for a box-shadow lift plus --slide-edge-k, and the embedded faces go font-display:block.
	// Then the spatial figure's caption: `.lp-spatial` became a two-row grid (chart row, caption
	// row) and its `.chart-body` gained `min-height:0`. The body used to fill the whole 3:2 box,
	// so the figcaption sat below it and `overflow:hidden` clipped it; no word cloud ever showed
	// its caption. Only those two `#lp-article .lp-spatial` rules and their comment moved.
	// Then the word cloud fills its figure: the 3:2 size box left the lower two-thirds empty
	// above the caption, so `.lp-spatial` became an inline-size container as tall as the cloud's
	// own viewBox SVG at full width, with 2% inline padding for a glyph that breathes past the
	// viewBox. Only the `#lp-article .lp-spatial` rules and their comment moved, plus the
	// flow-height comment's "unlike lp-spatial".
	// Then the coda (followup 2358-p1, on top of #2442's `withCoda`): the embedded prose
	// projection tags a slide's key-insight panel and below-note `.lp-insight` / `.lp-note`, and
	// the article CSS gained those two rules plus the insight's first/last-child reset. The
	// projection kernel and those three rules are the only things that moved.
	// Then a slide's web link (followup 2358-p3): the sanitizer drops `target`, so a video poster
	// took the player's own tab to the clip. The player script gained one delegated click handler
	// on #lp-stage that opens a slide's http(s) link in a new tab; nothing else moved.
	// Then the no-JS controls: iOS Quick Look previews this file with scripting off, so every
	// toolbar button was dead there. The markup gained two hidden radios and a checkbox at the
	// top of <body>, a <label> twin for the Present / Read·Slides tabs and the moon, and the
	// shared icon SVGs moved into constants (same bytes). playerCss gained the gated no-JS
	// rules (labels, the swipe-per-slide Present view and its two-axis fit ladder, the flip's
	// icon and color-scheme), and themeDualMode's dark block gained the flip's own rules. The
	// script did not change, so the CSP hash did not either. The Present strip is screen-only
	// (print keeps the column), and the hidden inputs are position:fixed.
	// Then the no-JS page states a concrete color-scheme per baked scheme, as the script
	// stamps it, where it used to inherit the sheet's `light dark` (found by the new
	// integration test's style comparison).
	// Re-blessed for canonical ATTRIBUTE ORDER (2026-10-17, host parity §11.9): every element in a
	// slide now takes its attributes in name order, so the CLI and the Studio serialize a slide the
	// same way whatever wrote them. Diffed: exactly three lines move, two <section> tags and one
	// <aside>, each the same attributes reordered; nothing else.
	// Re-blessed for #1501: the slide and frame lists are rooted at the player's own #lp-stage
	// (`:scope > .lp-frame`, `:scope > section[data-feybon-slide]`) instead of the document.
	// Diffed before/after: the runtime script's two list declarations (and their comment) move,
	// and the CSP `script-src` sha256 moves with them. No markup, CSS or block order moved.
	// Re-blessed 2026-10-26 (#2904) on top of that: the Read view's font stacks (Outfit and Playfair) end in
	// 'Noto Color Emoji', so an emoji in the article draws from the embedded font like the slides do. Seven stacks
	// in the player CSS moved; nothing else.
	// Re-blessed 2026-11-09 for the step cursor (engineering/decisions/2026-11-09-steps-as-a-behavior.md): the
	// player inlines `stepMove`, `stepEnter`, `applyStepAt` and `stepsOfSection`, hands the first two to
	// createTransport, and paints the step in render(). Script only; the golden deck has no stepping slide, so
	// no markup, CSS or block order moved, and the CSP `script-src` sha256 moves with the script. Same day, after the red
	// team: `beforeprint` / `afterprint` rest every stepping slide for print (S1), and the live region names the step.
	// Script only again. Then the owner's D2: a jump onto a build starts it at step 0 (`jumpStep`, the 'jump' arm of
	// `stepEnter`), and narration moves with `go(i, true)`. Script only. Then the adversarial pass on D1/D2: Play rests
	// the shown slide first, and `stepEnter` refuses an unknown direction. Script only.
	// Re-blessed 2026-11-10 (#3095, `typography:`): the Read view's four hard-coded font stacks read
	// var(--font-display) / var(--font-body) with the old stacks as fallbacks, and the player CSS gains
	// one rule per type set (`articleTypographyCss`), so the article follows the deck's set. CSS only. Rebased on
	// the step cursor above, so the sha covers both.
	// Re-blessed 2026-11-11 (the meta record, step 2, rebased on both above): the notes-hide rule also hides the new
	// reader-note channel, `aside.feybon-notes,aside.feybon-reader{display:none!important}`. One CSS rule moved.
	// Re-blessed 2026-11-17 (#3259): the present stage measures a swipe from the press to the LAST pointermove,
	// not to the pointerup's own point. Mobile Safari reported (0, 0) on every touch pointerup (iOS 26.5 simulator,
	// platform suite run 44013499171), so a tap read as a drag to the page corner and could turn the slide. Script
	// only: one pointermove listener and two variables; the one-finger swipe and the pinch guard behave as before.
	// RE-BLESSED for the light cover (`cover-layout: light` → `cover-light`, lib/core/resolve-cover-layout.js).
	// The player's scheme pins learn the new class: `:not(.cover-light)` joins the title and
	// closing force-dark arms and the unpinned-section exclusion, and `.cover-light` joins the
	// light-pin restores, and the script's `pinsOpposite` leaves a light cover's classes alone when
	// the viewer toggles (the engine may have stamped a deck-wide `dark` on it; the cover CSS outranks
	// that, so the slide stays light in every scheme). So the dark-mode CSS text and one script line move for every export (and the
	// CSP `script-src` sha with it); no markup or block order moves. What it RENDERS moves
	// only on a slide carrying `cover-light`: the selectors gain a class no other slide has, so
	// every other slide matches exactly the rules it matched before (pinned by the matcher tests
	// in this file, which assert by `el.matches()`, not by text).
	// Re-blessed 2026-11-20 (four notes, engineering/decisions/2026-11-20-four-notes.md): the reader note became the
	// handout, so the notes-hide rule reads `aside.feybon-notes,aside.feybon-handout{display:none!important}`, and the
	// Read article gains one `.lp-handout` rule set, where each slide's handout now prints. CSS only.
	// Re-blessed 2026-11-20 (#3304, the screen canvas): the JS-path frame and slide rules read the canvas from
	// --lp-cw/--lp-ch/--lp-cwn with the export's canvas as the fallback, and fit()/fitRead() pick it with lpCanvas,
	// which carries the kernel's own `screenCanvas` as text (lib/core/screen-canvas.mjs): a 4K deck lays out on HD where the slide is shown at 2,560 device px or fewer.
	// For this HD golden the values are unchanged (1280x720); the no-JS floor's CSS is unchanged byte for byte.
	// Merged again 2026-11-21 with the four notes (main): the screen canvas (#3304) on top, measured on the merged tree.
	// Re-blessed 2026-11-29 (the symbols fallback, engineering/typography.md § The symbols fallback): the player chrome's and the
	// Read article's font stacks name 'Feybon Symbols', 'Feybon Symbols Mono' and 'Noto Color Emoji' before the system fonts, and the
	// article's code style names the mono twin. CSS text only; no markup or block order moves.
	// Re-blessed 2026-12-02 (the value-word renames, plain-english-key-renames.md §5): the inlined engine CSS names the
	// new classes (`typography-editorial`, `spectrum-thick`, `kpi.lead`, `data-img-composition="full-bleed"`, …). Selector
	// text only; every rule's declarations, and so every rendered pixel, are unchanged.
	// Re-blessed 2026-12-04 (THEME 1.0's names, token system T6): the player's pruned CSS names the 1.0 tokens
	// (`--cat-N`, `--cat-N-pale`, `--bg-inverse` …) where it named the old ones. Token names only, no declaration added or
	// changed; the rendered galleries are pixel-identical before and after.
	// Re-blessed 2026-12-14 (#4137): the fullscreen button also hides when the document may not go fullscreen
	// (`document.fullscreenEnabled === false`, as WebKit reports in the --lenses hand-over's sandboxed frame). One
	// expression in the script; no markup or CSS moves.
	// Re-blessed 2026-12-15 for the shared control layer (#4238, lib/ui/README.md), recomputed on top of #4137's re-bless; owner signed off the
	// renders. The chrome CSS gains the layer's button and bar chunks (tokens
	// inlined) and drops its own look rules and their hex fallbacks; the bar, its buttons and the nav arrows gain `class="lx-ctl"`
	// hooks after their id. Behavior, keyboard and the script are unchanged; the rendered controls change by design.
	// Re-blessed 2026-12-15 (#4063, the View picker in the player's bar), on top of #4238; diffed against main's output
	// for this fixture: 76,727 -> 88,054 bytes (+11,327). The bar's children reorder (count, notes, mode, then fullscreen)
	// and gain the progress line (#lp-progress, its fill and its tap tip); the title (flex basis 0) shrinks first, with an ellipsis, instead of a
	// fixed max-width; the chrome CSS gains the layer's menu chunk (with its new label and indicator rules) and the View,
	// progress and phone rules; the script gains the progress fill and tap, three CHROME entries and the View menu
	// (drawn only on a --lenses file's message, so this golden draws none), and the Present keys leave Space and Enter to a
	// focused button. The bar's icons take the Studio's lucide shapes (Speaker notes is StickyNote, not three lines
	// that read as a menu; FileText, Moon, Play/Pause, MousePointer2, and Maximize turning to Minimize while full screen).
	// View is the Studio's reader-view pill (the current view's FileText or Glasses icon, its name, a down chevron).
	// On phones the pill keeps a fixed size (icon and chevron, icon alone under 340px), the title keeps a floor above
	// 440px, and fullscreen also listens for webkitfullscreenchange (the second maker-checker review).
	// The CSP hash moves with the script.
	// Re-blessed 2026-12-18 (deck links, owner event fc7c8b97): the stage's link handler is the one rule every surface
	// shares (lib/core/link-open.mjs). A web link opens in a new tab with no opener or referrer for a middle, Ctrl, Cmd,
	// Shift or Alt click too (a modified click was left to the browser), any other address opens nothing, and a slide
	// link (#id) moves the deck to its slide. A click inside an address-less `<a>` nested in a link is the outer link's
	// (`__feyLinkOf`), and an https address must parse as a URL. Script text only, and the CSP hash with it; the
	// golden fixture holds no link, so no markup or CSS moves. Recomputed when `linkHrefKind` was split into two
	// nested helpers (the quality gate's complexity bound): the same answers, new script text. Recomputed 2026-12-20
	// (checker review): a slide link's id is read as `linkHrefKind` reads the address (a tab, LF or CR deleted, the
	// ends trimmed). Script text and the CSP hash only.
	// Re-blessed 2026-12-21 (the motion cleanup, engineering/motion.md rule 7): `.lx-ctl` names its transition properties
	// (color, background-color, border-color, box-shadow, opacity) instead of `transition: all`. One declaration in the
	// button chunk becomes three; duration and curve are unchanged. The bar renders pixel-identical in light and dark, and a
	// hover fades over the same frames; the owner signs off the renders before merge.
	// Recomputed 2026-12-22 for the merge of both changes above: the deck-link script and the motion cleanup's CSS
	// together; neither moves the other's bytes.
	// Re-blessed 2026-12-22, two changes merged (#4403 with main). The motion cleanup (engineering/motion.md rule 7):
	// `.lx-ctl` names its transition properties instead of `transition: all`; the bar renders pixel-identical and the owner
	// signed off the renders. The palette rename (R4, engineering/decisions/2026-12-16-vocabulary-rename.md): the fixture's
	// own source says `palette: indaco` where it used the retired key, and the player embeds the source. Neither moved
	// the packer. The house curves (engineering/motion.md §3, 2026-12-23): the controls' fade runs on --ease-out's value and
	// the progress line on --ease-in-out's (--ctl-ease-move). Recomputed 2026-12-23 for the merge with the deck-link script (#4352).
	// Re-blessed for the product's new name (#4223, S0). Built from the pre-rename tree (3895f381) and from this one,
	// then diffed with the old names mapped to the new: two lines differ. The base64 document envelope says
	// `"format":"feybon","engine":"feybon"` (identical once decoded and mapped), and the CSP `script-src` sha256 follows the
	// script text, which carries the renamed class and id prefixes. No markup, attribute, block order or behavior moved.
	// Re-blessed for Safari's text enlarging on an iPhone (#4699): the output gains one CSS rule,
	// `html{-webkit-text-size-adjust:100%;text-size-adjust:100%}`, and nothing else moved (diffed against main).
	assert.equal(sha, '667d22d8038720186b56b2f02db774bb4ccc6ad11b255565fa308c64ed1cf749', 'player bytes moved — if intentional, re-bless this sha in the same commit and say why');
});

test('generic article-table chrome is scoped away from chart re-hosts (.lp-chart)', async () => {
	// A flow-height chart re-host (roadmap) OWNS its table look via its figure-broadened layout
	// CSS. The generic `#lp-article td` chrome is ID-specific (1,1,1) and would otherwise BEAT the
	// layout's class-level (0,1,2) cell rules — zeroing roadmap's grid hairlines, cell padding,
	// and first-column accent stripe. The `:not(.lp-chart *)` guard keeps it off chart tables so the
	// layout styling is the sole source. Locks the fix so the ID-specificity trap can't silently
	// return (a runtime cascade bug the byte-golden + jsdom tests can't otherwise catch).
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	assert.match(html, /#lp-article td:not\(\.lp-chart \*\)\{border:/, 'generic td chrome is scoped out of .lp-chart');
	assert.doesNotMatch(html, /#lp-article th,#lp-article td\{border:1px/, 'no UNscoped generic td border rule (would override chart cells)');
});

test.after(() => {
	try {
		fs.unlinkSync(tmpSvg);
	} catch {}
});

// ── size levers: CSS minify + font subset ────────────────────────────────────

test('minifyCss strips comments + whitespace but preserves strings, url(), calc, combinators', () => {
	assert.equal(minifyCss('/* c */ a { color : red ; }'), 'a{color:red}');
	assert.equal(minifyCss('b{width:calc(1px + 2px)}'), 'b{width:calc(1px + 2px)}', 'calc spaces kept');
	assert.equal(minifyCss('c::before{content:"a  b"}'), 'c::before{content:"a  b"}', 'string spaces kept');
	assert.equal(minifyCss('d > e ~ f + g{x:1}'), 'd > e ~ f + g{x:1}', 'combinator spaces kept');
	assert.equal(minifyCss('h{background:url(  x.svg  )}'), 'h{background:url(  x.svg  )}', 'url() untouched');
	// A literal U+E000 in the input must be stripped, never mistaken for the internal
	// stash sentinel (else it would swap in a stashed string / "undefined"). U+E000 is a
	// Private-Use char absent from real CSS; this guards the pathological deck-authored case.
	assert.equal(minifyCss('a{content:"0"}'), 'a{content:"0"}', 'a literal U+E000 sentinel char is stripped from input');
	assert.doesNotMatch(minifyCss('a{x:1}'), //, 'no U+E000 survives into the output');
	assert.ok(!minifyCss('/* x */a{b:1}').includes(String.fromCodePoint(0xe000)), 'no sentinel leftover');
	// Regression: an apostrophe INSIDE a comment must not be read as a string delimiter
	// and swallow the following rule. (Protect-before-strip deleted half of feybon.css.)
	assert.equal(minifyCss("/* it's */ .a{x:1} /* don't */ .b{y:2}"), '.a{x:1}.b{y:2}', 'comment apostrophes do not eat rules');
	// And a `/*` inside a real string must NOT be stripped as a comment.
	assert.equal(minifyCss('a::before{content:"/* not a comment */"}'), 'a::before{content:"/* not a comment */"}', 'comment-like string literal survives');
});

test('minifyCss on the REAL feybon.css matches the build minifier (no rules dropped)', () => {
	// The blocker the checker caught: minifyCss must not silently delete rules from the
	// actual ~955 KB feybon.css the player inlines. Pin token/brace parity vs the build's
	// own dist/feybon-min.css so a protect-before-strip regression can never ship again.
	const cssPath = path.join(__dirname, '..', '..', '..', 'dist', 'feybon.css');
	const refPath = path.join(__dirname, '..', '..', '..', 'dist', 'feybon-min.css');
	if (!fs.existsSync(cssPath) || !fs.existsSync(refPath)) return; // dist not built in this env
	const min = minifyCss(fs.readFileSync(cssPath, 'utf8'));
	const ref = fs.readFileSync(refPath, 'utf8');
	const open = (min.match(/\{/g) || []).length;
	const close = (min.match(/\}/g) || []).length;
	assert.equal(open, close, 'braces stay balanced');
	assert.ok(!min.includes(String.fromCodePoint(0xe000)), 'no stray sentinel in the shipped CSS');
	const count = (s, tok) => s.split(tok).length - 1;
	for (const tok of ['--fs-', '@font-face', 'aspect-ratio']) {
		assert.equal(count(min, tok), count(ref, tok), `${tok} count matches the build minifier`);
	}
});

test('the player inlines MINIFIED css — no block comments survive (the biggest size lever)', async () => {
	const { html } = await buildPlayerHtml({ docHtml, source, now: 0 });
	// The engine inlines unminified feybon.css (1600+ comments); the player must strip them.
	assert.equal((html.match(/\/\*/g) || []).length, 0, 'no CSS block comments in the shipped player');
});

test('subsetEmbeddedFonts shrinks each embedded face to valid, smaller woff2 (optional dep)', async () => {
	// Build a tiny doc with one real embedded face (base64), then subset it.
	const face = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'dist', 'fonts', 'outfit-400.woff2'));
	const b64 = face.toString('base64');
	const doc = `<html><head><style id="feybon-embedded-fonts">@font-face{font-family:'Outfit';src:url(data:font/woff2;base64,${b64}) format('woff2')}</style></head><body><p>Hello 123 — the quick fox.</p></body></html>`;
	const { html, applied, saved } = await subsetEmbeddedFonts(doc);
	assert.equal(applied, true, 'subset-font is installed → subsetting applies');
	assert.ok(saved > 0, 'the face got smaller');
	const outB64 = (html.match(/data:font\/woff2;base64,([A-Za-z0-9+/=]+)/) || [])[1];
	assert.ok(outB64.length < b64.length, 'shipped face is smaller than the source face');
	assert.equal(Buffer.from(outB64, 'base64').slice(0, 4).toString('hex'), '774f4632', 'output is valid woff2 (wOF2 magic)');
});

test('subsetEmbeddedFonts is a graceful no-op when there are no embedded faces', async () => {
	const { html, applied, saved } = await subsetEmbeddedFonts('<html><body><p>no fonts here</p></body></html>');
	assert.equal(applied, false);
	assert.equal(saved, 0);
	assert.match(html, /no fonts here/);
});

// ── used-selector CSS prune (P6) ─────────────────────────────────────────────
// The pure kernel side of the prune (parse + keep-logic). The AUTHORITATIVE
// real-DOM matching + the computed-style gate live in the emulator and are
// exercised by test/integration/export (real Chromium, the honest surface).

const PRUNE_CSS = [
	':root{--x:1}',
	'.used{color:red}',
	'.unused{color:blue}',
	'.used:hover{color:green}', // dynamic pseudo → rides with base .used
	'.used::before{content:"x"}', // pseudo-element → rides with base .used
	'.used .child{margin:0}',
	'.used,.unused{padding:1px}', // multi-selector → only .used survives
	'@media (min-width:1px){.used{gap:2px}.unused{gap:3px}}',
	'@media (min-width:9px){.unused{gap:4px}}', // fully dead → whole block drops
	'@font-face{font-family:F;src:url(x.woff2)}',
	'@keyframes k{from{opacity:0}to{opacity:1}}', // from/to must NOT be pruned
].join('');

test('collectBaseSelectors strips dynamic pseudos to the matchable base', () => {
	const bases = collectBaseSelectors('.a:hover::before,.b:focus .c{x:1}.d[data-y="1"]{z:2}');
	assert.ok(bases.includes('.a'), 'pseudo-class + pseudo-element stripped to .a');
	assert.ok(bases.includes('.b .c'), 'dynamic pseudo stripped, combinator + descendant kept');
	assert.ok(bases.includes('.d[data-y="1"]'), 'attribute selector kept verbatim');
});

test('prunePlayerCss drops unmatched rules but keeps matched, pseudos, at-rules', () => {
	const used = new Set([':root', '.used', '.used .child']);
	const out = prunePlayerCss(PRUNE_CSS, (b) => used.has(b));
	assert.equal(out.applied, true);
	assert.match(out.css, /\.used\{color:red\}/, 'a matched rule survives');
	assert.doesNotMatch(out.css, /\.unused\{color:blue\}/, 'an unmatched rule is dropped');
	assert.match(out.css, /\.used:hover/, ':hover rides with its matched base');
	assert.match(out.css, /\.used::before/, '::before decoration rides with its matched base');
	assert.match(out.css, /@font-face/, '@font-face is always kept');
	assert.match(out.css, /@keyframes k\{/, '@keyframes survives (from/to are not document selectors)');
	assert.match(out.css, /from\{opacity:0\}/, 'keyframe steps are untouched');
	assert.ok(out.css.length < PRUNE_CSS.length, 'the result is smaller');
});

test('prunePlayerCss keeps only the matching members of a multi-selector rule', () => {
	const out = prunePlayerCss('.used,.unused{padding:1px}', (b) => b === '.used');
	assert.match(out.css, /\.used\{padding:1px\}/);
	assert.doesNotMatch(out.css, /\.unused/, 'the unmatched selector member is removed');
});

test('prunePlayerCss drops an @media block emptied by pruning', () => {
	const out = prunePlayerCss('@media (min-width:9px){.gone{x:1}}', () => false);
	assert.doesNotMatch(out.css, /min-width:9px/, 'a now-empty @media block is removed entirely');
});

test('prunePlayerCss keeps a selector whose base is safelisted', () => {
	const out = prunePlayerCss('.lp-live{x:1}', () => false, { safelist: ['.lp-live'] });
	assert.match(out.css, /\.lp-live/, 'safelisted selector survives even with no DOM match');
});

test('prunePlayerCss force-keeps a dynamic pseudo NESTED in a functional pseudo-class', () => {
	// The checker's MAJOR: `.a:is(.b:hover)` can never match the static DOM, so a plain
	// match would false-drop it — and the computed-style gate (no interaction states)
	// couldn't catch it. It must be force-kept even when isUsed says "no".
	for (const sel of ['.a:is(.b:hover)', '.a:has(:focus-within)', '.a:where(.b:checked)']) {
		const out = prunePlayerCss(`${sel}{x:1}`, () => false);
		assert.match(out.css, /\{x:1\}/, `${sel} is force-kept (nested dynamic pseudo)`);
	}
	// But a plain unused rule with NO dynamic pseudo is still dropped.
	assert.doesNotMatch(prunePlayerCss('.plain-unused{x:1}', () => false).css, /plain-unused/);
});

// ── used-family FONT prune (P6) ──────────────────────────────────────────────
// The embedded font block ships the whole type stack (incl. the `sketch` hand pair);
// drop the faces whose family the deck never uses. Authoritative detection lives in
// the emulator (real Chromium); this is the pure filter.

const FONT_BLOCK = [
	"@font-face{font-family:'Playfair Display';font-weight:700;src:url(data:font/woff2;base64,AA==)}",
	"@font-face{font-family:'Outfit';font-weight:400;src:url(data:font/woff2;base64,BB==)}",
	"@font-face{font-family:'Caveat';font-weight:400;src:url(data:font/woff2;base64,CC==)}",
	"@font-face{font-family:'Shantell Sans';font-weight:500;src:url(data:font/woff2;base64,DD==)}",
].join('');

test('normalizeFamily strips quotes and trims', () => {
	assert.equal(normalizeFamily("'Playfair Display'"), 'Playfair Display');
	assert.equal(normalizeFamily('  "Outfit" '), 'Outfit');
	assert.equal(normalizeFamily('Caveat'), 'Caveat');
});

test('prunePlayerFontFaces drops unused families, keeps used ones', () => {
	const out = prunePlayerFontFaces(FONT_BLOCK, ['Playfair Display', 'Outfit']);
	assert.equal(out.applied, true);
	assert.equal(out.total, 4);
	assert.equal(out.kept, 2);
	assert.match(out.css, /Playfair Display/);
	assert.match(out.css, /Outfit/);
	assert.doesNotMatch(out.css, /Caveat/, 'an unused family is dropped');
	assert.doesNotMatch(out.css, /Shantell/, 'the other unused family is dropped');
});

test('prunePlayerFontFaces HONORS sketch — a deck that uses the hand fonts keeps them', () => {
	// The user contract: assume sketch may be used; if it is, honor it. When the
	// detected families include the sketch pair, no sketch face may be dropped.
	const out = prunePlayerFontFaces(FONT_BLOCK, ['Playfair Display', 'Outfit', 'Caveat', 'Shantell Sans']);
	assert.equal(out.applied, false, 'nothing to drop → not applied');
	assert.match(out.css, /Caveat/, 'Caveat (sketch display) kept');
	assert.match(out.css, /Shantell Sans/, 'Shantell (sketch body) kept');
});

test('prunePlayerFontFaces keeps EVERYTHING when detection is empty (never strand a deck)', () => {
	const out = prunePlayerFontFaces(FONT_BLOCK, []);
	assert.equal(out.applied, false);
	assert.equal(out.css, FONT_BLOCK, 'an empty used-set is a no-op, not a wipe');
});

test('prunePlayerFontFaces keeps a face whose family it cannot parse (keep-on-doubt)', () => {
	const weird = '@font-face{src:url(data:font/woff2;base64,ZZ==)}'; // no font-family
	const out = prunePlayerFontFaces(weird + FONT_BLOCK, ['Outfit']);
	assert.match(out.css, /ZZ==/, 'the unparseable face is kept, never dropped on doubt');
});

test('prunePlayerFontFaces keeps ALL faces when the used-set matches none (no wipe)', () => {
	// Finding A: a non-empty used-set that names no embedded family must be treated
	// as a detection failure — keep everything, never strand the deck in system fonts.
	const out = prunePlayerFontFaces(FONT_BLOCK, ['system-ui', 'sans-serif']);
	assert.equal(out.applied, false, 'kept===0 is a no-op, not a wipe');
	assert.equal(out.kept, 0);
	assert.equal(out.css, FONT_BLOCK, 'the full block is preserved');
});

test('prunePlayerFontFaces matches families case-insensitively', () => {
	// Finding B: CSS family matching is ASCII case-insensitive.
	const out = prunePlayerFontFaces(FONT_BLOCK, ['playfair display', 'OUTFIT']);
	assert.match(out.css, /Playfair Display/, 'lowercase used-family still keeps its face');
	assert.match(out.css, /Outfit/, 'uppercase used-family still keeps its face');
	assert.doesNotMatch(out.css, /Caveat/, 'a genuinely unused family is still dropped');
});

test('prunePlayerCss safelist matches whole tokens, not substrings', () => {
	// `body` in the safelist must NOT keep `.accent-body` (the checker's over-keep).
	assert.doesNotMatch(
		prunePlayerCss('.accent-body{x:1}', () => false, { safelist: ['body'] }).css,
		/accent-body/,
		'a substring collision does not keep an unrelated rule',
	);
	assert.match(
		prunePlayerCss('body{x:1}', () => false, { safelist: ['body'] }).css,
		/body\{x:1\}/,
		'the whole-token safelist entry still keeps its rule',
	);
});

test('prunePlayerCss returns the css unchanged (applied:false) on a parse throw', () => {
	// A pathological input that css-tree rejects → never a hard failure; ship full CSS.
	const weird = '@@@ not css';
	const out = prunePlayerCss(weird, () => true);
	// Either it parses trivially (applied:true, unchanged) or bails (applied:false);
	// the contract is only that it never throws and never corrupts.
	assert.equal(typeof out.css, 'string');
	assert.doesNotThrow(() => prunePlayerCss(weird, () => true));
});

// ── baked narration (#1393) ──────────────────────────────────────────────────
// "A shared deck has no voice": everything built for a deck that presents itself stopped
// at the Studio boundary. These pin the EXPORT side of closing that — the carrier, its
// breakout guard, the CSP line it needs, and the promise that a deck WITHOUT audio is
// untouched (which the frozen-artifact golden above enforces to the byte).

const NARRATION_DOC = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Spoken</title>
<style>section[data-feybon-slide]{color:red}</style>
</head><body>
<section data-feybon-slide="1" id="1" class="title"><h1>One</h1></section>
<section data-feybon-slide="2" id="2" class="divider"><h2>Two</h2></section>
</body></html>`;

/** One narrated slide as the Studio's bake hands it over: the narration text, the Cadenza track
 *  built from it, and one clip per cue (null for a cue with no audio). */
const { buildTrack } = require('@laticent/cadenza');
const { unpack, validateFtt } = require('@laticent/battuta');
const CLIP_HASH = `sha256:${'ab'.repeat(32)}`;
const VOICE = { model: 'm', voice: 'v', speed: 1 };
const said = (text, clips = []) => ({ text, track: buildTrack(text), clips });
const clip = (audio, extra = {}) => ({ audio, clip: CLIP_HASH, ...extra });
/** Two slides: the first with a clip on its first sentence only, the second (a divider) spoken. */
const NARRATION = {
	voice: VOICE,
	slides: [said('First line. Second line.', [clip('data:audio/mpeg;base64,AAAA'), null]), said('On the divider.', [clip('data:audio/mpeg;base64,BBBB')])],
};
/** The same delivery with its captions switch off. */
const NARRATION_NO_CAPTIONS = { ...NARRATION, captions: false };
/** Captions with no clips — the read-along a player would have to synthesize to hear. */
const NARRATION_NO_AUDIO = { voice: null, slides: NARRATION.slides.map((s) => ({ ...s, clips: [] })) };

async function narratedPlayer(extra = {}) {
	return buildPlayerHtml({ docHtml: NARRATION_DOC, source: '---\npalette: indaco\n---\n\n# One\n', title: 'Spoken', now: 0, narration: NARRATION, ...extra });
}

/** The embedded FTT, unpacked, and each audio block's clip list, keyed by block index. */
function carriers(html) {
	const { JSDOM } = require('jsdom');
	const doc = new JSDOM(html).window.document;
	const fttBlock = doc.querySelector('script[type="application/feybon+ftt"]');
	const audio = Object.fromEntries([...doc.querySelectorAll('script[type="application/feybon+audio"]')].map((b) => [b.getAttribute('data-lp-audio'), JSON.parse(b.textContent)]));
	return { doc, fttBlock, packed: fttBlock && JSON.parse(fttBlock.textContent), ftt: fttBlock && unpack(JSON.parse(fttBlock.textContent)), audio };
}

test('narration: the deck ships ONE packed FTT that validates, and one clip block per slide with audio', async () => {
	const { html } = await narratedPlayer();
	const { packed, ftt, audio } = carriers(html);
	assert.equal(packed.encoding, 'packed', 'the HTML export embeds the packed encoding (spec/FTT-1.0.md §Encodings)');
	assert.deepEqual(validateFtt(ftt), [], 'and it is a valid FTT once unpacked');
	assert.deepEqual(ftt.segments.map((s) => [s.kind, s.at.slide, s.hold]), [
		['slide', 1, 0],
		['slide', 2, 2600],
	], 'one segment per slide: no hold on slide 1, and the divider waits the section hold on arrival');
	assert.equal(ftt.segments[0].track.cues.length, 2);
	assert.deepEqual(ftt.segments[0].audio.clips, [{ cue: 0, src: '#lp-audio/0/0', clip: CLIP_HASH }], 'one clip per CUE; the silent sentence has none');
	assert.deepEqual(audio, { 0: ['data:audio/mpeg;base64,AAAA'], 1: ['data:audio/mpeg;base64,BBBB'] }, 'each src names its place in the clip blocks');
	assert.ok(ftt.segments[0].tail > 0, 'the breath after the last sentence rides as `tail`');
	assert.match(ftt.segments[0].hash, /^sha256:[0-9a-f]{64}$/);
	assert.equal(ftt.inputs.engine, require('@laticent/cadenza').ENGINE_HASH, 'inputs.engine is the timing engine hash');
});

test('narration: a slide holds at least the pace\'s leave beat after its last sentence', async () => {
	// Before the leave beat the tail was only a sentence's breath, so the next slide appeared as the
	// last line ended. The deck's `pace:` now sets a floor under it (resolve-pace.mjs PACE_BEATS).
	const { PACE_BEATS } = await import('../../../lib/core/resolve-pace.mjs');
	for (const pace of ['brisk', 'natural', 'deliberate']) {
		const { html } = await buildPlayerHtml({ docHtml: NARRATION_DOC, source: `---\npace: ${pace}\n---\n\n# x`, now: 0, narration: { voice: VOICE, slides: [said('Growth held.', []), said('Spend stayed flat.', [])] } });
		const { ftt } = carriers(html);
		for (const seg of ftt.segments) assert.ok(seg.tail >= PACE_BEATS[pace].leave, `${pace}: tail ${seg.tail} < leave ${PACE_BEATS[pace].leave}`);
	}
});

test('narration: the pre-FTT array shape fails loudly instead of shipping a mute deck', async () => {
	await assert.rejects(
		buildPlayerHtml({ docHtml: NARRATION_DOC, source: '# x', now: 0, narration: [[{ text: 'Old.', estimateMs: 900, gapMs: 100, audio: null, words: [] }]] }),
		/an array of cue lists is the old shape/,
	);
});

test('narration: a slide with no narration is a hold segment and gets no clip block', async () => {
	const { html } = await buildPlayerHtml({ docHtml: NARRATION_DOC, source: '# x', now: 0, narration: { voice: VOICE, slides: [null, said('Only this.', [clip('data:audio/mpeg;base64,CC')])] } });
	const { ftt, audio } = carriers(html);
	assert.deepEqual(ftt.segments.map((s) => s.kind), ['hold', 'slide']);
	assert.deepEqual(Object.keys(audio), ['1'], 'the surviving block keeps its ORIGINAL slide index');
	assert.equal(ftt.segments[1].audio.clips[0].src, '#lp-audio/1/0');
});

test('narration: hostile caption text cannot break out of its block', async () => {
	// The manifest envelope buys this property with whole-payload base64 (feybon-doc.js
	// §Security). The FTT carries deck TEXT, so it buys the same property by emitting every `<`
	// as the JSON escape — the HTML parser never sees one, and JSON.parse gives the original
	// characters back.
	const nasty = '</script><script>alert(1)</script> and <!-- a comment --> & an ampersand.';
	const { html } = await buildPlayerHtml({ docHtml: NARRATION_DOC, source: '# x', now: 0, narration: { voice: VOICE, slides: [said(nasty, [clip('data:audio/mpeg;base64,AA')])] } });
	const { doc, fttBlock, ftt } = carriers(html);
	// Exactly four script elements: the one hashed player script, the FTT, the clip block, and
	// the manifest envelope. Critically, only ONE of them is executable — an injected
	// `<script>alert(1)</script>` would show up as a second type-less script.
	const scripts = [...doc.querySelectorAll('script')];
	assert.equal(scripts.length, 4, 'no injected extra script element');
	assert.equal(scripts.filter((s) => !s.getAttribute('type')).length, 1, 'exactly one executable script');
	assert.doesNotMatch(html, /alert\(1\)<\/script>/, 'the payload never reaches the parser as markup');
	assert.equal(ftt.segments[0].track.cues.map((c) => c.display).join(' '), buildTrack(nasty).cues.map((c) => c.display).join(' '), 'the caption survives verbatim — including its ampersand');
	assert.doesNotMatch(fttBlock.textContent, /</, 'not one raw `<` inside the block');
});

test('narration: each clip src names its own place in the block, whatever cue it speaks', async () => {
	// Cue 0 silent, cues 1 and 2 voiced: the block holds two clips, and each src names its entry.
	const { html } = await buildPlayerHtml({
		docHtml: NARRATION_DOC,
		source: '# x',
		now: 0,
		narration: { voice: VOICE, slides: [said('A. B. C.', [null, clip('data:audio/mpeg;base64,BB'), clip('data:audio/mpeg;base64,CC')])] },
	});
	const { ftt, audio } = carriers(html);
	assert.deepEqual(ftt.segments[0].audio.clips.map((c) => [c.cue, c.src]), [
		[1, '#lp-audio/0/0'],
		[2, '#lp-audio/0/1'],
	]);
	assert.deepEqual(audio[0], ['data:audio/mpeg;base64,BB', 'data:audio/mpeg;base64,CC']);
	// And the player resolves a clip BY that src, not by its position in the list.
	assert.match(html, /function clipUri\(src,i,uris\)/);
});

test('narration: audio the FTT cannot place does not ship', async () => {
	// A bake one slide longer than the rendered deck, and a clip past its track's last cue: both
	// used to ship their bytes (and a media-src grant) with nothing to play them.
	const { html } = await buildPlayerHtml({
		docHtml: NARRATION_DOC,
		source: '# x',
		now: 0,
		narration: {
			voice: VOICE,
			slides: [
				said('Only one sentence.', [null, clip('data:audio/mpeg;base64,ORPHANCUE')]),
				said('Two.', []),
				said('A third slide the deck does not render.', [clip('data:audio/mpeg;base64,ORPHANSLIDE')]),
			],
		},
	});
	assert.doesNotMatch(html, /ORPHAN/);
	assert.doesNotMatch(html, /media-src/);
	assert.equal(carriers(html).ftt.segments.length, 2);
});

test('narration: only a data: URI is allowed through — the file stays network-free', async () => {
	// The whole contract of the exported player is `default-src 'none'` and no origin. A
	// remote URL reaching the carrier would make a "self-contained" file phone home.
	const { html } = await buildPlayerHtml({
		docHtml: NARRATION_DOC,
		source: '# x',
		now: 0,
		narration: { voice: VOICE, slides: [said('A. B. C.', [clip('https://example.com/a.mp3'), clip('blob:http://x/y'), clip('data:audio/mpeg;base64,AA')])] },
	});
	const { ftt, audio } = carriers(html);
	assert.deepEqual(audio, { 0: ['data:audio/mpeg;base64,AA'] });
	assert.deepEqual(ftt.segments[0].audio.clips.map((c) => c.cue), [2], 'the two refused clips play as silent cues');
	assert.doesNotMatch(html, /example\.com|blob:/);
});

test('narration: the CSP gains media-src ONLY when audio actually ships', async () => {
	const withAudio = (await narratedPlayer()).html;
	assert.match(withAudio, /content="[^"]*media-src data:/, 'a narrated deck may play its inline audio');
	const silent = (await buildPlayerHtml({ docHtml: NARRATION_DOC, source: '# x', now: 0 })).html;
	assert.doesNotMatch(silent, /media-src/, 'a silent deck grants nothing it cannot use');
});

test('narration: the chrome exists only for a deck that speaks', async () => {
	const withAudio = (await narratedPlayer()).html;
	assert.match(withAudio, /id="lp-play"/, 'a play control');
	assert.match(withAudio, /id="lp-caption"/, 'a caption band — the text alternative for the audio');
	assert.match(withAudio, /#lp-caption\{/, 'and its CSS');
	const silent = (await buildPlayerHtml({ docHtml: NARRATION_DOC, source: '# x', now: 0 })).html;
	assert.doesNotMatch(silent, /lp-play/, 'no dead affordance on a silent deck');
	assert.doesNotMatch(silent, /lp-caption/, 'and no rule for chrome it does not have');
});

// ── the four states the export panel's two switches produce ───────────────────────────────
//
// Captions and audio are separate options because they cost wildly different amounts and are
// separately useful. All four combinations have to be REAL in the file, not merely accepted
// by the panel — and the assembler derives which one it is from the PAYLOAD (does any cue
// carry words?) rather than from a second input, so the band, its stylesheet, the inlined
// cursor and the shipped words can never disagree.
test('narration: audio with captions OFF ships the voice and no band at all', async () => {
	const { html } = await narratedPlayer({ narration: NARRATION_NO_CAPTIONS });
	assert.match(html, /id="lp-play"/, 'the delivery still has a transport');
	assert.match(html, /media-src data:/, 'and may still play its audio');
	// The player script still LOOKS for a band — that one runtime reference is exactly what makes
	// the crawl no-op here. What must be absent is the element and its stylesheet.
	assert.doesNotMatch(html, /id="lp-caption"/, 'but no band element');
	assert.doesNotMatch(html, /#lp-caption\{/, 'and no stylesheet for one');
	assert.doesNotMatch(html, /\.lp-cap-track\{/, 'nor any of the crawl’s own rules');
	// The FTT kernels ship anyway. The transport times every cue, breath and hold through
	// positionAt, so an audio-only export needs them as much as one with a band: the alternative
	// was a second, hand-written copy of the timing rules for this one case, which is exactly the
	// copy that drifts (the step-2 inversion pass).
	assert.match(html, /var unpackTrack=/);
	assert.match(html, /var makeCursor=/);
	assert.match(html, /var positionAt=/);
});

test('narration: captions with audio OFF ship a read-along that costs kilobytes', async () => {
	// A captions-only export is a working teleprompter, not a degraded narration: the player
	// crawls it on its own wall clock (narrationJs › crawlClock's `silentFrom` path).
	const { html } = await narratedPlayer({ narration: NARRATION_NO_AUDIO });
	assert.match(html, /id="lp-caption"/, 'the band ships');
	assert.match(html, /var makeCursor=/, 'and the cursor that drives it');
	assert.match(html, /var positionAt=/, 'and positionAt, which reads it');
	assert.doesNotMatch(html, /media-src/, 'but nothing is granted for audio the file does not have');
	assert.doesNotMatch(html, /data:audio\//, 'and not one clip rides along');
	assert.doesNotMatch(html, /application\/feybon\+audio/, 'nor an empty clip block');
});

test('narration: the player binds to its OWN chrome, not to a deck element wearing the same id', async () => {
	// The document body IS deck content, and the engine renders authored HTML, so a slide can
	// contain `<div id="lp-caption">`. A bare getElementById bound the transport to it — and
	// with captions OFF the cursor kernel is not inlined, so the crawl's one guarded call site
	// threw a ReferenceError inside a click handler that sits outside the init try/catch: the
	// button flipped to "Pause" and the deck never spoke a word. The lookups are scoped to a
	// direct child of the player's own chrome, which a slide (nested in #lp-stage) never is.
	const hostile = NARRATION_DOC.replace('<h1>One</h1>', '<h1>One</h1><div id="lp-caption"></div><button id="lp-play"></button>');
	const { html } = await narratedPlayer({ docHtml: hostile, narration: NARRATION_NO_CAPTIONS });
	assert.match(html, /querySelector\('body > #lp-app'\)/, 'the shell root is resolved from body, which a slide can never be a child of');
	assert.match(html, /querySelector\(':scope > #lp-caption'\)/, 'and the band is queried RELATIVE to it, not from the document');
	assert.match(html, /querySelector\(':scope > #lp-play'\)/, 'and so is the play control');
	assert.doesNotMatch(html, /getElementById\('lp-caption'\)/, 'no bare id lookup survives for deck content to hijack');
	// The forged element still ships (it is the author's markup, sanitized) — what must not
	// happen is the transport binding to it.
	const { JSDOM } = require('jsdom');
	const doc = new JSDOM(html).window.document;
	assert.equal(doc.querySelectorAll('#lp-app > #lp-caption').length, 0, 'an audio-only export has no band of its own');
	assert.ok(doc.querySelector('section[data-feybon-slide] #lp-caption'), "the author's element is still in their slide");
});

test('the transport chrome is unforgeable too, not just the caption band and play control', async () => {
	// #1462 item 3. #lp-caption and #lp-play were scoped; EVERY other lookup was a bare
	// getElementById, and all of that chrome is emitted AFTER the slides — so a deck element
	// won tree order. Observed on a real exported artifact: a slide carrying id="lp-next" left
	// the shipped Next button with no handler at all. Keyboard nav still worked, so the deck
	// looked healthy right up until someone clicked the control.
	//
	// The fix is structural, not a denylist: every real chrome node sits on a direct-child
	// chain from #lp-bar or #lp-app, and authored content is always a descendant of #lp-stage,
	// so a deck can never occupy one of those positions.
	const forged = ['lp-next', 'lp-prev', 'lp-top', 'lp-bottom', 'lp-notes', 'lp-notes-body', 'lp-doc', 'lp-toc', 'lp-article', 'lp-stage', 'lp-count', 'lp-mode', 'lp-full', 'lp-notes-btn', 'lp-read-nav'];
	// FLAT *and* CHAINED. The first version of this test forged only flat divs, so it passed
	// against a fix that did not work: a descendant selector like '#lp-app > #lp-nav > #lp-next'
	// matches a chain a slide builds ITSELF, and that forgery wins document order because this
	// chrome is emitted after the slides. Twelve lookups fell to it.
	const chained =
		'<div id="lp-app"><div id="lp-nav"><button id="lp-prev">F</button><button id="lp-next">F</button></div>' +
		'<div id="lp-read-nav"><button id="lp-top">F</button><button id="lp-bottom">F</button></div>' +
		'<div id="lp-notes"><div id="lp-notes-body">F</div></div>' +
		'<div id="lp-doc"><div id="lp-toc">F</div><div id="lp-article">F</div></div>' +
		'<div id="lp-caption">F</div><div id="lp-stage">F</div></div>';
	const hostile = docHtml.replace('<p>Intro paragraph.</p>', `<p>Intro paragraph.</p>${forged.map((id) => `<div id="${id}"></div>`).join('')}${chained}`);
	const { html } = await buildPlayerHtml({ docHtml: hostile, source, now: 0 });

	for (const id of forged) {
		assert.doesNotMatch(html, new RegExp(`getElementById\\('${id}'\\)`), `${id} is no longer resolved by a bare id lookup`);
	}

	const { JSDOM } = require('jsdom');
	const doc = new JSDOM(html).window.document;
	// The forged elements still SHIP — they are the author's markup, sanitized. What must not
	// happen is the player resolving to them.
	assert.ok(doc.querySelector('section[data-feybon-slide] #lp-next'), "the author's element is still in their slide");
	// EXECUTE THE PLAYER, do not re-implement it. The previous version of this test built its own
	// map of the anchored selectors and asserted that ITS OWN copy resolved correctly — so
	// reverting `lpEl` to the broken unrooted form left this green, and only the byte-golden hash
	// noticed. A test that duplicates the fix cannot fail for the bug, which is the exact defect
	// class #1462 item 7 is about. So: run the real script and click the real button.
	const dom = new JSDOM(html, { runScripts: 'dangerously' });
	const d = dom.window.document;
	assert.ok(d.documentElement.classList.contains('lp-js'), 'the player script actually ran');

	// Root the test's OWN selectors at `body >` too — an unrooted query here would hand us the
	// forged node and we would be driving the deck's markup instead of the player's.
	const realNext = d.querySelector('body > #lp-app > #lp-nav > #lp-next');
	const counter = d.querySelector('body > #lp-bar > #lp-count');
	assert.ok(realNext && counter, "the player's own controls exist");
	assert.ok(d.querySelector('section[data-feybon-slide] #lp-next'), "the author's forged element also shipped");

	const before = counter.textContent.trim();
	realNext.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
	assert.notEqual(counter.textContent.trim(), before, 'the REAL Next button advances the deck');
	assert.match(counter.textContent, /\d/, "and the counter read is the player's own element");

	// The forged nodes still ship — they are the author's markup — they just cannot be found.
	for (const id of ['lp-next', 'lp-notes-body', 'lp-toc']) {
		const forgedNode = d.querySelector(`section[data-feybon-slide] #${id}`);
		if (forgedNode) assert.ok(forgedNode.closest('#lp-stage'), `the forged ${id} stays inside the deck content`);
	}
});

test('a slide cannot add frames or slides to the transport with a fake frame or a nested slide (#1501)', async () => {
	// The last two document-wide lookups in the player, and the assembler's own: `class` and
	// `data-feybon-slide` survive sanitizing, so one slide carrying <div class="lp-frame"> and a
	// nested <section data-feybon-slide> made a real Chromium export of a two-slide deck read
	// "1 / 4", show a div from slide 1 on Next, and play slide 2's audio over it.
	const forged = '<div class="lp-frame"><p>forged frame</p></div><section data-feybon-slide="99"><h2>forged slide</h2></section>';
	const hostile = docHtml.replace('<p>Intro paragraph.</p>', `<p>Intro paragraph.</p>${forged}`);
	const { html } = await buildPlayerHtml({ docHtml: hostile, source, now: 0 });
	const { JSDOM } = require('jsdom');
	const real = new JSDOM(html).window.document;
	const slidesIn = new JSDOM(docHtml).window.document.querySelectorAll('section[data-feybon-slide]').length;
	const stage = real.querySelector('body > #lp-app > #lp-stage');
	assert.equal(stage.querySelectorAll(':scope > .lp-frame').length, slidesIn, 'one frame per REAL slide: the nested one is not promoted');
	assert.ok(real.querySelector('section[data-feybon-slide] section[data-feybon-slide="99"]'), "the author's nested section still ships inside their slide");
	// The article and its contents count the same slides (the trio found the TOC listing the
	// nested section as a slide of its own, and the timing track a segment too many).
	const toc = [...real.querySelectorAll('#lp-toc a')].map((a) => a.textContent);
	assert.ok(!toc.includes('forged slide'), `the contents list no nested slide: ${JSON.stringify(toc)}`);

	// Execute the real player and read what it bound.
	const dom = new JSDOM(html, { runScripts: 'dangerously' });
	const d = dom.window.document;
	assert.ok(d.documentElement.classList.contains('lp-js'), 'the player script actually ran');
	const counter = d.querySelector('body > #lp-bar > #lp-count');
	assert.equal(counter.textContent.trim(), `1 / ${slidesIn}`, 'the count is the real slide count');
	d.querySelector('body > #lp-app > #lp-nav > #lp-next').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
	const active = d.querySelector('body > #lp-app > #lp-stage > .lp-frame.lp-active > section[data-feybon-slide]');
	assert.equal(counter.textContent.trim(), `2 / ${slidesIn}`);
	assert.equal(active?.getAttribute('data-feybon-slide'), '2', 'Next shows the real second slide, not a forged frame');
});

// ── the swipe rule counts the fingers (#1558) ────────────────────────────────
//
// A two-finger PINCH used to turn the slide. The stage bound pointerdown/pointerup with a
// single sx/sy and no finger count, so the second finger's pointerdown OVERWROTE the start
// point and the first finger's pointerup was measured against the OTHER finger's start — a
// dx of roughly the whole inter-finger span, which is the strongest swipe signal there is.
// The Studio surfaces were fixed in 2026-08-10-preview-pinch-zoom.md; this is the same rule
// reaching the artifact a recipient actually opens.
//
// These EXECUTE the real player script (the file's own house rule: a test that re-implements
// the fix cannot fail for the bug). They run MID-DECK on purpose — on slide 1 a misfired
// `prev` clamps and reads identically to a gesture correctly ignored, which is exactly the
// trap that produced a false pass while #1555 was being verified. The real-surface claim is
// NOT made here: jsdom has no touch stack, so `tools/verify-player-input.mjs` drives a real
// exported file with genuine CDP touch (HARD RULE #23). This tier is the cheap standing gate.

// FIVE slides, parked on the third. The deck length is load-bearing: the first cut of these
// tests used three slides and parked on the second, where a misfired `next` followed by a
// swipe lands on the LAST slide and clamps — so "a pinch does not latch" passed against the
// unguarded player by coincidence. A cell that cannot fail for the bug is not a gate. With
// slack on both sides, every assertion below distinguishes the two behaviors.
const GESTURE_DOC = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Deck</title></head><body>
<section data-feybon-slide="1" id="1" class="title"><h1>One</h1></section>
<section data-feybon-slide="2" id="2" class="content"><h2>Two</h2></section>
<section data-feybon-slide="3" id="3" class="content"><h2>Three</h2></section>
<section data-feybon-slide="4" id="4" class="content"><h2>Four</h2></section>
<section data-feybon-slide="5" id="5" class="content"><h2>Five</h2></section>
</body></html>`;

/** Boot the real player in jsdom and park it on slide 3 of 5. */
async function gesturePlayer() {
	const { html } = await buildPlayerHtml({ docHtml: GESTURE_DOC, source, now: 0 });
	const { JSDOM } = require('jsdom');
	const dom = new JSDOM(html, { runScripts: 'dangerously' });
	const d = dom.window.document;
	assert.ok(d.documentElement.classList.contains('lp-js'), 'the player script actually ran');
	const stage = d.querySelector('body > #lp-app > #lp-stage');
	const bar = d.querySelector('body > #lp-bar');
	const counter = d.querySelector('body > #lp-bar > #lp-count');
	// jsdom has no PointerEvent, and the handlers read only pointerId/clientX/clientY/isPrimary
	// — so a MouseEvent carrying those is the same event shape as far as this code is concerned.
	//
	// `isPrimary` is DERIVED from what is already down rather than hard-coded, because the guard
	// reads it as "the UA has no other live contact of this type" and a test that asserted its
	// own convenient value would be testing itself. `primary` overrides it for the one case that
	// matters: a contact the browser released and we never heard about, where the browser's next
	// press really is primary while our own list still thinks otherwise.
	// `pointerType` is modeled too, because `isPrimary` is scoped to it: a mouse press is ALWAYS
	// primary and a pen press is primary for pen while fingers are live. A helper that pretended
	// every contact was the same type could not express the sequences that broke this code.
	const live = new Map();
	const send = (target, type, id, x, y = 400, opts = {}) => {
		const kind = opts.pointerType || 'touch';
		const e = new dom.window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
		Object.defineProperty(e, 'pointerId', { value: id });
		Object.defineProperty(e, 'pointerType', { value: kind });
		const sameKind = [...live.values()].filter((k) => k === kind).length;
		Object.defineProperty(e, 'isPrimary', { value: opts.primary === undefined ? sameKind === 0 : opts.primary });
		// A contact that is released somewhere else MOVED there first, and a browser says so with pointermoves
		// before the pointerup. The stage measures a swipe to the last move, not to the pointerup's own point,
		// which Mobile Safari reported as (0, 0) (#3259), so the helper sends the move a browser would.
		if (type === 'pointerup' && live.has(id)) {
			const move = new dom.window.MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y });
			for (const [k, v] of [['pointerId', id], ['pointerType', kind], ['isPrimary', e.isPrimary]]) Object.defineProperty(move, k, { value: v });
			target.dispatchEvent(move);
		}
		if (type === 'pointerdown') live.set(id, kind);
		else live.delete(id);
		target.dispatchEvent(e);
	};
	const next = d.querySelector('body > #lp-app > #lp-nav > #lp-next');
	next.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
	next.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
	assert.equal(counter.textContent.trim(), '3 / 5', 'parked mid-deck, so a misfire cannot hide behind an edge clamp');
	return { dom, d, stage, bar, counter, send, at: () => counter.textContent.trim() };
}

test('a two-finger pinch on the present stage never turns the deck (#1558)', async () => {
	const { stage, send, at } = await gesturePlayer();
	// A symmetric spread about the stage center: each finger travels 200px outward. Measured
	// the old way that is a dx of ~±400 against swipeAction's 45px threshold, perfectly
	// horizontal — the strongest possible swipe signal, from a gesture that meant the opposite.
	//
	// ASSERT AFTER EVERY RELEASE, not only at the end. A symmetric pinch that misfires twice in
	// opposite directions nets to zero, so an end-state-only assertion passes while the deck
	// visibly jumps away and back. An off-by-one in the finger count (`> 1` written `> 2`)
	// does exactly that, and survived this cell until it checked each step.
	send(stage, 'pointerdown', 1, 500);
	send(stage, 'pointerdown', 2, 900);
	send(stage, 'pointerup', 1, 300);
	assert.equal(at(), '3 / 5', 'the first finger up moved nothing');
	send(stage, 'pointerup', 2, 1100);
	assert.equal(at(), '3 / 5', 'and neither did the second');
});

test('a pinch whose second finger lands on the player chrome is still a pinch (#1558)', async () => {
	// THE HOLE THE FIRST CUT SHIPPED. Counting only contacts that landed on #lp-stage left the
	// transport bar and the prev/next row — 119px, 14% of a phone screen, and the bottom edge
	// where fingers actually rest — outside the count. One finger there made the gesture read as
	// a single contact, and the finger on the slide was measured as the swipe the guard exists
	// to refuse: on the real artifact, an ordinary bottom-of-screen pinch moved slide 4 to 3 at
	// every width. The contacts are counted on the window now, so where a finger lands is no
	// longer part of the rule.
	const { stage, bar, send, at } = await gesturePlayer();
	send(stage, 'pointerdown', 1, 500);
	send(bar, 'pointerdown', 2, 900);
	send(stage, 'pointerup', 1, 300);
	assert.equal(at(), '3 / 5', 'the finger on the slide is not a swipe — the other one is on the bar');
	send(bar, 'pointerup', 2, 1100);
	assert.equal(at(), '3 / 5', 'and the deck is still where it was');
});

test('a pinch does not latch — the next one-finger swipe still turns the deck', async () => {
	const { stage, send, at } = await gesturePlayer();
	send(stage, 'pointerdown', 1, 500);
	send(stage, 'pointerdown', 2, 900);
	send(stage, 'pointerup', 1, 300);
	send(stage, 'pointerup', 2, 1100);
	// The whole risk of a guard is that it never turns off. The flag clears when the LAST
	// pointer lifts, so the deck is navigable again immediately.
	assert.equal(at(), '3 / 5', 'the pinch itself moved nothing');
	send(stage, 'pointerdown', 3, 900);
	send(stage, 'pointerup', 3, 600);
	assert.equal(at(), '4 / 5', 'a plain swipe after a pinch advances exactly one slide');
});

test('a primary press re-syncs the finger count — the guard heals a release it never saw', async () => {
	// Every enumerated leak is closed by the window-level release, but the list of ways a
	// platform can eat a release is not knowable from here — an iOS edge swipe, the notification
	// shade, a call arriving mid-touch. A guard that latches is worse than the defect it fixes,
	// so it does not rely on that list being complete: `isPrimary` is the UA stating it has no
	// other live contact of this type, which makes a primary press authoritative over whatever
	// this code still believes. The kernel gets the same property for free by being handed the
	// live contact list on every event.
	const { stage, send, at } = await gesturePlayer();
	send(stage, 'pointerdown', 1, 900); // …and its release never arrives.
	send(stage, 'pointerdown', 2, 900, 400, { primary: true }); // a fresh gesture: the browser says nothing else is down
	send(stage, 'pointerup', 2, 600);
	assert.equal(at(), '4 / 5', 'the stale contact was dropped, so the swipe was measured');
});

test('a press of ANOTHER pointer type cannot wipe live contacts (#1558)', async () => {
	// `isPrimary` is per pointer TYPE. A mouse press is always primary; a pen press is primary
	// for pen even while fingers are on the glass. So a type-blind re-sync emptied the contact
	// list mid-gesture and handed the surviving finger's travel straight to swipeAction — the
	// exact cross-contact arithmetic this whole change exists to kill, reintroduced by its own
	// self-heal. Reachable on a touchscreen laptop, an iPad with a Pencil, a tablet with a
	// trackpad — device classes this repo declares in scope. Not reachable on a touch-only
	// phone, which is why it was invisible to every touch-shaped test.
	const { stage, send, at } = await gesturePlayer();
	send(stage, 'pointerdown', 1, 900); // a finger rests on the slide
	send(stage, 'pointerdown', 9, 320, 400, { pointerType: 'mouse' }); // always primary
	send(stage, 'pointerup', 9, 322, 400, { pointerType: 'mouse' }); // a stationary click
	assert.equal(at(), '3 / 5', 'the click did not turn the deck against the finger`s start');
	// The same with a pen, mid-pinch, plus a third finger — the sequence that turned the deck
	// with three contacts down.
	const b = await gesturePlayer();
	b.send(b.stage, 'pointerdown', 1, 500);
	b.send(b.stage, 'pointerdown', 2, 900);
	b.send(b.stage, 'pointerdown', 7, 600, 300, { pointerType: 'pen' });
	b.send(b.stage, 'pointerup', 7, 600, 300, { pointerType: 'pen' });
	b.send(b.stage, 'pointerdown', 3, 1000);
	b.send(b.stage, 'pointerup', 1, 300);
	assert.equal(b.at(), '3 / 5', 'a pen tap during a pinch does not release the guard');
});

test('a gesture whose release was eaten heals on the SAME swipe, not the next one', async () => {
	// The re-sync cleared the contact list but not the pinch flag, and the stage runs before
	// the window — so the first swipe after an eaten release was silently swallowed and only
	// the second one worked. Silent, and the cell named for this property could not fail for
	// it, because it set up a case where the flag had never been set.
	const { stage, send, at } = await gesturePlayer();
	send(stage, 'pointerdown', 1, 500);
	send(stage, 'pointerdown', 2, 900); // a real pinch: the flag is genuinely set
	send(stage, 'pointerup', 1, 300); // …and finger 2's release never arrives.
	send(stage, 'pointerdown', 3, 900, 400, { primary: true }); // a fresh gesture, per the UA
	send(stage, 'pointerup', 3, 600);
	assert.equal(at(), '4 / 5', 'the FIRST swipe after the eaten release navigates');
});

test('a mouse drag on top of a live pinch is not a swipe (#1558)', async () => {
	// A primary press of ANOTHER pointer type while a pinch is live must not release the guard.
	// This is the shape a red team used to turn the deck against an earlier revision, where a
	// type-blind re-sync emptied the contact list and re-armed the measurement.
	const { stage, send, at } = await gesturePlayer();
	send(stage, 'pointerdown', 1, 500);
	send(stage, 'pointerdown', 2, 900);
	send(stage, 'pointerdown', 9, 1000, 400, { pointerType: 'mouse' }); // primary, another type
	send(stage, 'pointerup', 9, 300, 400, { pointerType: 'mouse' }); // a long leftward drag
	assert.equal(at(), '3 / 5', 'a mouse drag on top of a live pinch is not a swipe');
});

test('a release for a contact we never saw cannot drop a real one', async () => {
	// A stray pointerup — an id that is not in the list, while a real contact IS — must be a
	// no-op. Without the not-found check, indexOf returns -1 and splice(-1, 1) removes the LAST
	// entry instead: a live finger silently deleted from the count, which is exactly how a pinch
	// stops looking like one. Pointer traces of a mouse-plus-touch sequence produce this case
	// for real, so it is not hypothetical.
	const { d, stage, send, at } = await gesturePlayer();
	send(stage, 'pointerdown', 1, 500);
	send(stage, 'pointerdown', 2, 900);
	send(d.body, 'pointerup', 77, 0, 0); // never pressed
	send(stage, 'pointerup', 1, 300); // the pinch must still be a pinch
	assert.equal(at(), '3 / 5', 'the stray release did not evict a live contact');
});

test('pointercancel is what releases a canceled contact, not the next primary press', async () => {
	// The primary re-sync also recovers a lost contact, which can mask a missing pointercancel
	// handler — so this drives a follow-up gesture the UA reports as NON-primary (another
	// contact of that type is, as far as it knows, still down). Only pointercancel can have
	// cleared the canceled one.
	const { d, stage, send, at } = await gesturePlayer();
	send(stage, 'pointerdown', 1, 500);
	send(d.body, 'pointercancel', 1, 500);
	send(stage, 'pointerdown', 2, 900, 400, { primary: false });
	send(stage, 'pointerup', 2, 600);
	assert.equal(at(), '4 / 5', 'the canceled contact was released without help from a re-sync');
});

test('a contact held across a view switch is still counted', async () => {
	// The counting listener used to stand down outside Present, so a finger pressed in Read
	// view was invisible to the count forever — and its lift was then measured against another
	// finger's start. Pre-existing, on the path of this change, fixed here rather than filed.
	const { dom, d, stage, send, at } = await gesturePlayer();
	const click = () => new dom.window.MouseEvent('click', { bubbles: true });
	const readBtn = d.querySelector('body > #lp-bar > .lp-seg > [data-lp-btn="read-slides"]');
	const presentBtn = d.querySelector('body > #lp-bar > .lp-seg > [data-lp-btn="present"]');
	assert.ok(readBtn && presentBtn, 'the view controls resolve');
	readBtn.dispatchEvent(click());
	send(stage, 'pointerdown', 1, 60, 300); // a finger goes down while reading
	presentBtn.dispatchEvent(click());
	send(stage, 'pointerdown', 2, 1000);
	send(stage, 'pointerup', 1, 300, 400);
	assert.equal(at(), '3 / 5', 'the contact from the other view still counted as a finger');
});

test('a repeated pointerdown for one contact cannot fake a second finger', async () => {
	// A multi-button mouse fires pointerdown twice for the SAME pointerId. Pushed twice, the id
	// reads as two fingers and the single matching release only removes one copy — so the list
	// never empties and the guard latches for the life of the page. The dedup on push is what
	// stops that, and nothing else tests it.
	const { stage, send, at } = await gesturePlayer();
	send(stage, 'pointerdown', 1, 900);
	send(stage, 'pointerdown', 1, 900);
	send(stage, 'pointerup', 1, 600);
	assert.equal(at(), '4 / 5', 'one contact pressed twice is still one contact');
	send(stage, 'pointerdown', 2, 900);
	send(stage, 'pointerup', 2, 600);
	assert.equal(at(), '5 / 5', 'and the next swipe still works');
});

test('a one-finger swipe still turns the deck in both directions', async () => {
	const { stage, send, at } = await gesturePlayer();
	send(stage, 'pointerdown', 1, 900);
	send(stage, 'pointerup', 1, 600);
	assert.equal(at(), '4 / 5', 'a decisive leftward drag advances');
	send(stage, 'pointerdown', 2, 600);
	send(stage, 'pointerup', 2, 900);
	assert.equal(at(), '3 / 5', 'and a rightward drag goes back');
	// A mostly-vertical drag is still ignored, so the swipe rule never fights a scroll.
	send(stage, 'pointerdown', 3, 900, 200);
	send(stage, 'pointerup', 3, 800, 600);
	assert.equal(at(), '3 / 5', 'a vertical drag is not a swipe');
});

test('a contact that ends off the stage is still released, and cannot be re-measured', async () => {
	// A contact can end anywhere — over the transport bar, the prev/next row, outside the
	// window. (Chromium's implicit pointer capture retargets a TOUCH release back to the stage,
	// so this is really about mouse and pen, which have no such capture, and about cancel
	// routing, which varies by engine. The window listener covers all of them without needing
	// to know which.) Two things must hold: the id must be dropped, and the half-finished
	// gesture must be forgotten — otherwise its stale start point is still armed, and the next
	// release over the stage from a contact that never began there gets measured against it.
	const { d, stage, send, at } = await gesturePlayer();
	send(stage, 'pointerdown', 1, 900);
	send(d.body, 'pointerup', 1, 200);
	send(stage, 'pointerup', 2, 200);
	assert.equal(at(), '3 / 5', 'a release with no press of its own is not a swipe');
	send(stage, 'pointerdown', 3, 900);
	send(stage, 'pointerup', 3, 600);
	assert.equal(at(), '4 / 5', 'the leaked-elsewhere contact did not poison the next swipe');
});

test('pointercancel releases a contact — a palm rejection does not kill navigation', async () => {
	// A canceled contact never fires pointerup. Its handler is what the Studio's presenter
	// popup shipped without, where it latched the pinch flag and silently ate the next swipe.
	const { d, stage, send, at } = await gesturePlayer();
	send(stage, 'pointerdown', 1, 500);
	send(stage, 'pointerdown', 2, 900);
	send(d.body, 'pointercancel', 1, 500);
	send(d.body, 'pointercancel', 2, 900);
	send(stage, 'pointerdown', 3, 900);
	send(stage, 'pointerup', 3, 600);
	assert.equal(at(), '4 / 5', 'navigation survives a canceled pinch');
});

test('narration: an encoded clip carries its lead, and the player seeks past it', async () => {
	// lamejs writes no gapless header, so ~46 ms of encoder silence sits at the head of every
	// clip WE compress and no decoder trims it. Left in, audio starts after its own caption on
	// every sentence and the tuned breath grows ~28% — the defect that drove compression off the
	// live reading path, delivered instead to the recipient's copy. So the bake ships the figure
	// and the player skips it (spec/FTT-1.0.md §The transport, rule 7).
	const withLead = { ...NARRATION, slides: NARRATION.slides.map((s) => ({ ...s, clips: s.clips.map((c) => c && { ...c, leadMs: 46 }) })) };
	const { html } = await narratedPlayer({ narration: withLead });
	assert.equal(carriers(html).ftt.segments[0].audio.clips[0].lead, 46, 'the lead travels in the audio layer');
	assert.match(html, /a\.currentTime=lead\/1000/, 'and the player seeks past it before playing');
	assert.match(html, /a\.duration\*1000-lead/, 'and re-anchors the crawl to the real speech duration, not the padded one');
	assert.match(html, /au\.currentTime\*1000-cueLead/, 'and its crawl clock subtracts the silent head it skipped');

	// A clip that arrived already compressed carries none, and must not pay for a key.
	assert.equal('lead' in carriers((await narratedPlayer()).html).ftt.segments[0].audio.clips[0], false, 'no lead key when there is no encoder silence');
});

test('narration: the deck’s own pace is baked into the holds, because the player cannot read front matter', async () => {
	// The assembler strips every non-envelope <script>, so the baked
	// `application/feybon-front-matter` block never reaches the player — and a shared file
	// has no workspace preset to fall back on. The number has to be resolved here, and it rides
	// in the FTT as the arriving slide's `hold` (slide 2 of the fixture is a divider).
	const holdOf = async (source) => carriers((await narratedPlayer({ source })).html).ftt;
	const deliberate = await holdOf('---\npace: deliberate\n---\n\n# One\n');
	assert.equal(deliberate.segments[1].hold, 4000, 'the author’s declared rhythm travels');
	assert.equal(deliberate.inputs.deckPace, 'deliberate');
	const plain = await holdOf('---\npalette: indaco\n---\n\n# One\n');
	assert.equal(plain.segments[1].hold, 2600, 'and an undeclared deck gets `natural`');
	assert.equal('deckPace' in plain.inputs, false, 'with no deckPace claimed for it');
	const typo = await holdOf('---\npace: delibrate\n---\n\n# One\n');
	assert.equal(typo.segments[1].hold, 2600, 'a typo falls through to the default, as the register documents');
});

test('narration: the manifest carries the read-along track, and NOT the audio bytes', async () => {
	// Audio in the envelope would be base64'd twice (the manifest is base64'd whole) and
	// could only be reached by parsing the entire manifest to play one sentence. The track
	// and the voice identity DO belong there — that is what lets the artifact say what
	// narrated it, and what a re-import would restore.
	//
	// The section is SHAPED by the manifest kernel (`buildReadAlong`), not passed through
	// verbatim: the caller hands over a Studio-internal voice object, and a document format that
	// goes out to boards must not carry the Studio's own voice-ladder names (#1462 item 1).
	const { html } = await narratedPlayer({ readAlong: { voice: { rung: 'openrouter', model: 'hexgrad/kokoro-82m', voice: 'af_heart', speed: 1 } } });
	const manifest = parseEnvelope(html);
	assert.deepEqual(manifest.readAlong, {
		version: READ_ALONG_VERSION,
		audioMode: 'embedded',
		voice: { engine: 'cloud', model: 'hexgrad/kokoro-82m', voice: 'af_heart', speed: 1 },
		// It points at the deck's timing track, which rides beside the envelope, not in it.
		timing: { format: 'ftt', version: '1.0', encoding: 'packed', mime: 'application/feybon+ftt' },
	});
	assert.doesNotMatch(JSON.stringify(manifest), /base64/, 'no audio payload inside the envelope');
});

test('narration: the manifest says WHICH mode it is, and names the engine in its own vocabulary', async () => {
	// Both fields were simply absent (#1462 item 1). `version` is the field whose entire purpose
	// is to let a future player migrate an old artifact — without it every reader must treat
	// "missing" as a legacy dialect forever, and that cost only grows once decks are in other
	// people's inboxes. `audioMode` is how a reader knows whether the file can speak on its own
	// or needs a key; it had to go looking for audio blocks to find out.
	const withAudio = parseEnvelope((await narratedPlayer({ readAlong: { voice: { rung: 'kokoro', model: 'hexgrad/kokoro-82m', voice: 'af_sky', speed: 1 } } })).html);
	assert.equal(withAudio.readAlong.audioMode, 'embedded', 'this file carries its own audio');
	assert.equal(withAudio.readAlong.voice.engine, 'on-device', "the document's word, not the Studio's rung name");
	assert.ok(withAudio.readAlong.version, 'a section version, always');
	assert.doesNotMatch(JSON.stringify(withAudio.readAlong), /rung|openrouter|kokoro-82m'/, 'no internal ladder identity leaks into the document');

	// Captions with no clips: the deck ships a read-along that a player must synthesize to hear.
	const captionsOnly = parseEnvelope(
		(await narratedPlayer({ narration: NARRATION_NO_AUDIO, readAlong: { voice: { rung: 'openrouter', model: 'm', voice: 'v', speed: 1 } } })).html,
	);
	assert.equal(captionsOnly.readAlong.audioMode, 'regenerate', 'no audio rode along, and the artifact says so');
});

// ── deck-relative <img src> is resolved before inlining ───────────────────────────
// The inliner matches `file://` URLs ONLY, and the engine deliberately leaves inline
// srcs relative on the CLI path ("so exported bytes are untouched" — engine/index.js),
// which is right for the PDF because Chromium renders it with the deck directory as
// its base. A `--player` export is the opposite: one file, meant to be mailed, where a
// relative `ada.svg` points at nothing the moment it leaves the deck folder. Measured
// on the real gallery before the fix: 98 portraits, 98 broken — in the slides view, not
// just the article. team-profile surfaced it (the only layout that emits `<img>`
// from a transform) but it was never layout-specific: a bare `![](photo.jpg)` on an
// ordinary `content` slide broke identically.

test('player: a deck-relative <img src> is resolved against assetBaseUrl and inlined', async () => {
	const fs = require('fs');
	const os = require('os');
	const path = require('path');
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fey-player-'));
	// A real file on disk, because the inliner reads bytes — a fabricated URL would
	// prove only that the regex matched.
	fs.writeFileSync(path.join(dir, 'ada.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
	const base = require('url').pathToFileURL(dir + path.sep).href;
	const doc = docHtml.replace('<p>Intro paragraph.</p>', '<p>Intro paragraph.</p><img src="ada.svg" alt="">');

	const { html: without } = await buildPlayerHtml({ docHtml: doc, source, now: 0 });
	assert.match(without, /src="ada\.svg"/, 'without a base the relative src survives untouched — the defect');

	const { html: withBase } = await buildPlayerHtml({ docHtml: doc, source, now: 0, assetBaseUrl: base });
	assert.doesNotMatch(withBase, /src="ada\.svg"/, 'the relative src must not reach the shared file');
	assert.match(withBase, /src="data:image\/svg\+xml/, 'it is baked in as a data URI');
	fs.rmSync(dir, { recursive: true, force: true });
});

test('article roster rules style only their OWN rows, never an author\'s nested markup', () => {
	// `#lp-article .lp-roster li` was a DESCENDANT selector. A roster row re-emits the
	// author's own note markup verbatim (prose-projection.mjs's projectTeamProfile), so
	// a nested list written under a person became flex items in Read·Article: markers
	// gone, the sub-list floated beside the sentence instead of indented under it. The
	// `img` rule squashed an inline image in a note into a 34px circle the same way.
	// Reachable from plain, lint-clean markdown — a third-level bullet under a person.
	//
	// Pinned as SELECTOR TEXT because that is where the defect lives: both forms parse,
	// both apply to the roster's own rows, and only the scope differs — so a rendering
	// assertion on a correct row cannot tell them apart. Guards the reintroduction, not
	// the styling.
	const css = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'lib', 'export', 'player-core.mjs'), 'utf8');
	assert.match(css, /#lp-article \.lp-roster>li\{display:flex/, 'the row rule is a child combinator');
	assert.match(css, /#lp-article \.lp-roster>li>img\{/, 'the portrait rule is a child combinator');
	// The forbidden forms are ENUMERATED, not sniffed. The first cut of this guard read
	// `.lp-roster (li|img){` — which does not match `.lp-roster>li img{`, i.e. the exact
	// defect it exists to prevent (the portrait rule reaching an author's inline note image
	// and squashing it to a 34px circle) could return in that spelling and the guard would
	// stay silent. Two legitimate descendant selectors now live in this block, so the
	// pattern cannot simply be widened.
	for (const forbidden of [/#lp-article \.lp-roster li\{/, /#lp-article \.lp-roster img\{/, /#lp-article \.lp-roster>li img\{/, /#lp-article \.lp-roster li img\{/]) {
		assert.doesNotMatch(css, forbidden, `a descendant form of the row/portrait rules must not return: ${forbidden}`);
	}
	// The wrapper is the other half, and scoping alone did not fix the layout: the row is
	// flex, so a list nested in a note was a flex ITEM of the row and stayed beside the
	// sentence even once its markers came back. `flex:1` on the words' own div makes the
	// row exactly two items and lets block markup inside a note lay out normally.
	assert.match(css, /#lp-article \.lp-roster>li>div\{flex:1/, 'the words get their own flex child');
	// Inside the wrapper the combinators are DESCENDANT on purpose — that is where the
	// author's own markup lives and where these two must reach. A child combinator on the
	// image rule let a name-as-image escape every cap and run 542px past a 390px column; a
	// child combinator on the list rule left a depth-2 list on the generic article margin.
	assert.match(css, /#lp-article \.lp-roster>li>div img\{max-width:100%/, 'any image inside the wrapper is capped');
	// A MARGIN on purpose: it collapses with the first list item's own .3em, which padding
	// does not. Respelling it as margin:0 + padding-top to look like HARD RULE #20 doubled
	// the gap above the first sub-bullet (5.4px -> 10.8px) and grew every row with a nested
	// list by 5.4px, for a rule whose substance is about layouts that MEASURE.
	assert.match(css, /#lp-article \.lp-roster>li>div :is\(ul,ol\)\{margin:\.3em 0 0\}/, 'the list rule reaches any depth and spaces with a collapsing margin');
	assert.match(css, /#lp-article \.lp-roster>li>img\{[^}]*align-self:flex-start/, 'the portrait tracks the name, not the row center');
});

test('player: assetBaseUrl leaves absolute, data and remote srcs alone', async () => {
	// `resolveAssetUrl` guards these, and re-resolving an already-absolute src is a
	// no-op — so passing a base must not disturb anything that was already resolvable.
	const doc = docHtml.replace(
		'<p>Intro paragraph.</p>',
		// A whole 1 x 1 GIF with nothing to clean: the player's metadata pass (lib/export/player-images.mjs) leaves it byte
		// for byte, so what this pins is the base URL's reach. (A fragment such as `R0lGOD` is not a picture the cleaner can
		// read, and the player replaces it with the drawn stand-in: player-images.test.js.)
		'<p>Intro paragraph.</p><img src="https://example.test/a.png" alt=""><img src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=" alt="">',
	);
	const { html } = await buildPlayerHtml({ docHtml: doc, source, now: 0, assetBaseUrl: 'file:///deck/' });
	assert.match(html, /src="https:\/\/example\.test\/a\.png"/, 'a remote src is untouched');
	assert.match(html, /src="data:image\/gif;base64,R0lGODlhAQABAIAAAP\/\/\/wAAACwAAAAAAQABAAACAkQBADs="/, 'a data: src is untouched');
});

test('prunePlayerCss keeps the Anima live-stage rules the static DOM never shows', () => {
	// hydrate.ts adds `.anima-live` / `.scene-live` only at runtime, so nothing in the baked DOM
	// matches them. Pruned, the live chart clone lost `width/height: 100%` and collapsed to the
	// browser's 300x150 replaced size — a heatmap's labels shrank with it.
	const css = [
		'.anima-live{position:relative}',
		'.anima-live .scene-live svg{width:100%}',
		'.anima-live.scene-controls-shown .scene-control{opacity:1}',
		'.scene-live-other{x:1}',
	].join('');
	const out = prunePlayerCss(css, () => false).css;
	assert.match(out, /\.anima-live\{position:relative\}/);
	assert.match(out, /\.anima-live \.scene-live svg\{width:100%\}/, 'descendant rule kept');
	assert.match(out, /\.anima-live\.scene-controls-shown \.scene-control/, 'compound rule kept');
	assert.doesNotMatch(out, /scene-live-other/, 'an unrelated unused rule still prunes');
});

test('prunePlayerCss safelist splits compounds and functional pseudos, never substrings', () => {
	const keep = (css, safelist) => prunePlayerCss(css, () => false, { safelist }).css;
	// Reached inside `:where()` / `:is()` — the paren must not glue onto the class.
	assert.match(keep(':where(.anima-live) .scene-live{a:1}', ['.anima-live']), /scene-live/);
	assert.match(keep(':is(.foo,.anima-live) p{a:2}', ['.anima-live']), /:is/);
	// Still whole simple selectors: a longer class, an id or an escaped class is not the entry.
	assert.doesNotMatch(keep('.anima-live-x{a:3}', ['.anima-live']), /anima-live-x/);
	assert.doesNotMatch(keep('#anima-live{a:4}', ['.anima-live']), /anima-live/);
	assert.doesNotMatch(keep('p.accent-body{a:5}', ['body']), /accent-body/);
});

// What the inliner bakes into a shared player is limited by TYPE: pictures only, wherever they sit
// (a sibling folder's logo is ordinary), and never another kind of file a deck names. A reference
// to nothing stays as written, so no folder path rides into the file. Found by the #2739 red team.
test('relative style urls resolve to files that exist, and the inliner embeds pictures only', () => {
	const { fileToDataUri } = require('../../../lib/export/html-player.js');
	const { bake } = require('./bake-helper.js');
	const os = require('node:os');
	const fs = require('node:fs');
	const path = require('node:path');
	const { pathToFileURL } = require('node:url');
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-inline-'));
	fs.mkdirSync(path.join(root, 'deck'));
	fs.writeFileSync(path.join(root, 'secret.txt'), 'private');
	fs.writeFileSync(path.join(root, 'logo.svg'), "<svg xmlns='http://www.w3.org/2000/svg'/>");
	const base = pathToFileURL(path.join(root, 'deck') + path.sep).href;
	const out = bake('<div style="background:url(&quot;../secret.txt&quot;)"></div><div style="background:url(../logo.svg)"></div><div style="background:url(typo.png)"></div>', { baseUrl: base });
	assert.ok(out.html.includes('url(typo.png)'), 'a reference to nothing stays as written');
	assert.ok(out.html.includes('url(&quot;../secret.txt&quot;)'), 'and so does a file that is not a picture: no folder path in the file');
	assert.deepEqual(out.missing, ['../secret.txt (not a picture, so not embedded)', 'typo.png'], 'both reported, as written, with the reason');
	assert.match(out.html, /url\(data:image\/svg\+xml/, "a sibling folder's picture is embedded");
	assert.doesNotMatch(out.html, /cHJpdmF0ZQ|private/, 'a file that is not a picture never is');
	assert.equal(fileToDataUri(path.join(root, 'secret.txt')), null);
});

test('a quoted url() holding its own ")" is taken whole: no rule after it is lost (minifyCss and themeDualMode)', () => {
	// A data URI SVG with a filter reference: `url("…url(%23g)…")`. The old `url\([^)]*\)` stopped at the inner `)`, left
	// an unmatched quote, and read the stylesheet to the next quote as one string: an SVG data URI with a filter reference took 234 KB
	// of dark-mode rules out of the exported player.
	const uri = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'><rect filter='url(%23g)'/></svg>")`;
	const css = `.a { background: ${uri}; }\n.b { color: red; }\n.c { content: 'x'; }\n:root { --d: light-dark(white, black); }`;
	const min = minifyCss(css);
	assert.ok(min.includes(uri), `the url survives whole: ${min}`);
	assert.ok(min.includes('.b{color:red}') && min.includes(".c{content:'x'}"), `the rules after it survive: ${min}`);
	const { darkBlock } = themeDualMode(css);
	assert.match(darkBlock, /--d:\s*black/, `the dark arm after the url is still collected: ${darkBlock}`);
});

test('a malformed unquoted url() with a stray quote still ends at its ")": the rules after it keep their dark arm', () => {
	// `url(it's.png)` is a bad url to a browser, which consumes it to the `)` and applies what follows. The masker must read
	// it the same way: a pattern that refused quotes in an unquoted url started a string at the stray `'` instead, and the
	// rules up to the next quote lost their light-dark() resolution.
	for (const bad of ["url(it's.png)", 'url(a"b.png)']) {
		const css = `.a{background:${bad}} .b{color:light-dark(red,blue)} .y{content:'k'}`;
		const dark = resolveLightDark(css, 1);
		assert.ok(dark.includes('.b{color:blue}'), `${bad}: the rule after it resolves its dark arm: ${dark}`);
	}
});
