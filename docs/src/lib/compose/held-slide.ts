// The slide a menu or gallery is open on, wherever co-editors' changes take it. It is followed through every change, one by
// one, and its number is kept for each deck on the way: Compose can show an older one than the Studio holds. It is found again
// only when that is certain, else the pick is refused: a refusal is safe, another person's slide changed is not (#4735).
//
// Alone, a slide goes by its id in the Studio's index. The id is not enough when another slide reads the same: after a delete
// or a move the index can keep it on either. So of such slides only the place counts, and only while it is beyond doubt.

import { diffSpan, type Outline, type UnitId, unitIndexOf, unitText } from '@/lib/fuoco/outline';

/** As it was in `deck`, the last one it was seen in: its number, its text `words`, and how many slides read so. */
type Seen = { id: UnitId; deck: Outline; at: number; start: number; end: number; words: string; of: number };
/** `lost`: `hidden` in an open ``` or <!--, or `unsure` which of several it is, for good. `numbers`: per deck, -1 for none. */
export type HeldSlide = { seen: Seen; lost?: 'hidden' | 'unsure'; numbers: WeakMap<Outline, number> };

/** The last few slides held, followed through every change, drawn or not (`followHeld`). One that drops out is no longer sure which of several that read the same it is. */
const held: HeldSlide[] = [];
const MAX_HELD = 4;

const slidesReading = (deck: Outline, words: string) => deck.units.flatMap((_, i) => (unitText(deck, i) === words ? [i] : []));

function seenAt(deck: Outline, at: number): Seen {
	const { id, start } = deck.units[at];
	const words = unitText(deck, at);
	return { id, deck, at, start, end: start + words.length, words, of: slidesReading(deck, words).length };
}

/** Holds slide `at` of `deck`. `newest`: the Studio's own deck, when Compose shows an older one. */
export function holdSlide(deck: Outline | undefined, at: number, newest = deck): HeldSlide | undefined {
	if (!deck?.units[at] || !newest) return undefined;
	const slide: HeldSlide = { seen: seenAt(deck, at), numbers: new WeakMap([[deck, at]]) };
	if (held.push(slide) > MAX_HELD) (held.shift() as HeldSlide).lost = 'unsure';
	if (newest.source !== deck.source) doubt(slide);
	follow(slide, newest);
	return slide;
}

/** Its number when text was added in one place, and nothing taken away: it is where it was, or further down by what was added
 *  above it. -1 when it is not so, or when the added text is a copy and either could be it. */
function afterAdding({ deck: { source: was }, start, end }: Seen, deck: Outline): number {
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
function byWords({ words, of }: Seen, deck: Outline): number {
	const same = of === 1 && words ? slidesReading(deck, words) : [];
	return same.length === 1 ? same[0] : -1;
}

/** Whether `inner` stands below a separator in `outer`, the text of a slide whose open ``` or <!-- swallowed others. */
function swallows(outer: string, inner: string): boolean {
	const at = inner ? outer.lastIndexOf(inner) : -1;
	return at > 0 && outer.slice(0, at).trimEnd().endsWith('\n---');
}

/** Its number by its id. -1 when that went to another slide: one it had swallowed when it was deleted, or one that swallowed it. */
function byId({ id, words }: Seen, deck: Outline): number {
	const i = unitIndexOf(deck, id);
	const now = unitText(deck, i);
	return swallows(words, now) || swallows(now, words) ? -1 : i;
}

/** Whether one change, from `was` to `deck`, was inside one slide: every slide keeps its number. */
function insideOne(was: Outline, deck: Outline): boolean {
	return was.units.length === deck.units.length && was.units.filter((_, i) => unitText(was, i) !== unitText(deck, i)).length < 2;
}

/** Its number when other slides read the same and every change was above all of them, or below. */
function besideAll({ deck: was, start, words, of }: Seen, deck: Outline): number {
	if (slidesReading(deck, words).length !== of) return -1;
	const all = slidesReading(was, words).map((i) => was.units[i]);
	const above = deck.source.endsWith(was.source.slice(all[0].start));
	const below = deck.source.startsWith(was.source.slice(0, all[of - 1].start + words.length));
	if (above === below) return -1;
	const at = above ? start + deck.source.length - was.source.length : start;
	return deck.units.findIndex((u) => u.start === at);
}

/** Its number in `deck` when other slides read the same. */
function amongTwins({ seen, lost }: HeldSlide, deck: Outline): number {
	if (lost === 'unsure') return -1;
	if (!lost && insideOne(seen.deck, deck)) return seen.at;
	const i = afterAdding(seen, deck);
	return i < 0 && !lost ? besideAll(seen, deck) : i;
}

/** Several changes at once, or some that nobody saw: which of the slides that read the same it is, is unsure from here on. */
function doubt(slide: HeldSlide): void {
	if (slide.seen.of > 1) slide.lost = 'unsure';
}

/** Takes it on to `deck`, one change on from the last one. */
function follow(slide: HeldSlide, deck: Outline): void {
	if (slide.numbers.has(deck)) return;
	const { seen } = slide;
	const twins = seen.of > 1;
	let i = twins ? amongTwins(slide, deck) : byId(seen, deck);
	if (i < 0 && !twins) i = afterAdding(seen, deck);
	if (i < 0) i = byWords(seen, deck);
	slide.numbers.set(deck, i);
	if (i >= 0) {
		slide.seen = seenAt(deck, i);
		slide.lost = undefined;
	} else if (slide.lost !== 'unsure') slide.lost = isSwallowed(slide, deck) || !twins ? 'hidden' : 'unsure';
}

/** Takes every held slide on to `deck`, one change on from the last one. */
export function followHeld(deck: Outline | null): void {
	if (deck) for (const slide of held) follow(slide, deck);
}

/** Changes went by that the held slides were not taken through. */
export const doubtHeld = (): void => held.forEach(doubt);

/** Its number in `deck`, or -1. */
export function heldAt(slide: HeldSlide, deck: Outline): number {
	follow(slide, deck);
	return slide.numbers.get(deck) ?? -1;
}

/** Whether an open ``` or <!-- swallowed it: it is still there between two separators, and no slide. */
export function isSwallowed({ seen: { words, of }, lost }: HeldSlide, deck: Outline): boolean {
	const written = deck.source.split('\n---\n').filter((s) => s.trim() === words).length;
	return lost !== 'unsure' && words !== '' && written >= of && written > slidesReading(deck, words).length;
}
