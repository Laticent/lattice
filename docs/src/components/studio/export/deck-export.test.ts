import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import remoteRef from '../../../../../lib/core/remote-ref.js';
import { allowCaptureWebOrigins, assembleSheetPdf, backgroundImageUrls, bakeDeckSections, captureOpened, computedUrlSpans, createImageFailureLog, handoutWords, missingImageReason, rasterizeDeckImages, recordUnreachableAssets, recordUnreachableImages, refusedWebAddress, unhideMeasuringLists, valueWithoutWebUrls, waitForDiagrams, waitForMeasuring } from './deck-export.js';

// The rasterize → assemble split (item 1 of 2026-06-14-deck-print-styling.md).
// `rasterizeDeckImages` needs a real browser rasterizer (html-to-image), so it is
// exercised on the live Studio Print drawer (HARD RULE #23), not here. This suite
// pins the DOM-free half — `assembleSheetPdf` — which is what a paper/orientation
// change re-runs, reusing cached images with NO re-rasterize.

// A valid 1×1 green PNG (jsPDF parses the real chunks, so it must be well-formed).
const PNG =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';

const meta = { deck: 'probe', engine: 'feybon' };

// jsPDF's px_scaling hotfix treats 1px = 0.75pt (96dpi), so the MediaBox is the
// page's px size × 0.75 — a physically correct paper size (1344px → 1008pt = 14in).
// jsdom's Blob (jsPDF's output('blob')) has neither `.text()` nor `.arrayBuffer()`;
// read it via FileReader as a binary string. MediaBox/page dicts are uncompressed
// ASCII, so they survive the byte→char mapping — only streams deflate.
function decode(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const r = new FileReader();
		r.onload = () => resolve(String(r.result));
		r.onerror = () => reject(r.error);
		r.readAsBinaryString(blob);
	});
}
function mediaBoxes(text: string): string[] {
	return text.match(/\/MediaBox\s*\[[^\]]*\]/g) || [];
}
function pageCount(text: string): number {
	return (text.match(/\/Type\s*\/Page(?![s])/g) || []).length;
}

describe('assembleSheetPdf — place cached images on a paper sheet', () => {
	it('emits one page per image at the sheet MediaBox (px × 0.75 = pt)', async () => {
		const blob = await assembleSheetPdf([PNG, PNG, PNG], { w: 1280, h: 720 }, 'probe', meta, {
			sheet: { pageW: 1344, pageH: 816 }, // US Legal landscape
			pageFormat: 'png',
		});
		expect(blob.type).toBe('application/pdf');
		const text = await decode(blob);
		expect(pageCount(text)).toBe(3);
		// 1344 × 0.75 = 1008pt (14in) wide; 816 × 0.75 = 612pt (8.5in) tall — real US Legal landscape.
		for (const box of mediaBoxes(text)) {
			expect(box).toMatch(/1008/);
			expect(box).toMatch(/612/);
		}
	});

	it('re-places the SAME images onto a different sheet — the MediaBox flips, no re-rasterize', async () => {
		const images = [PNG, PNG];
		const geom = { w: 1280, h: 720 };
		// Same images (as a paper/orientation change would reuse) → two different sheets.
		const legal = await decode(await assembleSheetPdf(images, geom, 'p', meta, { sheet: { pageW: 1344, pageH: 816 }, pageFormat: 'png' }));
		const a4Portrait = await decode(await assembleSheetPdf(images, geom, 'p', meta, { sheet: { pageW: 794, pageH: 1123 }, pageFormat: 'png' }));
		// 794 × 0.75 ≈ 596pt wide, 1123 × 0.75 ≈ 842pt tall — A4 portrait, distinct from Legal landscape.
		expect(mediaBoxes(legal)[0]).toMatch(/1008/);
		expect(mediaBoxes(a4Portrait)[0]).toMatch(/84[12]/); // ~842pt tall (A4)
		expect(mediaBoxes(a4Portrait)[0]).not.toMatch(/1008/);
		expect(pageCount(legal)).toBe(2);
		expect(pageCount(a4Portrait)).toBe(2);
	});

	it('throws without a sheet (the assemble half needs page geometry)', async () => {
		await expect(assembleSheetPdf([PNG], { w: 1280, h: 720 }, 'p', meta, { pageFormat: 'png' })).rejects.toThrow(/sheet/);
	});

	it('reports progress once per page via onStatus (drives the re-place loading state)', async () => {
		// The re-place path is assemble-only, so this callback + the per-page macrotask yield
		// are what let the Print drawer paint its loading state (else React batches the
		// synchronous loop into one commit and the spinner never shows). Regression guard.
		const seen: Array<{ current: number; total: number }> = [];
		await assembleSheetPdf([PNG, PNG, PNG], { w: 1280, h: 720 }, 'p', meta, {
			sheet: { pageW: 1344, pageH: 816 },
			pageFormat: 'png',
			onStatus: (_m: string, p?: { current: number; total: number }) => { if (p) seen.push(p); },
		});
		expect(seen.map((p) => p.current)).toEqual([0, 1, 2]);
		expect(seen.every((p) => p.total === 3)).toBe(true);
	});

	it('N-up packs multiple slides per sheet → ceil(slides / nup) pages', async () => {
		const imgs = [PNG, PNG, PNG, PNG, PNG]; // 5 slides
		const geom = { w: 1280, h: 720 };
		const sheet = { pageW: 1344, pageH: 816 };
		const oneUp = await decode(await assembleSheetPdf(imgs, geom, 'p', meta, { sheet, pageFormat: 'png', nup: 1 }));
		const twoUp = await decode(await assembleSheetPdf(imgs, geom, 'p', meta, { sheet, pageFormat: 'png', nup: 2 }));
		const fourUp = await decode(await assembleSheetPdf(imgs, geom, 'p', meta, { sheet, pageFormat: 'png', nup: 4 }));
		expect(pageCount(oneUp)).toBe(5); // 1 per page
		expect(pageCount(twoUp)).toBe(3); // ceil(5/2)
		expect(pageCount(fourUp)).toBe(2); // ceil(5/4)
		// The MediaBox is the same sheet regardless of nup (only placement changes).
		expect(mediaBoxes(twoUp)[0]).toMatch(/1008/);
		expect(mediaBoxes(fourUp)[0]).toMatch(/1008/);
	});

	it('an invalid nup falls back to 1-up (one slide per page)', async () => {
		const text = await decode(await assembleSheetPdf([PNG, PNG], { w: 1280, h: 720 }, 'p', meta, { sheet: { pageW: 1344, pageH: 816 }, pageFormat: 'png', nup: 3 as unknown as number }));
		expect(pageCount(text)).toBe(2);
	});

});

