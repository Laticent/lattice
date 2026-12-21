/**
 * docs/src/lib/lens-style-check.ts
 *
 * THE #2053 CHECK IN THE STUDIO (engineering/decisions/2026-12-11-lente-deck-state-machine.md §12): the comparison the
 * CLI's `--lens` export runs (lib/core/lens-drift.mjs, one source, HARD RULE #1), here in two hidden frames of the page,
 * so the Lenses panel can show an author a lens's style differences before Approve and bind their digest.
 *
 * Each frame holds one deck's top-level sections and the deck's stylesheet. Untrusted content reaches it only through the
 * sanitizers (HARD RULE #22): the markup through `sanitizeSlideHtml`, the stylesheet through `sanitizeStyleText`. The
 * frames are sandboxed with no `allow-scripts`, so nothing in them runs; `allow-same-origin` lets this page read their
 * computed style, which is the whole point.
 */

import { CHROME_SELECTOR, compareReads, driftDigest, pairedIndices, pairSections, readSections } from '../../../lib/core/lens-drift.mjs';
import { sanitizeStyleText } from '../../../lib/core/sanitize-style-text.mjs';
import { sanitizeSlideHtml } from './sanitize-slide-html.js';
import { writeSrcdoc } from './srcdoc-write.js';

/** How long a check frame may take to load before the check gives up. */
const LOAD_TIMEOUT_MS = 20_000;

/** One rendered deck as the check reads it: its top-level `<section>` strings in order, and its stylesheet. */
export type CheckDeck = { sections: string[]; css: string };

/** What the check found: the differences per lens page, the pages it could not pair, how many it compared, and the
 *  digest an Approve with these differences shown binds (null when there are none). */
export type StyleCheck = {
	drift: Array<{ page: number; differences: string[]; entries: Array<[number, string, string, string, string]> }>;
	unpaired: number[];
	compared: number;
	digest: string | null;
};

/** The text of every `<style>` a slide carries. The engine leaves a deck's own `<style>` blocks in the slide markup (a
 *  rule like `section:nth-of-type(4) p`, #2053's case), and the markup sanitizer drops `<style>` elements, so they are
 *  read out here, by a parse that runs nothing, and reach the frame through the style sanitizer instead (#22). */
function slideStyles(sections: string[], parse: DOMParser): string {
	const out: string[] = [];
	for (const s of sections) for (const el of parse.parseFromString(s, 'text/html').querySelectorAll('style')) out.push(el.textContent ?? '');
	return out.join('\n');
}

/** The frame's document: the stylesheet, the slides' own style blocks and the sections, each sanitized, at the deck's
 *  slide size. */
function frameDoc(deck: CheckDeck, width: number, parse: DOMParser): string {
	const slides = deck.sections.map((s) => sanitizeSlideHtml(s)).join('\n');
	const css = sanitizeStyleText(`${deck.css}\n${slideStyles(deck.sections, parse)}`);
	return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head><body style="margin:0;width:${width}px"><main id="deck">${slides}</main></body></html>`;
}

/** Read `indices` of `deck` in a hidden, laid-out, script-less frame, then remove it. */
async function readInFrame(deck: CheckDeck, indices: number[], width: number, host: HTMLElement): Promise<Array<string[] | null>> {
	const frame = host.ownerDocument.createElement('iframe');
	frame.setAttribute('sandbox', 'allow-same-origin');
	frame.setAttribute('aria-hidden', 'true');
	frame.tabIndex = -1;
	// Laid out (so boxes have their real size) but out of sight and out of the way.
	frame.style.cssText = `position:fixed;left:-100000px;top:0;width:${width}px;height:800px;border:0;visibility:hidden;pointer-events:none`;
	try {
		// A deck's stylesheet can name a resource that never answers (an `@import`): the frame then never loads, so the check
		// gives up after a bound and says so, rather than wait forever (the red team on the Lente plan's PR 8).
		let timer: ReturnType<typeof setTimeout> | undefined;
		const loaded = new Promise<void>((resolve, reject) => {
			frame.addEventListener('load', () => resolve(), { once: true });
			timer = setTimeout(() => reject(new Error('a slide did not finish loading within 20 seconds')), LOAD_TIMEOUT_MS);
		});
		writeSrcdoc(frame, frameDoc(deck, width, new DOMParser()), host);
		await loaded.finally(() => clearTimeout(timer));
		const doc = frame.contentDocument;
		if (!doc) throw new Error('the check frame has no document');
		return readSections(indices, CHROME_SELECTOR, doc);
	} finally {
		frame.remove();
	}
}

/**
 * Compare what a reader sees of each kept slide in the full deck and in the lens's deck, in this page.
 * @param full the full deck, rendered @param cut the lens's deck, rendered @param width the slide width in pixels
 */
export async function lensStyleCheck(full: CheckDeck, cut: CheckDeck, width = 1280, host: HTMLElement = document.body): Promise<StyleCheck> {
	const pairs = pairSections(full.sections, cut.sections);
	const idx = pairedIndices(pairs);
	const [a, b] = await Promise.all([readInFrame(full, idx.full, width, host), readInFrame(cut, idx.cut, width, host)]);
	const r = compareReads(pairs, a, b);
	return { ...r, digest: driftDigest(r.drift) };
}

/** What a reader of the view sees that the full deck does not, said plainly (the trio on the Lente plan's PR 8: an author
 *  must know when approving a difference reveals something). `reveals`: an element the full deck hides that the view shows
 *  (display none, visibility hidden, opacity 0, no area, or a pseudo-element that draws nothing, become shown); `hides`: the
 *  reverse; `restyles`: anything else. */
export type DifferenceKind = 'reveals' | 'hides' | 'restyles';

const HIDDEN: Record<string, (v: string) => boolean> = {
	display: (v) => v === 'none',
	visibility: (v) => v === 'hidden' || v === 'collapse',
	opacity: (v) => Number(v) === 0,
	size: (v) => v === '0',
	before: (v) => v === 'none' || v === 'normal' || v === '""',
	after: (v) => v === 'none' || v === 'normal' || v === '""',
};

/** The kinds of change one slide's entries make, most serious first. */
export function differenceKinds(entries: StyleCheck['drift'][number]['entries']): DifferenceKind[] {
	const out = new Set<DifferenceKind>();
	for (const [, , field, before, after] of entries) {
		const hidden = HIDDEN[field];
		if (field === 'element') out.add(before === 'absent' ? 'reveals' : 'hides');
		else if (hidden?.(before) && !hidden(after)) out.add('reveals');
		else if (hidden && !hidden(before) && hidden(after)) out.add('hides');
		else out.add('restyles');
	}
	return (['reveals', 'hides', 'restyles'] as const).filter((k) => out.has(k));
}
