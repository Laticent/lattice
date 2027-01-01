// The deck of a live session, in which a slide keeps its identity (#4759).
//
// Every slide's letters stand behind a marker with an id, all in one shared text. The ORDER in that text means nothing: a
// slide's place in the deck, whether it is deleted, and whether it goes on from another one without a break are notes under
// its id, and the last writer wins. So a move changes a note and touches no letter, and what someone else types in that slide
// goes with it. The Markdown everybody sees, saves and exports is put together from this (`toString`).
//
// Two rules hold. After an edit on this side, the Markdown is exactly the text its writer meant, blank lines included. And two
// copies that got the same changes, in any order, read the same.

import * as Y from 'yjs';
import { buildDeckIndex, type DeckIndex, updateDeckIndex } from '@/lib/deck-outline';
import { stripFrontMatter } from '@/lib/front-matter';
import { keyBetween } from './slide-key';
import { matched, rewritten, staying } from './slide-match';
import { applied, type Change, lineEdits, type Place, stepsBetween } from './slide-steps';
import { editOf, type Known, type Span } from './text-carry';

/** A slide's marker. `under`: the slide it was cut from. `brk`: its break as written, when it is not `---`. `fm`: the front matter,
 *  which is no slide. `fresh`: a new slide, which shows once its author's words are in (`live`). */
type Mark = { id: string; key: string; under?: string; brk?: string; tight?: true; fm?: true; fresh?: true };
/** Letters one browser wrote in one go. */
type Run = { client: number; clock: number; len: number; text: string };
/** A slide as stored. `at`: where its letters start in the shared text. */
type Slide = Mark & { at: number; text: string; runs?: Run[]; notes: number };
/** A slide as it stands in the Markdown. Before its letters stand `pad`, `brk` and `lead`, which are in nobody's letters. */
type Shown = { slide: Slide; from: number; to: number; pad: number; brk: string; lead: number };
type Shape = { text: string; shown: Shown[] };
/** Who deleted a slide, and how much they had heard from everybody then. */
type Gone = { by: number; heard: Record<string, number> };
type Note = 'place' | 'under' | 'brk' | 'tight' | 'gone' | 'live';

/** Who made a change: this Source editor, this Studio otherwise, or someone else. */
export type By = 'editor' | 'studio' | 'theirs';
export type SlideEvent = Change & { by: By };

/** Marks and changes of the slides themselves: Undo takes back what a person did with a slide, never the marker under it. */
const MARKS = 'marks';
const BREAK = '---';
const startOf = (x: Shown) => x.from - x.lead - x.brk.length;
/** Whether the text from letter `at` of a slide to `to` in the Markdown holds all its words. */
const coversAll = ({ slide, from }: Shown, at: number, to: number) => !!slide.text.trim() && !slide.text.slice(0, at).trim() && to >= from + slide.text.trimEnd().length;

/** Where the front matter of a deck ends, and its breaks below that: their place, and their text. */
function breaksOf({ source, seps }: DeckIndex): { end: number; breaks: { at: number; brk: string }[] } {
	const rest = source.length - stripFrontMatter(source).length;
	// Whole lines: a front matter closed by more than three dashes ends in the middle of one.
	const end = rest && source[rest - 1] !== '\n' ? source.indexOf('\n', rest) + 1 || source.length : rest;
	const below = seps.filter((s) => s.index >= end);
	return { end, breaks: below.map((s) => ({ at: s.index, brk: source.slice(s.index, s.index + s.length).replace(/\n$/, '') })) };
}
/** The words of each slide with the blank lines around them. Blank lines above the first break are no slide. */
function bodiesOf(deck: DeckIndex): { from: number; to: number }[] {
	const { end, breaks } = breaksOf(deck);
	const all = [end, ...breaks.map((b) => b.at + b.brk.length)].map((from, k) => ({ from, to: breaks[k]?.at ?? deck.source.length }));
	return all.slice(all.length - deck.units.length);
}

/** What a slide keeps of the break `brk` that stands above it at `at`. */
function breakMark(text: string, at: number, brk: string): Pick<Mark, 'brk' | 'tight'> {
	return { ...(brk && brk !== BREAK ? { brk } : {}), ...(brk && at > 1 && !/\n[ \t]*\n$/.test(text.slice(Math.max(0, at - 200), at)) ? { tight: true } : {}) };
}