// THE PRINTED HANDOUT CARRIES `@handout` AND NOTHING ELSE (owner, 2026-12-14: "@handout ... should be the only source
// for the notes in print"). A speaker note is the presenter's; `@say` and `@alt` have their own surfaces. This drives the
// real four-notes kernel over a rendered deck holding all four, then draws the handout and reads back every string the
// PDF writer was asked to draw. It fails if a speaker note, a say or an alt line ever reaches a printed page.
describe('the printed handout never prints a speaker note', () => {
	const html =
		'<section data-feybon-slide="1"><h1>One</h1><!-- @note{SECRET speaker note} --><!-- @say{SPOKEN line} --><!-- @alt{ALT text} --><!-- @handout{READER words for slide one} --></section>' +
		'<section data-feybon-slide="2"><h1>Two</h1><!-- @note{SECRET only a note} --></section>';

	it('handoutWords reads the handout field only, empty where a slide has none', async () => {
		expect(await handoutWords(html)).toEqual(['READER words for slide one', '']);
	});

	it('the handout writer draws those words and no speaker, say or alt text', async () => {
		const pdfLib = await import('pdf-lib');
		const { writeHandoutPdf } = await import('./handout-pdf.mjs');
		const words = await handoutWords(html);
		const S = pdfLib.StandardFonts;
		const bytes = await writeHandoutPdf({
			pdfLib, deckPdf: null, geom: { w: 1280, h: 720 }, sheet: { W: 612, H: 792 }, deckTitle: 'd',
			slides: words.map((w, i) => ({ title: ['One', 'Two'][i], notes: w ? [w] : [] })),
			faces: { note: S.Helvetica, title: S.TimesRomanBold, label: S.Courier, head: S.Helvetica },
			colors: { ink: '#333', head: '#111', muted: '#666', rule: '#999', accent: '#555' },
		});
		// Every string the content streams draw (standard-font text is written as hex: <48656C6C6F> Tj).
		const { inflateSync } = await import('node:zlib');
		const doc = await pdfLib.PDFDocument.load(bytes);
		let all = '';
		for (const page of doc.getPages()) {
			const c = page.node.Contents();
			const streams = c instanceof pdfLib.PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
			for (const st of streams) {
				const raw = Buffer.from((st as unknown as { getContents: () => Uint8Array }).getContents());
				let body: string;
				try {
					body = inflateSync(raw).toString('latin1');
				} catch {
					body = raw.toString('latin1');
				}
				for (const m of body.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) all += `${Buffer.from(m[1], 'hex').toString('latin1')}\n`;
			}
		}
		expect(all).toContain('READER words for slide one');
		for (const leak of ['SECRET', 'SPOKEN', 'ALT text', 'No notes']) expect(all).not.toContain(leak);
	});
});

