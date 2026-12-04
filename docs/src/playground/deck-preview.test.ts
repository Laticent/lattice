import { describe, expect, it } from 'vitest';
import { inlineAgents } from '../../../lib/core/frame-agents.mjs';
import { slideFrameFilter } from '../../../lib/core/slide-frame.mjs';
import { buildSrcdoc, fitSlideOnSheet, nUpCells, nUpGrid, resolvePrintSheet } from './deck-preview.js';

// The filmstrip srcdoc must inject the heavy third-party assets ONLY when the deck
// actually uses them — KaTeX styles `.katex` — so a plain deck (the common case) pulls
// nothing and never waits on a CDN. Mermaid is never injected here: it is the Mermaid
// plugin's payload, which the runtime's plugin host loads beside the runtime for a deck
// that holds a fence (lib/plugins/host-browser.mjs `ensureLibrary`).
const base = {
	css: 'section{}',
	mode: 'light' as const,
	geom: { w: 1280, h: 720 },
	// The math plugin's stylesheet is read from beside this runtime (lib/plugins/plugin-assets.mjs): /katex/katex.min.css,
	// for a live preview (`pluginStyles`), the callers that linked it before #3666 S3.
	runtimeUrl: '/rt.js',
	pluginStyles: true,
};

describe('buildSrcdoc — the slide edge', () => {
	// A slide's only separation from its surround is a BLACK drop shadow, which works on a
	// light ground and vanishes on a dark one. The Playground letterboxes the filmstrip in
	// the pane's `--bg-alt` on purpose (no color shift across the reveal), so in a palette
	// where a slide's background sits near that token the two are literally the same color.
	// Measured across all 14 palettes: in DARK mode slide-vs-surround contrast was 1.00-1.49
	// — every palette, not one — against 10.3-19.3 in light. Reported from a real iPhone.
	const html = '<section id="1"><h1>Hi</h1></section>';

	it('is OFF by default: the frame is the lift alone, and the engine edge gets no scale', () => {
		// This builder also assembles the print document and the export capture frame
		// (`deck-export.js`), so the edge stays opt-in. The edge itself is the ENGINE's
		// (base.modifiers.css) and only draws once a host hands it --slide-edge-k.
		const doc = buildSrcdoc({ ...base, html });
		expect(doc).toContain(`.lattice{filter:${slideFrameFilter('card')};}`);
		// The geometry agent sets the edge flag only for a tag that carries `data-edge` (frame-agents.mjs).
		expect(doc).toMatch(/data-agent="geom"[^>]*data-w="1280"/);
		expect(doc).not.toContain('data-edge=');
	});

	it('hands the engine its on-screen scale when asked, so the deck draws its own edge', () => {
		// The FIT agent stamps slide-percent-per-screen-pixel (100 / width) — the one number
		// the engine's keyline needs to stay a true 1px through the scale.
		const doc = buildSrcdoc({ ...base, html, slideEdge: 'var(--border, red)' });
		expect(doc).toMatch(/data-agent="geom"[^>]*data-edge="1"/);
		// …and the agents that tag runs really set the flag and stamp the scale.
		expect(inlineAgents(doc)).toContain('window.__SLIDE_EDGE=1');
		expect(inlineAgents(doc)).toContain('--slide-edge-k');
	});

	it('never shapes the slide: no radius, border or box-shadow on the section', () => {
		// The engine owns the corner (`slide-corners:`). A frame radius here rounded every slide
		// of a square deck, and a section box-shadow is clipped away by a rounded slide's
		// own clip-path.
		const doc = buildSrcdoc({ ...base, html, slideEdge: 'rgb(1,2,3)' });
		const rule = doc.match(/\.lattice>section\{[^}]*\}/)?.[0] ?? '';
		expect(rule).not.toMatch(/border-radius|box-shadow/);
	});
});

