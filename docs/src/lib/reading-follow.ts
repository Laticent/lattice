/**
 * A READER'S SCROLL MOVES THE FOCUS (engineering/decisions/2026-12-18-reader-scroll-moves-the-focus.md).
 *
 * An editor reports its CARET to the Fuoco hub, and every other pane follows the hub. A reader who scrolls an editor
 * moves no caret, so before this the hub never heard about it: wheel Source or Compose to slide 13 and the preview stayed
 * on 8. Here a pane that scrolls under the reader's own hand says which slide sits at its reading line
 * (`fuoco/read.ts`), through `hub.reportUnit`, the verb the hub already has for a panel without a caret.
 *
 * Four rules keep it from fighting the reader:
 *   - only the READER's scroll counts (`watchReaderScroll`: the QuickScroll rule), never a reveal the app made;
 *   - a read moves the focus only the way the reader scrolls, so no read steps back against the scroll, and a jump's
 *     flight is read once, where it lands, never on its way (re-aims included);
 *   - another pane's navigation ends this pane's reading window at once, so the reveal that follows it is not misread
 *     as the reader still scrolling here;
 *   - hysteresis around the slide the hub holds, so a boundary on the reading line does not flicker.
 * The caret does not move. When the author types, or moves the caret, the caret's report wins again: the hub publishes
 * the caret's slide and every pane follows it back.
 */

import type { FocusHub, Origin } from '@/lib/fuoco/hub';
import { flatPart, type Outline, partOfFlat } from '@/lib/fuoco/outline';
import { readSection } from '@/lib/fuoco/read';
import { watchReaderScroll } from '@/lib/reader-intent';

/** What a pane measures at the moment of a read, in its scroller's coordinates. */
export interface ReadingLayout {
	/** Where each section starts. Sections are PARTS (`level: 'part'`, flat order) or UNITS (`level: 'unit'`). */
	tops: readonly number[];
	level: 'part' | 'unit';
	/** The outline revision the measurement describes, when the pane knows it (a stale one is dropped by the hub). */
	rev?: number;
}

/** The section (part or unit index) a focus is on, at the given level. */
function sectionOf(ol: Outline, f: { unitIndex: number; part: number }, level: 'part' | 'unit'): number {
	if (f.unitIndex < 0) return -1;
	return level === 'unit' ? f.unitIndex : flatPart(ol, f.unitIndex, f.part);
}

/**
 * Report the slide at `scroller`'s reading line to `hub` (as `origin`) while the reader scrolls it. `measure` returns
 * null when the pane cannot be measured (hidden, mid-rebuild). Returns a stop function.
 */
export function followReader(scroller: HTMLElement, hub: () => FocusHub | null | undefined, origin: Origin, measure: (ol: Outline) => ReadingLayout | null): () => void {
	// THE WAY THE READER IS GOING. A read may move the focus only that way: scrolling down never steps back a slide, and
	// scrolling up never steps forward. A reveal does not always leave its slide at the reading line (a preview pick that
	// Source centers puts the slide's top half a pane down), and without this the first nudge after it read a neighbor,
	// the wrong way, and the preview bounced (the checker's finding on this change).
	let lastTop = scroller.scrollTop;
	let dir = 0;
	const onScroll = () => {
		const top = scroller.scrollTop;
		if (top !== lastTop) dir = Math.sign(top - lastTop);
		lastTop = top;
	};
	scroller.addEventListener('scroll', onScroll, { passive: true });
	const watch = watchReaderScroll(scroller, (landed) => {
		const h = hub();
		const ol = h?.outline();
		if (!h || !ol?.units.length || !scroller.isConnected || scroller.clientHeight <= 0) return;
		const m = measure(ol);
		if (!m?.tops.length) return;
		const f = h.get();
		const current = sectionOf(ol, f, m.level);
		const at = readSection({ tops: m.tops, viewport: scroller.clientHeight, content: scroller.scrollHeight }, scroller.scrollTop, current);
		if (at < 0 || at === current) return;
		// A jump's landing reads whatever it lands on, whichever way its last re-aim moved: the reader asked to go there.
		if (!landed && current >= 0 && Math.sign(at - current) !== dir) return;
		if (m.level === 'unit') h.reportUnit(origin, { unitIndex: at, rev: m.rev });
		else {
			const p = partOfFlat(ol, at);
			if (p) h.reportUnit(origin, { unitIndex: p.unit, part: p.part, rev: m.rev });
		}
	});
	let unsubscribe: (() => void) | null = null;
	const h = hub();
	if (h)
		unsubscribe = h.subscribe(
			(f) => f,
			(f) => {
				if (f.cause === 'nav' || f.cause === 'pick') watch.cancel();
			},
			// `sync`: the window closes before the reveal this navigation causes is delivered on the frame lane.
			{ lane: 'sync', ignoreOrigin: origin, equals: (a, b) => a.seq === b.seq },
		);
	return () => {
		watch.stop();
		scroller.removeEventListener('scroll', onScroll);
		unsubscribe?.();
	};
}
