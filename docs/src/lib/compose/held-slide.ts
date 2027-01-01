// The slide a menu or gallery is open on, wherever co-editors' changes take it. It is followed through every change, one by
// one, and its number is kept for each deck on the way: Compose can show an older one than the Studio holds. It is found again
// only when that is certain, else the pick is refused: a refusal is safe, another person's slide changed is not (#4735).
//
// A live session says exactly where each change was made. So the slide is followed BY PLACE: words put in above it push it
// down, words put in below it leave it alone, and a copy is above it or below it, never "one of the two". Only when its own
// words were taken out is it looked for by them, and then only while no other slide reads the same.

import { diffSpan, type Outline, type UnitId, unitIndexOf, unitText } from '@/lib/fuoco/outline';

/** One replacement: `insert` in place of the characters from `from` to `to`. */
type Step = { from: number; to: number; insert: string };
/** What was done to the shared text `was`, step by step, each placed in the text the ones before it left. `many`: by several
 *  changes, and nobody saw the texts between. */
export type Change = { was: string; steps: readonly Step[]; many: boolean };
/** As it was in `deck`, the last one it was seen in: where its words are, `words` themselves, and how many slides read so. */
type Seen = { id: UnitId; deck: Outline; start: number; end: number; words: string; of: number };
/** `lost`: `hidden` in an open ``` or <!--, `gone` with its words until they are put back, or `unsure` which of several it is, for
 *  good. `numbers`: per deck, -1 for none. */
export type HeldSlide = { seen: Seen; lost?: 'hidden' | 'gone' | 'unsure'; numbers: WeakMap<Outline, number> };

/** The last few slides held, followed through every change, drawn or not (`followHeld`). One that drops out is no longer sure which of several that read the same it is. */
const held: HeldSlide[] = [];
const MAX_HELD = 4;

const slidesReading = (deck: Outline, words: string) => deck.units.flatMap((_, i) => (unitText(deck, i) === words ? [i] : []));

function seenAt(deck: Outline, at: number): Seen {
	const { id, start } = deck.units[at];
	const words = unitText(deck, at);
	// With an open ``` or <!-- it holds other slides' words too. Its own end at the first separator.
	const own = words.indexOf('\n---\n');
	return { id, deck, start, end: start + (own < 0 ? words.length : own), words, of: slidesReading(deck, words).length };
}

/** Holds slide `at` of `deck`. `newest`: the Studio's own deck, when Compose shows an older one. */
export function holdSlide(deck: Outline | undefined, at: number, newest = deck): HeldSlide | undefined {
	if (!deck?.units[at] || !newest) return undefined;
	const slide: HeldSlide = { seen: seenAt(deck, at), numbers: new WeakMap([[deck, at]]) };
	if (held.push(slide) > MAX_HELD) doubt(held.shift() as HeldSlide);
	if (newest.source !== deck.source) doubt(slide);
	follow(slide, newest);
	return slide;
}

/** The change from `was` to `now` when nobody said where it was made: over every place it can have been. */
function anywhere(was: string, now: string): Step[] {
	const { from: last, toA, toB } = diffSpan(was, now);
	const [long, size] = was.length > now.length ? [was, toA - last] : [now, toB - last];
	let from = last;
	if (last === toA || last === toB) while (from > 0 && long[from - 1] === long[from - 1 + size]) from--;
	return [{ from, to: toA, insert: '' }, { from, to: from, insert: now.slice(from, toB) }];
}

type Place = { start: number; end: number };

/** Where the words are once `from` to `to` was taken out. Null when that took some of them along with others: what is left can
 *  be another slide's. */
function takenOut({ start, end }: Place, from: number, to: number): Place | null {
	const size = to - from;
	if (start === end && from <= start && to >= start) return null;
	if (to <= start) return { start: start - size, end: end - size };
	if (from >= end) return { start, end };
	return from >= start && to <= end ? { start, end: end - size } : null;
}

/** Where the words are once `size` characters were put in at `at`. At its first letter: above it. In place of all its words: it
 *  says that now. */
function putIn({ start, end }: Place, at: number, size: number): Place {
	if (at < start || (at === start && start < end)) return { start: start + size, end: end + size };
	return at < end || at === start ? { start, end: end + size } : { start, end };
}

/** Where the words at `place` are after `steps`, or null. */
function placeAfter(place: Place | null, steps: readonly Step[]): Place | null {
	for (const { from, to, insert } of steps) {
		if (place && to > from) place = takenOut(place, from, to);
		if (place && insert) place = putIn(place, from, insert.length);
	}
	return place;
}

/** Where one change moved `words` to: it took them out and put them in again. */
function movedTo(words: string, steps: readonly Step[]): Place | null {
	const k = steps.findIndex((s) => words && s.insert.includes(words));
	if (k < 0) return null;
	const start = steps[k].from + steps[k].insert.indexOf(words);
	return placeAfter({ start, end: start + words.length }, steps.slice(k + 1));
}

/** The slide of `deck` that holds the words from `start` to `end`. -1 when a separator stands among them, `hidden` when an
 *  open ``` or <!-- further up swallowed them. */
function holding(deck: Outline, start: number, end: number): number | 'hidden' {
	const i = deck.units.findLastIndex((u) => u.from <= start);
	const unit = deck.units[i];
	if (!unit || end > unit.end) return -1;
	return deck.source.slice(unit.from, start).includes('\n---\n') ? 'hidden' : i;
}