const isMark = (x: unknown): x is Mark => {
	const m = x as Mark | null;
	return !!m && typeof m === 'object' && typeof m.id === 'string' && typeof m.key === 'string';
};
const isGone = (x: unknown): x is Gone => {
	const g = x as Gone | null;
	return !!g && typeof g === 'object' && typeof g.by === 'number' && !!g.heard && typeof g.heard === 'object';
};

export class SlideDoc {
	private readonly letters: Y.Text;
	private readonly notes: Y.Map<unknown>;
	/** Undo of this browser's own changes. A marker stays: someone else's letters can follow it by now. */
	readonly history: Y.UndoManager;
	private made = 0;

	constructor(readonly doc: Y.Doc) {
		this.letters = doc.getText('letters');
		this.notes = doc.getMap('slides');
		this.history = new Y.UndoManager([this.letters, this.notes], { deleteFilter: (item) => !(item.content instanceof Y.ContentEmbed) });
		this.notes.observe(() => this.forget('order'));
		this.letters.observe((e) => !this.own.has(e.transaction) && this.follow(e.delta));
		doc.on('afterTransaction', (tr: Y.Transaction) => this.told(tr));
	}

	/** The end of each key this browser makes. Never 0: there is no room below `a0` for a key after `a`. */
	private get who(): string {
		return `${this.doc.clientID % 1296}1`;
	}

	// ── reading ─────────────────────────────────────────────────────────────
	private slides: Slide[] | undefined;
	private order: Slide[][] | undefined;
	private shape: Shape | undefined;

	private forget(what: 'slides' | 'order' | 'shape'): void {
		this.shape = undefined;
		if (what !== 'shape') this.order = undefined;
		if (what === 'slides') this.slides = this.edits = undefined;
	}

	/** Whether the session's deck has arrived. */
	toString(): string {
		return this.read().text;
	}
	get length(): number {
		return this.read().text.length;
	}

	private stored(): Slide[] {
		if (this.slides) return this.slides;
		const all: Slide[] = [];
		const ids = new Set<string>();
		let at = 0;
		for (let i = this.letters._start; i; i = i.right) {
			if (i.deleted) continue;
			const c = i.content;
			at += i.length;
			if (c instanceof Y.ContentEmbed && isMark(c.embed) && !ids.has(c.embed.id)) {
				ids.add(c.embed.id);
				all.push({ ...c.embed, at, text: '', runs: [], notes: 0 });
			} else if (c instanceof Y.ContentString && all.length) {
				const s = all[all.length - 1];
				s.text += c.str;
				s.runs?.push({ client: i.id.client, clock: i.id.clock, len: i.length, text: c.str });
			}
		}
		this.slides = all;
		return all;
	}
	/** Who wrote its letters, and when. Read again only when a deleted slide needs it. */
	private runsOf(slide: Slide): Run[] {
		if (!slide.runs) {
			const runs: Run[] = [];
			let at = 0;
			for (let i = this.letters._start; i && at < slide.at + slide.text.length; i = i.right) {
				if (i.deleted) continue;
				if (at >= slide.at && i.content instanceof Y.ContentString) runs.push({ client: i.id.client, clock: i.id.clock, len: i.length, text: i.content.str });
				at += i.length;
			}
			slide.runs = runs;
		}
		return slide.runs;
	}

	private note(id: string, what: Note): unknown {
		return this.notes.get(`${id}/${what}`);
	}
	private place(s: Slide): string {
		const place = this.note(s.id, 'place');
		return typeof place === 'string' ? place : s.key;
	}
	private breakOf(s: Slide): string {
		const brk = this.note(s.id, 'brk');
		return (typeof brk === 'string' ? brk : s.brk) || BREAK;
	}
	/** Its writer left no blank line above its break. */
	private tight(s: Slide): boolean {
		return (this.note(s.id, 'tight') ?? s.tight) === true;
	}
	/** The slide it goes on from without a break. */
	private under(s: Slide): string {
		const under = this.note(s.id, 'under');
		return (typeof under === 'string' ? under : s.under) ?? '';
	}
	/** Whether it shows. A deleted slide does while somebody types in it who had not heard: their words are never taken along. */
	private there(s: Slide): boolean {
		if (s.fm) return true;
		const gone = this.note(s.id, 'gone');
		// A new slide, or a cut, that its author took back with Undo leaves an empty marker.
		if (!isGone(gone)) return s.text !== '' || !!this.note(s.id, 'live') || !(s.fresh || this.isBack(s));
		return this.runsOf(s).some((r) => {
			const known = Math.max(0, (gone.heard[r.client] ?? 0) - r.clock);
			return r.client !== gone.by && known < r.len && r.text.slice(known).trim() !== '';
		});
	}
	/** A cut that was taken back, or is not told yet: no slide of its own. */
	private isBack(s: Slide): boolean {
		return !!s.under && this.note(s.id, 'under') === undefined;
	}
	/** Whether a letter more or less can make it show or not. */
	private hangs(s: Slide): boolean {
		return !s.fm && (isGone(this.note(s.id, 'gone')) || !!s.fresh || !!s.under);
	}

