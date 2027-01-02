// From one text to the next, as the letters that changed. Unsaved typing is kept and merged this way: a letter keeps its place and
// its name in the deck's Yjs doc for as long as nobody deletes it, so two pages that type on one line both keep the line. In the
// Studio's first load, so no Yjs here.

import { trimPatch } from '../filo/patch';

/** At `at`, `out` letters go and `add` comes in. */
export type Step = [at: number, out: number, add: string];
const IDS = 2 ** 50;
/** Who writes a page's letters: a Yjs client id, with others beside it for whole lines (`idFor`). */
export const newPageId = (): number => 3 * IDS + Math.floor(Math.random() * IDS);
/** The id `add` goes in under. Of two pages' letters typed at one place, Yjs puts the lower id first: a whole line stays ahead of
 *  what is typed at the start of the next one, and a line put below the last one stays below what is typed at the end of that. */
export const idFor = (by: number, add: string): number => (by < IDS ? by : add.startsWith('\n') ? by + IDS : add.endsWith('\n') ? by - 2 * IDS : by);
/** The ids of `by`'s own letters. */
export const idsOf = (by: number): number[] => (by < IDS ? [by] : [by - 2 * IDS, by, by + IDS]);
/** The id of the marks left where a whole line of `by`'s went (deck-doc `applyEdit`), ahead of what anyone types there; null for an
 *  id with none beside it. */
export const markId = (by: number): number | null => (by < IDS ? null : by - 3 * IDS);
/** The id that counts `by`'s steps that only take out: a letter that went carries nobody's name, so nothing else says that
 *  such a step is done, and done again it takes out other letters. Null as in `markId`. */
export const cutsId = (by: number): number | null => (by < IDS ? null : by + 2 * IDS);
type Op = ['=' | '-' | '+', string];
/** Above this many cells the LCS table costs more memory than the history it saves; the middle is replaced whole. */
const LCS_CELLS_MAX = 4_000_000;

/** What one `stepsOf` may compare, in pairs of words, and what it has compared. Past it a changed stretch is put in again whole:
 *  a paste never holds the page up. Counted, not timed, so every page makes the same letters. A step found counts too: it is
 *  put into the deck's history one by one. */
const WORK_MAX = 1_000_000;
const STEP_WORK = 2_000;
const newWork = () => ({ left: WORK_MAX, done: new Map<string, Map<string, Step[]>>() });
type Work = ReturnType<typeof newWork>;

/** Letters stay before breaks and spaces do: a break that moves past a letter is the break put in again, not the letter. */
const letters = (x: string): number => 2 * x.trim().length || 1;
/** `diffOf` where the two begin and end differently. */
function middleOf(a: readonly string[], b: readonly string[], worth: (x: string) => number, work?: Work): Op[] {
	const [n, m] = [a.length, b.length];
	const ops: Op[] = [];
	let [i, j] = [0, 0];
	if (n * m && n * m <= (work?.left ?? LCS_CELLS_MAX)) {
		if (work) work.left -= n * m;
		const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
		for (let y = n - 1; y >= 0; y--) for (let x = m - 1; x >= 0; x--) L[y][x] = a[y] === b[x] ? L[y + 1][x + 1] + worth(a[y]) : Math.max(L[y + 1][x], L[y][x + 1]);
		while (i < n && j < m) {
			if (a[i] === b[j]) {
				ops.push(['=', a[i++]]);
				j++;
			} else if (L[i + 1][j] >= L[i][j + 1]) ops.push(['-', a[i++]]);
			else ops.push(['+', b[j++]]);
		}
	}
	for (; i < n; i++) ops.push(['-', a[i]]);
	for (; j < m; j++) ops.push(['+', b[j]]);
	return ops;
}
/** The fewest pieces to take out of `a` and put in to make `b`; `worth`: which of them had better stay. */
export function diffOf(a: readonly string[], b: readonly string[], worth: (x: string) => number = () => 1, work?: Work): Op[] {
	const [n, m] = [a.length, b.length];
	let s = 0;
	while (s < n && s < m && a[s] === b[s]) s++;
	let e = 0;
	while (e < n - s && e < m - s && a[n - 1 - e] === b[m - 1 - e]) e++;
	const same = (part: readonly string[]) => part.map((x): Op => ['=', x]);
	return [...same(a.slice(0, s)), ...middleOf(a.slice(s, n - e), b.slice(s, m - e), worth, work), ...same(a.slice(n - e))];
}

