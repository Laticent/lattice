// Which slide is which, from a deck's text to the next one: a slide moved, put in, taken out, or with other words in it.

import { comments } from '@/lib/slide-directives';
import { type Known, sharedEnd, sharedStart } from './text-carry';

const HEADING = /^#{1,6}\s+(.*)$/m;
const wordsOf = (slide: string) => comments(slide).reduceRight((s, c) => s.slice(0, c.start) + s.slice(c.end), slide).trim();
/** A slide's title: its heading, or its first line that is no comment. */
const titleOf = (words: string) => (HEADING.exec(words)?.[1] ?? words.split('\n', 1)[0]).trim();

/** Whether `now` is `was` with other words in it, and not another slide in its place. */
export function rewritten(was: string, now: string): boolean {
	const [a, b] = [wordsOf(was), wordsOf(now)];
	if (titleOf(a) === titleOf(b)) return true;
	const [short, long] = [Math.min(a.length, b.length), Math.max(a.length, b.length)];
	const start = sharedStart(a, b, short);
	return start + sharedEnd(a, b, short - start) >= long * 0.6;
}
const letters = (slides: string[]) => slides.join('').replace(/\s/g, '');

/** Pairs up the slides of `a` and `b` that read the same, as many as can keep their order. */
function sameSlides(a: string[], b: string[]): [number, number][] {
	const long = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
	for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) long[i][j] = a[i] === b[j] ? long[i + 1][j + 1] + 1 : Math.max(long[i + 1][j], long[i][j + 1]);
	const pairs: [number, number][] = [];
	for (let i = 0, j = 0; i < a.length && j < b.length; ) {
		if (a[i] === b[j]) pairs.push([i++, j++]);
		else if (long[i + 1][j] >= long[i][j + 1]) i++;
		else j++;
	}
	return pairs;
}

/** How many slides read the same at the start, and at the end. `at`: the slide put in or taken out, as its writer knows it:
 *  beside one that reads the same, the text alone can't say which of them it was. */
function sameEnds(a: string[], b: string[], at: number): [number, number] {
	const [long, least] = [a.length > b.length ? a : b, Math.min(a.length, b.length)];
	let start = 0;
	while (start < least && a[start] === b[start]) start++;
	let end = 0;
	while (end < least - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
	const one = start + end === least && long.length === least + 1 && at >= 0 && at < start;
	return one && long.slice(at, start + 1).every((s) => s === long[at]) ? [at, least - at] : [start, end];
}

/** Of the slides `fresh`, in the place of `old`: which of those each one was, -1 for none. */
function reworded(old: string[], fresh: string[]): number[] {
	let next = 0;
	return fresh.map((slide) => {
		const was = old.findIndex((s, n) => n >= next && rewritten(s, slide));
		if (was >= 0) next = was + 1;
		return was;
	});
}

/** For each slide of `b`, the slide of `a` it was: -1 for a new one. Null when slides were cut in two or joined. */
export function matched(a: string[], b: string[], known?: Known): number[] | null {
	const moved = known?.moved;
	// An op on a slide of a `split: headings` deck can cut slides first: its numbers are then of another text.
	if (moved?.length === a.length && moved.every((to, i) => to < 0 || b[to] === a[i])) return b.map((_, j) => moved.indexOf(j));
	const [start, end] = sameEnds(a, b, known?.slide ?? -1);
	const [p, q] = [a.length - end, b.length - end];
	if ((p - start) * (q - start) > 250_000) return null;
	const stayed = sameSlides(a.slice(start, p), b.slice(start, q)).map(([i, j]) => [i + start, j + start]);
	const from = b.map((_, j) => (j < start ? j : j >= q ? j - q + p : -1));
	for (const [i, j] of stayed) from[j] = i;
	moves(a, b, from);
	const taken = new Set(from);
	let [i0, j0] = [start, start];
	for (const [i, j] of [...stayed, [p, q]]) {
		// The slides between two that stayed.
		if (i > i0 && letters(a.slice(i0, i)) === letters(b.slice(j0, j))) return null;
		const old = a.map((_, k) => k).slice(i0, i).filter((k) => !taken.has(k));
		const fresh = b.map((_, k) => k).slice(j0, j).filter((k) => from[k] < 0);
		for (const [k, was] of reworded(old.map((n) => a[n]), fresh.map((n) => b[n])).entries()) from[fresh[k]] = was < 0 ? -1 : old[was];
		[i0, j0] = [i + 1, j + 1];
	}
	return from;
}

/** A slide gone from its place that reads the same in another one was moved there. */
function moves(a: string[], b: string[], from: number[]): void {
	const left = new Set(a.keys());
	for (const i of from) left.delete(i);
	for (const [j, was] of from.entries()) {
		const i = was < 0 && b[j] ? [...left].find((n) => a[n] === b[j]) : undefined;
		if (i === undefined) continue;
		left.delete(i);
		from[j] = i;
	}
}

/** Which slides of `from` stay in place while the others move: the one `mover` names moves when that is enough. */
export function staying(from: number[], mover: number): Set<number> {
	const kept = from.filter((i) => i >= 0);
	const up = (all: number[]) => all.every((x, k) => !k || x > all[k - 1]);
	if (up(kept)) return new Set(kept);
	const rest = kept.filter((i) => i !== from[mover]);
	if (up(rest)) return new Set(rest);
	const best: number[][] = [];
	kept.forEach((x, k) => {
		const before = best.filter((_, n) => kept[n] < x).reduce<number[]>((a, b) => (b.length > a.length ? b : a), []);
		best[k] = [...before, x];
	});
	return new Set(best.reduce((a, b) => (b.length > a.length ? b : a), []));
}
