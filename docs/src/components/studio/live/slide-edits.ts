// Slides put into the shared text and taken out of it. A slide owns whole lines: its text, and the break that sets it apart from
// the slide above. Putting a slide in, taking one out and moving one changes exactly those lines, and leans on no letter or line
// break of another slide. A smallest change does lean on them: "alpha" moved below "gamma" borrows its last "a", and is "alph"
// once someone else deletes "gamma" (#4823).
//
// The first slide has no break above it, so it goes with the one below. `BreakKeeper` (break-keeper.ts) covers what that leaves open.

import { buildDeckIndex, type DeckIndex, updateDeckIndex } from '@/lib/deck-outline';
import type { Known } from './live-store';
import { editOf, type Span, sharedEnd, sharedStart } from './text-edits';

/** One edit, and the text it leaves. */
export type Step = { edit: Span; text: string };

/** Where a slide's text starts and ends, and the start of the line after it. */
type Lines = { from: number; to: number; next: number };

function linesOf(text: string, { units, seps }: DeckIndex): Lines[] {
	return units.map(({ start, end }, i) => {
		const slide = text.slice(start, end);
		const from = start + (slide.trim() ? slide.length - slide.trimStart().length : 0);
		const to = from + slide.trim().length;
		const line = text.indexOf('\n', to);
		const last = seps.find((x) => x.index >= to)?.index ?? text.length;
		// An empty slide has no line of its own: the blank line above the next break is that break's.
		if (from === to && i + 1 < units.length) {
			const over = seps.findLast((x) => x.index < last);
			const at = Math.max(over ? over.index + over.length : 0, text[last - 1] === '\n' ? last - 1 : last);
			return { from: at, to: at, next: at };
		}
		return { from, to, next: i + 1 < units.length || line >= 0 ? Math.min(line < 0 ? text.length : line + 1, last) : text.length };
	});
}

/** The break a slide brings along. */
export const BREAK = '\n---\n\n';

/** Edits made one after the other, each on the text the ones before it left. */
class Steps {
	readonly made: Step[] = [];
	private index: DeckIndex | undefined;
	constructor(public text: string) {}
	lines(): Lines[] {
		this.index = updateDeckIndex(this.index, this.text);
		return linesOf(this.text, this.index);
	}
	edit(from: number, to: number, insert: string): void {
		if (from === to && !insert) return;
		this.text = this.text.slice(0, from) + insert + this.text.slice(to);
		this.made.push({ edit: { from, to, insert }, text: this.text });
	}
	/** Takes slide `i` out. The first one goes with the break below it: it has none above. Returns that break. */
	take(i: number): string {
		const all = this.lines();
		const { from, next } = all[i];
		const gap = i ? this.text.slice(all[i - 1].next, from) : this.text.slice(next, all[1]?.from ?? next);
		// Text right on top of a break makes it a heading.
		if (i) this.edit(all[i - 1].next, next, this.text.startsWith('---', next) ? '\n' : '');
		else this.edit(from, all[1]?.from ?? next, '');
		return gap;
	}
	/** Puts a slide in as number `i`, with a break of its own. False when there is no such place. */
	put(i: number, body: string, gap: string): boolean {
		const all = this.lines();
		if (i > all.length) return false;
		const at = i ? all[i - 1].next : (all[0]?.from ?? 0);
		const under = this.text.startsWith('---', at) ? '\n' : '';
		// The deck's last line may not end in a line break.
		if (!i) this.edit(at, at, `${body}\n${gap}`);
		else if (this.text[at - 1] === '\n') this.edit(at, at, `${gap}${body}\n${under}`);
		else this.edit(at, at, `\n${gap}${body}`);
		return true;
	}
	/** Makes what still differs read as in `next`, which has the same slides in the same order: words inside a slide, and the blank
	 *  lines around each break. False when it can't. */
	fit(next: string): boolean {
		const [mine, theirs] = [this.lines(), linesOf(next, buildDeckIndex(next))];
		if (mine.length !== theirs.length) return false;
		const swap = (at: number, was: string, now: string) => {
			const e = editOf(was, now);
			if (e) this.edit(at + e.from, at + e.to, e.insert);
		};
		const gap = (text: string, all: Lines[], i: number): [number, string] => [i ? all[i - 1].to : 0, text.slice(i ? all[i - 1].to : 0, all[i]?.from ?? text.length)];
		// From the last to the first, so the places before stay.
		for (let i = mine.length; i >= 0; i--) {
			const [[at, was], [, now]] = [gap(this.text, mine, i), gap(next, theirs, i)];
			const [a, b] = [was.split('---'), now.split('---')];
			if (i > 0 && i < mine.length && a.length === 2 && b.length === 2) {
				// Each side of the break on its own: the break itself stays.
				swap(at + a[0].length + 3, a[1], b[1]);
				swap(at, a[0], b[0]);
			} else swap(at, was, now);
			if (i) swap(mine[i - 1].from, this.text.slice(mine[i - 1].from, mine[i - 1].to), next.slice(theirs[i - 1].from, theirs[i - 1].to));
		}
		return this.text === next;
	}
}