describe('buildSrcdoc — asset gating', () => {
	it('a plain deck injects NEITHER KaTeX nor Mermaid', () => {
		const doc = buildSrcdoc({ ...base, html: '<section id="1"><h1>Hello</h1></section>' });
		expect(doc).not.toContain('/katex/katex.min.css');
		expect(doc).not.toContain('mermaid.js');
		// the runtime + fit agents are always present
		expect(doc).toContain('/rt.js');
	});

	it('a deck with rendered math injects the KaTeX stylesheet only', () => {
		const doc = buildSrcdoc({ ...base, html: '<section id="1"><span class="katex">x</span></section>' });
		expect(doc).toContain('/katex/katex.min.css');
		expect(doc).not.toContain('mermaid.js');
	});

	it('a deck with a mermaid fence injects no library tag, and promises the draw', () => {
		const doc = buildSrcdoc({ ...base, html: '<section id="1"><pre><code class="language-mermaid">graph TD</code></pre></section>' });
		expect(doc).not.toMatch(/<script[^>]+mermaid/i);
		expect(doc).not.toContain('/katex/katex.min.css');
		// The runtime draws it (and loads its library), so the document may withhold the
		// fence's ink until it does.
		expect(doc).toMatch(/<html[^>]* data-lattice-diagrams[ >]/);
		// …only when the builder loads a runtime at all, and only for a deck with a fence.
		expect(buildSrcdoc({ ...base, runtimeUrl: '', html: '<section id="1"><pre><code class="language-mermaid">graph TD</code></pre></section>' })).not.toContain('data-lattice-diagrams');
		expect(buildSrcdoc({ ...base, html: '<section id="1"><h1>x</h1></section>' })).not.toContain('data-lattice-diagrams');
		// `diagrams: false` (the export capture frame) never stamps.
		expect(buildSrcdoc({ ...base, diagrams: false, html: '<section id="1"><pre><code class="language-mermaid">graph TD</code></pre></section>' })).not.toContain('data-lattice-diagrams');
	});

	// THE URL HALF OF THE GATE, which was missing until 2026-09-03. These sites used to
	// key on CONTENT alone, so a math or diagram deck meeting a caller that passed no URL
	// emitted `<link rel="stylesheet" href="">` / `<script src=""></script>`. Harmless in
	// Chromium (measured: neither empty attribute produces a request), but it made the
	// self-hosting record's stated safety property — "a missing URL means no tag" — false
	// at three of five injection sites, in a change whose whole subject was claims nobody
	// re-derives. With the CDN fallbacks deleted there is nothing behind an absent URL, so
	// "inject nothing" is the only correct behavior.
	// See engineering/decisions/2026-09-03-self-hosted-runtime-deps.md.
	it('an export capture, Print or a measuring frame (no `pluginStyles`) links no plugin stylesheet, as before #3666 S3', () => {
		const doc = buildSrcdoc({ ...base, pluginStyles: false, html: '<section id="1"><span class="katex">x</span></section>' });
		expect(doc).not.toContain('katex.min.css');
		expect(doc).not.toContain('rel="stylesheet"');
	});

	it('a math deck with NO runtime URL injects no stylesheet at all — never an empty href', () => {
		const doc = buildSrcdoc({
			...base,
			runtimeUrl: '',
			html: '<section id="1"><span class="katex">x</span></section>',
		});
		expect(doc).not.toContain('href=""');
		expect(doc).not.toContain('rel="stylesheet"');
	});

	it('a diagram deck injects no script with an empty src', () => {
		const doc = buildSrcdoc({
			...base,
			html: '<section id="1"><pre><code class="language-mermaid">graph TD</code></pre></section>',
		});
		expect(doc).not.toContain('src=""');
		// …and the runtime, which is a different URL, still ships.
		expect(doc).toContain('/rt.js');
	});
});