/** Each with the break at its end. */
const linesOf = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** Words, and anything else letter by letter: an emoji is never cut in half. */
const wordsOf = (text: string): string[] => text.match(/[\w\u00c0-\u024f]+|./gsu) ?? [];
const isLowHalf = (text: string, i: number): boolean => (text.charCodeAt(i) & 0xfc00) === 0xdc00;
/** The one stretch where `from` and `to` differ, and what stands there in `to`. */
function span(from: string, to: string): Step {
	const [{ from: at, to: end }] = trimPatch(from, to);
	const [s, e] = [isLowHalf(from, at) || isLowHalf(to, at) ? at - 1 : at, from.length - end];
	const less = isLowHalf(from, from.length - e) || isLowHalf(to, to.length - e) ? e - 1 : e;
	return [s, from.length - less - s, to.slice(s, to.length - less)];
}
/** The steps from `a` to `b`, word by word. A word typed in or cut short keeps its other letters; one written again goes whole. */
function wordSteps(a: string, b: string, work: Work): Step[] {
	const done = work.done.get(a) ?? new Map<string, Step[]>();
	const had = done.get(b);
	if (had) return had;
	const steps: Step[] = [];
	work.done.set(a, done.set(b, steps));
	let at = 0;
	let was = '';
	let add = '';
	const change = () => {
		if (was || add) {
			const [p, out, put] = span(was, add);
			steps.push(out && put ? [at, was.length, add] : [at + p, out, put]);
		}
		at += add.length;
		was = add = '';
	};
	for (const [op, x] of diffOf(wordsOf(a), wordsOf(b), letters, work)) {
		if (op === '-') was += x;
		else if (op === '+') add += x;
		else {
			change();
			at += x.length;
		}
	}
	change();
	work.left -= steps.length * STEP_WORK;
	return steps;
}
const size = (text: string): number => text.replace(/\s/g, '').length;
/** How many letters of `a` are still in `b`. */
const staying = (a: string, b: string, work: Work): number => size(b) + wordSteps(a, b, work).reduce((n, [, , x]) => n - size(x), 0);
/** Above this many pairs of lines, or of letters in them (50 KB over 50 KB), only the same lines are paired. */
const PAIRS_MAX = 2_500;
const ALIKE_MAX = 2_500_000_000;
/** Up to this many pairs of words, any two lines are compared word by word. Above it only two that share enough words are, and only
 *  this many more: a paste over long lines compared each with each, for seconds. */
const WORDS_MAX = 100_000;
type Line = { text: string; size: number; words: number; count: Map<string, number> };
function lineOf(text: string): Line {
	const words = wordsOf(text);
	const count = new Map<string, number>();
	for (const w of words) if (w.trim()) count.set(w, (count.get(w) ?? 0) + 1);
	return { text, size: size(text), words: words.length, count };
}
/** For each of `a` beside each of `b`: the letters of the words that are in both. */
function sharedOf(a: readonly Line[], b: readonly Line[]): number[][] {
	const where = new Map<string, [line: number, times: number][]>();
	for (const [j, { count }] of b.entries()) for (const [w, n] of count) where.set(w, [...(where.get(w) ?? []), [j, n]]);
	return a.map(({ count }) => {
		const row = b.map(() => 0);
		for (const [w, n] of count) for (const [j, k] of where.get(w) ?? []) row[j] += w.length * Math.min(n, k);
		return row;
	});
}
type Pair = [was: string, now: string];
/** Lines `a` beside lines `b`: the same line, or one that changed, side by side; one that went or came beside nothing. */
function pairsOf(a: readonly string[], b: readonly string[], work: Work): Pair[] {
	const [was, now] = [a.map(lineOf), b.map(lineOf)];
	const words = (x: readonly Line[]) => x.reduce((n, l) => n + l.words, 0);
	const few = words(was) * words(now) <= WORDS_MAX;
	const shared = few ? [] : sharedOf(was, now);
	let left = WORDS_MAX;
	/** How much of line `x` is left in line `y`: 0 when they are two lines, not one that changed. */
	const likeness = (x: Line, y: Line, both: number): number => {
		if (x.text === y.text) return 2 * x.size + 1;
		const least = Math.min(x.size, y.size);
		if (!least) return 0;
		const [, out, add] = span(x.text, y.text);
		if (!out || !add) return 2 * least;
		let stay = both;
		if (few || (stay * 2 >= least && (left -= x.words * y.words) >= 0)) stay = staying(x.text, y.text, work);
		return stay * 2 >= least ? 2 * stay : 0;
	};
	const like = was.map((x, i) => now.map((y, j) => likeness(x, y, shared[i]?.[j] ?? 0)));
	const best = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
	for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], like[i][j] && like[i][j] + best[i + 1][j + 1]);
	const pairs: Pair[] = [];
	let [i, j] = [0, 0];
	while (i < a.length || j < b.length) {
		if (i < a.length && j < b.length && like[i][j] && best[i][j] === like[i][j] + best[i + 1][j + 1]) pairs.push([a[i++], b[j++]]);
		else if (j === b.length || (i < a.length && best[i + 1][j] >= best[i][j + 1])) pairs.push([a[i++], '']);
		else pairs.push(['', b[j++]]);
	}
	return pairs;
}
/** The same for a long text: lines with something in them that are in both part it first. */
function linePairs(a: readonly string[], b: readonly string[], work: Work): Pair[] {
	const pairs: Pair[] = [];
	let was: string[] = [];
	let now: string[] = [];
	const part = () => {
		const [x, y] = [was.join(''), now.join('')];
		const lines = was.length * now.length <= PAIRS_MAX && x.length * y.length <= ALIKE_MAX ? pairsOf(was, now, work) : ([[x, ''], ['', y]] as Pair[]);
		// A line parted, or two joined, is no line of the other text: then the words of all of them say more.
		const [, out, add] = x === y ? [0, 0, ''] : span(x, y);
		const stay = out && add && wordsOf(x).length * wordsOf(y).length <= 10 * WORDS_MAX ? staying(x, y, work) : 0;
		const more = stay && stay * 2 >= Math.min(size(x), size(y)) && stay > lines.reduce((n, [a, b]) => n + (a && b ? staying(a, b, work) : 0), 0);
		pairs.push(...(!out || !add || more ? [[x, y] as Pair] : lines));
		was = [];
		now = [];
	};
	for (const [op, x] of diffOf(a, b, letters)) {
		if (op === '=' && x.trim()) {
			part();
			pairs.push([x, x]);
			continue;
		}
		if (op !== '+') was.push(x);
		if (op !== '-') now.push(x);
	}
	part();
	return pairs;
}

