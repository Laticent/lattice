// Watches a live session for words of mine that someone's delete left behind (left-behind.ts), takes them out of the deck, and
// keeps them for me (waiting-words.ts). It also tells the others how much of their typing this browser has, which is how each
// browser knows what a delete could not have seen.

import type { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import type { Session } from '@/lib/tavola/session';
import { dropWords, keepWords, onlyInThisTab } from '../waiting-words';
import { afterChange, linesBetween } from './break-keeper';
import { type LeftBehind, leftBehind, type Put, type Range, type Seen } from './left-behind';
import type { Delta } from './text-carry';

/** The most slide changes of mine to know the letters of. For older ones, their titles have to tell. */
const MAX_PUT = 200;
/** The most parts a change that waits for `seen` may have: someone on an older Studio never says it. */
const MAX_PARTS = 500;

type Counts = Record<string, number>;
/** How long a browser waits before it says what it has: one message for all that comes in meanwhile. */
const SEEN_MS = 1000;
/** The most `seen` may take. A member's presence is refused whole over 4 KB (tavola/adapters/yjs.ts), caret and all. */
const SEEN_BYTES = 2048;

/** `seen`, as a peer sent it: counts by client id. */
export function cleanSeen(v: unknown): Counts | undefined {
	if (!v || typeof v !== 'object') return undefined;
	const all = Object.entries(v);
	return JSON.stringify(v).length <= SEEN_BYTES && all.every(([k, n]) => /^\d{1,10}$/.test(k) && Number.isSafeInteger(n) && n >= 0) ? Object.fromEntries(all) : undefined;
}

type Part = Delta[number];
const sizeOf = ({ retain, insert }: Part) => retain ?? (typeof insert === 'number' ? insert : (insert as string).length);
/** Letters `from` to `to` of a part that keeps some or puts some in. */
const partOf = ({ retain, insert }: Part, from: number, to: number): Part => (retain ? { retain: to - from } : { insert: typeof insert === 'number' ? to - from : (insert as string).slice(from, to) });

/** The parts for the first `n` letters of the text that `rest` leads to, taken off `rest`. */
function takeOff(rest: Part[], n: number): Part[] {
	const out: Part[] = [];
	for (let left = n; left > 0; ) {
		const part = rest.shift() ?? { retain: left };
		if (part.delete) {
			out.push(part);
			continue;
		}
		const size = sizeOf(part);
		if (size > left) rest.unshift(partOf(part, left, size));
		out.push(partOf(part, 0, Math.min(left, size)));
		left -= size;
	}
	return out;
}

/** `delta` and then `next`, as one change. `mended`: what `next` puts in is no part of it, and only takes room. */
export function andThen(delta: Delta, next: Delta, mended: boolean): Delta {
	const rest = [...delta];
	const out = next.flatMap((op): Part[] => {
		if (typeof op.insert === 'string') return [{ insert: mended ? op.insert.length : op.insert }];
		const parts = takeOff(rest, op.retain ?? op.delete ?? 0);
		// Letters the first put in and the second took out never were.
		return op.delete ? parts.flatMap((x) => (x.retain ? [{ delete: x.retain }] : x.delete ? [x] : [])) : parts;
	});
	return [...out, ...rest];
}

export class LeftBehindWatch {
	/** This browser's Yjs client ids in the session: a reload starts another one. */
	readonly wroteAs: readonly number[];
	/** How much of whose typing each member has, as they last said: also one whose connection dropped since. */
	private readonly seen = new Map<number, Counts>();
	/** What others changed since the text was `before`, while a member has not said what they had: after a reload that comes later.
	 *  Nothing is taken out until then. Once I change the text myself, nothing is at all: whose slide my letters were on is no longer
	 *  sure, and a slide could go with them. The deck then stays as the shared text merged it. */
	private unchecked: { before: string; delta: Delta } | null = null;
	private put: Put[] = [];
	private telling: ReturnType<typeof setTimeout> | undefined;
	private told = '';

	/** `deck`: where my words wait, or null while the session is bound to none. `before`: my client ids from before a reload. */
	constructor(private readonly ytext: Y.Text, private readonly aw: Awareness, private readonly session: Session, private readonly deck: () => string | null, before: readonly number[] = []) {
		this.wroteAs = [...new Set([...before, aw.clientID])];
	}

	/** Starts telling the others what this browser has. Returns what stops it. */
	start(): () => void {
		const onEdit = (_e: unknown, tr: Y.Transaction) => {
			if (!tr.local) this.tellSoon();
		};
		this.ytext.observe(onEdit);
		// Also when someone comes in: a browser with none of their typing says that too.
		const off = this.session.subscribe(() => this.tellSoon());
		return () => {
			this.ytext.unobserve(onEdit);
			off();
			clearTimeout(this.telling);
		};
	}

	/** The text changed. `before`: what it was, or null when this browser does not follow the session's text. `by`: someone else,
	 *  me, or my own BreakKeeper. Returns where my words are that are taken out next. */
	changed(before: string | null, delta: Delta, by: 'them' | 'me' | 'keeper' = 'them'): Range[] {
		const last = this.unchecked;
		if (before === null || by === 'me') this.unchecked = null;
		else if (last) this.unchecked = { ...last, delta: andThen(last.delta, delta, by === 'keeper') };
		else if (by === 'them') this.unchecked = { before, delta };
		if (last && (this.unchecked?.delta.length ?? 0) > MAX_PARTS) this.unchecked = null;
		return this.check(true);
	}

	/** What `tr`, a change of mine, put in so far is a slide I added or moved, not typing. */
	putSlides(tr: Y.Transaction): void {
		const client = this.aw.clientID;
		const [from, to] = [tr.beforeState.get(client) ?? 0, Y.getState(tr.doc.store, client)];
		if (to > from) this.put = [...this.put, { client, from, to }].slice(-MAX_PUT);
	}

	/** Presence, or who is here, changed. */
	heard(): void {
		for (const [client, state] of this.aw.getStates()) {
			const said = (state as { seen?: Counts }).seen;
			if (client === this.aw.clientID) continue;
			if (said) this.seen.set(client, said);
			// It says nothing, or no longer: what it said before may be too little.
			else this.seen.delete(client);
		}
		this.check(false);
	}

	private tellSoon(): void {
		this.telling ??= setTimeout(() => {
			this.telling = undefined;
			// Everyone who ever typed here: a browser that reloads types on under another id.
			const all = [...Y.decodeStateVector(Y.encodeStateVector(this.ytext.doc as Y.Doc))].filter(([client]) => client !== this.aw.clientID);
			const seen = cleanSeen(Object.fromEntries(all));
			const now = JSON.stringify(seen) ?? '';
			// Too many ever typed here to say it: null, and nobody takes words out from then on.
			if (now !== this.told) this.aw.setLocalStateField('seen', seen ?? null);
			this.told = now;
		}, SEEN_MS);
	}

	/** What each other member has, or null when someone has not said (they just came in, or run an older Studio): then no letter
	 *  is surely one they did not have. */
	private seenByAll(): Seen | null {
		const others = this.session.getState().members.map((m) => m.client).filter((client) => client !== this.aw.clientID);
		const said = new Map<number, Counts>();
		for (const client of others) {
			const seen = client === undefined ? undefined : this.seen.get(client);
			if (client === undefined || !seen) return null;
			said.set(client, seen);
		}
		return said;
	}

	/** `changing`: the text is just changing. */
	private check(changing: boolean): Range[] {
		const last = this.unchecked;
		const seen = last && this.seenByAll();
		if (!last || !seen) return [];
		this.unchecked = null;
		return this.keep(leftBehind(last.before, last.delta, this.ytext, new Set(this.wroteAs), seen, this.put), changing);
	}

	/** Words of mine whose slide someone deleted before they had them: out of the slide next to it, and kept for me. */
	private keep(found: LeftBehind[], changing: boolean): Range[] {
		const deck = this.deck();
		// What a viewer writes reaches nobody: their deck would then differ from the others'.
		if (!deck || !found.length || this.session.getState().me?.role === 'view') return [];
		// Kept first, then taken out. Where they can't be stored, they stay in the deck.
		const kept = found.flatMap(({ slide, words }) => words.map((w) => ({ id: crypto.randomUUID(), ...w, slide, gone: true })));
		for (const w of kept) keepWords(deck, w);
		if (onlyInThisTab(deck)) {
			for (const w of kept) dropWords(deck, w.id);
			return [];
		}
		const doc = this.ytext.doc as Y.Doc;
		const places = found.flatMap((x) => x.now).sort((a, b) => b.from - a.from);
		// Not mine to undo: Undo would put the letters back without their slide.
		const takeOut = (tidy: boolean) => doc.transact(() => {
			for (const { from, to } of places) {
				this.ytext.delete(from, to - from);
				const text = this.ytext.toString();
				const lines = tidy ? linesBetween(text.slice(0, from), text.slice(from)) : '';
				if (lines) this.ytext.insert(from, lines);
			}
		}, 'left-behind');
		// While the text is changing, my BreakKeeper puts right what this leaves. Later, nobody else does.
		if (changing) afterChange(doc, () => takeOut(false));
		else takeOut(true);
		return places;
	}
}