// Print CSS (browser ⌘P / "Print deck") — pick the least-wasteful standard sheet for
// the deck's aspect, pre-select the orientation, and scale each slide to fit the page.
// (engineering/decisions/2026-06-14-deck-print-styling.md, Build A.)
describe('buildSrcdoc — print sheet + fit', () => {
	const zoomOf = (doc: string) => Number((doc.match(/zoom:([0-9.]+)/) || [])[1]);
	const pageOf = (doc: string) => (doc.match(/@page\{size:([^;]+);/) || [])[1];

	it('screen preview (printRules off) emits no @page/print block', () => {
		const doc = buildSrcdoc({ ...base, html: '<section id="1"></section>' });
		expect(doc).not.toContain('@page');
		expect(doc).not.toContain('@media print');
	});

	it('16:9 → US Legal landscape (the least-wasteful sheet), fit ≤ 1', () => {
		const doc = buildSrcdoc({ ...base, geom: { w: 1280, h: 720 }, printRules: true, html: '<section id="1"></section>' });
		expect(pageOf(doc)).toBe('legal landscape');
		expect(zoomOf(doc)).toBeGreaterThan(0.9);
		expect(zoomOf(doc)).toBeLessThanOrEqual(1);
	});

	it('4:3 → US Letter landscape (fits ~edge-to-edge, never upscaled past 1)', () => {
		const doc = buildSrcdoc({ ...base, geom: { w: 960, h: 720 }, printRules: true, html: '<section id="1"></section>' });
		expect(pageOf(doc)).toBe('letter landscape');
		expect(zoomOf(doc)).toBe(1);
	});

	it('tall (9:16) → Letter portrait, scaled well down to fit the page', () => {
		const doc = buildSrcdoc({ ...base, geom: { w: 1080, h: 1920 }, printRules: true, html: '<section id="1"></section>' });
		expect(pageOf(doc)).toBe('letter portrait');
		expect(zoomOf(doc)).toBeLessThan(0.6);
	});

	it('the fit factor is floored (never rounded up past the printable box)', () => {
		// A 9:16 slide fits the page height near-exactly; rounding UP would spill every
		// slide onto a second sheet. The value must be floored, so scaled height < page.
		const doc = buildSrcdoc({ ...base, geom: { w: 1080, h: 1920 }, printRules: true, html: '<section id="1"></section>' });
		const SAFE = Math.round(9 * (96 / 25.4));
		const printableH = 1056 - 2 * SAFE - 2; // Letter portrait height px, minus safe margin + guard
		expect(zoomOf(doc) * 1920).toBeLessThanOrEqual(printableH);
	});

	// printOpts (from the Print deck panel) override the auto sheet-pick.
	const hd = { w: 1280, h: 720 };
	it('explicit paper + orientation override the aspect-based auto pick', () => {
		expect(pageOf(buildSrcdoc({ ...base, geom: hd, printRules: true, printOpts: { paper: 'a4', orientation: 'portrait' }, html: '<section id="1"></section>' }))).toBe('a4 portrait');
		expect(pageOf(buildSrcdoc({ ...base, geom: hd, printRules: true, printOpts: { paper: 'letter', orientation: 'landscape' }, html: '<section id="1"></section>' }))).toBe('letter landscape');
	});

	it('fit:"actual" prints at 1:1; fit:"page" (default) scales to fit', () => {
		expect(zoomOf(buildSrcdoc({ ...base, geom: hd, printRules: true, printOpts: { fit: 'actual' }, html: '<section id="1"></section>' }))).toBe(1);
		expect(zoomOf(buildSrcdoc({ ...base, geom: hd, printRules: true, printOpts: { fit: 'page' }, html: '<section id="1"></section>' }))).toBeLessThan(1);
	});

	it('auto paper still applies when only some opts are given (paper auto, orientation forced)', () => {
		// 16:9 with orientation:portrait forced → auto paper (legal) + portrait.
		expect(pageOf(buildSrcdoc({ ...base, geom: hd, printRules: true, printOpts: { paper: 'auto', orientation: 'portrait' }, html: '<section id="1"></section>' }))).toBe('legal portrait');
	});

	// The vector `@page`/zoom path above drives the Drawing Board's browser print. The
	// Studio "Print deck" now prints a REAL PDF whose page geometry comes from these two
	// shared helpers (share-export.ts bakes them into the MediaBox) — iOS honors a PDF's
	// page size where it ignores CSS @page. Same paper decision, one source of truth (#1).
	it('the print @page is emitted AFTER the deck css so its sheet + margin win', () => {
		// The engine `css` carries its OWN `@page{size:<slide-px>;margin:0}` (one slide per
		// page for the color PDF). CSS merges same-named @page rules LATER-wins-per-descriptor,
		// so if our print @page came first, the raw slide sheet + margin:0 would override it and
		// the paper pick was silently inert (the real PDF came out slide-sized, edge-to-edge —
		// caught only by rendering the actual artifact, not this string check). Pin the order.
		const doc = buildSrcdoc({ ...base, geom: hd, printRules: true, css: '@page{size:1280px 720px;margin:0}section{}', html: '<section id="1"></section>' });
		expect(doc).toContain('@page{size:legal landscape;margin:9mm;}');
		expect(doc.indexOf('@page{size:legal landscape')).toBeGreaterThan(doc.indexOf('size:1280px 720px'));
	});
});

// The real-PDF print path (Studio "Print deck"): the SAME paper decision as the vector
// CSS, but emitted as px page geometry for the PDF MediaBox + a fit-and-center rect.
describe('resolvePrintSheet / fitSlideOnSheet — print-PDF page geometry', () => {
	it('auto-picks the least-wasteful sheet + orientation from the deck aspect', () => {
		// 16:9 → US Legal landscape (1344×816 px @96dpi); 4:3 → US Letter landscape; tall → portrait.
		expect(resolvePrintSheet(1280, 720)).toEqual({ paper: 'legal', orientation: 'landscape', pageW: 1344, pageH: 816 });
		expect(resolvePrintSheet(960, 720)).toEqual({ paper: 'letter', orientation: 'landscape', pageW: 1056, pageH: 816 });
		expect(resolvePrintSheet(1080, 1920)).toEqual({ paper: 'letter', orientation: 'portrait', pageW: 816, pageH: 1056 });
	});

	it('a near-square deck (1.0 ≤ aspect < 1.15) stays letter PORTRAIT (not gw≥gh landscape)', () => {
		// Preserves the original three-way ladder for the shared Drawing Board vector print:
		// a bare `gw >= gh` would flip these wide-of-square-but-not-really decks to landscape.
		expect(resolvePrintSheet(1080, 1080)).toEqual({ paper: 'letter', orientation: 'portrait', pageW: 816, pageH: 1056 }); // 1:1
		expect(resolvePrintSheet(1100, 1000)).toEqual({ paper: 'letter', orientation: 'portrait', pageW: 816, pageH: 1056 }); // 1.10
		// …and just past the threshold flips to landscape.
		expect(resolvePrintSheet(1150, 1000).orientation).toBe('landscape'); // 1.15
	});

	it('explicit paper/orientation override the auto pick (→ the PDF MediaBox)', () => {
		expect(resolvePrintSheet(1280, 720, { paper: 'a4', orientation: 'portrait' })).toEqual({ paper: 'a4', orientation: 'portrait', pageW: 794, pageH: 1123 });
		expect(resolvePrintSheet(1280, 720, { paper: 'letter', orientation: 'landscape' })).toEqual({ paper: 'letter', orientation: 'landscape', pageW: 1056, pageH: 816 });
	});

	it('fit:"page" scales the slide inside the safe margin, centered; never upscaled', () => {
		const { pageW, pageH } = resolvePrintSheet(1280, 720); // legal landscape 1344×816
		const r = fitSlideOnSheet(1280, 720, pageW, pageH, 'page');
		const SAFE = Math.round(9 * (96 / 25.4));
		expect(r.w).toBeLessThanOrEqual(pageW - 2 * SAFE + 0.001); // inside the printable box
		expect(r.h).toBeLessThanOrEqual(pageH - 2 * SAFE + 0.001);
		expect(r.w / r.h).toBeCloseTo(1280 / 720, 5); // aspect preserved
		expect(r.x).toBeCloseTo((pageW - r.w) / 2, 5); // centered horizontally
		expect(r.y).toBeCloseTo((pageH - r.h) / 2, 5); // centered vertically
	});

	it('fit:"actual" prints at 1:1 — an oversized slide overhangs the page (clips)', () => {
		// On a Letter PORTRAIT sheet a 1280px-wide slide is wider than the page → x is
		// negative (overhangs both edges), which is the documented "may clip" behavior.
		const r = fitSlideOnSheet(1280, 720, 816, 1056, 'actual');
		expect(r.w).toBe(1280);
		expect(r.h).toBe(720);
		expect(r.x).toBeLessThan(0);
	});
});

describe('nUpGrid / nUpCells — N-up handout geometry', () => {
	it('nup=1 returns exactly one cell equal to fitSlideOnSheet (the 1-up placement)', () => {
		const cells = nUpCells(1280, 720, 1344, 816, 1, 'page');
		expect(cells).toHaveLength(1);
		const fit = fitSlideOnSheet(1280, 720, 1344, 816, 'page');
		expect(cells[0].x).toBeCloseTo(fit.x, 5);
		expect(cells[0].y).toBeCloseTo(fit.y, 5);
		expect(cells[0].w).toBeCloseTo(fit.w, 5);
		expect(cells[0].h).toBeCloseTo(fit.h, 5);
	});

	it('2-up stacks wide 16:9 slides into two rows on a landscape sheet (not squeezed side-by-side)', () => {
		// 16:9 slides fit bigger stacked 1×2 than side-by-side 2×1 on a wide sheet.
		expect(nUpGrid(2, 1344, 816, 1280, 720)).toEqual({ cols: 1, rows: 2 });
		const cells = nUpCells(1280, 720, 1344, 816, 2, 'page');
		expect(cells).toHaveLength(2);
		// Two rows: same x, the second sits below the first, non-overlapping.
		expect(cells[0].x).toBeCloseTo(cells[1].x, 5);
		expect(cells[1].y).toBeGreaterThan(cells[0].y + cells[0].h);
	});

	it('4-up is a 2×2 grid, every cell inside the sheet and non-overlapping', () => {
		expect(nUpGrid(4, 1344, 816, 1280, 720)).toEqual({ cols: 2, rows: 2 });
		const cells = nUpCells(1280, 720, 1344, 816, 4, 'page');
		expect(cells).toHaveLength(4);
		for (const c of cells) {
			expect(c.x).toBeGreaterThanOrEqual(0);
			expect(c.y).toBeGreaterThanOrEqual(0);
			expect(c.x + c.w).toBeLessThanOrEqual(1344 + 0.001);
			expect(c.y + c.h).toBeLessThanOrEqual(816 + 0.001);
		}
		// Column 0 vs column 1 don't overlap horizontally; row 0 vs row 1 don't overlap vertically.
		expect(cells[1].x).toBeGreaterThan(cells[0].x + cells[0].w - 0.001);
		expect(cells[2].y).toBeGreaterThan(cells[0].y + cells[0].h - 0.001);
	});

	it('an invalid nup collapses to 1-up', () => {
		expect(nUpCells(1280, 720, 1344, 816, 3, 'page')).toHaveLength(1);
	});
});

describe('handoutRegions — slide-over-notes handout geometry', () => {
	it('puts the slide in the top band and its notes below, both inside the sheet, non-overlapping', async () => {
		const { handoutRegions } = await import('./deck-preview.js');
		const { slide, notes } = handoutRegions(1280, 720, 816, 1056, 'page'); // Letter portrait
		// Notes sit entirely below the slide.
		expect(notes.y).toBeGreaterThanOrEqual(slide.y + slide.h - 0.001);
		// Both inside the printable area (9mm safe margin).
		const SAFE = Math.round(9 * (96 / 25.4));
		expect(slide.y).toBeGreaterThanOrEqual(SAFE - 0.001);
		expect(notes.y + notes.h).toBeLessThanOrEqual(1056 - SAFE + 0.001);
		expect(notes.w).toBeCloseTo(816 - 2 * SAFE, 5);
		// The slide keeps its aspect and is centered horizontally.
		expect(slide.w / slide.h).toBeCloseTo(1280 / 720, 5);
		expect(slide.x).toBeCloseTo((816 - slide.w) / 2, 5);
	});

	it('portrait gives the notes more room than landscape (the taller residual band)', async () => {
		const { handoutRegions } = await import('./deck-preview.js');
		const portrait = handoutRegions(1280, 720, 816, 1056, 'page');
		const landscape = handoutRegions(1280, 720, 1056, 816, 'page');
		expect(portrait.notes.h).toBeGreaterThan(landscape.notes.h);
	});
});
