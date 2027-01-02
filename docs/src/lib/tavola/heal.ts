// "What do you have?": how two members notice that a change never arrived, and send it again (#4874).
//
// A change that is lost leaves a hole: everything its writer adds afterwards builds on it, and the other side holds that back.
// So members compare what they have. One sends its `have` (a digest and a state vector, about 50 bytes); the other answers with
// what is missing, or not at all when both are equal. An answer is never answered with another question, so nothing can run in
// a circle. The bytes come from the app's stream (`Stream.have`, `Stream.since`); this file only knows when to ask.

import { frame, TAG_HAVE } from './protocol.js';
import type { Clock, PeerId, Stream } from './types.js';

/** What a `have` message is: the first byte of its body. */
export const ASK = 0;
/** My own `have`, after I sent what you lacked: send what I lack, and nothing else. */
export const ANSWER = 1;
/** The slow check. It is answered even when both are equal, for silence cannot be told from a dead line. */
export const BEAT = 2;
export const SAME = 3;
/** What the other side lacks. Not sent as a document change of its own kind: it can hold many changes in one. */
export const FILL = 4;
/** "I hear you, and something large is on its way to you": a slow line is not a dead one. With one more byte it asks the same back. */
export const BUSY = 5;

/** A question goes out this long after the last change made here, */
export const QUIET_MS = 2000;
/** and at most this often while someone writes with short pauses. */
export const ASK_MIN_MS = 5000;
/** A message that waits this long to go out means the line is not carrying: people are told. */
export const STUCK_MS = 10_000;
/** How long the slow check waits for its answer before it asks again, and how many misses say the line is dead. */
export const BEAT_ANSWER_MS = 5000;
export const BEAT_MISSES = 3;
/** The other side of that: a member who asks every 30 s and has not been heard for this long. */
export const SILENT_MS = 90_000;
/** The longest pause between two tries after a failure. */
export const RETRY_MAX_MS = 30_000;
/** A hole is often just a big message still on its way behind a small one. */
const GAP_MS = 1000;
/** One peer cannot make us work out what it lacks more often than this. */
const FILL_MIN_MS = 500;
const LOOKS_MS = 2000;
const LOOKS_MAX = 4;
/** A `have` is small: a vector entry is about 7 bytes, one for each page load that ever wrote in the document. */
const MAX_HAVE = 64 * 1024;

type Peer = {
	/** Messages handed to the transport that are not out yet. */
	waiting: number;
	/** When the first of those was handed over. */
	waitingAt: number;
	/** The question that is owed once they are (`ASK` or `BEAT`). */
	due: number | null;
	/** It has sent a `have`: a Studio from before this file never does. */
	known: boolean;
	misses: number;
	/** A message to it was given up since the last try. */
	lost: boolean;
	tries: number;
	filledAt: number;
	/** Its questions answered since `since`: working an answer out takes time on a large document. */
	looks: { since: number; n: number };
	stuck: { waiting: boolean; silent: boolean };
	timers: Partial<Record<'stuck' | 'beat' | 'silent' | 'retry' | 'gap', unknown>>;
};

export type HealOptions = {
	clock: Clock;
	doc: Stream;
	send(to: PeerId, data: Uint8Array): void;
	/** The members this browser has a link to. */
	peers(): PeerId[];
	/** May this browser change the document? */
	canWrite(): boolean;
	/** Put in what a member says is missing here, if that member may change the document. */
	fill(from: PeerId, update: Uint8Array): void;
	/** Ask a peer from before this file for everything it has, and send it ours. */
	wholeSync(to: PeerId): void;
	/** A message to `id` was given up: send again what is not in the document (the roster, the app's posts). */
	again(id: PeerId): void;
	/** The list of members the line does not reach changed. */
	onStuck(): void;
};

export type Heal = ReturnType<typeof createHeal>;