	/** The slides in the order of the deck, each with those that go on from it. */
	private groups(): Slide[][] {
		this.order ??= this.grouped();
		return this.order;
	}
	private grouped(): Slide[][] {
		const all = this.stored().filter((s) => this.there(s));
		const by = new Map(all.map((s) => [s.id, s]));
		const stored = new Map(this.stored().map((s) => [s.id, s]));
		/** The slide it goes on from, past cuts that were taken back and have no letters. */
		const above = (s: Slide): string => {
			let up = this.under(s);
			for (let x = stored.get(up); x && !by.has(up) && this.isBack(x); x = stored.get(up)) up = this.under(x);
			return up;
		};
		const kids = new Map<string, Slide[]>();
		const tops: Slide[] = [];
		for (const s of all) {
			const up = above(s);
			if (!by.has(up) || this.loops(s, by)) tops.push(s);
			else kids.set(up, [...(kids.get(up) ?? []), s]);
		}
		const sorted = (list: Slide[]) =>
			list
				.map((s) => ({ s, key: s.fm ? '' : this.place(s) }))
				.sort((a, b) => (a.key === b.key ? (a.s.id < b.s.id ? -1 : 1) : a.key < b.key ? -1 : 1))
				.map((x) => x.s);
		const walk = (s: Slide): Slide[] => {
			const all = kids.get(s.id) ?? [];
			// A cut that was taken back: its letters follow on the other half's, where they stand.
			const back = all.filter((k) => this.isBack(k)).sort((a, b) => a.at - b.at);
			return [s, ...[...back, ...sorted(all.filter((k) => !back.includes(k)))].flatMap(walk)];
		};
		return sorted(tops).map(walk);
	}
	/** Two people can join two slides both ways round. The one with the smallest id then stands on its own. */
	private loops(slide: Slide, by: Map<string, Slide>): boolean {
		const path: string[] = [];
		for (let s: Slide | undefined = slide; s; s = by.get(this.under(s))) {
			if (path.includes(s.id)) return s.id === slide.id && path.every((id) => slide.id <= id);
			path.push(s.id);
		}
		return false;
	}

	private read(): Shape {
		if (this.shape) return this.shape;
		const shown: Shown[] = [];
		let text = '';
		let slides = 0;
		for (const group of this.groups()) {
			for (const [i, slide] of group.entries()) {
				const x: Shown = { slide, from: 0, to: 0, pad: 0, brk: '', lead: 0 };
				if (!i && !slide.fm && slides++) {
					x.brk = this.breakOf(slide);
					const pad = this.padUnder(text, shown, x);
					x.pad = pad.length;
					// Words right behind a break make it none.
					if (!/^[ \t]*(\n|$)/.test(group.find((s) => s.text)?.text ?? '')) x.lead = 2;
					text += pad + x.brk + '\n\n'.slice(0, x.lead);
				}
				x.from = text.length;
				text += slide.text;
				x.to = text.length;
				shown.push(x);
			}
		}
		this.shape = { text, shown };
		return this.shape;
	}
	/** The line breaks above the break of `x`: a blank line, unless its writer left none. Right under a line of words it makes them a heading. */
	private padUnder(text: string, shown: Shown[], x: Shown): string {
		const end = text.slice(-200);
		if (!end || /(^|\n)[ \t]*\n$/.test(end)) return '';
		if (!end.endsWith('\n')) return '\n\n';
		const own = shown.findLast((x) => x.brk)?.from ?? shown.find((x) => !x.slide.fm)?.from ?? 0;
		return !this.tight(x.slide) || this.isHeading(text.slice(own), x.brk) ? '\n' : '';
	}
	private readonly headings = new Map<string, boolean>();
	/** Whether a break right under `slide` makes its last line a heading. */
	private isHeading(slide: string, brk: string): boolean {
		const key = `${brk}\n${slide}`;
		const known = this.headings.get(key);
		if (known !== undefined) return known;
		const text = slide.replace(/\n$/, '');
		const breaks = (gap: string) => buildDeckIndex(`\n${text}${gap}${brk}\n`).seps.some((s) => s.index === 1 + text.length + gap.length);
		const heading = text.trim() !== '' && !breaks('\n') && breaks('\n\n');
		if (this.headings.size > 100) this.headings.clear();
		this.headings.set(key, heading);
		return heading;
	}