// `waitForDiagrams` gates the export capture on the RUNTIME finishing every
// ```mermaid fence. Its state machine is DOM-only, so it is unit-testable here; the
// bake it guards needs a real laid-out frame and is verified on the live Studio
// export (HARD RULE #23). What these pin is the shape the original loop got wrong:
// it counted only EXISTING `.mermaid` boxes, and a fence the runtime has not reached
// yet has none — so on the very deck it exists to wait for, it saw 0 pending and
// returned at once, letting an un-rendered fence freeze into the exported player.
describe('waitForDiagrams — wait for the runtime, not just for boxes that exist', () => {
	function frag(html: string): Document {
		const d = document.implementation.createHTMLDocument('t');
		d.body.innerHTML = html;
		return d;
	}
	// The poll runs on a VIRTUAL clock (HARD RULE #32): fake timers drive both its sleeps and
	// its `Date.now()` budget, so a cell asks "had it returned by virtual time T?", never "how
	// many real milliseconds did it take?". A loaded machine cannot move a virtual timer, and a
	// draw scheduled at T lands at T relative to every poll.
	const BUDGET = 600;
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});
	/** Run every timer the wait schedules (and any draw a cell scheduled) to the end, then hand back its answer. */
	async function settle<T>(wait: Promise<T>): Promise<T> {
		await vi.runAllTimersAsync();
		return wait;
	}
	// Did it return WITHIN its own budget, or only once the budget ran out? Always
	// AWAITS the call rather than racing it, so no poll timer outlives the test — a
	// dangling one surfaces as an after-teardown error and fails the whole file.
	async function returned(doc: Document): Promise<'early' | 'at-budget'> {
		let done = false;
		const wait = waitForDiagrams(doc, BUDGET).then(() => {
			done = true;
		});
		await vi.advanceTimersByTimeAsync(BUDGET * 0.5 - 1);
		const early = done;
		await settle(wait);
		return early ? 'early' : 'at-budget';
	}

	// ```functionplot placeholders stream in the same way now: the runtime loads function-plot.js
	// on demand in the capture frame, so a plot the capture does not wait for bakes as an empty
	// stage. Config is `{"data":[{"fn":"x"}],"yAxis":{"label":"x²"}}`, UTF-8 base64. The markup is
	// what the engine emits (lib/plugins/host.js `hydrateAttrs`).
	const FP = 'eyJkYXRhIjpbeyJmbiI6IngifV0sInlBeGlzIjp7ImxhYmVsIjoieMKyIn19';
	const plot = (settle = 'pending', extra = '') =>
		`<div class="functionplot" data-feybon-hydrate="function-plot" data-feybon-config="${FP}" data-feybon-settle="${settle}" ${extra}></div>`;
	it('waits for an un-drawn function plot, and releases it to its config at the budget', async () => {
		expect(await returned(frag(plot()))).toBe('at-budget');
		const doc2 = frag(plot());
		expect(await settle(waitForDiagrams(doc2, BUDGET))).toBe(1);
		const div = doc2.querySelector('.functionplot');
		expect(div?.getAttribute('data-feybon-settle')).toBe('unavailable');
		// Final, so a late library load cannot draw over what the capture decided to bake.
		expect(div?.hasAttribute('data-feybon-final')).toBe(true);
		// The author's config, decoded as UTF-8 rather than one char per byte.
		expect(div?.textContent).toContain('"label":"x²"');
	});

	it('does not wait for a function plot the runtime drew, errored, released or closed', async () => {
		for (const html of [plot('rendered'), plot('error'), plot('unavailable'), plot('pending', 'data-feybon-final')]) {
			expect(await returned(frag(html))).toBe('early');
		}
	});

	it('leaves a stranded function plot alone when the caller will wait again', async () => {
		const doc = frag(plot());
		expect(await settle(waitForDiagrams(doc, BUDGET, { release: false }))).toBe(1);
		expect(doc.querySelector('.functionplot')?.getAttribute('data-feybon-settle')).toBe('pending');
	});

	// A Mermaid fence carries the plugin host's markup on its <pre> once the runtime's diagram pass
	// has tagged it (lib/runtime/index.js `wrapFences`): the plugin's name and the ONE settle state
	// every capture reads. So these cells are the plot cells above with a different figure.
	const fenceAt = (settle: string, id = '', code = 'flowchart LR') =>
		`<pre${id ? ` id="${id}"` : ''} data-feybon-hydrate="mermaid" data-feybon-settle="${settle}"><code class="language-mermaid-source">${code}</code></pre><div class="mermaid" data-feybon-figure="mermaid"></div>`;

	it('RELEASES a fence still un-settled at the budget, so it bakes as source not as a blank', async () => {
		// THE WHOLE FIX. `mermaid.css` hides the source <pre> for every state but `error` and
		// `unavailable`, so when this budget expires with a fence un-settled the capture bakes a
		// BLANK REGION into a downloaded file. Releasing it to `unavailable` hands the author
		// their own source instead — the same state `releaseUnrenderableFences` writes when
		// Mermaid never arrives, applied at the export's own give-up point.
		const doc = frag(fenceAt('pending'));
		const released = await settle(waitForDiagrams(doc, BUDGET));
		expect(released).toBe(1);
		expect(doc.querySelector('pre')?.getAttribute('data-feybon-settle')).toBe('unavailable');
	});

	it('keeps a released fence\'s OWN source — a code-block figure carries no packed config to decode', async () => {
		// The plugin host's release rewrites a PLACEHOLDER's text from its packed body. A Mermaid
		// <pre> has none: its content already is the author's highlighted source, and replacing
		// it would blank the very thing the release exists to show.
		const doc = frag(fenceAt('pending', '', '<span class="hljs-keyword">flowchart</span> LR'));
		await settle(waitForDiagrams(doc, BUDGET));
		const code = doc.querySelector('pre > code');
		expect(code?.textContent).toBe('flowchart LR');
		expect(code?.querySelector('.hljs-keyword')).not.toBeNull();
	});

	it('marks the release FINAL, so the runtime cannot take it back before the capture', async () => {
		// `reclaimReleasedFences` returns any `unavailable` fence to `pending` — re-hiding it —
		// as soon as a content pass runs with Mermaid present. `bakeDeckSections` releases, then
		// awaits a dynamic import before reading `outerHTML`, and the capture frame shares this
		// thread, so a pass scheduled during the wait lands in that await. Without the mark the
		// capture takes the blank this release exists to prevent, and it does it intermittently
		// — which is the worst shape for a defect in a downloaded file.
		const doc = frag(fenceAt('pending'));
		await settle(waitForDiagrams(doc, BUDGET));
		const pre = doc.querySelector('pre');
		expect(pre?.getAttribute('data-feybon-settle')).toBe('unavailable');
		expect(pre?.hasAttribute('data-feybon-final')).toBe(true);
	});

	it('does NOT release when the caller will wait AGAIN — the release belongs to the LAST wait', async () => {
		// THE DOUBLE-WAIT REGRESSION. `bakeDeckSections` builds a capture frame (which waits
		// 4000) and then waits 12000 more on the same document. The release is TERMINAL —
		// `unavailable` + `data-feybon-final` closes every route the runtime has back to the
		// fence — so releasing at the first wait silently caps the bake at the frame's budget
		// and strands a diagram that was still going to draw. Waiting is idempotent; releasing
		// is not, so only the last wait before the capture may release.
		const doc = frag(fenceAt('pending'));
		const stranded = await settle(waitForDiagrams(doc, BUDGET, { release: false }));
		const pre = doc.querySelector('pre');
		// It still REPORTS what is blanking — the caller needs the count — but it has changed
		// nothing, so a later wait can still catch the fence.
		expect(stranded).toBe(1);
		expect(pre?.getAttribute('data-feybon-settle')).toBe('pending');
		expect(pre?.hasAttribute('data-feybon-final')).toBe(false);
	});

	it('a fence that draws AFTER a non-releasing wait still bakes as a drawing', async () => {
		// The user-visible half of the same regression: the diagram lands between the two
		// budgets. With the frame releasing, this fence shipped as source text; it must ship
		// as the drawing it became.
		const doc = frag(fenceAt('pending'));
		const pre = doc.querySelector('pre');
		await settle(waitForDiagrams(doc, BUDGET, { release: false }));
		pre?.setAttribute('data-feybon-settle', 'rendered');
		const box = pre?.nextElementSibling as HTMLElement | null;
		if (box) box.innerHTML = '<svg></svg>';
		// The second, longer wait sees a settled fence and releases nothing.
		expect(await settle(waitForDiagrams(doc, BUDGET))).toBe(0);
		expect(pre?.getAttribute('data-feybon-settle')).toBe('rendered');
		expect(pre?.hasAttribute('data-feybon-final')).toBe(false);
	});

	it('re-reads at the give-up point — a fence that drew mid-poll is not released', async () => {
		// The give-up must re-read rather than reuse the last poll's list, which is up to one
		// poll interval stale. Reusing it stamps a SUCCESSFULLY DRAWN fence `unavailable`, and
		// `mermaid.css` then hides the box — so the export ships source over a diagram that is
		// sitting right there in the DOM. The draw lands in the final poll gap (after the last
		// poll at 480 of a 600 budget), which is the only window where the two lists differ.
		const doc = frag(fenceAt('pending'));
		const pre = doc.querySelector('pre');
		setTimeout(() => {
			pre?.setAttribute('data-feybon-settle', 'rendered');
			const box = pre?.nextElementSibling as HTMLElement | null;
			if (box) box.innerHTML = '<svg></svg>';
		}, BUDGET - 50);
		expect(await settle(waitForDiagrams(doc, BUDGET))).toBe(0);
		expect(pre?.getAttribute('data-feybon-settle')).toBe('rendered');
		expect(pre?.hasAttribute('data-feybon-final')).toBe(false);
	});

	it('neither waits on nor releases a fence the runtime has not tagged — it already shows its source', async () => {
		// The hide is keyed on the settle state, so an untagged fence paints its own source.
		// Waiting on one is no longer needed: the runtime tags EVERY fence at boot, before the
		// capture frame's `load` (which this wait follows), whether or not its library arrives —
		// the UNTAGGED probe this function used to carry, keyed on `language-mermaid`, was the
		// second idiom the plugin host's one barrier replaced. And tagging it here would take
		// nothing away from the blank and would misreport a fence that was never the runtime's
		// to lose.
		const doc = frag('<pre><code class="language-mermaid">flowchart LR\n A --> B</code></pre>');
		expect(await returned(doc)).toBe('early');
		expect(await settle(waitForDiagrams(doc, BUDGET))).toBe(0);
		expect(doc.querySelector('pre')?.hasAttribute('data-feybon-settle')).toBe(false);
	});

	it('releases NOTHING when every fence drew in time', async () => {
		const doc = frag(fenceAt('pending'));
		const pre = doc.querySelector('pre');
		setTimeout(() => {
			pre?.setAttribute('data-feybon-settle', 'rendered');
			const box = pre?.nextElementSibling as HTMLElement | null;
			if (box) box.innerHTML = '<svg></svg>';
		}, 150);
		expect(await settle(waitForDiagrams(doc, BUDGET))).toBe(0);
		expect(pre?.getAttribute('data-feybon-settle')).toBe('rendered');
	});

	it('releases only the figures still blanking, not the ones that drew or settled', async () => {
		const doc = frag(
			'<pre id="a" data-feybon-hydrate="mermaid" data-feybon-settle="rendered"><code>x</code></pre><div class="mermaid" data-feybon-figure="mermaid"><svg></svg></div>' +
				fenceAt('pending', 'b', 'y') +
				fenceAt('error', 'c', 'z') +
				fenceAt('hydrating', 'd', 'w') +
				plot('pending', 'id="e"'),
		);
		expect(await settle(waitForDiagrams(doc, BUDGET))).toBe(3);
		expect(doc.querySelector('#a')?.getAttribute('data-feybon-settle')).toBe('rendered');
		expect(doc.querySelector('#b')?.getAttribute('data-feybon-settle')).toBe('unavailable');
		expect(doc.querySelector('#c')?.getAttribute('data-feybon-settle')).toBe('error');
		// `hydrating` is a render in flight: un-settled, so released too.
		expect(doc.querySelector('#d')?.getAttribute('data-feybon-settle')).toBe('unavailable');
		expect(doc.querySelector('#e')?.getAttribute('data-feybon-settle')).toBe('unavailable');
	});

	it('gives up AT the budget, not at some multiple of it', async () => {
		// The number this function is about. An earlier design let the give-up threshold be
		// tripled — 4000 to 12000 in the capture frame — with every cell in this file green,
		// because the only timing assertion had 3.3x of slack. This one has 0.5x.
		const doc = frag(fenceAt('pending'));
		let done = false;
		const wait = waitForDiagrams(doc, BUDGET).then(() => {
			done = true;
		});
		await vi.advanceTimersByTimeAsync(BUDGET - 1);
		expect(done, 'still waiting 1 ms before the budget').toBe(false);
		await vi.advanceTimersByTimeAsync(BUDGET * 0.5);
		expect(done, 'given up by half a budget past it').toBe(true);
		await wait;
	});

	it('waits on exactly the plugin host\'s barrier — the selector the CLI capture waits on too', async () => {
		// ONE barrier. The states that mean "still drawing" are the host's to define
		// (`PENDING_FIGURES`, lib/plugins/host-browser.mjs); this function used to carry its own
		// whitelist of Mermaid states beside it, so a state could be "waiting" to one capture and
		// "done" to another. A new in-flight state is added THERE, once, for every capture.
		for (const s of ['pending', 'hydrating']) expect(await returned(frag(fenceAt(s)))).toBe('at-budget');
		for (const s of ['rendered', 'error', 'unavailable']) expect(await returned(frag(fenceAt(s)))).toBe('early');
		const closed = frag(fenceAt('pending').replace('<pre ', '<pre data-feybon-final '));
		expect(await returned(closed)).toBe('early');
	});

	it('returns immediately when the deck has no diagram at all', async () => {
		expect(await returned(frag('<p>no diagrams here</p>'))).toBe('early');
	});
});