const heading = (slide: string) => /^#+ .*/m.exec(slide)?.[0] ?? '';
/** Whether `now` is `was` with other words in it, and not another slide in its place. */
function rewritten(was: string, now: string): boolean {
	if (heading(was) && heading(was) === heading(now)) return true;
	const short = Math.min(was.length, now.length);
	const start = sharedStart(was, now, short);
	return start + sharedEnd(was, now, short - start) >= short / 2;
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
function matched(a: string[], b: string[], known?: Known): number[] | null {
	const moved = known?.moved;
	// An op on a slide of a `split: headings` deck can cut slides first: its numbers are then of another text.
	if (moved?.length === a.length && moved.every((to, i) => to < 0 || b[to] === a[i])) return b.map((_, j) => moved.indexOf(j));
	const [start, end] = sameEnds(a, b, known?.slide ?? -1);
	const [p, q] = [a.length - end, b.length - end];
	if ((p - start) * (q - start) > 250_000) return null;
	const from = b.map((_, j) => (j < start ? j : j - q + p));
	const stayed = sameSlides(a.slice(start, p), b.slice(start, q)).map(([i, j]) => [i + start, j + start]);
	let [i0, j0] = [start, start];
	for (const [i, j] of [...stayed, [p, q]]) {
		// The slides between two that stayed.
		const [old, fresh] = [a.slice(i0, i), b.slice(j0, j)];
		if (old.length && letters(old) === letters(fresh)) return null;
		for (const [k, was] of reworded(old, fresh).entries()) from[j0 + k] = was < 0 ? -1 : i0 + was;
		if (j < q) from[j] = i;
		[i0, j0] = [i + 1, j + 1];
	}
	return from;
}

/** Which slides of `from` stay in place while the others move: the one `mover` names moves when that is enough. */
function staying(from: number[], mover: number): Set<number> {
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

/**
 * From `text` to `next`, slide by slide: the slides it takes out, those it puts in, then the words it changes inside the others.
 * Null when it cuts a slide in two, joins two, or leaves none in place. `known`: which slide it was, as its writer knows it. Of
 * two slides that read the same, the text alone can't say.
 */
export function slideSteps(text: string, next: string, known?: Known): Step[] | null {
	const [a, b] = [text, next].map((t) => linesOf(t, buildDeckIndex(t)).map((x) => t.slice(x.from, x.to)));
	const from = matched(a, b, known);
	const stay = from && staying(from, known?.slide ?? -1);
	if (!from || !stay?.size) return null;
	const steps = new Steps(text);
	const gaps = new Map<number, string>();
	for (let i = a.length - 1; i >= 0; i--) if (!stay.has(i)) gaps.set(i, steps.take(i));
	// An open code block can swallow the slides below it once it moves above them.
	for (const [j, i] of from.entries()) if (!stay.has(i) && !steps.put(j, b[j], gaps.get(i) ?? BREAK)) return null;
	return steps.fit(next) ? steps.made : null;
}