	// ── telling ─────────────────────────────────────────────────────────────
	private readonly watchers = new Set<(e: SlideEvent) => void>();
	private last: Place[] = [];
	private lastText = '';
	/** The letters changed in each slide since `last`, one after the other. Undefined: not known. */
	private edits: Map<string, Span[]> | undefined = new Map();
	private by: By = 'studio';
	private deep = 0;

	observe(fn: (e: SlideEvent) => void): void {
		this.watchers.add(fn);
	}
	unobserve(fn: (e: SlideEvent) => void): void {
		this.watchers.delete(fn);
	}
	/** The slides as they stand, to find a place in one again after a change. */
	private places(): Place[] {
		return this.read().shown.map((x) => ({ id: x.slide.id, cut: x.slide.under, gap: x.from - x.lead - x.brk.length - x.pad, from: x.from, text: x.slide.text }));
	}
	private told(tr: Y.Transaction): void {
		this.forget('shape');
		if (!this.deep) this.tell(tr.local ? 'studio' : 'theirs');
	}
	/** `typed`: the edits that made the change, where they are known. */
	private tell(by: By, typed?: readonly Span[]): void {
		const [was, text] = [this.last, this.toString()];
		if (text === this.lastText) {
			// The same Markdown can stand in other slides now.
			[this.last, this.edits] = [this.places(), new Map()];
			return;
		}
		const now = this.places();
		const change = typed && applied(this.lastText, typed) === text ? { steps: [...typed], moved: [] } : stepsBetween({ text: this.lastText, slides: was }, { text, slides: now }, this.edits);
		[this.last, this.lastText, this.edits] = [now, text, new Map()];
		for (const fn of [...this.watchers]) fn({ ...change, by });
	}

	/** One change of this browser: the others get all of it or nothing, one Undo takes it back, and it is told once. */
	private step<T>(by: By, fn: () => T, typed?: readonly Span[]): T {
		if (this.deep) return fn();
		this.deep++;
		try {
			return this.doc.transact(fn);
		} finally {
			this.deep--;
			this.tell(by, typed);
		}
	}

	/** Someone else's letters are put into the slides as read. A change of the markers has them all read again. */
	private follow(delta: readonly { retain?: number; insert?: unknown; delete?: number }[]): void {
		const all = this.slides;
		if (!all || delta.some((d) => d.insert !== undefined && typeof d.insert !== 'string')) {
			this.forget('slides');
			return;
		}
		let [at, k] = [0, 0];
		for (const { retain, insert, delete: n = 0 } of delta) {
			at += retain ?? 0;
			if (retain) continue;
			while (k + 1 < all.length && at >= all[k + 1].at) k++;
			const [s, put] = [all[k], (insert as string | undefined) ?? ''];
			if (at < s.at || at + n > s.at + s.text.length) {
				this.forget('slides');
				return;
			}
			this.changed(k, { from: at - s.at, to: at - s.at + n, insert: put });
			at += put.length;
		}
	}
	/** Stored slide `k` has other letters. */
	private changed(k: number, e: Span): void {
		const all = this.stored();
		const s = all[k];
		s.text = s.text.slice(0, e.from) + e.insert + s.text.slice(e.to);
		s.runs = undefined;
		for (let i = k + 1; i < all.length; i++) all[i].at += e.insert.length - (e.to - e.from);
		this.edits?.set(s.id, [...(this.edits.get(s.id) ?? []), e]);
		this.forget(this.hangs(s) ? 'order' : 'shape');
	}