// `collage` and `logo-wall` measure their pictures before they pack (lib/core/measure-kit.js) and are
// HIDDEN while they do. An export that captures a list in that state ships it invisible, and the
// webpage export (which strips the runtime) ships it invisible for good. The capture waits, capped,
// then finishes what is left; the bake never serializes a list still `measuring`.
describe('waitForMeasuring — the capture holds for a measuring collage or logo wall', () => {
	const reg = (idle: boolean) => ({ idle: vi.fn(async () => idle), settle: vi.fn(() => 1) });
	const docWith = (r: unknown) => ({ __feybonMeasure: r }) as unknown as Document;

	it('waits at most 4 s and leaves a list that packed alone', async () => {
		const r = reg(true);
		expect(await waitForMeasuring(docWith(r), 4000)).toBe(true);
		expect(r.idle).toHaveBeenCalledWith(4000);
		expect(r.settle).not.toHaveBeenCalled();
	});

	it('at the cap, finishes whatever is still measuring instead of leaving it hidden', async () => {
		const r = reg(false);
		expect(await waitForMeasuring(docWith(r), 4000)).toBe(false);
		expect(r.settle).toHaveBeenCalledTimes(1);
	});

	it('a frame whose runtime reported nothing has nothing to wait for', async () => {
		expect(await waitForMeasuring({} as Document)).toBe(true);
	});

	it('the backstop turns a list still measuring into the unpacked grid, never a hidden one', () => {
		const d = document.implementation.createHTMLDocument('x');
		d.body.innerHTML = '<ul data-collage="measuring"></ul><ul data-logo-wall="measuring"></ul><ul data-logo-wall="packed"></ul>';
		expect(unhideMeasuringLists(d)).toBe(2);
		expect(d.querySelectorAll('[data-collage="fallback"], [data-logo-wall="fallback"]').length).toBe(2);
		expect(d.querySelector('[data-logo-wall="packed"]')).not.toBeNull();
		expect(d.querySelector('[data-collage="measuring"], [data-logo-wall="measuring"]')).toBeNull();
	});
});

