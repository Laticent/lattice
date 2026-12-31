// A click, a settings row or a saved list in a live session. It was aimed at the deck on screen, and a co-editor's change can
// be in the shared text and not drawn yet. So it is made again on the newest text, on the slide it was aimed at, and refused
// when it would write over something this person has not seen.

import { buildDeckIndex } from '@/lib/deck-outline';
import { setFrontMatterTerms, stripFrontMatter, type TermEntry } from '@/lib/front-matter';
import { partText, unitText } from '@/lib/fuoco/outline';
import { termEntries } from '@/lib/resolve-narration';
import type { View } from './text-carry';
import { editOf, type Span, sharedEnd, sharedStart } from './text-edits';
import { rebase } from './text-rebase';

/** A written slide, and the heading part of it when the slide renders as several. */
type At = number | { unit: number; part: number; on?: string };

const HEADING = /^#{1,6} .*$/m;
const wordsOf = (slide: string) => slide.split(/<!--[\s\S]*?-->/).join(' ').trim();

/** Whether two slides can be one slide before and after an edit: the same heading, or most of both. */
function alike(a: string, b: string): boolean {
	const heading = HEADING.exec(a)?.[0];
	if (heading && heading === HEADING.exec(b)?.[0]) return true;
	const [x, y] = [wordsOf(a), wordsOf(b)];
	const max = Math.min(x.length, y.length);
	const start = sharedStart(x, y, max);
	return start + sharedEnd(x, y, max - start) > Math.max(x.length, y.length) / 2;
}
const slidesOf = (index: ReturnType<typeof buildDeckIndex>) => index.units.map((_, k) => unitText(index, k).trim());
/** The places of `x` in `list`. */
const all = <T>(list: readonly T[], x: T) => list.flatMap((s, k) => (s === x ? [k] : []));

/** The one slide of `is` with `mine`'s heading, when `was` has it once too. */
function byHeading(was: string[], is: string[], mine: string): number | undefined {
	const headingOf = (s: string) => HEADING.exec(s)?.[0];
	const heading = headingOf(mine);
	const named = all(is.map(headingOf), heading);
	return heading && named.length === 1 && all(was.map(headingOf), heading).length === 1 ? named[0] : undefined;
}

/** Where the slide at `i` of `view` stands in `now` by position alone. A slide that moved is letters taken out and put in, so this can name another. */
function standsAt(view: View, now: string, i: number): number {
	const { start, end } = buildDeckIndex(view.text).units[i];
	const heading = HEADING.exec(view.text.slice(start, end));
	const at = (heading && view.find(start + heading.index, start + heading.index + heading[0].length)) ?? view.find(start, end);
	return at === null ? -1 : buildDeckIndex(now).units.findLastIndex((u) => u.from <= at);
}

/** Whether letters only slide `i` had are still in the newest text. When they are gone, someone deleted it, and a similar slide in
 *  its place is another one. Letters at its start and end that another slide has too do not count: taking out either slide reads
 *  the same. */
function ownLettersStay(view: View, i: number, was: string[]): boolean {
	const mine = was[i];
	const others = was.filter((_, k) => k !== i);
	const from = Math.max(0, ...others.map((o) => sharedStart(mine, o, Math.min(mine.length, o.length))));
	const to = mine.length - Math.max(0, ...others.map((o) => sharedEnd(mine, o, Math.min(mine.length, o.length))));
	const at = view.text.indexOf(mine, buildDeckIndex(view.text).units[i].start);
	return from < to && view.find(at + from, at + to) !== null;
}

/**
 * Written slide `i` of the text `view` shows, as its number in `now`. Null when it is gone, or when it could be more than one
 * slide there: acting on another slide is worse than not acting.
 */
export function slideIn(view: View, now: string, i: number): number | null {
	if (view.text === now) return i;
	const was = slidesOf(buildDeckIndex(view.text));
	const is = slidesOf(buildDeckIndex(now));
	const mine = was[i];
	// An empty deck has one empty slide, or none: whatever is there now follows it.
	if (!was.some(Boolean)) return 0;
	if (mine === undefined) return null;
	const place = standsAt(view, now, i);
	const same = all(is, mine);
	// New words on a slide that can be mine: mine edited, a copy of it edited, or another one edited.
	const edited = is.flatMap((s, k) => (!was.includes(s) && alike(mine, s) ? [k] : []));
	if (same.length === 1 && all(was, mine).length === 1 && !edited.includes(place)) return same[0];
	if (same.length) return same.includes(place) ? place : null;
	return editedSlide(byHeading(was, is, mine), edited, place, ownLettersStay(view, i, was));
}

/** The slide that was edited since, when one can only be it: the one with its heading (`named`), else the only one with new
 *  words, where its own letters still stand. */
function editedSlide(named: number | undefined, edited: number[], place: number, stays: boolean): number | null {
	// Its heading can be on a new slide now, while it stands where it was under another one.
	if (named !== undefined) return named === place || !stays ? named : null;
	return edited.length === 1 && edited[0] === place && stays ? place : null;
}

