// The slide a menu or gallery is open on, wherever co-editors' changes take it. Its id in the Studio's index says which one it
// is. A co-editor who types an opening ``` or <!-- swallows the slides below until the closing one, and they come back with new
// ids, as a slide does that is deleted and put back. It is found again only when that is certain, else the pick is refused:
// a refusal is safe, another person's slide changed is not (#4735).

import { diffSpan, type Outline, type UnitId, unitIndexOf, unitText } from '@/lib/fuoco/outline';

/** `deck` is the last one it was seen in, `words` its text there, and `of` how many slides read so, itself included. `unsure`:
 *  one of those is gone since, and nothing says which. */
export type HeldSlide = { id: UnitId; deck: Outline; start: number; end: number; words: string; of: number; unsure: boolean };

const slidesReading = (deck: Outline, words: string) => deck.units.flatMap((_, i) => (unitText(deck, i) === words ? [i] : []));

export function holdSlide(deck: Outline | undefined, i: number): HeldSlide | undefined {
	const unit = deck?.units[i];
	if (!deck || !unit) return undefined;
	const words = unitText(deck, i);
	return { id: unit.id, deck, start: unit.start, end: unit.end, words, of: slidesReading(deck, words).length, unsure: false };
}

/** Its number when `deck` is the last one seen with text added in one place, and nothing taken away: it is where it was, or
 *  further down by what was added above it. -1 when it is not so, or when the added text is a copy and either could be it. */
function byPlace({ deck: { source: was }, start, end }: HeldSlide, deck: Outline): number {
	const now = deck.source;
	const { from, toA } = diffSpan(was, now);
	if (from !== toA) return -1;
	const added = now.length - was.length;
	const pushedDown = added > 0 && now.endsWith(was.slice(start));
	if (pushedDown && now.startsWith(was.slice(0, end))) return -1;
	const at = pushedDown ? start + added : start;
	return deck.units.findIndex((u) => u.start === at);
}

/** Its number when it is the one slide with its words, as it was before. */
function byWords({ words, of }: HeldSlide, deck: Outline): number {
	const same = of === 1 && words ? slidesReading(deck, words) : [];
	return same.length === 1 ? same[0] : -1;
}

/** Whether `inner` stands below a separator in `outer`, the text of a slide whose open ``` or <!-- swallowed others. */
function swallows(outer: string, inner: string): boolean {
	const at = inner ? outer.lastIndexOf(inner) : -1;
	return at > 0 && outer.slice(0, at).trimEnd().endsWith('\n---');
}

/** Whether its id is on another slide, which reads `now`: one it had swallowed when it was deleted, or one that swallowed it. */
const idMoved = ({ words }: HeldSlide, now: string) => swallows(words, now) || swallows(now, words);

/** Whether it or another slide that read the same is gone. The index then keeps the id of either: texts can't say which. */
const twinGone = ({ deck: was, words, of }: HeldSlide, deck: Outline) =>
	of > 1 && deck.units.length < was.units.length && slidesReading(deck, words).length < of;

/** Its number in `deck`, or -1. Asked for each deck drawn, so that `held` is as it was last seen. */
export function heldAt(held: HeldSlide, deck: Outline): number {
	let i = unitIndexOf(deck, held.id);
	held.unsure ||= twinGone(held, deck);
	if (held.unsure || idMoved(held, unitText(deck, i))) i = -1;
	if (i < 0) i = byPlace(held, deck);
	if (i < 0) i = byWords(held, deck);
	if (i >= 0) Object.assign(held, holdSlide(deck, i));
	return i;
}

/** Whether an open ``` or <!-- swallowed it: it is still there between two separators, and no slide. */
export function isSwallowed({ words, of }: HeldSlide, deck: Outline): boolean {
	const written = deck.source.split('\n---\n').filter((s) => s.trim() === words).length;
	return words !== '' && written >= of && written > slidesReading(deck, words).length;
}