/**
 * The steps from `from` to `to`, each on the text the ones before it left. Lines that are in both stay, lines put in or taken out go
 * whole, and inside a line that changed only its letters do. An empty line that is typed on is written again with its break, so
 * what two pages type on one empty line makes two lines.
 */
export function stepsOf(from: string, to: string): Step[] {
	if (from === to) return [];
	// The lines ahead of the change and after it are left out first: a long deck with one letter typed is the common case.
	const [first, cut, put] = span(from, to);
	const start = first && from.lastIndexOf('\n', first - 1) + 1;
	const whole = [from[first + cut - 1], to[first + put.length - 1]].every((c, i) => c === '\n' || first + [cut, put.length][i] === 0);
	const line = whole ? first + cut - 1 : from.indexOf('\n', first + cut);
	const rest = line < 0 && !whole ? 0 : from.length - line - 1;
	const [a, b] = [from, to].map((x) => linesOf(x.slice(start, x.length - rest)));
	const work = newWork();
	const steps: Step[] = [];
	let [at, was, add] = [start, '', ''];
	const lines = () => {
		if (was || add) steps.push([at, was.length, add]);
		at += add.length;
		was = add = '';
	};
	for (const [x, y] of linePairs(a, b, work)) {
		if (!x || !y) {
			was += x;
			add += y;
			continue;
		}
		lines();
		if (x !== y) for (const [p, out, put] of wordSteps(x, y, work)) steps.push([at + p, out, put]);
		at += y.length;
	}
	lines();
	return steps;
}
/** `text` after `step`. */
export const stepped = (text: string, [at, out, add]: Step): string => text.slice(0, at) + add + text.slice(at + out);

/** Which of two typed at one place goes first (`idFor`). */
const rank = (add: string): number => (add.startsWith('\n') ? 2 : add.endsWith('\n') ? 0 : 1);
type Change = { from: number; to: number; add: string };
/** `steps` as changes of the text they start on, in its places. */
function changesOf(steps: readonly Step[]): Change[] {
	let grown = 0;
	return steps.map(([at, out, add]) => {
		const from = at - grown;
		grown += add.length - out;
		return { from, to: from + out, add };
	});
}
/** Where the line of `base` with place `p` in it began, when `there` took that line out: null when it is there. */
function wentAt(base: string, there: readonly Change[], p: number): number | null {
	const from = p && base.lastIndexOf('\n', p - 1) + 1;
	const to = base.indexOf('\n', from) + 1;
	return to && there.some((c) => !c.add.trim() && ((c.from <= from && c.to >= to) || (c.from < from && c.to === to - 1))) ? from : null;
}
/** The letters of `from` to `to` that `there` left, in stretches. */
function stillThere(there: readonly Change[], from: number, to: number): [from: number, to: number][] {
	const edges = [from, ...there.flatMap((c) => [c.from, c.to]).filter((p) => p > from && p < to), to];
	return edges.slice(0, -1).flatMap((p, i) => (edges[i + 1] > p && !there.some((c) => c.from <= p && c.to >= edges[i + 1]) ? [[p, edges[i + 1]] as [number, number]] : []));
}
/** The parts of `text` a line each, with the break they were typed with: behind the line, or ahead of it at the end of the text. */
const typedLines = (text: string): string[] => text.split(text.endsWith('\n') ? /(?<=\n)/ : /(?=\n)/);
const hasWord = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);
/** How much of `a` and `b`, typed at one place, is the same: all of it, or whole lines at the start or the end. No
 *  lines without a word: an empty line between two paragraphs can be the only one. */