// The CALL SITE, not the helper. `waitForDiagrams` is pinned above, cell by cell; the
// two arguments `bakeDeckSections` hands it were not pinned by anything at any tier —
// `engineering/decisions/2026-09-07-diagram-render-latency.md` §16 named that hole: the
// bake's budget and its `releaseDiagrams: false` were free parameters that no PR gate
// could pin. They are exactly the shape of parameter that broke last time. The
// double-wait regression flipped one of them and stayed invisible to four green e2e
// arms; a checker found it by reading, and nothing in the tree could have.
//
// All three cells drive the REAL exporters — `bakeDeckSections` for the explicit override,
// `rasterizeDeckImages` for the default — through a stubbed capture frame, so they fail on
// the mutation rather than on the spelling. A source-text pin would go green the moment
// someone lifted `12000` into a constant.
describe('the capture frame’s diagram-wait arguments, at both call sites', () => {
	// One slide, one fence the runtime has tagged and not yet drawn: the state in which a
	// capture bakes a BLANK, which is the whole reason either argument exists.
	const DECK =
		'<div class="feybon"><section><h1>probe</h1>' +
		'<pre data-feybon-hydrate="mermaid" data-feybon-settle="pending"><code class="language-mermaid-source">flowchart LR</code></pre>' +
		'<div class="mermaid" data-feybon-figure="mermaid"></div></section></div>';

	/** The `DeckRender` shape `createCaptureFrame` destructures. Every field is inert here. */
	const render = () => ({ html: '', css: '', mode: 'light', geom: { w: 1280, h: 720 }, runtimeUrl: '', fontCss: '' });

	/**
	 * jsdom does not parse `srcdoc` — an iframe fires `load` and leaves an EMPTY
	 * `contentDocument` — so `bakeDeckSections` would sail through both waits and return
	 * null at the no-sections check, asserting nothing. Hand the frame a document we
	 * control instead: the only seam into `createCaptureFrame`, which is module-private.
	 */
	function stubCaptureFrame(html: string) {
		const inner = document.implementation.createHTMLDocument('capture');
		inner.body.innerHTML = html;
		const realCreate = document.createElement.bind(document);
		const spy = vi.spyOn(document, 'createElement').mockImplementation(((tag: string, opts?: ElementCreationOptions) => {
			const el = realCreate(tag, opts);
			if (String(tag).toLowerCase() !== 'iframe') return el;
			Object.defineProperty(el, 'contentDocument', { configurable: true, get: () => inner });
			// `null`, NOT `{}`. Both satisfy the optional-chained `win?.__feybonFit`, but the
			// frame's window has a THIRD consumer: `flattenSvgStyles(svg, win)` takes any
			// truthy `win` at its word and calls `win.getComputedStyle`. An empty object is
			// truthy, so it threw, the bake swallowed it into `unbaked++`, and a GREEN cell
			// printed "1/1 diagram(s) could not be baked" — the warning that signals a real
			// export defect. `null` makes the helper fall back to this realm's own window.
			Object.defineProperty(el, 'contentWindow', { configurable: true, get: () => null });
			// `load` fires SYNCHRONOUSLY on assignment. The listener is attached before the
			// assignment in `createCaptureFrame`, so the wait resolves.
			Object.defineProperty(el, 'srcdoc', { configurable: true, get: () => '', set: () => { el.dispatchEvent(new Event('load')); } });
			return el;
		}) as typeof document.createElement);
		return { inner, restore: () => spy.mockRestore() };
	}

	const fence = (d: Document) => d.querySelector('pre') as HTMLElement;
	const draw = (pre: HTMLElement) => {
		pre.setAttribute('data-feybon-settle', 'rendered');
		(pre.nextElementSibling as HTMLElement).innerHTML = '<svg></svg>';
	};

	// NO module pre-warm, deliberately. An earlier draft warmed
	// `standalone-svg.generated.js` in `beforeAll` on the theory that a cold dynamic import
	// under fake timers would block on real I/O. It does not: `advanceTimersByTimeAsync`
	// yields to the real event loop between fake ticks, so the import resolves normally —
	// measured by deleting the hook and watching the cells still pass. The hook was
	// harmless; its reasoning was wrong, which is worse in a comment than in code.
	afterEach(() => { vi.useRealTimers(); });

	it('does NOT release at the capture frame — a diagram that draws after 4000 still bakes as a drawing', async () => {
		// THE DOUBLE-WAIT REGRESSION, at the call site this time. `createCaptureFrame`
		// defaults to releasing, and the release is terminal, so the bake MUST opt out:
		// `releaseDiagrams: false`. Flip it to `true` and this fence is stamped
		// `unavailable` at 4000, the bake's own wait finds nothing blanking and returns on
		// its first poll, and a diagram that was still going to draw ships as source text.
		vi.useFakeTimers();
		const { inner, restore } = stubCaptureFrame(DECK);
		try {
			const pre = fence(inner);
			// Past the frame's 4000, well inside the bake's 12000 — the window the opt-out buys.
			setTimeout(() => draw(pre), 5500);
			const done = bakeDeckSections(render());
			await vi.advanceTimersByTimeAsync(8000);
			const out = await done;
			expect(pre.getAttribute('data-feybon-settle')).toBe('rendered');
			expect(pre.hasAttribute('data-feybon-final')).toBe(false);
			expect(out?.diagrams).toBe(1);
			expect(out?.failed).toBe(0);
		} finally {
			restore();
		}
	});

	it('leaves the DEFAULT releasing, so a lane that takes it still gives up at 4000', async () => {
		// THE OTHER HALF, and neither cell above can see it. `releaseDiagrams` has a default
		// (`= true`) AND one explicit override (the bake's `false`). The two cells above pin
		// the override; flip the DEFAULT to `false` and they both still pass, while the six
		// `createCaptureFrame` call sites that take it stop releasing at the only wait they
		// get.
		//
		// AND THE HARM IS MEASURED, not inferred. Driven on the real Studio, `Images (.zip)`
		// with `mermaid.render` held: with the default shipping (`true`) the downloaded PNG
		// carries the author's source text; with it flipped to `false` the SAME slide comes
		// back BLANK — heading, rule, and nothing else. Slide 01, which has no diagram, is
		// byte-identical across both arms, which is the control that makes the comparison
		// mean something. §19 has the images and the md5s.
		//
		// §16 concluded the opposite — "the release is a no-op there" — and that conclusion
		// does NOT reproduce. It is corrected in §19 rather than left standing, because it
		// was already being used to argue this cell was pinning a cosmetic parameter.
		//
		// It also pins the default only AS SEEN THROUGH this lane: a change that flips the
		// default and adds an explicit `true` here would keep this cell green while the
		// other five lose the release.
		//
		// `rasterizeDeckImages` is the reachable one: it takes the default, and the release
		// happens inside `createCaptureFrame` BEFORE any rasterizing. Its later work needs
		// `font-embed.js` and `html-to-image`, which do not load here — so the rejection is
		// expected and swallowed. The fence state at 5000 is the whole assertion.
		vi.useFakeTimers();
		const { inner, restore } = stubCaptureFrame(DECK);
		try {
			const pre = fence(inner);
			const done = rasterizeDeckImages(render()).catch(() => null);
			await vi.advanceTimersByTimeAsync(5000);
			expect(pre.getAttribute('data-feybon-settle')).toBe('unavailable');
			expect(pre.hasAttribute('data-feybon-final')).toBe(true);
			await done;
		} finally {
			restore();
		}
	});

	it('holds the capture for the frame’s measuring lists, and bakes none of them hidden', async () => {
		// The call site of `waitForMeasuring`: drop the await in `createCaptureFrame` and the registry
		// is never asked. The list is left `measuring` here, as a slow mark fetch would leave it.
		const { inner, restore } = stubCaptureFrame('<div class="feybon"><section><h1>probe</h1><ul data-logo-wall="measuring"><li>a</li></ul></section></div>');
		const registry = { idle: vi.fn(async () => false), settle: vi.fn(() => 1) };
		(inner as unknown as { __feybonMeasure: unknown }).__feybonMeasure = registry;
		try {
			const out = await bakeDeckSections(render());
			expect(registry.idle).toHaveBeenCalledWith(4000);
			expect(registry.settle).toHaveBeenCalledTimes(1);
			expect(out?.sections.join('')).not.toContain('data-logo-wall="measuring"');
		} finally {
			restore();
		}
	});

	it('gives up at 16000 — the frame’s 4000 plus the bake’s 12000, and not before', async () => {
		// THE NUMBER. §15 records a suite whose cells all stayed green while the give-up
		// threshold was TRIPLED, because they pinned the shape of the loop and never the
		// constant that decided it.
		//
		// The real release instant is 16112ms, not 16000: a 32ms double-rAF settle, then
		// 4080 for the frame's wait (its 120ms poll overshoots 4000), then 12000. So these
		// checkpoints straddle it by 1112ms below and 888ms above — deterministic under
		// fake timers, which is the point: 12000 -> 8000 gives up at 12152 and fails the
		// first checkpoint, 12000 -> 16000 gives up at 20192 and fails the second. Those two
		// are NOT 12112/20112: the 120ms poll overshoots any budget that is not a multiple
		// of it, and 12000 happens to be one while 8000 and 16000 are not (8040 and 16080).
		// The title rounds; the arithmetic here does not.
		vi.useFakeTimers();
		const { inner, restore } = stubCaptureFrame(DECK);
		try {
			const pre = fence(inner);
			const done = bakeDeckSections(render());
			await vi.advanceTimersByTimeAsync(15_000);
			expect(pre.getAttribute('data-feybon-settle')).toBe('pending');
			expect(pre.hasAttribute('data-feybon-final')).toBe(false);
			await vi.advanceTimersByTimeAsync(2_000);
			// Released as SOURCE, and marked final so the runtime cannot reclaim it before
			// the capture reads `outerHTML`.
			expect(pre.getAttribute('data-feybon-settle')).toBe('unavailable');
			expect(pre.hasAttribute('data-feybon-final')).toBe(true);
			const out = await done;
			expect(out?.diagrams).toBe(0);
			expect(out?.failed).toBe(1);
		} finally {
			restore();
		}
	});
});