/** Slide `at` of the text `view` shows, in `now`. */
export function placeIn<T extends At>(view: View, now: string, at: T): T | null {
	const i = typeof at === 'number' ? at : at.unit;
	const unit = slideIn(view, now, i);
	if (unit === null) return null;
	if (typeof at === 'number') return unit as T;
	const [a, b] = [buildDeckIndex(view.text), buildDeckIndex(now)];
	if (!a.units[i] || unitText(a, i).trim() === unitText(b, unit).trim()) return { unit, part: at.part } as T;
	const parts = b.units[unit].parts.map((_, k) => partText(b, unit, k).trim());
	const mine = all(parts, partText(a, i, at.part).trim());
	if (mine.length === 1) return { unit, part: mine[0] } as T;
	return parts.length === a.units[i].parts.length ? ({ unit, part: at.part } as T) : null;
}

/** Whether the words of slide `at` of `now` are all on `screen`: a slide that holds others cannot be deleted. */
export function wordsShown(screen: string, now: string, at: { unit: number; part: number }): boolean {
	const [a, b] = [buildDeckIndex(screen), buildDeckIndex(now)];
	const mine = partText(b, at.unit, at.part).trim();
	return a.units.some((u, i) => u.parts.some((_, k) => partText(a, i, k).trim() === mine));
}

/** The change from the text `view` shows to `next`, on the slide it was made in, for a slide that a co-editor moved and did not
 *  change. A move takes a slide's letters out and puts them in again, so the letters alone read as deleted. */
export function onMovedSlide(view: View, now: string, next: string): Span | null {
	const edit = editOf(view.text, next);
	const [a, b] = [buildDeckIndex(view.text), buildDeckIndex(now)];
	const i = edit ? a.units.findLastIndex((u) => u.from <= edit.from) : -1;
	const mine = i < 0 ? '' : unitText(a, i).trim();
	const from = mine && view.text.indexOf(mine, a.units[i].from);
	const to = mine && slideIn(view, now, i);
	if (!edit || from === '' || to === '' || to === null || unitText(b, to).trim() !== mine || edit.from < from || edit.to > from + mine.length) return null;
	const by = now.indexOf(mine, b.units[to].from) - from;
	return { from: edit.from + by, to: edit.to + by, insert: edit.insert };
}

/** The change that made `next` from `on`, where it goes in the newest text. Without a `view` the text is from before the session,
 *  or older than anything on screen: the words around the change say where it goes. */
export const editWhereItIs = (view: View | null | undefined, on: string, now: string, next: string): Span | null => (view ? onMovedSlide(view, now, next) : rebase(on, next, now));

/** Whether going from `a` to `b` takes out and puts in the same words as going from `c` to `d`. */
function sameEdit(a: string, b: string, c: string, d: string): boolean {
	const [x, y] = [editOf(a, b), editOf(c, d)];
	return x?.insert === y?.insert && a.slice(x?.from, x?.to ?? 0) === c.slice(y?.from, y?.to ?? 0);
}

/** Whether a write overwrites only what was on screen. `on` to `seen` is the write as its author saw it, `now` to `next` the
 *  same write on the newest text. Front matter goes by key (`keys`, deck-reset.ts), so a co-editor's new row beside mine is no
 *  clash. */
export function overwritesUnseen(keys: (source: string) => Map<string, string>, on: string, seen: string, now: string, next: string): boolean {
	const [a, b, c, d] = [on, seen, now, next].map(keys);
	const at = (m: Map<string, string>, k: string) => m.get(k) ?? '';
	if ([...new Set([...c.keys(), ...d.keys()])].some((k) => at(c, k) !== at(d, k) && at(a, k) !== at(c, k) && !sameEdit(at(a, k), at(b, k), at(c, k), at(d, k)))) return true;
	const body = stripFrontMatter(now);
	return body !== stripFrontMatter(next) && !sameEdit(stripFrontMatter(on), stripFrontMatter(seen), body, stripFrontMatter(next));
}

/** `now` with the terms this person changed, added or removed since `on`. Null when a co-editor changed the same term. */
export function mergeTerms(now: string, on: string, entries: Iterable<[string, TermEntry]>): string | null {
	const read = (e?: TermEntry) => JSON.stringify([e?.expansion, e?.pronounce, e?.definition]);
	const [was, mine, merged] = [new Map<string, TermEntry>(termEntries(on)), new Map(entries), new Map<string, TermEntry>(termEntries(now))];
	for (const term of new Set([...was.keys(), ...mine.keys()])) {
		const next = mine.get(term);
		if (read(next) === read(was.get(term)) || read(next) === read(merged.get(term))) continue;
		if (read(merged.get(term)) !== read(was.get(term))) return null;
		if (next) merged.set(term, next);
		else merged.delete(term);
	}
	return setFrontMatterTerms(now, merged);
}