	// ── writing ─────────────────────────────────────────────────────────────
	private readonly own = new WeakSet<Y.Transaction>();
	private edit(id: string, from: number, to: number, insert: string): void {
		const k = this.stored().findIndex((s) => s.id === id);
		const at = this.stored()[k].at + from;
		this.doc.transact((tr) => {
			this.own.add(tr);
			// The new words first: put in after the old ones are gone, they tie with what someone typed right behind those.
			if (insert) this.letters.insert(at, insert);
			if (to > from) this.letters.delete(at + insert.length, to - from);
			this.changed(k, { from, to, insert });
		});
	}
	private set(s: { id: string }, what: Note, value: unknown): void {
		this.notes.set(`${s.id}/${what}`, value);
		this.forget('order');
	}
	private mark(at: number, m: Omit<Mark, 'id'>): string {
		const id = `${this.doc.clientID}.${Y.getState(this.doc.store, this.doc.clientID)}.${this.made++}`;
		this.letters.insertEmbed(at, { id, ...m });
		this.forget('slides');
		return id;
	}
	private remove(slides: readonly Shown[]): void {
		const gone: Gone = { by: this.doc.clientID, heard: Object.fromEntries(Y.decodeStateVector(Y.encodeStateVector(this.doc))) };
		for (const x of slides) this.set(x.slide, 'gone', gone);
	}	/** The deck of a host: from its save, or `text` when it starts one. */
	open(text: string, save?: Uint8Array | ''): void {
		if (save) Y.applyUpdate(this.doc, save);
		if (this.letters.length) return;
		// A save from before slides had ids. Its text goes out of the document: the slides hold it from now on.
		const old = this.doc.getText('source');
		const saved = old.toString();
		old.delete(0, old.length);
		this.seed(saved || text);
	}
	/** The deck's text with `edits` in it. */
	with(edits: readonly Span[]): string {
		const text = this.toString();
		return applied(text, edits) ?? text;
	}


	/** Fills an empty deck. No Undo takes it back. */
	seed(text: string): void {
		this.step('studio', () =>
			this.doc.transact(() => {
				const { end, breaks } = breaksOf(buildDeckIndex(text));
				this.letters.insertEmbed(0, { id: `${this.doc.clientID}.fm`, key: '', fm: true } satisfies Mark);
				this.letters.insert(1, text.slice(0, end));
				let [at, key] = [1 + end, ''];
				for (const [n, { at: from, brk }] of [{ at: end, brk: '' }, ...breaks].entries()) {
					const words = text.slice(from + brk.length, breaks[n]?.at);
					key = keyBetween(key, undefined, this.who);
					this.letters.insertEmbed(at, { id: `${this.doc.clientID}.${n}`, key, ...breakMark(text, from, brk) } satisfies Mark);
					if (words) this.letters.insert(at + 1, words);
					at += 1 + words.length;
				}
			}, MARKS),
		);
		this.history.clear();
	}

	/** Edits of the Markdown as someone types, each placed in the text the ones before it left. */
	type(edits: readonly Span[], by: By = 'editor'): void {
		this.step(
			by,
			() => {
				for (const e of edits) this.splice(e);
			},
			edits,
		);
	}
	insert(at: number, text: string): void {
		this.type([{ from: at, to: at, insert: text }], 'studio');
	}
	delete(at: number, n: number): void {
		this.type([{ from: at, to: at + n, insert: '' }], 'studio');
	}