// ── An unreachable image degrades the export instead of failing it ────────────
// The capture fetches every embedded image itself; before this, one failed fetch
// rejected the whole run, so a deck whose `logo:` is a path relative to the deck FILE
// — correct for the CLI, unresolvable on the web — produced no PDF at all. The picture
// is now simply absent and the author is TOLD, which is the part a silent degradation
// would get wrong. The real export is driven in `docs/e2e/export-missing-image.spec.ts`;
// this pins the two pure pieces.

/** An `<img>` as the browser reports it after a load attempt. */
function img(src: string, { complete = true, naturalWidth = 0 } = {}) {
	const el = document.createElement('img');
	el.setAttribute('src', src);
	Object.defineProperty(el, 'complete', { value: complete, configurable: true });
	Object.defineProperty(el, 'naturalWidth', { value: naturalWidth, configurable: true });
	return el;
}

describe('recordUnreachableImages', () => {
	it('names the path the deck asked for, not the blanked one the clone ends up with', () => {
		const section = document.createElement('section');
		section.append(img('../lib/base/_logo/feybon-mark-min.svg'), img('/ok.png', { naturalWidth: 64 }));
		const log = createImageFailureLog();
		recordUnreachableImages(section, log);
		expect([...log.paths]).toEqual(['../lib/base/_logo/feybon-mark-min.svg']);
	});

	it('does not accuse an image that is still loading', () => {
		// Mid-flight, `naturalWidth` is 0 too. The capture's own error hook counts this one
		// if it really fails — unnamed, but never missed.
		const section = document.createElement('section');
		section.append(img('/slow.png', { complete: false }));
		const log = createImageFailureLog();
		recordUnreachableImages(section, log);
		expect([...log.paths]).toEqual([]);
	});

	it('is inert without a log, and without a section', () => {
		expect(() => recordUnreachableImages(document.createElement('section'), null)).not.toThrow();
		expect(() => recordUnreachableImages(null, createImageFailureLog())).not.toThrow();
	});
});

describe('missingImageReason', () => {
	it('says nothing when nothing failed', () => {
		expect(missingImageReason(createImageFailureLog())).toBeUndefined();
		expect(missingImageReason(null)).toBeUndefined();
	});

	it('names the file, and reads as a clause the toast can finish', () => {
		const log = createImageFailureLog();
		log.count = 1;
		log.paths.add('../logo.svg');
		// The sheet renders `PDF ready — but ${reason}.`
		expect(`PDF ready — but ${missingImageReason(log)}.`).toBe(
			'PDF ready — but the export could not load every image, so the file ships without: ../logo.svg — a path relative to the deck file does not resolve here.',
		);
	});

	it('says to export again when a picture was only slow', () => {
		const log = createImageFailureLog();
		log.count = 1;
		log.undrawn.add('/logos/acme.svg');
		expect(missingImageReason(log)).toBe('the export could not load every image, so the file ships without: /logos/acme.svg');
		log.late = true;
		expect(missingImageReason(log)).toMatch(/acme\.svg\. The browser was slow to draw it: export again$/);
	});

	it('asserts no total, because `paths` can be a subset of what failed', () => {
		// A CORS-blocked <img> fires the hook and can never be named, so "one image" beside
		// a list of one would tell an author to stop looking while a second is still missing.
		// And `count` is one per failed ELEMENT — one bad logo on 56 slides registers 56.
		const log = createImageFailureLog();
		log.count = 56;
		log.paths.add('../logo.svg');
		const reason = missingImageReason(log) as string;
		expect(reason).toContain('../logo.svg');
		expect(reason).not.toMatch(/\b(?:one|1|56)\b/);
	});

	it('still says something when it can name nothing', () => {
		const log = createImageFailureLog();
		log.count = 2;
		expect(missingImageReason(log)).toBe('the export could not load every image, so the file ships without at least one');
	});

	it('only blames a deck-relative path when the path IS one', () => {
		// An absolute or remote URL that 404s has nothing to do with deck-relative
		// resolution, and sending the author to check for that sends them to the wrong place.
		const absolute = createImageFailureLog();
		absolute.count = 1;
		absolute.paths.add('https://example.invalid/logo.png');
		expect(missingImageReason(absolute)).not.toContain('relative to the deck file');
		const rooted = createImageFailureLog();
		rooted.count = 1;
		rooted.paths.add('/assets/logo.png');
		expect(missingImageReason(rooted)).not.toContain('relative to the deck file');
		const relative = createImageFailureLog();
		relative.count = 1;
		relative.paths.add('../logo.svg');
		expect(missingImageReason(relative)).toContain('relative to the deck file');
	});

	it('stops listing after three, rather than pasting a deck of paths into a toast', () => {
		const log = createImageFailureLog();
		log.count = 5;
		for (const n of [1, 2, 3, 4, 5]) log.paths.add(`/img-${n}.png`);
		expect(missingImageReason(log)).toContain('/img-1.png, /img-2.png, /img-3.png, +2 more');
	});

	it('truncates one very long path rather than pasting a data URI into a toast', () => {
		const log = createImageFailureLog();
		log.count = 1;
		log.paths.add(`/${'a'.repeat(400)}.png`);
		const reason = missingImageReason(log) as string;
		expect(reason.length).toBeLessThan(220);
		expect(reason).toContain('…');
	});
});


