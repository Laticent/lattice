// Words of mine that someone else's delete left behind. I add words to a slide while they delete it, and neither has heard of
// the other yet: a moment on a good network, minutes when a connection dropped. The shared text keeps both edits, so my words
// stay without their slide, on the slide next to it. They are taken back out there, by the browser that typed them, and wait
// in the slide panel (waiting-words.ts) until I put them somewhere.
//
// Whoever deletes a slide takes out every letter they see of it. Each browser says how much of the others' typing it has
// (`seen`), so letters that outlive the rest of their slide, and that someone did not have yet, are ones the delete missed.

import type * as Y from 'yjs';
import { buildDeckIndex } from '@/lib/deck-outline';
import { slideNote } from '../../../../../lib/core/slide-notes.mjs';
import { fenceRanges, notesOf } from '../../../lib/slide-directives';
import type { WordsField } from '../waiting-words';
import type { Delta } from './text-carry';

export type Range = { from: number; to: number };
/** For each browser, by its Yjs client id, how many of each other browser's changes it has. */
export type Seen = ReadonlyMap<number, Readonly<Record<string, number>>>;
/** Letters of one browser that a slide change of its own put in, by their Yjs clocks: `from` up to `to`. A slide it moved, not words. */
export type Put = { client: number; from: number; to: number };
/** A slide deleted around my words: the slide without them, the words, and where their letters are in the text now. */
export type LeftBehind = { slide: string; words: { field: WordsField; text: string; was: string }[]; now: Range[] };

/** Where the letters are that the slides put in at `added` stand next to, by their ids: whoever put one in had those letters, though
 *  they may say so only after their change. */
function besideNew(ytext: Y.Text, added: readonly Range[]): number[] {
	const ids: Y.ID[] = [];
	const items: { id: Y.ID; length: number; at: number }[] = [];
	let at = 0;
	for (let item = ytext._start; item && added.length; item = item.right) {
		if (item.deleted || !item.countable) continue;
		items.push({ id: item.id, length: item.length, at });
		if (added.some((a) => a.from < at + item.length && a.to > at)) for (const id of [item.origin, item.rightOrigin]) if (id && id.client !== item.id.client) ids.push(id);
		at += item.length;
	}
	return ids.flatMap((id) => items.filter((x) => x.id.client === id.client && x.id.clock <= id.clock && id.clock < x.id.clock + x.length).map((x) => x.at + id.clock - x.id.clock));
}

/** The letters from `from` to `to` of `ytext` that some browser had not received, each run with who typed it. */
function unseenIn(ytext: Y.Text, { from, to }: Range, seen: Seen, had: readonly number[]): (Range & { by: number; clock: number })[] {
	const out: (Range & { by: number; clock: number })[] = [];
	let at = 0;
	for (let item = ytext._start; item && at < to; item = item.right) {
		if (item.deleted || !item.countable) continue;
		const by = item.id.client;
		// Letters a browser does not have yet are its writer's newest: the end of the item.
		let has = Number.POSITIVE_INFINITY;
		for (const [who, clocks] of seen) if (who !== by) has = Math.min(has, clocks[by] ?? 0);
		const start = Math.max(from, at + Math.max(0, Math.min(item.length, has - item.id.clock)));
		const end = Math.min(to, at + item.length);
		if (start < end && !had.some((x) => x >= start && x < end)) out.push({ from: start, to: end, by, clock: item.id.clock + start - at });
		at += item.length;
	}
	return out;
}

const cut = (text: string, ranges: readonly Range[]) => ranges.reduceRight((t, { from, to }) => t.slice(0, from) + t.slice(to), text);

/** What `mine`, ranges of `slide`, say: a note as a whole, and any other text in whole lines, from the first of my lines to the
 *  last, with their indentation and what is between them. */