/** Whether `inner` stands below a separator in `outer`, the text of a slide whose open ``` or <!-- swallowed others. */
function swallows(outer: string, inner: string): boolean {
	const at = inner ? outer.lastIndexOf(inner) : -1;
	return at > 0 && outer.slice(0, at).trimEnd().endsWith('\n---');
}

/** Its number when only one slide reads differently: that one was edited, and every slide keeps its number. */
function insideOne({ seen: { deck: was, words }, numbers }: HeldSlide, deck: Outline): number {
	const i = numbers.get(was) ?? -1;
	const same = was.units.length === deck.units.length && was.units.filter((_, k) => unitText(was, k) !== unitText(deck, k)).length < 2;
	return same && !swallows(words, unitText(deck, i)) ? i : -1;
}

/** Its number by its id. -1 when that went to another slide: one it had swallowed when it was deleted, or one that swallowed it. */
function byId({ id, words }: Seen, deck: Outline): number {
	const i = unitIndexOf(deck, id);
	const now = unitText(deck, i);
	return swallows(words, now) || swallows(now, words) ? -1 : i;
}

/** Its number when it is the one slide with its words, as it was before: moved, or deleted and put back. */
function byWords({ words, of }: Seen, deck: Outline): number {
	const same = of === 1 && words ? slidesReading(deck, words) : [];
	return same.length === 1 ? same[0] : -1;
}

/** Changes went by that nobody saw: which of the slides that read the same it is, is unsure from here on. */
function doubt(slide: HeldSlide): void {
	if (slide.seen.of > 1) slide.lost = 'unsure';
}

/** Where its words are in `deck`. Null when they were taken out, or nobody can say. */
function placeIn({ seen, lost }: HeldSlide, deck: Outline, change?: Change): Place | null {
	if (lost === 'unsure' || lost === 'gone') return null;
	const place = placeAfter(seen, change?.steps ?? anywhere(seen.deck.source, deck.source));
	return place ?? (change && !change.many ? movedTo(seen.words, change.steps) : null);
}

/** Its number in `deck` when its place is not known. */
function lookFor(slide: HeldSlide, deck: Outline, change?: Change): number {
	// Over several changes, the one with its words can be a copy that outlived it.
	if (change?.many) return -1;
	const i = byWords(slide.seen, deck);
	return i < 0 && change && !slide.lost ? insideOne(slide, deck) : i;
}

/** It is slide `i` of `deck`, or -1. `place`: where its own words are, also when the separator beside it is gone and the slide
 *  holds another one's too. */
function land(slide: HeldSlide, deck: Outline, i: number, place: Place | null): void {
	slide.numbers.set(deck, i);
	slide.lost = i >= 0 ? undefined : slide.seen.of === 1 ? 'gone' : 'unsure';
	if (i >= 0) slide.seen = { ...seenAt(deck, i), ...(place && place.end > place.start ? place : {}) };
}

/** Whether all of it was done at one place. */
const atOnePlace = ([first, ...rest]: readonly Step[]) => rest.every((s) => s.from >= first.from && s.from <= first.from + first.insert.length);

/** Its place is on slide `i` of `deck`. When that one reads differently after a change at one place, and exactly one slide has its
 *  words, as before, it is that one: an older version sends a move as the letters that differ, and its place stays where they were. */
function landOn(slide: HeldSlide, deck: Outline, i: number, place: Place | null, change?: Change): void {
	const moved = change && !change.many && atOnePlace(change.steps) && unitText(deck, i) !== slide.seen.words ? byWords(slide.seen, deck) : -1;
	if (moved < 0) land(slide, deck, i, place);
	else land(slide, deck, moved, null);
}

/** An open ``` or <!-- of `deck` swallowed it: no slide for now, and its words are at `place`. */
function hide(slide: HeldSlide, deck: Outline, place: Place): void {
	slide.numbers.set(deck, -1);
	slide.lost = 'hidden';
	slide.seen = { ...slide.seen, ...place, deck, words: deck.source.slice(place.start, place.end) };
}

/** Takes it on to `deck`, by `change`, or by the two texts when the change is not known. */
function follow(slide: HeldSlide, deck: Outline, change?: Change): void {
	if (slide.numbers.has(deck) && !change?.steps.length) return;
	const { seen, lost } = slide;
	// Nobody said where the change was made: its id says more than the texts do.
	const named = seen.of === 1 && !change && !lost ? byId(seen, deck) : -1;
	const place = named < 0 ? placeIn(slide, deck, change) : null;
	const there = place && holding(deck, place.start, place.end);
	if (place && there === 'hidden') hide(slide, deck, place);
	else if (typeof there === 'number' && there >= 0) landOn(slide, deck, there, place, change);
	else land(slide, deck, named < 0 ? lookFor(slide, deck, change) : named, null);
}

/** Takes every held slide on to `deck`, which `change` made of the last one. Null: changes went by that nobody saw. */
export function followHeld(deck: Outline | null, change: Change | null): void {
	if (!deck) return;
	for (const slide of held) {
		const known = change?.was === slide.seen.deck.source ? change : undefined;
		// It can be held already in the text this browser's own change made, before that change comes by here.
		if (!known && slide.seen.deck.source !== deck.source) doubt(slide);
		follow(slide, deck, known);
	}
}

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