describe('backgroundImageUrls', () => {
	it('finds the panel a deck writes as `![bg](…)`, which is not an <img> at all', () => {
		// `lib/core/bg-image.js` emits a <div> with a background-image for the full-bleed
		// panel — the most visually consequential picture on a slide, and invisible to the
		// <img> scan.
		const section = document.createElement('section');
		section.innerHTML = '<div class="feybon-bg" style="background-image:url(\'/photo.jpg\')"></div>';
		document.body.append(section);
		expect(backgroundImageUrls(section)).toEqual(['/photo.jpg']);
	});

	it('ignores a data URI, which is already inline and cannot 404', () => {
		const section = document.createElement('section');
		section.innerHTML = '<div style="background-image:url(data:image/gif;base64,R0lGOD)"></div>';
		document.body.append(section);
		expect(backgroundImageUrls(section)).toEqual([]);
	});
});

describe('recordUnreachableAssets', () => {
	/** Stand in for the browser's loader: these URLs 404, everything else loads. */
	function stubImageLoader(broken: string[]) {
		const real = window.Image;
		class Probe {
			onload: (() => void) | null = null;
			onerror: (() => void) | null = null;
			set src(value: string) {
				queueMicrotask(() => (broken.includes(value) ? this.onerror?.() : this.onload?.()));
			}
		}
		(window as unknown as { Image: unknown }).Image = Probe;
		return () => {
			(window as unknown as { Image: unknown }).Image = real;
		};
	}

	it('names a background the export will silently drop, and trips the trigger itself', async () => {
		// html-to-image catches a failed BACKGROUND fetch itself and only console.warns, so
		// the image-error hook never fires: without the probe this ships a hole and says
		// "PDF ready.".
		const section = document.createElement('section');
		section.innerHTML = '<div style="background-image:url(/missing-bg.png)"></div>';
		document.body.append(section);
		const restore = stubImageLoader(['/missing-bg.png']);
		try {
			const log = createImageFailureLog();
			await recordUnreachableAssets([section], log);
			expect([...log.paths]).toEqual(['/missing-bg.png']);
			expect(log.count).toBe(1);
			expect(missingImageReason(log)).toContain('/missing-bg.png');
		} finally {
			restore();
		}
	});

	it('never probes a web background the deck has not allowed, and does not call it missing', async () => {
		// followups.d/3022-p2-export-probe: the probe set `new Image().src` to every computed background, so a web
		// picture outside the allow-list was requested from the author's machine at export (or, where the frame's
		// policy refused it, named as a missing picture although the capture draws the hatch for it on purpose).
		const section = document.createElement('section');
		section.innerHTML = '<div style="background-image:url(https://tracker.example/pixel.png)"></div><div style="background-image:url(/missing-bg.png)"></div>';
		document.body.append(section);
		const asked: string[] = [];
		const real = window.Image;
		class Probe {
			onload: (() => void) | null = null;
			onerror: (() => void) | null = null;
			set src(value: string) {
				asked.push(value);
				queueMicrotask(() => this.onerror?.());
			}
		}
		(window as unknown as { Image: unknown }).Image = Probe;
		try {
			const log = createImageFailureLog();
			await recordUnreachableAssets([section], log);
			expect(asked.some((u) => u.includes('tracker.example'))).toBe(false);
			expect([...log.paths]).toEqual(['/missing-bg.png']);
			expect(log.count).toBe(1);
		} finally {
			(window as unknown as { Image: unknown }).Image = real;
			section.remove();
		}
	});

	it('still probes a web background whose origin the deck allowed', async () => {
		const section = document.createElement('section');
		section.innerHTML = '<div style="background-image:url(https://pictures.example/a.png)"></div><div style="background-image:url(https://tracker.example/b.png)"></div>';
		document.body.append(section);
		allowCaptureWebOrigins(document, ['https://pictures.example']);
		const restore = stubImageLoader(['https://pictures.example/a.png', 'https://tracker.example/b.png']);
		try {
			const log = createImageFailureLog();
			await recordUnreachableAssets([section], log);
			expect([...log.paths]).toEqual(['https://pictures.example/a.png']);
		} finally {
			restore();
			allowCaptureWebOrigins(document, []);
			section.remove();
		}
	});

	it('still probes the site\'s own pictures, which a real browser computes as absolute addresses', async () => {
		// In a browser the computed `background-image` is absolute (`https://<site>/a.png`), so a same-site picture is
		// probed only because createCaptureFrame adds the site's origin to the allow-list (remote-ref.js withOwnOrigin).
		const section = document.createElement('section');
		section.innerHTML = '<div style="background-image:url(https://site.example/missing.png)"></div>';
		document.body.append(section);
		allowCaptureWebOrigins(document, remoteRef.withOwnOrigin([], 'https://site.example'));
		const restore = stubImageLoader(['https://site.example/missing.png']);
		try {
			const log = createImageFailureLog();
			await recordUnreachableAssets([section], log);
			expect([...log.paths]).toEqual(['https://site.example/missing.png']);
		} finally {
			restore();
			allowCaptureWebOrigins(document, []);
			section.remove();
		}
	});

	it('refusedWebAddress: a web address off the frame\'s allow-list is refused on purpose, anything else is not', () => {
		// The camera's onImageError reads this rule (shootSection), so a theme's web background the deck has not allowed
		// no longer counts as a missing picture. Fail closed: a document with no list refuses every web origin.
		const doc = document.implementation.createHTMLDocument('');
		expect(refusedWebAddress(doc, 'https://tracker.example/a.png')).toBe(true);
		allowCaptureWebOrigins(doc, remoteRef.withOwnOrigin(['https://pictures.example'], 'https://site.example'));
		expect(refusedWebAddress(doc, 'https://tracker.example/a.png')).toBe(true);
		expect(refusedWebAddress(doc, 'https://pictures.example/a.png')).toBe(false);
		expect(refusedWebAddress(doc, 'https://site.example/missing.png')).toBe(false);
		expect(refusedWebAddress(doc, '/missing.png')).toBe(false);
		expect(refusedWebAddress(doc, 'data:image/png;base64,AA==')).toBe(false);
		expect(refusedWebAddress(doc, 'blob:https://site.example/1')).toBe(false);
	});

	it('says nothing about a background that loads', async () => {
		const section = document.createElement('section');
		section.innerHTML = '<div style="background-image:url(/fine.png)"></div>';
		document.body.append(section);
		const restore = stubImageLoader([]);
		try {
			const log = createImageFailureLog();
			await recordUnreachableAssets([section], log);
			expect(log.count).toBe(0);
			expect(missingImageReason(log)).toBeUndefined();
		} finally {
			restore();
		}
	});
});