export function createHeal(o: HealOptions) {
	const { clock } = o;
	const peers = new Map<PeerId, Peer>();
	const can = !!o.doc.have && !!o.doc.since;
	let quiet: unknown = null;
	let askedAt = Number.NEGATIVE_INFINITY;

	const at = (id: PeerId): Peer => {
		let p = peers.get(id);
		if (!p) peers.set(id, (p = { waiting: 0, waitingAt: 0, due: null, known: false, misses: 0, lost: false, tries: 0, filledAt: Number.NEGATIVE_INFINITY, looks: { since: Number.NEGATIVE_INFINITY, n: 0 }, stuck: { waiting: false, silent: false }, timers: {} }));
		return p;
	};
	const stop = (p: Peer, name: keyof Peer['timers']) => {
		if (p.timers[name] !== undefined) clock.clearTimeout(p.timers[name]);
		delete p.timers[name];
	};
	/** One timer per purpose: a new one replaces the last. */
	const start = (p: Peer, name: keyof Peer['timers'], ms: number, fn: () => void) => {
		stop(p, name);
		p.timers[name] = clock.setTimeout(() => {
			delete p.timers[name];
			fn();
		}, ms);
	};
	const mark = (p: Peer, why: keyof Peer['stuck'], on: boolean) => {
		if (p.stuck[why] === on) return;
		p.stuck[why] = on;
		o.onStuck();
	};

	/** Something has been on its way for longer than a small message takes. */
	const slow = (p: Peer) => p.waiting > 0 && clock.now() - p.waitingAt >= GAP_MS;
	const put = (id: PeerId, kind: number, rest: Uint8Array) => o.send(id, frame(TAG_HAVE, frame(kind, rest)));
	const say = (id: PeerId, kind: number) => put(id, kind, kind === SAME ? new Uint8Array() : (o.doc.have as () => Uint8Array)());
	const ask = (id: PeerId, kind = ASK) => {
		if (!can || !o.peers().includes(id)) return;
		const p = at(id);
		// What is on its way may be the very thing that is missing: compare once it is out.
		if (p.waiting > 0) {
			p.due = Math.max(p.due ?? ASK, kind);
			if (kind === BEAT && p.known && slow(p)) put(id, BUSY, new Uint8Array(1));
			return;
		}
		say(id, kind);
		if (kind !== BEAT || !p.known) return;
		start(p, 'beat', BEAT_ANSWER_MS, () => {
			if (++p.misses >= BEAT_MISSES) mark(p, 'silent', true);
			ask(id, BEAT);
		});
	};
	/** It answered: the line carries both ways. */
	const answered = (p: Peer) => {
		stop(p, 'beat');
		p.misses = 0;
		mark(p, 'silent', false);
	};

	/** Try again after a failure, with longer and longer pauses. `lost`: a message was given up, whatever was in it. */
	const retry = (id: PeerId, lost: boolean) => {
		const p = at(id);
		if (lost) p.lost = true;
		if (p.timers.retry !== undefined) return;
		start(p, 'retry', Math.min(RETRY_MAX_MS, 2000 * 2 ** p.tries++), () => {
			if (!o.peers().includes(id)) return;
			if (p.lost) o.again(id);
			p.lost = false;
			if (p.known) ask(id);
			else o.wholeSync(id);
		});
	};

	/** `id` has `have`: send what it lacks, and ask for what is missing here. */
	const compare = (id: PeerId, p: Peer, kind: number, have: Uint8Array) => {
		if (slow(p)) {
			p.due ??= ASK;
			if (kind === BEAT) put(id, BUSY, new Uint8Array());
			return;
		}
		const now = clock.now();
		if (now - p.looks.since > LOOKS_MS) p.looks = { since: now, n: 0 };
		if (++p.looks.n > LOOKS_MAX) return;
		const lacks = (o.doc.since as (have: Uint8Array) => Uint8Array | null)(have);
		if (lacks === null) {
			p.tries = 0;
			if (kind === BEAT) say(id, SAME);
			return;
		}
		// What is on its way may be all it lacks.
		if (p.waiting > 0) {
			p.due ??= ASK;
			return;
		}
		// Filled a moment ago: what it lacks may just have crossed this question. Still say what is missing here, or a question
		// that always comes this soon would never get it.
		if (o.canWrite() && now - p.filledAt >= FILL_MIN_MS) {
			p.filledAt = now;
			put(id, FILL, lacks);
		}
		if (kind !== ANSWER) say(id, ANSWER);
	};

	return {
		/** Follow a message to `id` until it is out. `done` settles false when it was given up. */
		sent(id: PeerId, done: Promise<boolean>) {
			const p = at(id);
			if (++p.waiting === 1) {
				p.waitingAt = clock.now();
				start(p, 'stuck', STUCK_MS, () => mark(p, 'waiting', true));
			}
			void done.then((ok) => {
				if (peers.get(id) !== p) return;
				if (--p.waiting === 0) {
					stop(p, 'stuck');
					mark(p, 'waiting', false);
				}
				if (!ok) retry(id, true);
				else if (p.waiting === 0 && p.due !== null) {
					const kind = p.due;
					p.due = null;
					ask(id, kind);
				}
			});
		},
		/** A large message to `id` is getting through: slow is not stuck. */
		moved(id: PeerId) {
			const p = peers.get(id);
			if (!p || p.waiting === 0) return;
			mark(p, 'waiting', false);
			start(p, 'stuck', STUCK_MS, () => mark(p, 'waiting', true));
		},
		/** The document changed here. */
		changed() {
			if (!can) return;
			if (quiet !== null) clock.clearTimeout(quiet);
			quiet = clock.setTimeout(
				() => {
					quiet = null;
					askedAt = clock.now();
					for (const id of o.peers()) ask(id);
				},
				Math.max(QUIET_MS, askedAt + ASK_MIN_MS - clock.now()),
			);
		},
		/** A change from `id` was put in. */
		applied(id: PeerId) {
			if (!can || !o.doc.gap) return;
			const p = at(id);
			if (!o.doc.gap()) {
				stop(p, 'gap');
				return;
			}
			if (p.timers.gap === undefined && p.timers.retry === undefined) start(p, 'gap', GAP_MS, () => o.doc.gap?.() && retry(id, false));
		},
		/** The slow check of one member. */
		beat: (id: PeerId) => ask(id, BEAT),
		/** A `have` message from a member. */
		heard(id: PeerId, body: Uint8Array) {
			if (!can || body.length === 0) return;
			const p = at(id);
			const kind = body[0];
			if (kind === FILL) {
				o.fill(id, body.subarray(1));
				return;
			}
			if (kind > BUSY || kind === FILL || body.length > MAX_HAVE) return;
			p.known = true;
			start(p, 'silent', SILENT_MS, () => mark(p, 'silent', true));
			if (kind === ANSWER || kind === SAME || kind === BUSY) answered(p);
			else if (p.misses === 0) mark(p, 'silent', false);
			if (kind === SAME) p.tries = 0;
			else if (kind === BUSY) body.length > 1 && put(id, BUSY, new Uint8Array());
			else compare(id, p, kind, body.subarray(1));
		},
		stuck: (): PeerId[] => [...peers].filter(([, p]) => p.stuck.waiting || p.stuck.silent).map(([id]) => id),
		forget(id: PeerId) {
			const p = peers.get(id);
			if (!p) return;
			for (const name of Object.keys(p.timers) as Array<keyof Peer['timers']>) stop(p, name);
			peers.delete(id);
			if (p.stuck.waiting || p.stuck.silent) o.onStuck();
		},
		close() {
			if (quiet !== null) clock.clearTimeout(quiet);
			for (const p of peers.values()) for (const name of Object.keys(p.timers) as Array<keyof Peer['timers']>) stop(p, name);
			peers.clear();
		},
	};
}
