// The slide a menu or gallery is open on, wherever co-editors' changes take it. Its id in the Studio's index says which one it
// is. A co-editor who types an opening ``` or <!-- swallows the slides below until the closing one, and they come back with new
// ids, as a slide does that is deleted and put back. It is found again only when that is certain, else the pick is refused:
// a refusal is safe, another person's slide changed is not (#4735).

import { diffSpan, type Outline, type UnitId, unitIndexOf, unitText } from '@/lib/fuoco/outline';

/** `deck` is the last one it was seen in, `words` its text there, and `alone` says that no other slide read the same. */
export type HeldSlide = { id: UnitId; deck: Outline; start: number; end: number; words: string; alone: boolean };

const slidesReading = (deck: Outline, words: string) => deck.units.flatMap((_, i) => (unitText(deck, i) === words ? [i] : []));

export function holdSlide(deck: Outline | undefined, i: number): HeldSlide | undefined {
	const unit = deck?.units[i];
	if (!deck || !unit) return undefined;
	const words = unitText(deck, i);
	return { id: unit.id, deck, start: unit.start, end: unit.end, words, alone: slidesReading(deck, words).length === 1 };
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
function byWords({ words, alone }: HeldSlide, deck: Outline): number {
	const same = alone && words ? slidesReading(deck, words) : [];
	return same.length === 1 ? same[0] : -1;
}

/** Whether `words` are a slide below it, which it had swallowed: it was deleted, and that slide has its id. */
const isBelow = (held: HeldSlide, words: string) =>
	held.words.length > words.length && held.words.endsWith(words) && held.words.slice(0, held.words.length - words.length).trimEnd().endsWith('\n---');

/** Its number in `deck`, or -1. Asked for each deck drawn, so that `held` is as it was last seen. */
export function heldAt(held: HeldSlide, deck: Outline): number {
	let i = unitIndexOf(deck, held.id);
	if (i >= 0 && isBelow(held, unitText(deck, i))) i = -1;
	if (i < 0) i = byPlace(held, deck);
	if (i < 0) i = byWords(held, deck);
	if (i >= 0) Object.assign(held, holdSlide(deck, i));
	return i;
}

/** Whether an open ``` or <!-- swallowed it: it is still there between two separators, and no slide. */
export function isSwallowed({ words }: HeldSlide, deck: Outline): boolean {
	const written = deck.source.split('\n---\n').filter((s) => s.trim() === words).length;
	return words !== '' && written > slidesReading(deck, words).length;
}
