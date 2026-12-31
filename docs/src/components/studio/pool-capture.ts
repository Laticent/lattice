// THE POOL'S POSTER CAPTURE — split out of preview-pool.tsx so that every grid that pools its frames (the add-slide
// gallery, Present's overview, the chat figures) does not load code only the slide map uses. preview-pool.tsx imports
// this module on a capture's first run (audit §11q).

import { DRAWN_FENCE_CODE } from '../../../../lib/plugins/drawn-probe.mjs';
import { PENDING_FIGURES } from '../../../../lib/plugins/host-browser.mjs';
import type { PooledPreviewProps } from './preview-pool';

/** Whether a figure in `doc` has no picture yet: one being drawn, one whose library has not come (its source text shows
 *  meanwhile, and a poster would keep that for good), and a fence the frame's runtime has not reached. Such a slide gets no
 *  poster while that lasts. */
const undrawn = (doc: Document) =>
	!!doc.querySelector(`${PENDING_FIGURES}, [data-feybon-hydrate][data-feybon-settle="unavailable"]`) ||
	[...doc.querySelectorAll(DRAWN_FENCE_CODE)].some((code) => !code.closest('[data-feybon-hydrate]'));

/**
 * Whether the frame in `slot` shows the picture of `props` now, read from the frame itself, not from props. False while a
 * full document write is still loading (`renderInto` returns before the new document commits, so the old one is still
 * there: `__feybonPendingLoad`), when the frame shows another slide index (`__feybonShownSlide`), and when it has no
 * slide, one whose document is still loading (a flowchart is laid out by scripts at its end), or one with a diagram still to
 * draw. Exported for preview-pool.test.tsx.
 */
export function slotShows(slot: HTMLElement | undefined, props: PooledPreviewProps): boolean {
	const frame = slot?.querySelector('iframe');
	if (!slot || !frame) return false;
	for (let el: HTMLElement | null = frame.parentElement; el && el !== slot.parentElement; el = el.parentElement) {
		const host = el as HTMLElement & { __feybonPendingLoad?: boolean; __feybonShownSlide?: { index: number } };
		if (host.__feybonPendingLoad === true) return false;
		if (props.slideIndex !== undefined && host.__feybonShownSlide && host.__feybonShownSlide.index !== props.slideIndex) return false;
	}
	try {
		const doc = frame.contentDocument;
		return doc?.readyState === 'complete' && !!doc.querySelector('.feybon > section') && !undrawn(doc);
	} catch {
		return false;
	}
}

/** The loads the engine has already answered for. One still pending after that was given up on (about 30 s with no paint). */
const answered = new WeakSet<Promise<void>>();

/**
 * What `slot`'s frame must still do before its picture is the slide, as a promise of that, or null when it is done. Two
 * things, in order. THE LOAD: the engine answers `__feybonDocLoad` when the document has loaded, when a newer write
 * replaces it, when the frame leaves the page, and when it gives up (single-slide-render.ts); a load it gave up on is
 * followed by the frame's own `load`. It can answer as soon as the slide's markup is there, so the document's own scripts
 * and pictures are waited for next. THE FIGURES: a diagram draws after the load, and a poster taken before that shows a
 * slide with a hole in it, for good.
 *
 * An answer means "look again", never "ready": the caller asks anew. A document replaced meanwhile never answers for its
 * figures, and needs not to: each write reports its own render, which asks again. Exported for preview-pool.test.tsx.
 */
