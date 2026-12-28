import type { Doc, Op } from '@laticent/lente';
import { buildDeckIndex } from '@/lib/deck-outline';
import { applyDeck } from '@/lib/lente-write.mjs';
import { openDeck } from '../../../../lib/core/lente-host.mjs';
import { type DeckOpResult, flatOfSlide, identity, NEW_SLIDE, renderedCount, type SlideAt, slideAtFlat, slideCount, slideNext } from './deck-ops';

export { withHidden } from '@/lib/lente-write.mjs';

// THE STRIP'S AND THE PALETTE'S SLIDE OPS: add, duplicate, delete, move, hide and show, through Lente's `applyOps`
// (engineering/decisions/2026-11-28-slide-spine-on-segno.md §5; docs/src/lib/lente-write.mjs `applyDeck`). Loaded on the click and warmed when the Studio is idle (./studio-warm): the planner and the writer stay out
// of the startup JavaScript. The reads the strip paints from stay in ./deck-ops.
//
// Each op is EXACT OR REFUSED. An index the deck does not have, a move to where the slide already is, a delete of the
// only slide, Hide on a hidden slide: the deck comes back unchanged (`source` the same string), and the caller's
// "nothing changed" path runs (StudioShell `applyDeckOp` writes nothing and says nothing). Nothing is clamped onto
// another slide. Every op returns the new source, the written slide to make active, and `moved`: for each old slide,
// its index in the new deck, or -1 if the op removed it.

type DeckDoc = ReturnType<typeof openDeck>;

/** Run `ops` (built from the deck's Doc) on `source`; `active` picks the slide to make active from the result. */
type Landed = { made?: string; target?: string; gone: number };
function run(source: string, ops: (doc: DeckDoc) => Op[] | null, active: (doc: Doc, l: Landed) => number, fallback: number): DeckOpResult {
	const doc = openDeck(source);
	const n = doc.units.length;
	const unchanged = { source, active: Math.max(0, Math.min(fallback, n - 1)), moved: identity(n) };
	const list = ops(doc);
	if (!list) return unchanged;
	const r = applyDeck(doc, list);
	if (!r.ok) return unchanged;
	const l: Landed = { made: r.receipts[0].made?.slide, target: r.receipts[0].target?.slide, gone: r.change.slides.removed.length ? doc.indexOf(r.change.slides.removed[0]) : -1 };
	return { source: r.doc.text, active: active(r.doc, l), moved: doc.units.map((u) => r.doc.indexOf(u.id)) };
}
const at = (doc: DeckDoc, i: number) => (Number.isInteger(i) && i >= 0 && i < doc.units.length ? { slide: doc.units[i].id } : null);

/** Insert a new slide after written slide `index` (-1 prepends, past the end appends). Active = the new one. A
 *  non-finite `index` (an empty-deck entry point that never set a cursor) prepends, so `active` is always a real number,
 *  never NaN. */
export function addSlideAfter(source: string, index: number, body: string = NEW_SLIDE): DeckOpResult {
	const want = Number.isFinite(index) ? Math.trunc(index) : -1;
	return run(
		source,
		// An insert names a PLACE, not a slide to change: past the end is the end, before the start the start (an empty
		// deck's "add your first slide" passes 0 with no slide 0).
		(doc) => {
			const from = Math.max(-1, Math.min(want, doc.units.length - 1));
			return [{ kind: 'slide.insert', after: from < 0 ? null : at(doc, from), body }];
		},
		(d, l) => (l.made ? d.indexOf(l.made) : 0),
		want + 1,
	);
}

/** Duplicate written slide `index`; the copy lands right after it and becomes active. */
export function duplicateSlide(source: string, index: number): DeckOpResult {
	return run(
		source,
		(doc) => {
			const t = at(doc, index);
			return t && [{ kind: 'slide.copy', target: t }];
		},
		(d, l) => (l.made ? d.indexOf(l.made) : index),
		index,
	);
}

/** Delete written slide `index`. The only slide is never deleted. Active = the slide that took its place, else the
 *  one before it. */
export function deleteSlide(source: string, index: number): DeckOpResult {
	return run(
		source,
		(doc) => {
			const t = at(doc, index);
			return t && [{ kind: 'slide.delete', target: t }];
		},
		(d, l) => Math.max(0, Math.min(l.gone, d.units.length - 1)),
		index,
	);
}

/** Move written slide `from` so it ends at position `to`. Active follows it. Only the bodies of the slides between move;
 *  every slot keeps its own whitespace and separator. */
export function moveSlide(source: string, from: number, to: number): DeckOpResult {
	return run(
		source,
		(doc) => {
			const t = at(doc, from);
			if (!t || !at(doc, to)) return null;
			// Counted after the slide left `from`: past it, the slide lands after the one now at `to`; before it, after
			// the one at `to - 1`.
			const after = to === 0 ? null : at(doc, to > from ? to : to - 1);
			return [{ kind: 'slide.move', target: t, after }];
		},
		(d, l) => (l.target ? d.indexOf(l.target) : from),
		from,
	);
}

// ── Ops on a RENDERED slide (2026-10-27-slide-structure-strip.md §6) ──────────────────────────────────────────────────
//
// The ops above act on BLOCKS. Under `split: headings` one block renders as several slides, and the strip shows those
// slides, so an op on a slide inside a block first CUTS the block at that slide's heading: a `---` goes in just above
// the heading. That renders the same, because a heading that splits is a slide boundary either way (the rewrite
// `lib/core/bake-splits.js` makes for export, which its parity test pins), and the slide is then a block of its own.
// Only the boundaries an op needs are cut, so the rest of the block keeps its form. The cut and the op are one write,
// so one step of the undo history.