	private splice(e: Span): void {
		if (e.from === e.to && !e.insert) return;
		const was = this.toString();
		const lines = this.sameSlide(e) ? lineEdits(was.slice(e.from, e.to), e.insert) : [];
		if (lines.length > 1 || (lines.length && lines[0].to - lines[0].from < e.to - e.from)) {
			for (const x of lines.reverse()) this.splice({ from: e.from + x.from, to: e.from + x.to, insert: x.insert });
			return;
		}
		const text = was.slice(0, e.from) + e.insert + was.slice(e.to);
		this.doc.transact(() => {
			this.solid(e);
			this.replace(e);
			// Blank lines shown above a break are fewer once the letters there end in one: they become letters too.
			for (let k = 0; k < 2; k++) {
				const less = editOf(this.toString(), text);
				if (less && less.from === less.to && !less.insert.trim()) this.replace(less);
			}
			this.bare(text);
		});
		this.agree();
		if (this.toString() !== text) this.doc.transact(() => this.bare(text));
	}
	/** Whether all words of one slide are replaced by other words for the same slide: then only the lines that differ change. */
	private sameSlide({ from, to, insert }: Span): boolean {
		const x = insert.includes('\n') && this.read().shown.find((s) => from >= s.from && to <= s.to && from < to);
		return !!x && !x.slide.text.slice(0, from - x.from).trim() && !x.slide.text.slice(to - x.from).trim() && rewritten(x.slide.text, insert);
	}
	/** The line breaks beside a break that are only shown become letters once someone edits there. */
	private solid({ from, to }: Span): void {
		const { shown } = this.read();
		const all: [id: string, at: number, text: string][] = [];
		for (const [i, x] of shown.entries()) {
			const [brk, pad] = [startOf(x), startOf(x) - x.pad];
			if (x.pad && to > pad && from < brk + x.brk.length) all.push([shown[i - 1].slide.id, shown[i - 1].slide.text.length, '\n\n'.slice(0, x.pad)]);
			if (x.lead && to > brk && from < x.from) all.push([x.slide.id, 0, '\n\n']);
		}
		for (const [id, at, text] of all.reverse()) this.edit(id, at, at, text);
	}
	private replace({ from, to, insert }: Span): void {
		const { shown } = this.read();
		// The slide the new words go in: the one that ends here, before the one that starts here.
		const k = Math.max(0, shown.findIndex((x) => from <= x.to && !(x.slide.fm && from === x.to)));
		const home = Math.max(0, from < shown[k].from ? k - 1 : k);
		const { slide } = shown[home];
		const at = Math.min(slide.text.length, Math.max(0, from - shown[home].from));
		const { cuts, joins, gone, before, after } = this.broken(shown, home, from, to);
		// Another slide pasted over all of this one: what someone types here meanwhile keeps a slide of its own.
		const all = coversAll(shown[home], at, to);
		const other = all && insert.trim().includes('\n') && !slide.fm && !this.under(slide) && !rewritten(slide.text, insert);
		const words = before + insert + after;
		if (other) {
			this.takeOut(cuts, from, to);
			this.remove(gone);
			this.instead(shown[home], at, words, joins);
			return;
		}
		this.takeOut(cuts.filter((x) => x.slide !== slide), from, to);
		this.remove(gone);
		this.chain(slide.id, joins);
		const end = Math.min(slide.text.length, Math.max(at, to - shown[home].from));
		if (words || end > at) this.edit(slide.id, at, end, words);
	}
	/** What taking out `from` to `to` does to the slides below `home`: `gone` are deleted, `joins` go on from the one above, and
	 *  from `cuts` letters are taken. `before` and `after`: what stays of a break cut at its start or its end. */
	private broken(shown: readonly Shown[], home: number, from: number, to: number) {
		const [cuts, joins, gone]: [Shown[], Shown[], Shown[]] = [[], [], []];
		let [before, after] = ['', ''];
		for (const [i, x] of shown.entries()) {
			const [a, b] = [startOf(x), startOf(x) + x.brk.length];
			if (x.brk === '' || i <= home || from >= b || to <= a) {
				// What went on from a deleted one goes on from the one above.
				if (gone.some((g) => g.slide.id === this.under(x.slide))) joins.push(x);
				cuts.push(x);
				continue;
			}
			if (from > a) before = x.brk.slice(0, from - a);
			// Its break and all its words are taken out: it is deleted, with the letters it had.
			if (coversAll(x, 0, to)) gone.push(x);
			else {
				after = x.brk.slice(to - a);
				joins.push(x);
				cuts.push(x);
			}
		}
		const rest = gone.at(-1);
		if (rest && to < rest.to) after = rest.slide.text.slice(to - rest.from) + after;
		return { cuts, joins, gone, before, after };
	}
	/** Each of `slides` goes on from the one before it, the first from `up`. */
	private chain(up: string, slides: readonly Shown[]): void {
		for (const { slide } of slides) {
			this.set(slide, 'under', up);
			up = slide.id;
		}
	}
	/** A new slide with `words` stands where `x` stood, in its break and after its blank lines. What goes on from `x`, and `joins`, goes on from it. */
	private instead(x: Shown, at: number, words: string, joins: readonly Shown[]): void {
		const { slide } = x;
		const groups = this.groups();
		const g = groups.findIndex((group) => group[0] === slide);
		const next = groups[g + 1]?.[0];
		const [brk, tight] = [this.breakOf(slide), this.tight(slide)];
		const on = groups[g].filter((s) => this.under(s) === slide.id && !joins.some((j) => j.slide === s));
		const left = slide.text;
		this.remove([x]);
		const id = this.mark(0, { key: keyBetween(this.place(slide), next && this.place(next), this.who), brk, ...(tight ? { tight } : {}), fresh: true });
		this.set({ id }, 'live', true);
		this.edit(id, 0, 0, left.slice(0, at) + words + left.slice(at));
		for (const s of on) this.set(s, 'under', id);
		this.chain(id, joins);
	}
	/** Where the text the writer meant has no room for a break, there is none: its letters are plain ones from now on. */
	private bare(text: string): void {
		for (let left = 2 * this.read().shown.length; left > 0 && this.toString() !== text; left--) {
			const { shown, text: now } = this.read();
			const differs = editOf(now, text)?.from ?? 0;
			const i = shown.findIndex((x) => x.pad + x.lead > 0 && x.from >= differs);
			if (i < 1 || now.slice(differs, startOf(shown[i])).trim()) return;
			const { pad, slide, brk, lead } = shown[i];
			const above = differs >= startOf(shown[i]);
			// The blank lines there really are around what was the break.
			const blank = (at: number, most: number) => '\n\n'.slice(0, Math.min(most, /^\n*/.exec(text.slice(at))?.[0].length ?? 0));
			const over = blank(shown[i - 1].to, pad);
			if (pad && !above && !this.tight(slide)) this.set(slide, 'tight', true);
			else this.join(shown, i, over + brk + blank(shown[i - 1].to + over.length + brk.length, lead));
		}
	}
	/** Slide `i` of `shown` goes on from the one above it, with `between` as plain letters where its break was. */
	private join(shown: Shown[], i: number, between: string): void {
		const [up, { slide }] = [shown[i - 1].slide, shown[i]];
		this.doc.transact(() => {
			if (between) this.edit(up.id, up.text.length, up.text.length, between);
			this.set(slide, 'under', up.id);
		});
	}