export function stillToCome(slot: HTMLElement | undefined): Promise<void> | null {
	const frame = slot?.querySelector('iframe');
	if (!slot || !frame) return null;
	for (let el: HTMLElement | null = frame.parentElement; el && el !== slot.parentElement; el = el.parentElement) {
		const host = el as HTMLElement & { __feybonPendingLoad?: boolean; __feybonDocLoad?: Promise<void> };
		if (host.__feybonPendingLoad !== true) continue;
		const load = host.__feybonDocLoad;
		if (load && !answered.has(load)) return load.then(() => void answered.add(load));
		// A tick after `load`, so the engine's own handler has cleared `__feybonPendingLoad` first.
		return new Promise((done) => frame.addEventListener('load', () => window.setTimeout(done, 0), { once: true }));
	}
	try {
		const doc = frame.contentDocument;
		if (!doc) return null;
		// Not the frame's `load` event: iOS Safari does not always send it (single-slide-render.ts).
		if (doc.readyState !== 'complete') return new Promise((done) => doc.addEventListener('readystatechange', () => doc.readyState === 'complete' && done()));
		if (!undrawn(doc)) return null;
		return new Promise((done) => {
			const mo = new MutationObserver(() => {
				if (undrawn(doc)) return;
				mo.disconnect();
				done();
			});
			mo.observe(doc, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-feybon-settle', 'data-feybon-final'] });
		});
	} catch {
		return null;
	}
}

/** The faces a slide's text is drawn in (family lowercased and unquoted, weight, style), from every element's computed
 *  style. Exported for pool-capture.test.ts. */
export function facesOf(section: HTMLElement): Array<{ family: string; weight: number; style: string }> {
	const win = section.ownerDocument.defaultView ?? window;
	const out = new Map<string, { family: string; weight: number; style: string }>();
	const add = (cs: CSSStyleDeclaration) => {
		const weight = Number.parseInt(cs.fontWeight, 10) || 400;
		const style = cs.fontStyle === 'normal' ? 'normal' : 'italic';
		// Every family in the stack: the builder keeps the vendored ones, and the first of those is the one drawn.
		for (const f of cs.fontFamily.split(',')) {
			const family = f.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
			if (family) out.set(`${family}\u0000${weight}\u0000${style}`, { family, weight, style });
		}
	};
	for (const el of [section, ...section.querySelectorAll<HTMLElement>('*')]) {
		const own = win.getComputedStyle(el);
		add(own);
		// What a pseudo-element draws, in its own face: a timeline's step counters are `::before` in the label face, which
		// no element on the slide may use.
		for (const pseudo of ['::before', '::after']) {
			const ps = win.getComputedStyle(el, pseudo);
			if (ps.content && ps.content !== 'none' && ps.content !== 'normal') add(ps);
		}
		// A list item's marker draws in its own face too (a sketch deck sets `li::marker` in its display face), and its
		// `content` is `normal` by default, so it is read whenever the element is a list item.
		if (own.display.includes('list-item')) add(win.getComputedStyle(el, '::marker'));
	}
	return [...out.values()];
}

/**
 * What one slide draws, for its font sheet: the export's `deckTextOf` (export/deck-export.js) scoped to a slide. Its
 * text, what pseudo-elements draw through `content:`, and its icon glyphs (each a `::before` from `data-glyph`, in no
 * text node), skipping an `icon-svg` slide, which draws its icons as <svg>. Exported for pool-capture.test.ts.
 */
export function slideTextOf(section: HTMLElement, pseudoText: (root: Element) => string): string {
	const glyphs = section.classList.contains('icon-svg') ? '' : [...section.querySelectorAll('[data-glyph]')].map((el) => el.getAttribute('data-glyph') || '').join('');
	return `${section.textContent || ''}\n${pseudoText(section)}\n${glyphs}`;
}

/**
 * The font sheet for one slide: the text faces it draws, plus the icon faces and emoji slices it draws
 * (font-embed.js `buildFamilyFontCss`, which encodes each face once a page), and which font addresses are files we ship
 * (`vendored`, the camera's `hostFamilies`). NULL WHEN A FACE CANNOT BE HAD: a
 * poster stays on screen and in storage (StudioMap.tsx), so one drawn in a fallback face after a failed fetch would be the
 * re-wrapped, overlapping picture this sheet exists to prevent, kept for good. No poster is the better answer: the
 * tile's live frame keeps drawing it, and a later capture tries again.
 */
async function embedCssFor(section: HTMLElement): Promise<{ css: string; vendored: (url: string) => boolean } | null> {
	try {
		const [{ buildFamilyFontCss, isVendoredFontUrl }, { pseudoContentText }] = await Promise.all([import('../../playground/font-embed.js'), import('../../../../lib/core/slide-camera.mjs')]);
		const css = await buildFamilyFontCss(facesOf(section), slideTextOf(section, pseudoContentText));
		const base = section.ownerDocument.baseURI;
		return { css, vendored: (url: string) => isVendoredFontUrl(url, base) };
	} catch {
		return null;
	}
}

/** Whether the slide itself draws `url`: an `<img>` or SVG `<image>` in it, or its inline styles (a Marp background,
 *  an author's `style`). Exported for pool-capture.test.ts. */
export function drawnBySlide(section: HTMLElement, url: string): boolean {
	for (const img of section.querySelectorAll('img')) if (img.currentSrc === url || img.src === url) return true;
	const base = section.ownerDocument.baseURI;
	for (const el of section.querySelectorAll('image')) {
		const href = el.getAttribute('href') || el.getAttribute('xlink:href');
		if (href && new URL(href, base).href === url) return true;
	}
	for (const el of [section, ...section.querySelectorAll<HTMLElement>('[style]')]) if ((el.getAttribute('style') || '').includes(url)) return true;
	return false;
}

/** `captureSlot`'s answer when the reader scrolled while its code loaded: nothing was captured; queue it again. */
export const SCROLLED = 'scrolled' as const;

/**
 * Rasterize the slide a slot's frame shows, at the slot's own size (times the device's pixel ratio), as a JPEG.
 * `still` is asked again once the picture is drawn: a slot re-pointed mid-capture yields null, never another slide's
 * picture.
 *
 * THE SHARED SLIDE CAMERA (lib/core/slide-camera.mjs), the one every export and the CLI use: it lays the slide out again
 * with the page's own stylesheet, so nothing is copied and nothing can drift. The poster used html-to-image until
 * 2026-12-11, which copies computed styles onto HTML elements only: it clones an `<svg>` whole and never styles its
 * children, so every chart drew with black fills and oversized, overlapping labels (engineering/gotchas/charts.md). The
 * export already took its pictures with this camera. It never writes the live tile: the camera draws a clone.
 *
 * A PICTURE THE SLIDE SHOWS AND THE CAMERA CANNOT READ MEANS NO POSTER, as a missing face does. The reader takes
 * same-origin, `blob:` and `data:` addresses only (export/studio-data-uri.js), and a live tile can show an allowed web
 * picture, so a poster drawn without it would be a different slide, kept for good. The live frame keeps drawing the slide.
 * Only the slide's own pictures count (`drawnBySlide`): the camera also reports every address the page's stylesheet
 * names, most of which this slide never draws.
 *
 * THE SLIDE'S OWN FONTS ARE EMBEDDED: the faces it draws (family, weight, style), out of the export's vendored faces
 * (playground/font-embed.js), plus its icon faces and emoji slices, so a capture carries a few faces, not the whole
 * block; and a slide whose faces cannot be had gets no poster (`embedCssFor`). A poster stays on screen once it exists
 * (StudioMap.tsx), so it must match the live tile: drawn in a fallback face it re-wrapped titles and overlapped dense
 * columns.
 *
 * `quiet` is asked once more right before the camera starts, after the capture code has loaded. The pool checked that
 * the scroller was still before it ran this, but the imports below are awaits, and a scroll that landed during them
 * started a capture mid-scroll (studio-map-posters.spec.ts, #3045). Not quiet: nothing is drawn, and the answer is
 * `SCROLLED`.
 */
export async function captureSlot(slot: HTMLDivElement | undefined, still: () => boolean, quiet: () => boolean = () => true): Promise<Blob | null | typeof SCROLLED> {
	const frame = slot?.querySelector('iframe');
	const doc = frame?.contentDocument;
	const section = doc?.querySelector<HTMLElement>('.feybon > section');
	const box = slot?.getBoundingClientRect();
	if (!section || !box || box.width < 1) return null;
	const w = section.offsetWidth;
	const h = section.offsetHeight;
	if (!w || !h) return null;
	try {
		const [{ captureSlideCanvas }, { readDataUri }, { settleSlideDraw }] = await Promise.all([
			import('../../../../lib/core/slide-camera.mjs'),
			import('./export/studio-data-uri.js'),
			import('./export/settled-canvas.js'),
		]);
		const fonts = await embedCssFor(section);
		if (fonts === null) return null;
		if (!quiet()) return SCROLLED;
		// A `performance` entry per capture: its WALL time, from the clone to the JPEG, across awaits (picture inlining and
		// the encode may run off the main thread). It bounds the main-thread cost; a long-task reading is what pins it down.
		const t0 = performance.now();
		const dpr = Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1);
		// `face: 'screen'`: the picture the live tile shows. `hostFamilies`: the sheet carries every face this slide draws,
		// so the camera leaves out the page's vendored rules for those families, as the chat's one-slide look does
		// (deck-export.js `rasterizeSlidePreview`). `settle`: WebKit decodes a picture nested in the slide's SVG only
		// after the first draw (settled-canvas.js). `sheet: 'slide'`: only the rules that can reach this slide, not the
		// frame's whole engine sheet (about 1.5 MB): a poster took 172 to 180 ms in Chromium with the whole sheet and
		// 35 to 43 ms with this, against 47 ms with html-to-image (#4067; the same picture on every gallery slide).
		let missing = false;
		const canvas = await captureSlideCanvas(section, {
			scale: (box.width * dpr) / w,
			face: 'screen',
			sheet: 'slide',
			fontCss: fonts.css,
			hostFamilies: fonts.vendored,
			toDataUri: readDataUri,
			onImageError: (url: string) => {
				if (drawnBySlide(section, url)) missing = true;
			},
			settle: (svg, drawSlide) => settleSlideDraw(svg, drawSlide),
		});
		const blob = still() && !missing ? await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82)) : null;
		performance.measure('feybon-poster-capture', { start: t0, end: performance.now(), detail: { kept: !!blob, bytes: blob?.size ?? 0 } });
		return blob;
	} catch {
		return null;
	}
}