/** Cut `source` so a new block begins at each slide in `starts` (a slide that already begins its block needs no cut).
 *  Returns the new source and, for a slide named by its place in the OLD source, its block index in the new one. */
function cut(source: string, starts: readonly SlideAt[]): { source: string; unit: (s: SlideAt) => number } {
	const ix = buildDeckIndex(source);
	const pos = (s: SlideAt) => {
		const u = ix.units[s.unit];
		return s.part > 0 && u && s.part < u.parts.length ? u.from + u.parts[s.part] : -1;
	};
	const cuts = [...new Set(starts.map(pos).filter((c) => c >= 0))].sort((a, b) => a - b);
	let out = source;
	for (let k = cuts.length - 1; k >= 0; k--) {
		// The heading's line starts at the cut. A blank line must sit above the `---`, or under a paragraph it would
		// read as that paragraph's heading underline and merge the two slides.
		const above = out.slice(0, cuts[k]);
		out = `${above}${/\n[ \t]*\n$/.test(above) ? '' : '\n'}---\n\n${out.slice(cuts[k])}`;
	}
	return {
		source: out,
		// Every cut at or before a slide's own start puts one more block ahead of it (or starts its own).
		unit: (s) => {
			const here = pos(s) >= 0 ? pos(s) : (ix.units[s.unit]?.from ?? 0);
			return s.unit + cuts.filter((c) => c <= here).length;
		},
	};
}
const after = (s: SlideAt): SlideAt => ({ unit: s.unit, part: s.part + 1 });

/** Duplicate rendered slide `s`; the copy lands right after it and becomes active. */
export function duplicateAt(source: string, s: SlideAt): DeckOpResult {
	const c = cut(source, [s, after(s)]);
	return duplicateSlide(c.source, c.unit(s));
}

/** Delete rendered slide `s`. The deck's last slide is never deleted. */
export function deleteAt(source: string, s: SlideAt): DeckOpResult {
	if (renderedCount(source) <= 1) return { source, active: 0, moved: identity(slideCount(source)) };
	const c = cut(source, [s, after(s)]);
	return deleteSlide(c.source, c.unit(s));
}

/** Insert a new slide right after rendered slide `s`. Active = the new one. */
export function addAfterAt(source: string, s: SlideAt, body: string = NEW_SLIDE): DeckOpResult {
	const c = cut(source, [after(s)]);
	return addSlideAfter(c.source, c.unit(s), body);
}

/** Insert a new slide right before rendered slide `s`. Active = the new one. */
export function addBeforeAt(source: string, s: SlideAt, body: string = NEW_SLIDE): DeckOpResult {
	const c = cut(source, [s]);
	return addSlideAfter(c.source, c.unit(s) - 1, body);
}

/** Move rendered slide `s` one place, past the slide next to it. Active follows it. */
export function moveAt(source: string, s: SlideAt, dir: -1 | 1): DeckOpResult {
	const n = slideNext(source, s, dir);
	if (!n) return { source, active: s.unit, moved: identity(slideCount(source)) };
	const c = cut(source, [s, after(s), n, after(n)]);
	return moveSlide(c.source, c.unit(s), c.unit(n));
}

/** Move rendered slide `s` so it lands at flat position `to` (clamped), past every slide between: a drag's drop. One
 *  write, so the whole move is one step of the undo history. The slide at `to` is cut out of its block as `moveAt`
 *  cuts its neighbor, and the moved slide goes after it (moving later) or before it (moving earlier). */
export function moveToAt(source: string, s: SlideAt, to: number): DeckOpResult {
	const from = flatOfSlide(source, s);
	const t = Math.max(0, Math.min(renderedCount(source) - 1, Math.trunc(to)));
	const target = slideAtFlat(source, t);
	if (from < 0 || t === from || !target) return { source, active: s.unit, moved: identity(slideCount(source)) };
	const c = cut(source, [s, after(s), target, after(target)]);
	return moveSlide(c.source, c.unit(s), c.unit(target));
}

/** A drag's drop, for a live session: `moveToAt` as the author saw it in `seen`, made on another text of the deck. The slide
 *  lands on the same side of the one it was dropped at, wherever both are now (`now`). */
export function dropAt(seen: string, s: SlideAt, to: number) {
	const target = slideAtFlat(seen, Math.max(0, Math.min(renderedCount(seen) - 1, Math.trunc(to))));
	const later = to > flatOfSlide(seen, s);
	return (source: string, now: (at: SlideAt) => SlideAt): DeckOpResult => {
		const at = now(s);
		const from = flatOfSlide(source, at);
		const there = target ? flatOfSlide(source, now(target)) : from;
		return moveToAt(source, at, there === from || from < there === later ? there : there + (later ? 1 : -1));
	};
}

/** Hide (`hidden` true) or show rendered slide `s`'s `---` block. Hiding belongs to the block, so no block is cut, even
 *  under `split: headings`. Active stays on the block. */
export function setHiddenAt(source: string, s: SlideAt, hidden: boolean): DeckOpResult {
	return run(
		source,
		(doc) => {
			const t = at(doc, s.unit);
			return t && [{ kind: hidden ? 'slide.hide' : 'slide.show', target: t }];
		},
		() => s.unit,
		s.unit,
	);
}
