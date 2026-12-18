// READING — which section a reader who scrolls a panel is on.
//
// A panel that scrolls with no caret moving (a reader turning pages in an editor) still has a section it is
// on: the one at its READING LINE. A host reports that section with `hub.reportUnit`, and every other panel
// follows the hub. Two rules decide it, and both are pure arithmetic on a snapshot of the panel.
//
// THE READING LINE. `offset` pixels below the panel's top edge. A host that reveals a section puts the
// section's first line at its top edge plus a little room (Lattice: 8 px), so a line one text line below
// that belongs to the section just revealed: a reveal and a read agree, and a panel the app scrolled to
// section 7 reads as section 7. The line stays at that offset all the way down, so a panel must let its last
// section reach the top (give past the end, as CodeMirror's `scrollPastEnd` and Compose's `pastEndRoom` do);
// otherwise a last section shorter than the panel never reaches the line. An earlier cut ramped the line down
// over the last screen instead, and once both Studio editors had that give it ran the preview a slide ahead of
// the one at the top (measured on #4302: 4 wheel steps in Source, 7 in Compose).
//
// HYSTERESIS. The section the reader is on keeps the line while the line stays within `hysteresis` pixels
// of its extent. A boundary that sits on the line, or a trackpad that wobbles a pixel either side of it,
// changes nothing; only a crossing by more than that margin moves to the next section.

import type { PanelLayout } from './align.js';

/** Where the reading line sits below the panel's top edge, px: the reveal's 8 px room plus one line of text. */
export const READ_LINE = 40;
/** How far past a boundary the line must travel before the section changes, px (about two-thirds of a text line). */
export const READ_HYSTERESIS = 16;

/** The reading line in the panel's scroll coordinates at scroll position `scroll`. */
export function readingLine(l: Pick<PanelLayout, 'viewport' | 'content'>, scroll: number, offset = READ_LINE): number {
	const max = Math.max(0, l.content - l.viewport);
	return Math.max(0, Math.min(scroll, max)) + Math.min(offset, l.viewport);
}

/**
 * The section at `line`: the last whose top is at or above it (the first when none is). With `current`, that section is
 * kept while `line` stays within `hysteresis` of `[tops[current], tops[current + 1])`. `tops` ascend, one per section.
 * Returns -1 for no sections.
 */
export function readingSection(tops: readonly number[], line: number, current = -1, hysteresis = READ_HYSTERESIS): number {
	const n = tops.length;
	if (n === 0) return -1;
	if (current >= 0 && current < n) {
		const from = tops[current] - hysteresis;
		const to = current + 1 < n ? tops[current + 1] + hysteresis : Number.POSITIVE_INFINITY;
		if (line >= from && line < to) return current;
	}
	// Binary search: the last top at or above the line.
	let lo = 0;
	let hi = n - 1;
	let at = 0;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (tops[mid] <= line) {
			at = mid;
			lo = mid + 1;
		} else hi = mid - 1;
	}
	return at;
}

/** Both at once: the section a panel scrolled to `scroll` reads as. */
export function readSection(l: Pick<PanelLayout, 'tops' | 'viewport' | 'content'>, scroll: number, current = -1, opts: { offset?: number; hysteresis?: number } = {}): number {
	return readingSection(l.tops, readingLine(l, scroll, opts.offset), current, opts.hysteresis);
}