function wordsIn(slide: string, mine: readonly Range[]): LeftBehind['words'] {
	const before = cut(slide, mine);
	const notes = notesOf(slide);
	const says = (all: readonly Range[]) => all.some((m) => slide.slice(m.from, m.to).trim());
	const fields = new Set(notes.filter((n) => says(mine.map((m) => ({ from: Math.max(m.from, n.from), to: Math.min(m.to, n.to) })).filter((m) => m.from < m.to))).map((n) => n.field));
	const lines: { is: string; was: string; mine: boolean }[] = [];
	let at = 0;
	let noted = false;
	for (const line of slide.split('\n')) {
		const to = at + line.length;
		const within = (all: readonly Range[]) => all.map((x) => ({ from: Math.max(x.from, at), to: Math.min(x.to, to) })).filter((x) => x.from < x.to);
		// My letters on this line that no note holds.
		const typed = within(mine).flatMap((m) => notes.reduce<Range[]>((left, n) => left.flatMap((x) => [{ from: x.from, to: Math.min(x.to, n.from) }, { from: Math.max(x.from, n.to), to: x.to }].filter((y) => y.from < y.to)), [m]));
		const without = (all: Range[]) => cut(line, all.map((x) => ({ from: x.from - at, to: x.to - at })).sort((a, b) => a.from - b.from)).trimEnd();
		const is = without(within(notes));
		// A line of notes alone is no line of the text, nor is the blank one after it.
		if (is || !notes.some((n) => n.from <= to && n.to >= at)) {
			if (is || !noted || lines.at(-1)?.is) lines.push({ is, was: without([...within(notes), ...typed]), mine: says(typed) });
			noted = false;
		} else noted = true;
		at = to + 1;
	}
	const body = lines.slice(lines.findIndex((x) => x.mine), lines.findLastIndex((x) => x.mine) + 1);
	const read = (of: 'is' | 'was') => body.map((x) => x[of]).join('\n');
	return [...(body.length ? [{ field: 'text' as const, text: read('is'), was: read('was').replace(/^\s*\n|\s+$/g, '') }] : []), ...[...fields].map((field) => ({ field, text: slideNote(slide, field), was: slideNote(before, field) }))];
}

/** Whether `letters` of mine in `slide` are a slide I put in, moved or wrote anew, not words in someone's: they hold its end or its
 *  title. A subheading further down is words, and so is a line of code that looks like either. */
