import { beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { yjsGap, yjsHave, yjsSince } from './adapters/yjs';
import { BEAT_ANSWER_MS, FILL, RETRY_MAX_MS, SAME, SILENT_MS, STUCK_MS } from './heal';
import { createHostKey, type HostKey } from './hostkey';
import { createMemoryNetwork, type Fault, type MemoryNetwork } from './memory';
import { TAG_DOC, TAG_HAVE } from './protocol';
import { CLOCK_RESYNC_MS, createSession, MAX_MESSAGE, type Session, type SessionOptions } from './session';
import type { Clock, Stream, Transport } from './types';

// A change that never arrives must be noticed and sent again, whatever the line did to it (#4874). Whole sessions with real Yjs
// documents over the in-memory network, which loses, fails, doubles and delays messages on demand.

/** `heals: false` is a Studio from before this, and what `main` did. */
function stream(doc: Y.Doc, heals: boolean): Stream {
	return {
		encodeAll: () => Y.encodeStateAsUpdate(doc),
		applyRemote: (u) => Y.applyUpdate(doc, u, 'remote'),
		onLocal(cb) {
			const h = (u: Uint8Array, origin: unknown) => {
				if (origin !== 'remote') cb(u);
			};
			doc.on('update', h);
			return () => doc.off('update', h);
		},
		...(heals ? { have: () => yjsHave(doc), since: (have: Uint8Array) => yjsSince(doc, have), gap: () => yjsGap(doc) } : {}),
	};
}

function fakeClock(): Clock & { advance(ms: number): void } {
	let now = 0;
	let n = 0;
	const timers = new Map<number, { at: number; fn: () => void }>();
	return {
		now: () => now,
		setTimeout(fn, ms) {
			timers.set(++n, { at: now + ms, fn });
			return n;
		},
		clearTimeout: (h) => void timers.delete(h as number),
		advance(ms) {
			now += ms;
			for (const [k, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) if (t.at <= now && timers.delete(k)) t.fn();
		},
	};
}

type Peer = { s: Session; doc: Y.Doc; text: Y.Text; t: Transport };
type Message = { tag: number; kind: number; bytes: number; from: string; to: string };

/** A session whose line does what `fault` says once `bad` is set. */
class Room {
	bad = false;
	fault: (m: Message) => Fault | undefined = () => undefined;
	sent: Message[] = [];
	clock = fakeClock();
	peers: Peer[] = [];
	net: MemoryNetwork = createMemoryNetwork((data, from, to) => {
		const m = { tag: data[0], kind: data[1], bytes: data.length, from, to };
		this.sent.push(m);
		return this.bad ? this.fault(m) : undefined;
	});
	private async settle() {
		for (let i = 0; i < 100; i++) {
			await this.net.settle();
			await Promise.all(this.peers.map((p) => p.s.idle()));
			if (this.net.pending() === 0) return;
		}
		throw new Error('the session never came to rest');
	}
	/** Let `ms` go by, half a second at a time, and deliver everything as it comes. */
	async pass(ms = 0) {
		for (let left = ms; left > 0; left -= 500) {
			this.clock.advance(Math.min(500, left));
			// Answers to what this step sent need no more than a few turns; settling every step would cost real milliseconds.
			for (let i = 0; i < 4 && this.net.pending() > 0; i++) await this.net.settle();
			await Promise.resolve();
		}
		await this.settle();
	}
	private add(extra: Partial<SessionOptions>, heals: boolean) {
		const doc = new Y.Doc();
		const t = this.net.join('room', 'secret');
		const p: Peer = { doc, text: doc.getText('source'), t, s: createSession({ transport: t, clock: this.clock, doc: stream(doc, heals), ...extra }) };
		this.peers.push(p);
		return p;
	}
	async open(heals: boolean[], key: HostKey, linkRole: 'edit' | 'view' = 'edit') {
		const host = this.add({ host: { name: 'Host', invite: { title: 'Deck', hostName: 'Host' }, key, autoAdmit: true, linkRole } }, heals[0]);
		host.text.insert(0, 'start');
		for (const [i, h] of heals.slice(1).entries()) {
			this.add({ hostFingerprint: key.fingerprint, autoKnockName: `Guest ${i + 1}` }, h);
			await this.settle();
		}
		// Past the three quick clock samples, so what is counted afterwards is the steady state.
		await this.pass(2000);
		for (const p of this.peers) expect(p.s.getState().members.length, 'witness: everyone is in').toBe(heals.length);
		return this.peers;
	}
	texts = () => this.peers.map((p) => p.text.toString());
}

let KEY: HostKey;
beforeAll(async () => {
	KEY = await createHostKey();
});

const isDoc = (m: Message) => m.tag === TAG_DOC;

describe('a change that never arrived', () => {
	it.each([['lost without a word', 'lost'], ['given up by the transport', 'failed']] as const)('%s is sent again, with what was written on top of it', async (_, fault) => {
		const room = new Room();
		const [host, guest] = await room.open([true, true], KEY);
		room.fault = (m) => (isDoc(m) ? fault : undefined);
		room.bad = true;
		guest.text.insert(5, ' first');
		await room.pass();
		room.bad = false;
		guest.text.insert(11, ' second');
		await room.pass();
		expect(host.text.toString(), 'witness: the second waits for the first').toBe('start');
		await room.pass(RETRY_MAX_MS);
		expect(room.texts()).toEqual(['start first second', 'start first second']);
	});

	it('stays lost without the check (what main did)', async () => {
		const room = new Room();
		const [host, guest] = await room.open([false, false], KEY);
		room.fault = (m) => (isDoc(m) ? 'lost' : undefined);
		room.bad = true;
		guest.text.insert(5, ' first');
		await room.pass();
		room.bad = false;
		guest.text.insert(11, ' second');
		await room.pass(10 * 60_000);
		expect(host.text.toString()).toBe('start');
	});

	it('a lost deletion is noticed too', async () => {
		const room = new Room();
		const [, guest] = await room.open([true, true], KEY);
		room.fault = (m) => (isDoc(m) ? 'lost' : undefined);
		room.bad = true;
		guest.text.delete(0, 2);
		await room.pass();
		room.bad = false;
		await room.pass(RETRY_MAX_MS);
		expect(room.texts()).toEqual(['art', 'art']);
	});

	it('between two guests as well, whichever of them wrote it', async () => {
		for (const who of [1, 2]) {
			const room = new Room();
			const peers = await room.open([true, true, true], KEY);
			const other = peers[who === 1 ? 2 : 1];
			room.fault = (m) => (isDoc(m) && m.to === other.t.selfId ? 'lost' : undefined);
			room.bad = true;
			peers[who].text.insert(5, ' x');
			await room.pass();
			room.bad = false;
			await room.pass(RETRY_MAX_MS);
			expect(room.texts()).toEqual(Array(3).fill('start x'));
		}
	});

	it('a viewer gets what it missed, and nothing it changed goes in', async () => {
		const room = new Room();
		const [host, viewer] = await room.open([true, true], KEY, 'view');
		viewer.text.insert(0, 'MINE ');
		room.fault = (m) => (isDoc(m) ? 'lost' : undefined);
		room.bad = true;
		host.text.insert(5, ' news');
		await room.pass();
		room.bad = false;
		await room.pass(2 * CLOCK_RESYNC_MS);
		expect(host.text.toString()).toBe('start news');
		expect(viewer.text.toString()).toBe('MINE start news');
	});
});

describe('a Studio from before the check', () => {
	it.each([['an old host and a new guest', [false, true]], ['a new host and an old guest', [true, false]]])('%s: a change the new one could not send arrives', async (_, heals) => {
		const room = new Room();
		const peers = await room.open(heals, KEY);
		const fresh = peers[heals.indexOf(true)];
		room.fault = (m) => (isDoc(m) ? 'failed' : undefined);
		room.bad = true;
		fresh.text.insert(5, ' x');
		await room.pass();
		room.bad = false;
		await room.pass(RETRY_MAX_MS);
		expect(room.texts()).toEqual(['start x', 'start x']);
	});

	it.each([['an old host', [false, true]], ['an old guest', [true, false]]])('%s: a new one that sees a hole asks for everything', async (_, heals) => {
		const room = new Room();
		const peers = await room.open(heals, KEY);
		const old = peers[heals.indexOf(false)];
		room.fault = (m) => (isDoc(m) ? 'lost' : undefined);
		room.bad = true;
		old.text.insert(5, ' x');
		await room.pass();
		room.bad = false;
		old.text.insert(7, 'y');
		await room.pass(RETRY_MAX_MS);
		expect(room.texts()).toEqual(['start xy', 'start xy']);
	});
});

describe('what it costs', () => {
	it('at rest: one question and one byte back per pair, every 30 s, and never a document', async () => {
		const room = new Room();
		await room.open([true, true, true, true], KEY);
		await room.pass(CLOCK_RESYNC_MS);
		room.sent = [];
		await room.pass(10 * CLOCK_RESYNC_MS);
		const have = room.sent.filter((m) => m.tag === TAG_HAVE);
		expect(have.length).toBe(10 * 6 * 2);
		expect(have.filter((m) => m.kind === SAME).length).toBe(10 * 6);
		expect(Math.max(...have.map((m) => m.bytes))).toBeLessThan(60);
		expect(room.sent.filter(isDoc)).toEqual([]);
	});

	it('after a pause in writing: one question to each, no answer when they have it all', async () => {
		const room = new Room();
		const [, guest] = await room.open([true, true, true, true], KEY);
		room.sent = [];
		for (let i = 0; i < 10; i++) {
			guest.text.insert(guest.text.length, 'a');
			await room.pass(500);
		}
		await room.pass(3000);
		expect(room.sent.filter((m) => m.tag === TAG_HAVE).length).toBe(3);
	});
});

describe('a line that carries nothing', () => {
	it('a message that waits marks the member, and the mark goes when it is out', async () => {
		const room = new Room();
		const [host, guest] = await room.open([true, true], KEY);
		let out: (ok: boolean) => void = () => {};
		const send = guest.t.send.bind(guest.t);
		guest.t.send = (data, to) => {
			if (data[0] !== TAG_DOC) return send(data, to);
			return new Promise<boolean>((r) => {
				out = (ok) => {
					void send(data, to);
					r(ok);
				};
			});
		};
		guest.text.insert(5, ' x');
		await room.pass(STUCK_MS - 500);
		expect(guest.s.getState().stuck).toEqual([]);
		await room.pass(1000);
		expect(guest.s.getState().stuck).toEqual([host.t.selfId]);
		out(true);
		await room.pass();
		expect(guest.s.getState().stuck).toEqual([]);
		expect(host.text.toString()).toBe('start x');
	});

	it('one way dead: both sides are told, and it goes away when the line is back', async () => {
		const room = new Room();
		const [host, guest] = await room.open([true, true], KEY);
		await room.pass(2 * CLOCK_RESYNC_MS);
		room.fault = (m) => (m.from === guest.t.selfId ? 'lost' : undefined);
		room.bad = true;
		await room.pass(CLOCK_RESYNC_MS + 4 * BEAT_ANSWER_MS);
		expect(guest.s.getState().stuck).toEqual([host.t.selfId]);
		await room.pass(SILENT_MS);
		expect(host.s.getState().stuck).toEqual([guest.t.selfId]);
		room.bad = false;
		await room.pass(2 * BEAT_ANSWER_MS);
		expect(guest.s.getState().stuck).toEqual([]);
		expect(host.s.getState().stuck).toEqual([]);
	});

	it('a member that left is not marked', async () => {
		const room = new Room();
		const [host, guest] = await room.open([true, true], KEY);
		await room.pass(2 * CLOCK_RESYNC_MS);
		room.net.drop(guest.t.selfId);
		await room.pass(2 * SILENT_MS);
		expect(host.s.getState().stuck).toEqual([]);
	});
});

it('a change over the limit is not sent, and its writer is told', async () => {
	const room = new Room();
	const [host, guest] = await room.open([true, true], KEY);
	room.sent = [];
	guest.text.insert(5, 'x'.repeat(MAX_MESSAGE));
	await room.pass(3 * CLOCK_RESYNC_MS);
	expect(guest.s.getState().tooBig).toBe(true);
	expect(host.s.getState().tooBig).toBe(false);
	expect(Math.max(...room.sent.map((m) => m.bytes))).toBeLessThan(1000);
});

/** A repeatable stream of numbers in [0, 1). */
const seeded = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};

/** One made-up session: two to four people write and delete while messages are lost, given up, doubled and delayed. Returns how
 *  many of the letters typed are missing or doubled at the end, how many deleted ones are back, and whether all agree. */
async function madeUp(seed: number, heals: boolean) {
	const rnd = seeded(seed);
	const room = new Room();
	const people = 2 + (seed % 3);
	const peers = await room.open(Array(people).fill(heals), KEY);
	const p = 0.05 + rnd() * 0.4;
	room.fault = () => (rnd() < p ? (['lost', heals ? 'failed' : 'lost', 'twice', 'late'] as const)[Math.floor(rnd() * 4)] : undefined);
	room.bad = true;
	const typed = new Set<string>();
	const gone = new Set<string>();
	for (let i = 0; i < 40; i++) {
		const { text } = peers[Math.floor(rnd() * people)];
		if (rnd() < 0.25 && text.length > 0) {
			const at = Math.floor(rnd() * text.length);
			gone.add(text.toString().slice(at, at + 1));
			text.delete(at, 1);
		} else {
			// Every letter is one of a kind, so each can be counted.
			const letter = String.fromCharCode(0x4e00 + i);
			typed.add(letter);
			text.insert(Math.floor(rnd() * (text.length + 1)), letter);
		}
		if (rnd() < 0.5) await room.pass(Math.floor(rnd() * 3) * 500);
	}
	room.bad = false;
	await room.pass(2 * CLOCK_RESYNC_MS);
	const end = room.texts();
	const count = (c: string) => end[0].split(c).length - 1;
	return { agree: new Set(end).size === 1, wrong: [...typed].filter((c) => count(c) !== (gone.has(c) ? 0 : 1)).length };
}

describe('made-up sessions on a bad line', () => {
	const seeds = Array.from({ length: Number(process.env.HEAL_SEEDS ?? 15) }, (_, i) => i + 1);
	it('everyone ends with the same text, every letter once, nothing deleted back', async () => {
		for (const seed of seeds) expect(await madeUp(seed, true), `seed ${seed}`).toEqual({ agree: true, wrong: 0 });
	});
	it('without the check they do not (what main did)', async () => {
		let bad = 0;
		for (const seed of seeds.slice(0, 10)) if (!(await madeUp(seed, false)).agree) bad++;
		expect(bad).toBeGreaterThan(6);
	});
});

it('nothing but the document goes in as a fill', async () => {
	const room = new Room();
	const [host, guest] = await room.open([true, true], KEY);
	for (const body of [[], [FILL], [FILL, 1, 2, 3], [0], [2, 9], [77, 1]]) void guest.t.send(new Uint8Array([TAG_HAVE, ...body]), host.t.selfId);
	await room.pass(1000);
	expect(host.text.toString()).toBe('start');
	expect(guest.text.toString()).toBe('start');
});