export function sameStretch(a: string, b: string): { length: number; from: 'start' | 'end' } {
	if (a === b) return { length: a.length, from: 'start' };
	if (a.endsWith('\n') !== b.endsWith('\n') || (!a.endsWith('\n') && !(a[0] === '\n' && b[0] === '\n'))) return { length: 0, from: 'start' };
	const [x, y] = [typedLines(a), typedLines(b)];
	const run = (i: (n: number, k: number) => number) => {
		let k = 0;
		let length = 0;
		for (; k < Math.min(x.length, y.length) && x[i(x.length, k)] === y[i(y.length, k)]; k++) length += x[i(x.length, k)].length;
		return length;
	};
	const [start, end] = [run((_, k) => k), run((n, k) => n - 1 - k)];
	const [length, from] = start >= end ? [start, 'start' as const] : [end, 'end' as const];
	return { length: hasWord(from === 'start' ? a.slice(0, length) : a.slice(a.length - length)) ? length : 0, from };
}
/** How much of `a` and `b`, typed at one place, is one text, which one side had more of than the other: a page that stood still while
 *  a live session went on, say. Two people can start with the same letters, so it ends with a word, or is long. */
export function oneIsMore(a: string, b: string): number {
	const [less, more] = a.length < b.length ? [a, b] : [b, a];
	return more.startsWith(less) && hasWord(less) && (less.length > 7 || !hasWord(less.slice(-1)) || !hasWord(more[less.length])) ? less.length : 0;
}
/** What `mine` has besides `theirs`, both typed at one place, and whether it goes before `theirs`. */
function besides(mine: string, theirs: string, behind: boolean): { add: string; first: boolean } {
	const more = behind && theirs.startsWith(mine.replace(/\n$/, '')) ? mine.length : oneIsMore(mine, theirs);
	const twice = more ? { length: more, from: 'start' } : sameStretch(mine, theirs);
	if (!twice.length) return { add: mine, first: rank(mine) < rank(theirs) };
	return twice.from === 'start' ? { add: mine.slice(twice.length), first: false } : { add: mine.slice(0, -twice.length), first: true };
}
/** `theirs` and `mine` were both typed on `base`: `theirs` with the steps of `mine`. No letter goes in twice, a line both put in at one
 *  place neither, and what either took out is out. `behind`: `mine` can have the start of a word `theirs` has whole. */
export function bothTyped(base: string, theirs: string, mine: string, behind = false): string {
	if (theirs === mine) return mine;
	const there = changesOf(stepsOf(base, theirs));
	const place = (p: number, first: boolean) =>
		there.reduce((at, { from, to, add }) => (from > p || (from === p && first) ? at : at + add.length - (Math.min(to, p) - from)), p);
	// What is typed on the deck's empty last line has that line to itself: the other's text there, or its taking out the line, is no join.
	const end = base === '' || base.endsWith('\n') ? base.length : -1;
	let own = null as { line: number; ended: boolean } | null; // the last line that went and is there again, for what was typed on it
	let text = theirs;
	let grown = 0;
	const put = (at: number, out: number, add: string) => {
		text = stepped(text, [at + grown, out, add]);
		grown += add.length - out;
	};
	const type = (from: number, typed: string) => {
		const same = there.find((c) => c.from === from && c.add);
		const { add, first } = same ? besides(typed, same.add, behind) : { add: typed, first: false };
		if (!add) return;
		const at = place(from, first);
		const line = add.endsWith('\n') ? null : wentAt(base, there, from);
		const starts = !at || theirs[at - 1] === '\n';
		if (line === null) put(at, 0, from === end && !starts ? `\n${add}` : add);
		else if (own?.line === line) put(own.ended ? at - 1 : at, 0, add);
		else {
			own = { line, ended: at < theirs.length && (starts || theirs[at] !== '\n') };
			put(at, 0, `${starts ? '' : '\n'}${add}${own.ended ? '\n' : ''}`);
		}
	};
	for (const { from, to, add } of changesOf(stepsOf(base, mine))) {
		if (add) type(from, add);
		const last = to === end && there.some((c) => c.from === end) ? to - 1 : to;
		for (const [p, next] of stillThere(there, from, last)) put(place(p, false), next - p, '');
	}
	return text;
}