function holdsASlide(slide: string, letters: readonly Range[]): boolean {
	const text = fenceRanges(slide).reduce((t, [from, to]) => t.slice(0, from) + ' '.repeat(to - from) + t.slice(to), slide);
	const top = text.length - text.trimStart().length;
	return letters.some((x) => /^---$|^ {0,3}(# |<!-- @meta)/m.test(text.slice(x.from, x.to)) || (x.from <= top && x.to > top && /^#{1,6} /.test(text.slice(top, x.to))));
}

/** The slides that someone else's change `delta` to the text `before` deleted around words of mine. `mine`: this
 *  browser's Yjs client ids, the one it has now and those from before a reload. `seen` says what the others have. `put`: what my own
 *  slide changes put in. */
export function leftBehind(before: string, delta: Delta, ytext: Y.Text, mine: ReadonlySet<number>, seen: Seen, put: readonly Put[] = []): LeftBehind[] {
	const gone: Range[] = [];
	// What stays of `before`, and where it is now.
	const stays: (Range & { now: number })[] = [];
	/** What the change put in, where it is now. */
	const added: Range[] = [];
	let [was, now] = [0, 0];
	const stay = (n: number) => {
		if (n > 0) stays.push({ from: was, to: was + n, now });
		was += n;
		now += n;
	};
	for (const op of delta) {
		if (op.retain) stay(op.retain);
		else if (op.delete) {
			gone.push({ from: was, to: was + op.delete });
			was += op.delete;
		} else if (typeof op.insert === 'string') {
			added.push({ from: now, to: now + op.insert.length });
			now += op.insert.length;
		} else if (typeof op.insert === 'number') now += op.insert; // letters that are no part of the change (left-behind-watch.ts)
	}
	// A slide goes with a separator or its heading, never a letter at a time.
	if (!gone.some(({ from, to }) => to - from > 1 && /---|#/.test(before.slice(from, to)))) return [];
	stay(before.length - was);
	// Typed text is another matter: they can have typed it beside letters that came in after their delete.
	const had = besideNew(ytext, added.filter((a) => /---|#/.test(ytext.toString().slice(a.from, a.to))));
	const { units } = buildDeckIndex(before);
	/** The separator deleted with the slide from `start` to `end` can be further on: past a slide the other person had not seen,
	 *  or one they moved. Whoever cleared a slide and deleted another looks the same: then my words wait, though their slide is there. */
	const tookFar = (start: number, end: number) => {
		const cuts = gone.filter((g) => g.from < end && g.to > start);
		const [first, last] = [cuts[0], cuts.at(-1)];
		if (!first || !last) return false;
		return [gone[gone.indexOf(first) - 1], gone[gone.indexOf(last) + 1]].some((g) => g && before.slice(g.from, g.to).includes('---'));
	};
	/** Whether the same change put the slide `text` in somewhere else: it was moved, whatever became of its separators. `text` lacks
	 *  what I typed over, so most of the other slide, in the same order, is enough. */
	const moved = (text: string) => {
		const after = ytext.toString();
		const slides = (t: string) => buildDeckIndex(t).units.map((u) => ({ ...u, slide: t.slice(u.start, u.end).trim() }));
		// Also as they put it in: a word of mine on top of its `---` makes that a heading, and no slide starts there.
		const theirs = [...slides(after).filter((u) => added.some((a) => a.from < u.end && a.to > u.start)), ...added.flatMap((a) => slides(`\n${after.slice(a.from, a.to)}`))];
		const title = text.split('\n')[0];
		return theirs.some(({ slide }) => {
			// What I typed over can be most of it: then its first line, the title, says which slide it is.
			if (text.length * 2 < slide.length && title !== slide.split('\n')[0]) return false;
			let at = 0;
			for (const letter of slide) if (text.startsWith(letter, at)) at += letter.length;
			return at === text.length;
		});
	};
	const took = (from: number, to: number) => gone.some((g) => g.from < to && g.to > from && before.slice(Math.max(g.from, from), Math.min(g.to, to)).includes('---'));
	return units.flatMap(({ start, end }, i) => {
		const left = stays.flatMap((s) => {
			const [from, to] = [Math.max(s.from, start), Math.min(s.to, end)];
			return from < to ? [{ from, to, now: s.now + from - s.from }] : [];
		});
		const size = left.reduce((n, x) => n + x.to - x.from, 0);
		if (!size || size === end - start) return [];
		const letters: Range[] = [];
		const places: Range[] = [];
		for (const x of left) {
			const runs = unseenIn(ytext, { from: x.now, to: x.now + x.to - x.from }, seen, had);
			// Any other letter that stays was left there on purpose: the slide was joined to another, not deleted.
			if (cut(ytext.toString().slice(x.now, x.now + x.to - x.from), runs.map((r) => ({ from: r.from - x.now, to: r.to - x.now }))).trim()) return [];
			for (const r of runs) {
				if (!mine.has(r.by)) continue;
				// A slide I moved or added is no words, whatever its title looks like: in my box, it would be gone for everyone else.
				if (put.some((p) => p.client === r.by && p.from < r.clock + r.to - r.from && p.to > r.clock && /[\p{L}\p{N}]/u.test(ytext.toString().slice(r.from + Math.max(0, p.from - r.clock), Math.min(r.to, r.from + p.to - r.clock))))) return [];
				places.push({ from: r.from, to: r.to });
				letters.push({ from: r.from - x.now + x.from - start, to: r.to - x.now + x.from - start });
			}
		}
		const slide = before.slice(start, end);
		const theirs = cut(slide, letters);
		// All of it is new: a slide I added or moved here, next to the one they deleted.
		if (!theirs.trim()) return [];
		// Letters that hold a slide's end are a slide I moved, not words, and letters inside a word that stays would split it.
		const text = ytext.toString();
		// Two letters that only met because what was between them went are two words.
		const wasAt = (at: number) => stays.flatMap((s) => (at >= s.now && at < s.now + s.to - s.from ? [s.from + at - s.now] : []))[0];
		const inWord = (at: number) => /[\p{L}\p{N}_]{2}/u.test(text.slice(at - 1, at + 1)) && wasAt(at) === (wasAt(at - 1) ?? Number.NaN) + 1;
		const edges = (at: number) => places.some((x) => x.from === at) !== places.some((x) => x.to === at);
		if (holdsASlide(slide, letters) || places.some((x) => [x.from, x.to].some((at) => edges(at) && inWord(at)))) return [];
		// With both its separators still there the slide is only empty, and the words are where they belong.
		const [above, below] = [units[i - 1]?.end ?? start, units[i + 1]?.start ?? end];
		const split = (from: number, to: number) => before.slice(from, to).includes('---');
		if ((split(above, start) || split(end, below)) && !took(above, start) && !took(end, below) && !tookFar(start, end) && !moved(theirs.trim())) return [];
		const words = wordsIn(slide, letters);
		return words.length ? [{ slide: theirs, words, now: places }] : [];
	});
}
