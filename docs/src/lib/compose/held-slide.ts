// The slide a menu or gallery is open on, wherever co-editors' changes take it. Its id in the Studio's index says which one it
// is. A co-editor who types an opening ``` or <!-- swallows the slides below until the closing one, and they come back with new
// ids, as a slide does that is deleted and put back. Its words then find it again (#4735).

import { type Outline, type UnitId, unitIndexOf, unitText } from '@/lib/fuoco/outline';

/** `words` are its own when last seen. It was the slide `nth` (from 0) of the `of` slides that read so. */
export type HeldSlide = { id: UnitId; words: string; nth: number; of: number };

const wordsAt = (deck: Outline, i: number) => unitText(deck, i).trim();
const slidesWhere = (deck: Outline, is: (words: string) => boolean) => deck.units.flatMap((_, i) => (is(wordsAt(deck, i)) ? [i] : []));

export function holdSlide(deck: Outline | undefined, i: number): HeldSlide | undefined {
	if (!deck?.units[i]) return undefined;
	const words = wordsAt(deck, i);
	const same = slidesWhere(deck, (w) => w === words);
	return { id: deck.units[i].id, words, nth: same.indexOf(i), of: same.length };
}

/** The slide with the words of `held`, its id gone. -1 when they could be another one's: refusing is better than a wrong slide. */
function byWords({ words, nth, of }: HeldSlide, deck: Outline): number {
	const same = slidesWhere(deck, (w) => w === words);
	if (same.length) return same.length === of ? same[nth] : -1;
	// Its own ``` was open when last seen, so `words` hold the slides below too: only the part above the first separator is its own.
	const [own, ...below] = words.split('\n---\n');
	const begun = below.length ? slidesWhere(deck, (w) => w.startsWith(own.trim())) : [];
	return begun.length === 1 ? begun[0] : -1;
}

/** Its number in `deck`, or -1. Asked for each deck drawn, so its latest words are known. */
export function heldAt(held: HeldSlide, deck: Outline): number {
	const named = unitIndexOf(deck, held.id);
	const i = named < 0 ? byWords(held, deck) : named;
	if (i >= 0) Object.assign(held, holdSlide(deck, i));
	return i;
}

/** Whether its text is still in the deck though it is no slide there now: it is swallowed, not deleted. */
export const isSwallowed = (held: HeldSlide, deck: Outline): boolean => deck.source.split(held.words).length > held.of;