	private index: DeckIndex | undefined;
	/** Every break in the letters becomes one between two slides, and the front matter stands before the first slide. */
	private agree(): void {
		const text = this.toString();
		this.index = updateDeckIndex(this.index, text);
		const { end, breaks } = breaksOf(this.index);
		this.frontMatter(end);
		const known = new Set(this.read().shown.flatMap((x) => (x.brk ? [startOf(x)] : [])));
		for (const { at, brk } of breaks) if (!known.has(at)) this.cut(at, brk);
	}
	/** The front matter ends at `end`. */
	private frontMatter(end: number): void {
		const { shown, text } = this.read();
		if (!shown[0]?.slide.fm) return;
		const top = this.groups()[1]?.[0];
		const i = top ? shown.findIndex((x) => x.slide === top) : shown.length;
		const ends = shown[i - 1].to;
		// Blank lines between the two can be either's.
		if (text.slice(Math.min(ends, end), Math.max(ends, end)).trim() === '') return;
		const between = shown.map((x, k) => text.slice(shown[k - 1]?.to ?? 0, x.from));
		if (end > ends) for (let k = i; k < shown.length && shown[k].from - between[k].length < end; k++) if (!this.under(shown[k].slide)) this.join(shown, k, between[k]);
		this.cut(end, '');
		// The one that was the first slide so far has no break above it.
		if (end < ends && top) this.join(this.read().shown, this.read().shown.findIndex((x) => x.slide.id === top.id), '');
	}
	/** The break `brk` stands in the letters at `at`. What follows is a slide of its own from now on: no letter moves. */
	private cut(at: number, brk: string): void {
		const end = at + brk.length;
		const { shown } = this.read();
		const x = shown.find((s) => s.to > end || (s.to === end && !(brk === '' && s.slide.text === ''))) ?? shown[shown.length - 1];
		if (end < x.from) return;
		const g = this.groups().findIndex((group) => group.includes(x.slide));
		const group = this.groups()[g];
		const next = this.groups()[g + 1]?.[0];
		const key = keyBetween(group[0].fm ? '' : this.place(group[0]), next && this.place(next), this.who);
		const id = this.mark(x.slide.at + end - x.from, { key, under: x.slide.id, ...breakMark(this.toString(), at, brk) });
		const above = new Set(group.slice(0, group.indexOf(x.slide) + 1).map((s) => s.id));
		this.doc.transact(() => {
			this.takeOut(shown, at, end);
			this.set({ id }, 'under', '');
			// What went on from there goes on from the new one.
			for (const s of group) if (!above.has(s.id) && above.has(this.under(s))) this.set(s, 'under', id);
		});
	}
	/** Takes the letters from `from` to `to` out of the slides they are in. */
	private takeOut(shown: readonly Shown[], from: number, to: number): void {
		for (const x of [...shown].reverse()) if (Math.min(to, x.to) > Math.max(from, x.from)) this.edit(x.slide.id, Math.max(from, x.from) - x.from, Math.min(to, x.to) - x.from, '');
	}