// `freezeTokens` is OFF by default, and the export paths depend on that: the bake deliberately
// leaves a scheme-varying paint as `var(--token)` so a host shipping the deck CSS can re-theme
// it, and freezing would pin the player's diagram colours and kill its dark/light toggle. The
// argument is that `collectTokens: false` and "absent" are the same value to `flattenSvgStyles`
// — true (`const COLLECT = opts ? !!opts.collectTokens : false`), and now pinned rather than
// argued, because it is the one claim the export-safety case rests on.
describe('bakeDeckSections — freezeTokens is opt-in', () => {
	it('defaults to off, so a paint keeps its var() reference for the host to re-theme', async () => {
		const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		svg.setAttribute('data-feybon-tokens', '--cat-1:rgb(1, 2, 3)');
		const { parseTokenDecls, applyCollectedTokens } = await import('../../../../../lib/plugins/chart-family/shared/standalone-svg.js');
		// The collection format the bake writes, and the consumer the opt-in calls.
		expect(parseTokenDecls('--cat-1:rgb(1, 2, 3)')).toEqual([['--cat-1', 'rgb(1, 2, 3)']]);
		expect(applyCollectedTokens(svg)).toBe(1);
		expect(svg.style.getPropertyValue('--cat-1')).toBe('rgb(1, 2, 3)');
		// …and the scratch attribute never survives onto a shipped element.
		expect(svg.hasAttribute('data-feybon-tokens')).toBe(false);
	});
});

// Security spine (followups.d/3022): the Studio export reads a computed value's `url()`s with the renderer's CSS reader,
// not its own regexes. The old regexes are the failing arms below.
describe('computed url() reading, on the spine', () => {
	const allowed = new Set(['https://ok.test']);
	const OLD_SWEEP = /url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)]*))\s*\)/g;

	it('replaces a web url() outside the allow-list, and keeps an allowed one, as Chromium serializes them', () => {
		const value = 'url("https://evil.test/a.png"), url("https://ok.test/b.png"), linear-gradient(red, blue)';
		expect(valueWithoutWebUrls(value, allowed, 'none')).toBe('none, url("https://ok.test/b.png"), linear-gradient(red, blue)');
		expect(valueWithoutWebUrls('url("/local.png")', allowed, 'none')).toBeNull();
		expect(valueWithoutWebUrls('none', allowed, 'none')).toBeNull();
	});

	it('leaves a `content` string that only spells a url() alone (the old regex replaced the text)', () => {
		const value = '"see url(https://evil.test/a.png)"';
		expect(valueWithoutWebUrls(value, allowed, 'none')).toBeNull();
		expect(value.replace(OLD_SWEEP, 'none')).not.toBe(value); // the failing arm
	});

	it('decodes an escaped address the way the browser does', () => {
		const value = 'url("https\\3a //evil.test/a.png")';
		expect(computedUrlSpans(value).map((s) => s.value)).toEqual(['https://evil.test/a.png']);
		expect(valueWithoutWebUrls(value, allowed, 'none')).toBe('none');
	});

	it('names a background by its decoded address, as the missing-picture probe (backgroundImageUrls) reads it', () => {
		// jsdom drops an escaped url() from a computed style, so the reader backgroundImageUrls calls is held directly.
		expect(computedUrlSpans('url("/a\\3a b.png")').map((sp) => sp.value)).toEqual(['/a:b.png']);
		// The failing arm: the old pattern returned the escaped text, which names no picture.
		expect([...'url("/a\\3a b.png")'.matchAll(/url\((['"]?)(.*?)\1\)/g)].map((m) => m[2])).toEqual(['/a\\3a b.png']);
	});

	it('names the same backgrounds as before on the shapes Chromium writes', () => {
		for (const [value, want] of [
			['url("/photo.jpg")', ['/photo.jpg']],
			['url("https://x.test/a.png"), url("blob:https://site.test/1")', ['https://x.test/a.png', 'blob:https://site.test/1']],
			['linear-gradient(red, blue)', []],
		] as const) {
			expect(computedUrlSpans(value).map((s) => s.value)).toEqual(want);
		}
	});
});

// How long an export waits for its capture document. The clock is fake, so each case names the second it is about.
describe('captureOpened', () => {
	beforeEach(() => { vi.useFakeTimers(); });
	afterEach(() => { vi.useRealTimers(); });

	const at = (s: number) => new Promise<void>((resolve) => { setTimeout(resolve, s * 1000); }); // flaky-ok: fake clock (vi.useFakeTimers), so no real time passes
	const never = new Promise<void>(() => {});
	/** The second the wait ended at and what it said, with the deck in the frame from second `deckAt`. */
	async function endOf({ open = never, slidesIn = never, deckAt = Infinity }: { open?: Promise<void>; slidesIn?: Promise<void>; deckAt?: number }) {
		const start = Date.now();
		const second = () => (Date.now() - start) / 1000;
		const ended = captureOpened({ open, slidesIn }, () => second() >= deckAt, 60_000).then((ok) => ({ ok, second: second() }));
		await vi.advanceTimersByTimeAsync(61_000);
		return ended;
	}

	it('waits for the runtime when the slides alone took most of 10 s', async () => {
		expect(await endOf({ slidesIn: at(9), deckAt: 1, open: at(12) })).toEqual({ ok: true, second: 12 });
	});
	it('goes on 10 s after the slides are in when a script never arrives', async () => {
		expect(await endOf({ slidesIn: at(3), deckAt: 1 })).toEqual({ ok: true, second: 13 });
	});
	it('never goes on with only some of the slides', async () => {
		expect(await endOf({ deckAt: 1 })).toEqual({ ok: false, second: 60 });
		expect(await endOf({ slidesIn: at(20), deckAt: 1, open: at(21) })).toEqual({ ok: true, second: 21 });
	});
	it('gives a srcdoc 10 s, then waits on while its deck is not there', async () => {
		expect(await endOf({ slidesIn: Promise.resolve(), deckAt: 2 })).toEqual({ ok: true, second: 10 });
		expect(await endOf({ slidesIn: Promise.resolve(), deckAt: 15, open: at(16) })).toEqual({ ok: true, second: 16 });
		expect(await endOf({ slidesIn: Promise.resolve() })).toEqual({ ok: false, second: 60 });
	});
	it('takes a deck whose slides came in just before the budget ran out', async () => {
		expect(await endOf({ slidesIn: at(55), deckAt: 1 })).toEqual({ ok: true, second: 60 });
	});
});
