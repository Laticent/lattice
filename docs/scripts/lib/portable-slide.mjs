// A saved-slide record (src/components/studio/saved-slide-core.ts `SavedSlide`) captured at build time, made fit for any
// visitor's page. bake-studio-first-slide.mjs says why; `paintSavedSlide` fills `%O%` and `%K%` in. Pure, so the unit
// tier can hold it to its contract.

import { createHash } from 'node:crypto';

const EDGE = /--slide-edge-k: [\d.]+/;

/** The record without what belongs to its capture: the server's origin, the screen's size, the script nonce. */
export function portableSlide(record, origin) {
	if (record.v !== 1 || record.deckId !== 'welcome' || record.slideIndex !== 0) throw new Error(`the Studio saved ${record.deckId} slide ${record.slideIndex} (v${record.v}), not the welcome deck's first slide`);
	if (!EDGE.test(record.html)) throw new Error('the record has no --slide-edge-k: the slide would lose its edge line');
	const html = record.html
		.replaceAll(origin, '%O%')
		.replace(/script-src [^;"]*/, "script-src 'none'")
		.replace(EDGE, '--slide-edge-k: %K%')
		.replace(' data-feybon-swap="in-place"', '') // how the app last wrote the slide: it differs from build to build
		.replace(/ --cartiglio-grid-(size|line-width): [\d.]+px;/g, ''); // the editor's drag grid, sized to the capture's screen
	if (/https?:\/\/(127\.0\.0\.1|localhost)|nonce-|<script|blob:[a-z]/i.test(html)) throw new Error("the record still carries something of the capture's: an origin, a nonce, a script or a blob URL");
	return { ...record, html };
}

/** The markup `paintSavedSlide` writes: the page's origin and the slide's on-screen width put back. */
export const fillSlide = (html, origin, width) => html.replaceAll('%O%', origin).replace('%K%', String(100 / width));

/**
 * The page `html` with the slides' key in the name it asks for (`%SLIDES%`, studio.astro), and that key: a hash of the slide
 * files' `texts`, so a slide that changed has a name no cache has seen. A page already named is named again.
 */
export function nameSlides(html, texts) {
	const key = createHash('sha256').update(texts.join('\n')).digest('hex').slice(0, 12);
	const named = html.replace(/\.(?:%SLIDES%|[0-9a-f]{12})\.slide\.json/, `.${key}.slide.json`);
	if (!named.includes(`.${key}.slide.json`)) throw new Error('the page asks for no first slide');
	return { key, html: named };
}
