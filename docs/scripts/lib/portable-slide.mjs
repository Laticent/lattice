// A saved-slide record (src/components/studio/saved-slide-core.ts `SavedSlide`) captured at build time, made fit for any
// visitor's page. bake-studio-first-slide.mjs says why; `paintSavedSlide` fills `%O%` and `%K%` in. Pure, so the unit
// tier can hold it to its contract.

const EDGE = /--slide-edge-k: [\d.]+/;

/** The record without what belongs to its capture: the server's origin, the screen's size, the script nonce. */
export function portableSlide(record, origin) {
	if (record.v !== 1 || record.deckId !== 'welcome' || record.slideIndex !== 0) throw new Error(`the Studio saved ${record.deckId} slide ${record.slideIndex} (v${record.v}), not the welcome deck's first slide`);
	if (!EDGE.test(record.html)) throw new Error('the record has no --slide-edge-k: the slide would lose its edge line');
	const html = record.html
		.replaceAll(origin, '%O%')
		.replace(/script-src [^;"]*/, "script-src 'none'")
		.replace(EDGE, '--slide-edge-k: %K%')
		.replace(/ --cartiglio-grid-(size|line-width): [\d.]+px;/g, ''); // the editor's drag grid, sized to the capture's screen
	if (/https?:\/\/(127\.0\.0\.1|localhost)|nonce-|<script|blob:[a-z]/i.test(html)) throw new Error("the record still carries something of the capture's: an origin, a nonce, a script or a blob URL");
	return { ...record, html };
}

/** The markup `paintSavedSlide` writes: the page's origin and the slide's on-screen width put back. */
export const fillSlide = (html, origin, width) => html.replaceAll('%O%', origin).replace('%K%', String(100 / width));
