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
import { yjsAll } from '@/lib/tavola/adapters/yjs';
import { firstKeys, keyBetween, keyDigits } from './slide-key';
import { matched, rewritten, staying } from './slide-match';
import { applied, type Change, lineEdits, type Place, stepsBetween } from './slide-steps';
import { editOf, type Known, type Span, sharedEnd } from './text-carry';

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
type Gone = { id: string; by: number; heard: Record<string, number> };
/** Slide `id` goes on from `up` without a break. */
type Join = { id: string; up: string };
/** What one Undo takes back. */
type Step = Y.UndoManager['undoStack'][number];
type Note = 'place' | 'under' | 'brk' | 'tight' | 'gone' | 'back' | 'live';

/** Who made a change: this Source editor, this Studio otherwise, or someone else. */
export type By = 'editor' | 'studio' | 'theirs';
export type SlideEvent = Change & { by: By };

/** Marks and changes of the slides themselves: Undo takes back what a person did with a slide, never the marker under it. */
const MARKS = 'marks';
const BREAK = '---';
const IS_BREAK = /^ {0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$/;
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

/** The line has no words. */
const NO_WORDS = /^[ \t]*(\n|$)/;

/** What a slide keeps of the break `brk` that stands above it at `at`. */
function breakMark(text: string, at: number, brk: string): Pick<Mark, 'brk' | 'tight'> {
	return { ...(brk && brk !== BREAK ? { brk } : {}), ...(brk && at > 1 && !/\n[ \t]*\n$/.test(text.slice(Math.max(0, at - 200), at)) ? { tight: true } : {}) };
}

/** A deck's front matter, which ends at `end`, and its slides. */
function slidesOf(text: string): { end: number; slides: (Pick<Mark, 'brk' | 'tight'> & { words: string })[] } {
	const { end, breaks } = breaksOf(buildDeckIndex(text));
	return { end, slides: [{ at: end, brk: '' }, ...breaks].map(({ at, brk }, n) => ({ ...breakMark(text, at, brk), words: text.slice(at + brk.length, breaks[n]?.at) })) };
}

const isMark = (x: unknown): x is Mark => {
	const m = x as Mark | null;
	return !!m && typeof m === 'object' && typeof m.id === 'string' && typeof m.key === 'string';
};
const isGone = (x: unknown): x is Gone => {
	const g = x as Gone | null;
	return !!g && typeof g === 'object' && typeof g.id === 'string' && typeof g.by === 'number' && !!g.heard && typeof g.heard === 'object';
};

/** The most slides a session can hold, those deleted counted in, and the longest id, key, break or other note: far above what people make. */
const [MAX_SLIDES, MAX_NAME] = [20_000, 10_000];
const long = (x: unknown): boolean => (typeof x === 'string' ? x.length > MAX_NAME : !!x && typeof x === 'object' && Object.entries(x).some((e) => e.some(long)));
type Message = ReturnType<typeof Y.decodeUpdate>;
/** Whether `item` stands behind one of `markers`, with no other marker in between. */
const isIn = (markers: Set<unknown>, item: Y.Item): boolean => {
	let at: Y.Item | null = markers.size ? item.left : null;
	while (at && !(at.content instanceof Y.ContentEmbed)) at = at.left;
	return !!at && markers.has(at);
};
const isMarker = (s: unknown): s is Y.Item => s instanceof Y.Item && s.content instanceof Y.ContentEmbed;
/** Whether it holds a name or a note longer than people make. */
function isLong(s: Message['structs'][number]): boolean {
	if (!(s instanceof Y.Item)) return false;
	const { content, parentSub } = s;
	return long(parentSub) || (content instanceof Y.ContentAny && content.arr.some(long)) || (content instanceof Y.ContentEmbed && long(content.embed));
}
/** Whether the message takes a marker out of the letters. No browser does: a newcomer waits for the first one. */
function takesMarker(doc: Y.Doc, { ds }: Message): boolean {
	if (!ds.clients.size) return false;
	for (let i = doc.getText('letters')._start; i; i = i.right) if (isMarker(i) && !i.deleted && Y.isDeleted(ds, i.id)) return true;
	return false;
}
/** The markers in `message` that `doc` does not have yet. */
const newMarkers = (doc: Y.Doc, { structs }: Message): string[] => structs.filter((s) => isMarker(s) && s.id.clock >= Y.getState(doc.store, s.id.client)).map((s) => `${s.id.client}.${s.id.clock}`);
/** Whether `doc` can take the message `update` of another browser. It is asked before the message changes anything. What one browser
 *  takes, a newcomer takes too, who gets all of `doc` in one message: so it is `doc` that has a limit, wherever in it the markers are,
 *  and also those that wait for a message before them. */
export function fitsSession(doc: Y.Doc, update: Uint8Array): boolean {
	try {
		const message = Y.decodeUpdate(update);
		if (message.structs.some(isLong) || takesMarker(doc, message)) return false;
		const fresh = new Set(newMarkers(doc, message));
		if (!fresh.size) return true;
		// Yjs keeps those that wait in its second format.
		const waiting = doc.store.pendingStructs;
		if (waiting) for (const id of newMarkers(doc, Y.decodeUpdateV2(waiting.update))) fresh.add(id);
		let slides = fresh.size;
		for (const items of doc.store.clients.values()) slides += items.filter(isMarker).length;
		return slides <= MAX_SLIDES;
	} catch {
		return false;
	}
}

/** What `doc` weighs: the one message in which a newcomer gets all of it, with the slides deleted in the session. */
export const deckBytes = (doc: Y.Doc): number => yjsAll(doc).length;

/** Two people can join two slides both ways round. The one with the smallest id then stands on its own: those are returned. */
function openRings(ups: Map<string, string>): string[] {
	const opened: string[] = [];
	const seen = new Set<string>();
	for (const s of [...ups.keys()]) {
		const path: string[] = [];
		let id: string | undefined = s;
		for (; id !== undefined && !seen.has(id); id = ups.get(id)) {
			seen.add(id);
			path.push(id);
		}
		const ring = id === undefined ? -1 : path.indexOf(id);
		if (ring < 0) continue;
		const first = path.slice(ring).reduce((a, b) => (a < b ? a : b));
		ups.delete(first);
		opened.push(first);
	}
	return opened;
}

export class SlideDoc {
	private readonly letters: Y.Text;
	private readonly notes: Y.Map<unknown>;
	/** Slides that stay whatever anybody takes back, because somebody worked on them: no Undo reaches these notes. `id/delete`: not
	 *  deleted by that one any more. `id/`: a slide of its own, with letters or
	 *  without. */
	private readonly kept: Y.Map<unknown>;
	/** Undo of this browser's own changes. */
	readonly history: Y.UndoManager;
	private made = 0;

	constructor(readonly doc: Y.Doc) {
		this.letters = doc.getText('letters');
		this.notes = doc.getMap('slides');
		this.kept = doc.getMap('kept');
		this.history = new Y.UndoManager([this.letters, this.notes], { deleteFilter: (item) => this.takesBack(item) });
		doc.on('beforeTransaction', (tr: Y.Transaction) => {
			if (tr.origin === this.history) this.steps = [...this.history.undoStack, ...this.history.redoStack];
		});
		for (const map of [this.notes, this.kept]) map.observe(() => this.forget('order'));
		this.letters.observe((e) => !this.own.has(e.transaction) && this.follow(e.delta));
		doc.on('afterTransaction', (tr: Y.Transaction) => this.told(tr));
	}

	/** The end of the next key this browser makes: its number, always six digits, and a count. No other key ends so: between two equal
	 *  ones there is no place for a slide.
	 *  Never 0 at the end: there is no room below `a0` for a key after `a`. */
	private get who(): string {
		return `${keyDigits(this.doc.clientID).padStart(6, '0')}${keyDigits(this.made++)}1`;
	}

	// ── reading ─────────────────────────────────────────────────────────────
	private slides: Slide[] | undefined;
	private order: Slide[][] | undefined;
	private ups = new Map<string, string>();
	/** Slides that stand on their own only because those they go on from go on from them. */
	private opened: string[] = [];
	private shape: Shape | undefined;

	private forget(what: 'slides' | 'order' | 'shape'): void {
		this.shape = undefined;
		if (what !== 'shape') this.order = undefined;
		if (what === 'slides') this.slides = this.edits = undefined;
	}

	/** Whether the session's deck has arrived, not only a change somebody made in it. */
	get arrived(): boolean {
		return this.stored().some((s) => s.fm);
	}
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
		const own = typeof brk === 'string' ? brk : s.brk;
		return typeof own === 'string' && IS_BREAK.test(own) ? own : BREAK;
	}
	/** Its writer left no blank line above its break. */
	private tight(s: Slide): boolean {
		return (this.note(s.id, 'tight') ?? s.tight) === true;
	}
	/** The slide it goes on from without a break. */
	private under(s: Slide): string {
		const under = this.note(s.id, 'under');
		if (typeof under === 'string') return under;
		return this.kept.has(`${s.id}/`) ? '' : (s.under ?? '');
	}
	/** Its delete, and its author taking it back with Undo, unless somebody worked on it since. Two notes: Yjs can't bring one back that
	 *  the other was written over. */
	private gone(id: string): Gone[] {
		return [this.note(id, 'gone'), this.note(id, 'back')].filter(isGone).filter((g) => !this.kept.has(`${id}/${g.id}`));
	}
	/** Whether it shows. A deleted slide does while somebody types in it who had not heard: their words are never taken along. */
	private there(s: Slide): boolean {
		if (s.fm) return true;
		const gone = this.gone(s.id);
		// A new slide, or a cut, that its author took back with Undo leaves an empty marker.
		if (!gone.length) return s.text !== '' || !!this.note(s.id, 'live') || this.kept.has(`${s.id}/`) || !(s.fresh || this.isBack(s));
		return gone.every((g) =>
			this.runsOf(s).some((r) => {
				const known = Math.max(0, (g.heard[r.client] ?? 0) - r.clock);
				return r.client !== g.by && known < r.len && r.text.slice(known).trim() !== '';
			}),
		);
	}
	/** A cut that was taken back, or is not told yet: no slide of its own. */
	private isBack(s: Slide): boolean {
		return !!s.under && this.note(s.id, 'under') === undefined && !this.kept.has(`${s.id}/`);
	}
	/** Whether a letter more or less can make it show or not. */
	private hangs(s: Slide): boolean {
		return !s.fm && (this.gone(s.id).length > 0 || !!s.fresh || !!s.under);
	}

	/** The slides in the order of the deck, each with those that go on from it. */
	private groups(): Slide[][] {
		this.order ??= this.grouped();
		return this.order;
	}
	private grouped(): Slide[][] {
		const all = this.stored().filter((s) => this.there(s));
		this.ups = this.parents(new Map(all.map((s) => [s.id, s])));
		const kids = new Map<string, Slide[]>([['', []]]);
		for (const s of all) {
			const up = this.ups.get(s.id) ?? '';
			const list = kids.get(up);
			if (list) list.push(s);
			else kids.set(up, [s]);
		}
		// A cut that was taken back comes first: its letters follow right on the ones above it.
		const key = new Map(all.map((s) => [s.id, s.fm ? '' : this.isBack(s) && this.ups.has(s.id) ? '' : this.place(s)]));
		const before = (a: Slide, b: Slide) => {
			const [x, y] = [key.get(a.id) as string, key.get(b.id) as string];
			return x === y ? (a.id < b.id ? -1 : 1) : x < y ? -1 : 1;
		};
		for (const list of kids.values()) list.sort(before);
		return (kids.get('') as Slide[]).map((top) => {
			const group: Slide[] = [];
			for (const left = [top]; left.length; ) {
				const s = left.pop() as Slide;
				group.push(s);
				for (const kid of (kids.get(s.id) ?? []).toReversed()) left.push(kid);
			}
			return group;
		});
	}
	/** For each of the slides `by` that goes on from another without a break: which. Somebody else's notes can say anything, so a ring is opened. */
	private parents(by: Map<string, Slide>): Map<string, string> {
		const stored = this.stored();
		const at = new Map(stored.map((s, i) => [s.id, i]));
		// A cut that was taken back is no slide: its letters belong to those before them in the text, whoever cut there since.
		const next = (s: Slide): Slide | undefined => stored[this.isBack(s) ? (at.get(s.id) as number) - 1 : (at.get(this.under(s)) ?? -1)];
		/** Past slides that do not show because they have no letters after an Undo: what each of them came to. */
		const past = new Map<string, Slide | undefined>();
		const above = (s: Slide): Slide | undefined => {
			const empty: string[] = [];
			let up = next(s);
			for (; up && !by.has(up.id) && !this.gone(up.id).length && !past.has(up.id); up = next(up)) {
				past.set(up.id, undefined);
				empty.push(up.id);
			}
			if (up && past.has(up.id)) up = past.get(up.id);
			for (const id of empty) past.set(id, up);
			return up;
		};
		const ups = new Map<string, string>();
		for (const s of by.values()) {
			const up = s.fm ? undefined : above(s);
			if (up && up !== s && by.has(up.id)) ups.set(s.id, up.id);
		}
		this.opened = openRings(ups);
		return ups;
	}
	/** The slide it goes on from, as the deck stands. */
	private up(s: Slide): string | undefined {
		this.groups();
		return this.ups.get(s.id);
	}

	private read(): Shape {
		if (this.shape) return this.shape;
		const shown: Shown[] = [];
		let text = '';
		// Looking back in `text` itself would copy all of it for every slide.
		let [end, above] = ['', ''];
		let slides = 0;
		for (const group of this.groups()) {
			for (const [i, slide] of group.entries()) {
				const x: Shown = { slide, from: 0, to: 0, pad: 0, brk: '', lead: 0 };
				if (!i && !slide.fm && slides++) {
					x.brk = this.breakOf(slide);
					const pad = this.padUnder(end, above, x);
					above = '';
					x.pad = pad.length;
					// Words right behind a break make it none. The line can go on in the next piece of the slide.
					if (!NO_WORDS.test(group.length > 1 ? group.map((s) => s.text).join('') : slide.text)) x.lead = 2;
					text += pad + x.brk + '\n\n'.slice(0, x.lead);
					end = pad + x.brk + '\n\n'.slice(0, x.lead);
				}
				x.from = text.length;
				text += slide.text;
				end = (end + slide.text).slice(-200);
				above += slide.text;
				x.to = text.length;
				shown.push(x);
			}
			// Words can stand with the front matter: those make a heading too.
			if (group[0].fm) above = stripFrontMatter(text);
		}
		this.shape = { text, shown };
		return this.shape;
	}
	/** The line breaks above the break of `x`, under a deck that ends in `end` and a slide with the words `above`: a blank line, unless its writer left none. Right under a line of words it makes them a heading. */
	private padUnder(end: string, above: string, x: Shown): string {
		if (!end || /(^|\n)[ \t]*\n$/.test(end)) return '';
		if (!end.endsWith('\n')) return '\n\n';
		return !this.tight(x.slide) || this.isHeading(above, x.brk) ? '\n' : '';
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
		// One that fails stops none of the others.
		const failed: unknown[] = [];
		for (const fn of [...this.watchers]) {
			try {
				fn({ ...change, by });
			} catch (e) {
				failed.push(e);
			}
		}
		if (failed.length) throw failed[0];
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
		const s = this.stored()[k];
		if (this.hangs(s)) this.keep(id);
		// Somebody takes its last letters out, and its break stays: it stays too, also where only its letters kept it.
		if (s.fresh && !insert && from === 0 && to === s.text.length && !this.note(id, 'live') && !this.gone(id).length && this.up(s) === undefined) this.kept.set(`${id}/`, true);
		const at = this.stored()[k].at + from;
		this.doc.transact((tr) => {
			this.own.add(tr);
			// The new words first: put in after the old ones are gone, they tie with what someone typed right behind those.
			if (insert) this.putLetters(tr, at, insert);
			if (to > from) this.letters.delete(at + insert.length, to - from);
			this.changed(k, { from, to, insert });
		});
	}
	/** What someone adds to a line stands right behind that line's last letter. `Y.Text.insert` puts it behind what was deleted there as
	 *  well: when somebody moves a slide to the deck's end its last blank line goes, and their Undo would bring that back inside a word. */
	private putLetters(tr: Y.Transaction, at: number, insert: string): void {
		const before = at ? Y.createRelativePositionFromTypeIndex(this.letters, at, -1).item : null;
		const left = before && Y.getItemCleanEnd(tr, this.doc.store, before);
		const right = left?.right;
		if (!(left?.content instanceof Y.ContentString) || left.content.str.endsWith('\n') || !right?.deleted) {
			this.letters.insert(at, insert);
			return;
		}
		const id = Y.createID(this.doc.clientID, Y.getState(this.doc.store, this.doc.clientID));
		new Y.Item(id, left, left.lastId, right, right.id, this.letters, null, new Y.ContentString(insert)).integrate(tr, 0);
		// Yjs remembers places it looked up, and counts on for its own inserts only. It empties the list like this for a change from outside.
		const { _searchMarker: known } = this.letters as unknown as { _searchMarker: unknown[] | null };
		if (known) known.length = 0;
	}
	/** Someone works on slide `id`, which stands in the deck. If it was deleted and came back, or is what is left of a cut that was
	 *  taken back, it is a slide like any other from now on, whatever becomes of the words that kept it there. */
	private keep(id: string): void {
		const s = this.stored().find((x) => x.id === id) as Slide;
		if (this.isBack(s) && this.up(s) === undefined) this.kept.set(`${id}/`, true);
		for (const gone of this.gone(id)) this.kept.set(`${id}/${gone.id}`, true);
	}
	/** A ring of slides stays open where it is shown open: a change of any slide in it would open it elsewhere. */
	private keepOpen(): void {
		this.groups();
		for (const id of this.opened) this.set({ id }, 'under', '');
	}
	private set(s: { id: string }, what: Note, value: unknown): void {
		this.notes.set(`${s.id}/${what}`, value);
		this.forget('order');
	}
	private newId(): string {
		return `${this.doc.clientID}.${Y.getState(this.doc.store, this.doc.clientID)}.${this.made++}`;
	}
	private mark(at: number, m: Omit<Mark, 'id'>): string {
		const id = this.newId();
		this.letters.insertEmbed(at, { id, ...m });
		this.forget('slides');
		return id;
	}
	/** A key after `above` and before slide `next`, past every slide between them that does not show now: an Undo can bring it back. */
	private keyAfter(above: string, next?: Slide): string {
		const end = next && this.place(next);
		for (const s of this.stored()) {
			const key = s.fm ? '' : this.place(s);
			if (key > above && (end === undefined || key < end)) above = key;
		}
		return keyBetween(above, end, this.who);
	}
	private remove(slides: readonly { slide: { id: string } }[], what: 'gone' | 'back' = 'gone'): void {
		const gone: Gone = { id: this.newId(), by: this.doc.clientID, heard: Object.fromEntries(Y.decodeStateVector(Y.encodeStateVector(this.doc))) };
		for (const x of slides) this.set(x.slide, what, gone);
	}
	/** The steps Undo and Redo can take back, as they stood before it. */
	private steps: Step[] = [];
	/** A slide stayed when its author took it back, because somebody else has written in it. */
	onStays?: () => void;
	/** For a step that is being taken back: the slides that keep their letters and notes, as markers and as ids. */
	private readonly whole = new WeakMap<Step, Set<unknown>>();
	/** Whether Undo takes `item` out. A marker stays: someone else's letters can follow it by now. So do the letters of a new slide. */
	private takesBack(item: Y.Item): boolean {
		if (item.content instanceof Y.ContentEmbed) return false;
		// The step Yjs has just taken off its lists. The number of a letter doesn't say: one that an Undo brought back has a new one.
		const left = new Set([...this.history.undoStack, ...this.history.redoStack]);
		const step = this.steps.find((s) => !left.has(s));
		if (!step) return true;
		const whole = this.whole.get(step) ?? this.takeBack(step);
		if (item.parentSub === null) return !isIn(whole, item);
		// Every new slide has the note `live`, and it goes: when nothing does, Yjs takes the step before as well.
		const [id, what] = item.parentSub.split('/');
		return what === 'live' || !whole.has(id);
	}
	/** The letters that taking back `step` takes out of the document. */
	freedBy(step: Step): string {
		const whole = new Set(this.madeBy(step).flat().map(([marker]) => marker));
		let out = '';
		for (let i = this.letters._start; i; i = i.right) {
			if (!i.deleted && i.content instanceof Y.ContentString && Y.isDeleted(step.insertions, i.id) && !isIn(whole, i)) out += i.content.str;
		}
		return out;
	}
	/** The new slides that `step` made, each with what was cut from it since. */
	private madeBy(step: Step): [Y.Item, Slide][][] {
		const made = new Map<string, [Y.Item, Slide][]>();
		const markers: [Y.Item, Mark][] = [];
		for (let i = this.letters._start; i; i = i.right) {
			const mark = i.content instanceof Y.ContentEmbed && i.content.embed;
			if (!isMark(mark)) continue;
			markers.push([i, mark]);
			if (mark.fresh && Y.isDeleted(step.insertions, i.id)) made.set(mark.id, []);
		}
		if (!made.size) return [];
		const under = new Map(markers.map(([, m]) => [m.id, m.under]));
		const slides = new Map(this.stored().map((s) => [s.id, s]));
		for (const [item, { id }] of markers) {
			const way = new Set<string>();
			let from: string | undefined = id;
			while (from && !made.has(from) && !way.has(from)) {
				way.add(from);
				from = under.get(from);
			}
			const slide = slides.get(id);
			if (from && slide) made.get(from)?.push([item, slide]);
		}
		return [...made.values()];
	}
	/** A new slide is taken back the way a slide is deleted, with its letters in it: where somebody else has written in it, or is writing
	 *  now, all of it stays, not only their words. */
	private takeBack(step: Step): Set<unknown> {
		const made = this.madeBy(step);
		const whole = new Set<unknown>(made.flat().flatMap(([marker, { id }]) => [marker, id]));
		this.whole.set(step, whole);
		const back = made.length ? this.broughtBack() : [];
		const mine = (r: Run) => !r.text.trim() || (r.client === this.doc.clientID && !back.some((b) => b.from < r.clock + r.len && r.clock < b.to));
		let stays = false;
		for (const all of made) {
			const slides = all.map(([, slide]) => slide);
			if (slides.every((s) => this.runsOf(s).every(mine))) this.remove(slides.map((slide) => ({ slide })), 'back');
			else stays ||= slides.some((s) => this.there(s));
		}
		if (stays) this.onStays?.();
		return whole;
	}
	/** Letters of somebody else that an Undo here brought back. Yjs writes them anew, under this browser's number. */
	private broughtBack(): { from: number; to: number }[] {
		const me = this.doc.clientID;
		const back: { from: number; to: number }[] = [];
		const again: Y.Item[] = [];
		for (let i = this.letters._start; i; i = i.right) if (i.redone) again.push(i);
		// One brought back twice is followed from the first time on.
		again.sort((a, b) => Number(a.id.client === me) - Number(b.id.client === me) || a.id.clock - b.id.clock);
		for (const { id, redone, length } of again) {
			const theirs = id.client !== me || back.some((b) => b.from < id.clock + length && id.clock < b.to);
			if (theirs && redone) back.push({ from: redone.clock, to: redone.clock + length });
		}
		return back;
	}

	/** The deck of a host: from its save, or `text` when it starts one. */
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
				const { end, slides } = slidesOf(text);
				const keys = firstKeys(slides.length);
				const marks: Mark[] = slides.map(({ words: _, ...mark }, n) => ({ id: `${this.doc.clientID}.${n}`, key: keys[n], ...mark }));
				const fm: Mark = { id: `${this.doc.clientID}.fm`, key: '', fm: true };
				// In one go: a place looked up for each slide takes half a minute in a deck of thousands.
				this.letters.applyDelta([fm, text.slice(0, end), ...slides.flatMap(({ words }, n) => [marks[n], words])].filter((x) => x !== '').map((insert) => ({ insert })));
			}, MARKS),
		);
		this.history.clear();
	}

	/** Edits of the Markdown as someone types, each placed in the text the ones before it left. */
	type(edits: readonly Span[], by: By = 'editor'): void {
		this.step(
			by,
			() => {
				const meant = this.with(edits);
				this.keepOpen();
				if (this.read().shown.length) for (const e of edits) this.splice(e);
				this.settle(meant);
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
			this.even(text);
		});
		this.agree();
	}
	/** The blank lines and breaks that are only shown stand as in `text`. One put right can change the next. */
	private even(text: string): void {
		for (let k = 0; k < 8 && this.toString() !== text; k++) {
			// Blank lines shown above a break are fewer once the letters there end in one: they become letters too. The first try can
			// make a letter of one that was shown, which changes nothing yet.
			const less = this.less(text);
			if (less) this.replace(less);
			else this.bare(text);
		}
	}
	/** The blank lines that `text` has more, if that is all. */
	private less(text: string): Span | undefined {
		const e = editOf(this.toString(), text);
		return e && e.from === e.to && !e.insert.trim() ? e : undefined;
	}
	/** Whether all words of one slide are replaced by other words for the same slide: then only the lines that differ change. */
	private sameSlide({ from, to, insert }: Span): boolean {
		const x = insert.includes('\n') && this.read().shown.find((s) => from >= s.from && to <= s.to && from < to);
		return !!x && !x.slide.text.slice(0, from - x.from).trim() && !x.slide.text.slice(to - x.from).trim() && rewritten(x.slide.text, insert);
	}
	/** The line breaks beside a break that are only shown become letters once someone edits there. */
	private solid({ from, to, insert }: Span): void {
		const { shown, text: now } = this.read();
		// The blank lines under a break show only above words: where the slide is left without any on its first line, they would go too.
		const below = shown.find((x) => x.brk && startOf(x) >= to);
		const left = insert + now.slice(to, below ? startOf(below) : undefined);
		const on = shown.findLast((x) => x.brk && x.from <= from);
		const bare = (x: Shown) => x === on && NO_WORDS.test(now.slice(x.from, from) + left);
		const all: [id: string, at: number, text: string][] = [];
		for (const [i, x] of shown.entries()) {
			const [brk, pad] = [startOf(x), startOf(x) - x.pad];
			if (x.pad && to > pad && from < brk + x.brk.length) all.push([shown[i - 1].slide.id, shown[i - 1].slide.text.length, '\n\n'.slice(0, x.pad)]);
			if (x.lead && to > brk && (from < x.from || bare(x))) all.push([x.slide.id, 0, '\n\n']);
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
		const { cuts, joins, gone, words } = this.broken(shown, home, { from, to, insert });
		// Another slide pasted over all of this one: what someone types here meanwhile keeps a slide of its own.
		const all = coversAll(shown[home], at, to);
		const other = all && insert.trim().includes('\n') && !slide.fm && this.up(slide) === undefined && !rewritten(slide.text, insert);
		const end = Math.min(slide.text.length, Math.max(at, to - shown[home].from));
		this.remove(gone);
		if (other) this.instead(shown[home], at, end, words, joins);
		else this.link(joins);
		// Only now the letters: an emptied slide can no longer be told from one that was taken back.
		this.takeOut(cuts.filter((x) => x.slide !== slide), from, to);
		if (other) return;
		if (words || end > at) this.edit(slide.id, at, end, words);
	}
	/** What taking out `from` to `to` does to the slides below `home`: `gone` are deleted, `joins` go on from the one above, and
	 *  from `cuts` letters are taken. `words`: what comes in, with what stays of a break cut at its start or its end. */
	private broken(shown: readonly Shown[], home: number, { from, to, insert }: Span) {
		const gone: Shown[] = [];
		let [before, after] = ['', ''];
		const stay = new Map<Shown, boolean>();
		for (const [i, x] of shown.entries()) {
			const [a, b] = [startOf(x), startOf(x) + x.brk.length];
			if (x.brk === '' || i <= home || from >= b || to <= a) {
				// What went on from a deleted one goes on from the one above.
				stay.set(x, gone.some((g) => g.slide.id === this.up(x.slide)));
				continue;
			}
			if (from > a) before = x.brk.slice(0, from - a);
			// Its break and all its words are taken out: it is deleted, with the letters it had.
			if (coversAll(x, 0, to)) gone.push(x);
			else {
				after = x.brk.slice(to - a);
				stay.set(x, true);
			}
		}
		const rest = gone.at(-1);
		if (rest && to < rest.to) after = rest.slide.text.slice(to - rest.from) + after;
		const words = before + insert + after;
		return { cuts: [...stay.keys()], joins: this.joinsOf(stay, (x) => x.from >= from && x.to <= to && !(words && x === shown[home])), gone, words };
	}
	/** Which of those that `stay` go on from another one from now on: those that have to, and what stood in one slide below a piece
	 *  that is `emptied`. Such a piece shows no more, and its order among the others goes with it. */
	private joinsOf(stay: Map<Shown, boolean>, emptied: (x: Shown) => boolean): Join[] {
		const joins: Join[] = [];
		let [above, below] = ['', false];
		for (const [x, join] of stay) {
			const top = this.up(x.slide) === undefined;
			below &&= join || !top;
			if (join || below) joins.push({ id: x.slide.id, up: above });
			if (!top && x.slide.text && emptied(x)) below = true;
			else above = x.slide.id;
		}
		return joins;
	}
	private link(joins: readonly Join[]): void {
		for (const { id, up } of joins) this.set({ id }, 'under', up);
	}
	/** A new slide with `words` stands where `x` stood, in its break and after its blank lines. Should `x` come back it comes below:
	 *  an open code block in it would hold the new one too. What goes on from `x`, and `joins`, goes on from it. */
	private instead(x: Shown, at: number, end: number, words: string, joins: readonly Join[]): void {
		const { slide } = x;
		const groups = this.groups();
		const g = groups.findIndex((group) => group[0].id === slide.id);
		const before = groups[g - 1]?.[0];
		const [brk, tight] = [this.breakOf(slide), this.tight(slide)];
		const on = groups[g].flatMap((s, k) => (k && this.up(s) === slide.id ? [{ id: s.id, up: groups[g][k - 1].id }] : []));
		const all = slide.text.slice(0, at) + words + slide.text.slice(end);
		// With its letters, as a delete leaves it: where someone is writing in it, all of it stays.
		this.remove([x]);
		const id = this.mark(0, { key: this.keyAfter(before && !before.fm ? this.place(before) : '', slide), brk, ...(tight ? { tight } : {}), fresh: true });
		this.set({ id }, 'live', true);
		this.edit(id, 0, 0, all);
		const joined = new Set(joins.map((j) => j.id));
		this.link([...on.filter((j) => !joined.has(j.id)), ...joins].map((j) => (j.up === slide.id ? { ...j, up: id } : j)));
	}
	/** Where the text the writer meant has no room for a break, there is none: its letters are plain ones from now on. */
	private bare(text: string): void {
		for (let left = 2 * this.read().shown.length; left > 0 && this.toString() !== text && !this.less(text); left--) {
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
		// After each step the next break can stand under other words, and then gets other blank lines. The places of `breaks` are those in `text`.
		const even = () => this.doc.transact(() => this.even(text));
		this.frontMatter(end);
		even();
		const known = new Set(this.read().shown.flatMap((x) => (x.brk ? [startOf(x)] : [])));
		for (const { at, brk } of breaks) {
			if (known.has(at)) continue;
			this.cut(at, brk);
			even();
		}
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
		if (end > ends) for (let k = i; k < shown.length && shown[k].from - between[k].length < end; k++) if (this.up(shown[k].slide) === undefined) this.join(shown, k, between[k]);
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
		const g = this.groups().findIndex((group) => group.some((s) => s.id === x.slide.id));
		const group = this.groups()[g];
		const next = this.groups()[g + 1]?.[0];
		const key = this.keyAfter(group[0].fm ? '' : this.place(group[0]), next);
		this.keep(x.slide.id);
		const id = this.mark(x.slide.at + end - x.from, { key, under: x.slide.id, ...breakMark(this.toString(), at, brk) });
		const { ups } = this;
		const here = group.findIndex((s) => s.id === x.slide.id);
		const above = new Set(group.slice(0, here + 1).map((s) => s.id));
		// What went on from there goes on from the new one, each from the one before it.
		let last = id;
		const on: Join[] = [];
		for (const s of group.slice(here + 1)) {
			if (above.has(ups.get(s.id) ?? '')) on.push({ id: s.id, up: last });
			last = s.id;
		}
		this.doc.transact(() => {
			this.takeOut(shown, at, end);
			this.set({ id }, 'under', '');
			this.link(on);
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
			if (!this.read().shown.length) return this.settle(next);
			this.keepOpen();
			this.agree();
			this.arrange(next, known);
			// What still differs: the front matter, words that went from one slide to another, and blank lines.
			for (const e of lineEdits(this.toString(), next, true).reverse()) this.put(e);
			const left = editOf(this.toString(), next);
			if (left) this.put(left);
			this.settle(next);
		});
	}
	/** An edit of the Studio's. Lines put in at a slide's end are read as starting right behind its last word: with the blank line before them, not the one after.
	 *  Somebody who moves the slide to the deck's end meanwhile takes the slide's last blank line out. */
	private put({ from, to, insert }: Span): void {
		const x = this.read().shown.find((s) => from >= s.from && from <= s.to);
		const [words, rest] = x ? [x.slide.text.slice(0, from - x.from), x.slide.text.slice(from - x.from)] : ['', ''];
		const most = from === to && insert.trim() && !insert.includes('---') && words.trim() && !rest.trim() ? words.length - words.trimEnd().length : 0;
		const n = sharedEnd(words, insert, Math.min(most, insert.length));
		this.splice({ from: from - n, to: to - n, insert: insert.slice(insert.length - n) + insert.slice(0, insert.length - n) });
	}
	/** The deck is what its writer meant. Where the steps above left anything else, or a broken document left no slide to write in,
	 *  new slides hold it: an editor must never show other text than the deck it writes to. */
	private settle(meant: string): void {
		if (this.toString() === meant) return;
		this.remade++;
		this.doc.transact(() => {
			this.remove(this.read().shown.filter((x) => !x.slide.fm));
			const fm = this.stored().find((s) => s.fm) ?? { id: this.mark(0, { key: '', fm: true }), text: '' };
			const { end, slides } = slidesOf(meant);
			this.edit(fm.id, 0, fm.text.length, meant.slice(0, end));
			let key = '';
			for (const { words, ...mark } of slides) {
				key = this.keyAfter(key);
				const id = this.mark(0, { key, ...mark, fresh: true });
				this.set({ id }, 'live', true);
				this.edit(id, 0, 0, words);
			}
		});
	}
	/** How often that was needed. The tests look at it. */
	remade = 0;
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
				const end = below === undefined ? undefined : parts[below][0].slide;
				for (const x of i < 0 ? [null] : parts[i].filter((p, k) => !k || p.brk)) {
					above = this.keyAfter(above, end);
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
			for (const e of lineEdits(now.source.slice(from, to), next.source.slice(meant[k].from, meant[k].to)).reverse()) this.put({ from: from + e.from, to: from + e.to, insert: e.insert });
		}
	}

	/** What the deck would weigh after `change`, tried on a copy. */
	sizeAfter(change: (copy: SlideDoc) => void): number {
		const doc = new Y.Doc();
		const copy = new SlideDoc(doc);
		Y.applyUpdate(doc, yjsAll(this.doc));
		change(copy);
		copy.destroy();
		return deckBytes(doc);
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