	/** The Studio's own write. A slide it moved, put in or took out is known by its id, and each other one keeps its letters.
	 *  `known`: which slide it was, as the writer knows it. */
	write(next: string, known?: Known): void {
		if (next === this.toString()) return;
		this.step('studio', () => {
			this.agree();
			this.arrange(next, known);
			// What still differs: the front matter, words that went from one slide to another, and blank lines.
			for (const e of lineEdits(this.toString(), next, true).reverse()) this.splice(e);
			const left = editOf(this.toString(), next);
			if (left) this.splice(left);
		});
	}
	private arrange(next: string, known?: Known): void {
		const text = this.toString();
		const [was, will] = [updateDeckIndex(this.index, text), buildDeckIndex(next)];
		const words = (deck: DeckIndex) => deck.units.map((u) => deck.source.slice(u.start, u.end).trim());
		const [a, b] = [words(was), words(will)];
		const from = matched(a, b, known);
		const stay = from && staying(from, known?.slide ?? -1);
		const parts = this.partsOf(was);
		if (!from || !stay?.size || parts.length !== a.length || parts.some((p) => !p.length)) return;
		const breaks = breaksOf(will).breaks.slice(1 - will.units.length || Number.POSITIVE_INFINITY);
		const born: { key: string; brk: string; words: string }[] = [];
		this.doc.transact(() => {
			this.remove(parts.flatMap((p, i) => (from.includes(i) ? [] : p)));
			let above = '';
			for (const [j, i] of from.entries()) {
				const brk = breaks[j - 1]?.brk ?? BREAK;
				if (j && i >= 0 && this.breakOf(parts[i][0].slide) !== brk) this.set(parts[i][0].slide, 'brk', brk);
				if (stay.has(i)) {
					above = this.place(parts[i].findLast((x) => x.brk || x === parts[i][0])?.slide as Slide);
					continue;
				}
				const below = from.slice(j + 1).find((k) => stay.has(k));
				const end = below === undefined ? undefined : this.place(parts[below][0].slide);
				for (const x of i < 0 ? [null] : parts[i].filter((p, k) => !k || p.brk)) {
					above = keyBetween(above, end, this.who);
					if (x) this.set(x.slide, 'place', above);
					else born.push({ key: above, brk, words: b[j] });
				}
			}
		});
		// At the very front of the letters, where nobody types: typing at the end of a slide so never meets a new marker.
		const ids = born.map(({ key, brk }) => this.mark(0, { key, brk, fresh: true }));
		this.doc.transact(() => {
			for (const [k, id] of ids.entries()) {
				this.set({ id }, 'live', true);
				this.edit(id, 0, 0, born[k].words);
			}
		});
		this.reword(will);
	}
	/** The stored slides that make up each slide of `deck`. An open code block holds the ones below it too. */
	private partsOf(deck: DeckIndex): Shown[][] {
		const { breaks } = breaksOf(deck);
		const out: Shown[][] = deck.units.map(() => []);
		const fm = new Set(this.groups()[0]);
		for (const x of this.read().shown) {
			if (!fm.has(x.slide)) out[breaks.filter((b) => b.at <= (x.brk ? startOf(x) : x.from)).length - (breaks.length + 1 - out.length)]?.push(x);
		}
		return out;
	}
	/** The slides stand as in `next`, one for one. Now the words in each, and its blank lines. */
	private reword(next: DeckIndex): void {
		const now = buildDeckIndex(this.toString());
		if (now.units.length !== next.units.length) return;
		const [mine, meant] = [bodiesOf(now), bodiesOf(next)];
		for (let k = mine.length - 1; k >= 0; k--) {
			const { from, to } = mine[k];
			for (const e of lineEdits(now.source.slice(from, to), next.source.slice(meant[k].from, meant[k].to)).reverse()) this.splice({ from: from + e.from, to: from + e.to, insert: e.insert });
		}
	}

	// ── places that go along with a slide ───────────────────────────────────
	/** A place in the Markdown, which stays beside its letter wherever the slide goes. */
	toShared(at: number): Y.RelativePosition {
		const { shown } = this.read();
		const x = shown.find((s) => at <= s.to) ?? shown[shown.length - 1];
		return Y.createRelativePositionFromTypeIndex(this.letters, x ? x.slide.at + Math.max(0, at - x.from) : 0);
	}
	/** The place in the Markdown now, or null when it is in no slide that shows. */
	fromShared(place: Y.RelativePosition): number | null {
		const at = Y.createAbsolutePositionFromRelativePosition(place, this.doc);
		if (!at || at.type !== this.letters) return null;
		const x = this.read().shown.find(({ slide: s }) => at.index >= s.at && at.index <= s.at + s.text.length);
		return x ? x.from + at.index - x.slide.at : null;
	}

	destroy(): void {
		this.history.destroy();
		this.watchers.clear();
	}
}
