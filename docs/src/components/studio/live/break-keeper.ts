// What two slide changes made at once can still leave, once each owns whole lines (slide-edits.ts): both leaned on the same break,
// or a word was typed in a slide someone took out. Every browser gets the same text, so exactly one may put it right, or it is put
// right twice: the one whose slide, word or change it is. That is never typing someone else is doing, and no undo step of mine.

import * as Y from 'yjs';
import { buildDeckIndex } from '@/lib/deck-outline';
import { isWhole } from './changes';
import type { Range } from './left-behind';
import { BREAK } from './slide-edits';
import type { Span } from './text-edits';

/** Places of my own slide changes to look after: a clash with one arrives within moments, or as a dropped connection returns. */
const MAX_PLACES = 50;

const isBreak = /^---[ \t]*$/m;
/** A break, before anything else. */
const breakFirst = /^\s*---[ \t]*(\n|$)/;
const hasHeading = /^ {0,3}#{1,6} /m;
/** Where a slide starts: its heading, or the settings above it. */
const slideStart = /^ {0,3}(#{1,6} |<!-- @meta)/m;
const cut = (text: string, ranges: readonly Range[]) => ranges.reduceRight((t, { from, to }) => t.slice(0, from) + t.slice(to), text);
const lastLine = (text: string) => text.trimEnd().split('\n').at(-1) ?? '';
/** A `---` in a code block is no break, as the deck's own reader knows. */
const lastSlide = (text: string) => text.slice(buildDeckIndex(text).units.at(-1)?.start ?? 0);
/** The line breaks missing for a blank line between `above` and `below`. */
const blankLine = (above: string, below: string) => {
	const has = `${/\s*$/.exec(above)?.[0]}${/^\s*/.exec(below)?.[0]}`.split('\n').length - 1;
	return above.trim() && below.trim() ? '\n'.repeat(Math.max(0, 2 - has)) : '';
};

/** A break to go right after `text`. */
const breakAfter = (text: string) => (text.endsWith('\n') ? BREAK : `\n${BREAK}`);
/** The same at the end of my slide, in front of its last line break: at the very end, letters that are gone would come between. */
const breakUnder = (to: number, text: string): Span[] => {
	const at = text.endsWith('\n') ? to - 1 : to;
	return [{ from: at, to: at, insert: at < to ? '\n\n---\n' : `\n${BREAK}` }];
};

/** Makes `edits` in the shared text, one after the other. */
export function applyEdits(ytext: Y.Text, edits: readonly Span[]): void {
	for (const { from, to, insert } of edits) {
		if (to > from) ytext.delete(from, to - from);
		if (insert) ytext.insert(from, insert);
	}
}

/** What a change took out and put in, on one side of what it left. */
type Side = { gone: string; put: string };

/** Whether the `length` characters at `from` have a break, or an end of the deck, on both sides. */
const standsAlone = (text: string, from: number, length: number) => endsInBreak(text.slice(0, from)) && startsInBreak(text.slice(from + length));
/** `text` without the blank lines and breaks around it, and where that starts. */
const within = (text: string) => {
	const lines = text.split('\n');
	const empty = (line: string | undefined) => line !== undefined && (!line.trim() || isBreak.test(line));
	let [first, last] = [0, lines.length];
	while (empty(lines[first])) first++;
	while (last > first && empty(lines[last - 1])) last--;
	const slide = lines.slice(first, last).join('\n');
	return { from: lines.slice(0, first).join('\n').length + (first ? 1 : 0) + slide.length - slide.trimStart().length, slide: slide.trim() };
};
const endsInBreak = (text: string) => !text.trim() || isBreak.test(lastLine(text));
const startsInBreak = (text: string) => !text.trim() || breakFirst.test(text);

/** Where in the new text `delta` took a break out and put nothing in. */
function takenOut(delta: Y.YTextEvent['delta'], before: string): number[] {
	let [at, was] = [0, 0];
	return delta.flatMap((d, i) => {
		const here = at;
		const gone = d.delete ? before.slice(was, was + d.delete) : '';
		was += d.retain ?? d.delete ?? 0;
		at += d.retain ?? (typeof d.insert === 'string' ? d.insert.length : 0);
		return isBreak.test(gone) && delta[i - 1]?.insert === undefined && delta[i + 1]?.insert === undefined ? [here] : [];
	});
}

/** Runs `write` once, when the change that is coming in is done. `once` alone can run it twice: a write waiting before it ends in
 *  the same event, and the second time its places are old. */
export function afterChange(doc: Y.Doc, write: () => void): void {
	let done = false;
	doc.once('afterAllTransactions', () => {
		if (done) return;
		done = true;
		write();
	});
}

/** `delta`, with `taken`, ranges of the new text, taken out too. */
function withoutTaken(delta: Y.YTextEvent['delta'], taken: readonly Range[]): Y.YTextEvent['delta'] {
	if (!taken.length) return delta;
	let at = 0;
	const out: Y.YTextEvent['delta'] = [];
	for (const d of delta) {
		const size = d.retain ?? (typeof d.insert === 'string' ? d.insert.length : 0);
		const text = typeof d.insert === 'string' ? d.insert : null;
		if (d.delete) out.push(d);
		for (let from = at; from < at + size; ) {
			const inside = taken.find((x) => x.from <= from && from < x.to);
			const to = Math.min(at + size, inside?.to ?? taken.find((x) => x.from > from)?.from ?? at + size);
			if (!inside) out.push(text === null ? { retain: to - from } : { insert: text.slice(from - at, to - at) });
			else if (text === null) out.push({ delete: to - from });
			from = to;
		}
		at += size;
	}
	return out;
}

export class BreakKeeper {
	/** `clock`: how much I had written, that change included. */
	private places: { at: Y.RelativePosition; clock: number }[] = [];
	/** The whole slides I took out, moved or wrote anew: Undo and Redo can bring them back. */
	private slides: string[] = [];
	private text: string;
	private both = false;
	private lump = false;
	/** How much of what I wrote the sender of a lump had. */
	private had = 0;
	private taken: readonly Range[] = [];
	/** `mayWrite`: someone who only views leaves the text alone, also what they wrote before. `isUndo`: whether a change of mine with
	 *  this origin is an Undo or a Redo. */
	constructor(
		private readonly ytext: Y.Text,
		private readonly mayWrite = () => true,
		private readonly isUndo: (origin: unknown) => boolean = () => false,
	) {
		this.text = ytext.toString();
	}

	/** An update is about to come in. One change names every letter its sender took out, also those that are gone here: then we both
	 *  took out the same slide, neither having heard of the other. Someone who had heard took out only what was left. All someone
	 *  has, at once, says nothing of the kind: what they did is one lump, and two changes of theirs would look like one around a
	 *  slide of mine. Then only a missing blank line, or a slide right under a line of another one, is put right. `changes.ts` keeps that rare. */
	hears(update: Uint8Array): void {
		const { store } = this.ytext.doc as Y.Doc;
		const { ds, structs } = Y.decodeUpdate(update);
		this.lump = isWhole(update, this.ytext.doc as Y.Doc);
		const mine = this.ytext.doc?.clientID;
		this.had = structs.reduce((n, { id, length }) => (id.client === mine ? Math.max(n, id.clock + length) : n), 0);
		this.both = [...ds.clients].some(([client, ranges]) =>
			ranges.some(({ clock, len }) => {
				const end = Math.min(clock + len, Y.getState(store, client));
				for (let at = clock; at < end; ) {
					const item = Y.getItem(store, Y.createID(client, at));
					if (item.deleted) return true;
					at = item.id.clock + item.length;
				}
				return false;
			}),
		);
	}

	/** The shared text changed, to `now`. `taken`: words of mine in it that are taken out right after (left-behind.ts). The breaks
	 *  are put right after that, in the text without them, so that no slide is made for them. */
	changed(e: Y.YTextEvent, now: string, taken: readonly Range[] = []): void {
		const before = this.text;
		this.text = now;
		this.taken = [...taken].sort((a, b) => a.from - b.from);
		const text = cut(now, this.taken);
		const delta = withoutTaken(e.delta, this.taken);
		const found = e.transaction.local ? this.mine(e, before, text) : this.lump ? this.blanks([], before, text) : [...this.around(delta, before, text), ...this.blanks(delta, before, text), ...this.runsOn(delta, text)];
		this.both = false;
		// One break for each gap: the slide above and the one below can both ask for it.
		const edits = found.filter((x, i) => !isBreak.test(x.insert) || !found.slice(0, i).some((y) => isBreak.test(y.insert) && !text.slice(Math.min(x.from, y.from), Math.max(x.from, y.from)).trim()));
		if (!edits.length || !this.mayWrite()) return;
		const { doc } = e.transaction;
		afterChange(doc, () => doc.transact(() => applyEdits(this.ytext, edits.sort((a, b) => b.from - a.from)), 'keep-breaks'));
	}

	/** What to put right after a change of mine. Undo and Redo can bring text back right on top of a break that someone's change left
	 *  there: that would be a heading. */
	private mine(e: Y.YTextEvent, before: string, text: string): Span[] {
		const found = this.note(e, before, text);
		if (found.length || !this.isUndo(e.transaction.origin)) return found;
		this.lump = false;
		return this.blanks([], before, text);
	}

	/** Remembers where I put a slide in or took one out. What Undo or Redo brings back can stand next to a slide it was not next to
	 *  before: a whole slide is one again, with a break on both sides. */
	private note({ delta, transaction }: Y.YTextEvent, before: string, text: string): Span[] {
		const back: Span[] = [];
		const out: string[] = [];
		let [at, was] = [0, 0];
		for (const d of delta) {
			if (d.delete) {
				const end = was + d.delete;
				const gone = before.slice(was, end);
				if (isBreak.test(gone)) this.look(at);
				const { slide } = within(gone);
				if (slide && standsAlone(before, was + gone.indexOf(slide), slide.length)) out.push(slide);
			}
			if (typeof d.insert === 'string') {
				if (isBreak.test(d.insert)) this.look(at, at + d.insert.length);
				back.push(...this.broughtIn(d.insert, at, text, this.isUndo(transaction.origin)));
			}
			at += d.retain ?? (typeof d.insert === 'string' ? d.insert.length : 0);
			was += d.retain ?? d.delete ?? 0;
		}
		this.places = this.places.slice(-MAX_PLACES);
		this.slides = [...this.slides, ...out].slice(-MAX_PLACES);
		return back;
	}

	/** Looks after the breaks at these places from now on. */
	private look(...places: number[]): void {
		const { store, clientID } = this.ytext.doc as Y.Doc;
		this.places.push(...places.map((at) => ({ at: Y.createRelativePositionFromTypeIndex(this.ytext, at), clock: Y.getState(store, clientID) })));
	}

	/** What to put right around `insert`, which I put in at `at`. */
	private broughtIn(insert: string, at: number, text: string, undo: boolean): Span[] {
		if (undo) {
			const end = at + insert.length;
			// Text whose slide is gone comes back in lines of its own, not in the title of the next slide.
			const loose = !insert.endsWith('\n') && slideStart.exec(text.slice(end))?.index === 0;
			return [...this.wholeAgain(insert, at, text), ...(loose ? [{ from: end, to: end, insert: '\n\n' }] : [])];
		}
		// The text of a slide, pasted into another one, is no slide: Undo and Redo leave it in there.
		const { from, slide } = within(insert);
		if (slide && !standsAlone(text, at + from, slide.length)) this.slides = this.slides.filter((x) => x !== slide);
		return [];
	}

	/** The breaks missing around `insert`, brought back at `at`, if it is a whole slide of mine. Loose text next to it stays: someone
	 *  typed that in this slide while it was gone. */
	private wholeAgain(insert: string, at: number, text: string): Span[] {
		const { from: skip, slide } = within(insert);
		if (!slide || !this.slides.includes(slide)) return [];
		const from = at + skip;
		const to = from + slide.length;
		const over = text.slice(0, from);
		const next = slideStart.exec(text.slice(to).split(isBreak)[0]);
		const under = next ? to + next.index : to;
		return [
			...(hasHeading.test(over.split(isBreak).at(-1) ?? '') ? [{ from, to: from, insert: breakAfter(over) }] : []),
			...(next ? [{ from: under, to: under, insert: breakAfter(text.slice(0, under)) }] : []),
			// Text right on top of a `---` is a heading.
			...(/^\n---/.test(text.slice(to)) ? [{ from: to, to, insert: '\n' }] : []),
		];
	}

	/** A version of the Studio from before slides owned whole lines takes one line break more, or brings one less, than this one
	 *  counts on: text right on top of a `---` is a heading. */
	private blanks(delta: Y.YTextEvent['delta'], before: string, text: string): Span[] {
		const starts = new Map<number, string>();
		const taken = this.both ? takenOut(delta, before) : [];
		this.places = this.places.filter((place) => {
			const found = Y.createAbsolutePositionFromRelativePosition(place.at, this.ytext.doc as Y.Doc)?.index;
			if (found === undefined) return false;
			const at = found - this.taken.reduce((n, x) => n + Math.max(0, Math.min(found, x.to) - x.from), 0);
			// The first line from here on that says something.
			const line = at + (/^\s*\n/.exec(text.slice(at))?.[0].length ?? 0);
			const start = text.lastIndexOf('\n', line - 1) + 1;
			const end = text.indexOf('\n', start);
			const above = text.slice(0, start);
			if (!above.trim() || isBreak.test(lastLine(above))) return true;
			const here = isBreak.test(text.slice(start, end < 0 ? text.length : end));
			if (here && !/\n[ \t]*\n$/.test(above)) starts.set(start, '\n');
			else if (!here && text.slice(start).trim() && taken.some((x) => x >= at - 1 && x <= start)) starts.set(start, blankLine(above, text.slice(start)).slice(1) + BREAK);
			// Heard as a lump, the change says nothing about its parts. But nobody starts a slide right under a line of another one, and
			// who had not seen my slide yet did not join it to the next.
			else if (this.lump && !here && (/\S[ \t]*\n$/.test(above) || this.had < place.clock) && slideStart.exec(text.slice(start))?.index === 0 && hasHeading.test(lastSlide(above))) starts.set(start, BREAK);
			else return true;
			return false;
		});
		return [...starts].map(([at, insert]) => ({ from: at, to: at, insert }));
	}

	/** A slide someone put right behind a word I had just typed: it starts on a line of its own. */
	private runsOn(delta: Y.YTextEvent['delta'], text: string): Span[] {
		let at = 0;
		return delta.flatMap((d) => {
			const here = at;
			at += d.retain ?? (typeof d.insert === 'string' ? d.insert.length : 0);
			const slide = typeof d.insert === 'string' && /^\s*(#{1,6} |<!--).*\n/.test(d.insert) && !/^\s*\n/.test(d.insert);
			return slide && here > 0 && text[here - 1] !== '\n' && this.isMine(here - 1) ? [{ from: here, to: here, insert: '\n\n' }] : [];
		});
	}

	/** What someone's change left standing between two parts it took out or put in. */
	private around(delta: Y.YTextEvent['delta'], before: string, text: string): Span[] {
		const made: Span[] = [];
		let side: Side = { gone: '', put: '' };
		let above = side;
		let kept: { from: number; to: number } | null = null;
		let [at, was] = [0, 0];
		const close = () => {
			if (kept && (this.both ? above.gone || side.gone || (above.put && side.put) : (above.gone || above.put) && (side.gone || side.put))) made.push(...this.mend(text, kept.from, kept.to, above, side));
		};
		for (const d of delta) {
			if (d.retain && !text.slice(at, at + d.retain).trim()) {
				// Blank lines between two parts it took out say nothing.
				if (side.gone) side.gone += text.slice(at, at + d.retain);
				at += d.retain;
				was += d.retain;
			} else if (d.retain) {
				close();
				above = side;
				side = { gone: '', put: '' };
				kept = { from: at, to: at + d.retain };
				at += d.retain;
				was += d.retain;
			} else if (d.delete) {
				side.gone += before.slice(was, was + d.delete);
				was += d.delete;
			} else if (typeof d.insert === 'string') {
				side.put += d.insert;
				at += d.insert.length;
			}
		}
		close();
		return made;
	}

	private mend(text: string, from: number, to: number, above: Side, below: Side): Span[] {
		const kept = text.slice(from, to);
		// The slide is back, with the break that was missing: the one I brought goes. Nowhere else does a break go: two browsers can
		// both guess so, and slides run together, where an empty slide is seen and gone in one step.
		if (above.put && below.put && breakFirst.test(text.slice(to)) && kept.endsWith(BREAK) && this.isMine(to - 1)) return [{ from: to - BREAK.length, to, insert: '' }];
		if (above.gone && below.gone) return this.between(text, from, to, above, below);
		if (!this.both) return [];
		// We both took out the slide I put this one in the place of, and its break went with theirs.
		const took = (side: Side) => isBreak.test(side.gone) && !isBreak.test(side.put);
		const made = took(above) && hasHeading.test(kept) && !breakFirst.test(kept) ? this.breakAbove(text, from) : [];
		return made.length || !took(below) ? made : this.breakBelow(text, from, to);
	}

	/** What is left where someone took out the text on both sides of it. */
	private between(text: string, from: number, to: number, above: Side, below: Side): Span[] {
		const kept = text.slice(from, to);
		// The first slide went, with the break below it, as I put one in after it: my slide now runs into the next one.
		if (breakFirst.test(kept)) return breakFirst.test(below.gone) && kept.endsWith('\n') ? this.breakBelow(text, from, to) : [];
		if (!kept.trim() || !/\n[ \t]*\n|^---[ \t]*$/m.test(above.gone + below.gone)) return [];
		// A slide I wrote anew, under its heading, while someone took the old one out: mine is a slide of its own.
		if (hasHeading.test(kept)) return [...this.breakAbove(text, from), ...this.breakBelow(text, from, to)];
		// Words of mine in a slide that went. They stay, in lines of their own: not in a heading or a line of the slide next to it.
		const lines = [
			{ from, to: from, insert: this.isMine(from) ? blankLine(text.slice(0, from), kept) : '' },
			{ from: to, to, insert: this.isMine(to - 1) ? blankLine(kept, text.slice(to)) : '' },
		];
		return lines.filter((x) => x.insert);
	}

	/** A break on top of my slide at `from`, when it has none. */
	private breakAbove(text: string, from: number): Span[] {
		const over = text.slice(0, from);
		return over.trim() && !isBreak.test(lastLine(over)) && this.isMine(from) ? [{ from, to: from, insert: breakAfter(over) }] : [];
	}

	/** A break under my slide, which ends at `to`, when it has none. */
	private breakBelow(text: string, from: number, to: number): Span[] {
		const [kept, under] = [text.slice(from, to), text.slice(to)];
		return under.trim() && !breakFirst.test(under) && !isBreak.test(lastLine(kept)) && this.isMine(to - 1) ? breakUnder(to, kept) : [];
	}

	/** Whether this browser wrote the character at `place`. */
	private isMine(place: number): boolean {
		// In the text that still has the words taken out.
		const at = this.taken.reduce((p, x) => (x.from <= p ? p + x.to - x.from : p), place);
		let start = 0;
		for (let item = this.ytext._start; item; item = item.right) {
			if (item.deleted || !item.countable) continue;
			start += item.length;
			if (at < start) return item.id.client === this.ytext.doc?.clientID;
		}
		return false;
	}
}

/** Ends the deck's last line, as a session starts: without that, a word typed at the end and a slide put in after it are at the
 *  same place, and the word can land on that slide. */
export function endLastLine(ytext: Y.Text): void {
	const text = ytext.toString();
	if (text && !text.endsWith('\n')) ytext.doc?.transact(() => ytext.insert(text.length, '\n'), 'keep-breaks');
}
