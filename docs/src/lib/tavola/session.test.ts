import { beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { yStream } from '@/test/y-stream';
import { createHostKey, type HostKey, signCert, signHello, tokenId, verifyChain, verifyHostHello } from './hostkey';
import { formatLink, mintLink, parseFragment, toBase64Url } from './link';
import { createMemoryNetwork, type MemoryNetwork } from './memory';
import { type Control, cleanName, decodeControl, encodeControl, frame, PROTOCOL_VERSION, TAG_AWARENESS, TAG_CONTROL, TAG_DOC, TAG_POST } from './protocol';
import { createSession, END_WAIT_MS, HANDOFF_GRACE_MS, HOST_POLL_MS, MAX_POLL_ROUNDS, MAX_WAITING, type Session, type SessionOptions, uniqueClients } from './session';
import { type Clock, linkKind, type Transport } from './types';

// Every test runs whole sessions over the in-memory network, with a real Yjs document as the
// stream, so the gate is tested against the bytes the Studio will actually send.

/** A clock the test advances by hand. */
function fakeClock(start = 0): Clock & { advance(ms: number): void } {
	let now = start;
	const timers = new Map<number, { at: number; fn: () => void }>();
	let n = 0;
	return {
		now: () => now,
		setTimeout(fn, ms) {
			timers.set(++n, { at: now + ms, fn });
			return n;
		},
		clearTimeout(h) {
			timers.delete(h as number);
		},
		advance(ms) {
			now += ms;
			for (const [k, t] of [...timers]) if (t.at <= now) {
				timers.delete(k);
				t.fn();
			}
		},
	};
}

type Peer = { s: Session; doc: Y.Doc; text: Y.Text; t: Transport };
/** Every session a test made, so `settle` can wait for their async work (signing, verifying). */
const made: Session[] = [];
const track = (s: Session) => {
	made.push(s);
	return s;
};
/** Deliver everything and let every session finish its async work, until nothing moves. */
async function settle(net: MemoryNetwork) {
	for (let i = 0; i < 100; i++) {
		await net.settle();
		await Promise.all(made.map((s) => s.idle()));
		if (net.pending() === 0) {
			await new Promise((r) => setTimeout(r, 0)); // flaky-ok: a 0 ms turn inside a loop bounded by signals (net.settle, every session's idle()); both are re-checked after it, so its length decides nothing
			await Promise.all(made.map((s) => s.idle()));
			if (net.pending() === 0) return;
		}
	}
}
const LINK = { room: 'room', secret: 'secret' };
let KEY: HostKey;
let OTHER: HostKey;
beforeAll(async () => {
	KEY = await createHostKey();
	OTHER = await createHostKey();
});

function host(net: MemoryNetwork, extra: Partial<SessionOptions> = {}, link = LINK): Peer {
	const doc = new Y.Doc();
	const text = doc.getText('source');
	text.insert(0, '# Q3 Board Review\n');
	const t = net.join(link.room, link.secret);
	const s = track(createSession({ transport: t, doc: yStream(doc), ...extra, host: { name: 'Sharmarke', invite: { title: 'Q3 Board Review', hostName: 'Sharmarke', slides: 12 }, key: KEY, ...extra.host } }));
	return { s, doc, text, t };
}

function guest(net: MemoryNetwork, extra: Partial<SessionOptions> = {}, link = LINK): Peer {
	const doc = new Y.Doc();
	const t = net.join(link.room, link.secret);
	const s = track(createSession({ transport: t, doc: yStream(doc), hostFingerprint: KEY.fingerprint, ...extra }));
	return { s, doc, text: doc.getText('source'), t };
}

async function joined(net: MemoryNetwork, h: Peer, name: string, extra: Partial<SessionOptions> = {}): Promise<Peer> {
	const g = guest(net, extra);
	await settle(net);
	g.s.knock(name);
	await settle(net);
	const k = h.s.getState().waiting.find((w) => w.name === name);
	if (k) h.s.admit(k.id);
	await settle(net);
	return g;
}

describe('link', () => {
	it('round-trips a minted link through the fragment', () => {
		const parts = mintLink(KEY.fingerprint);
		const url = formatLink('https://laticent.github.io/feybon/studio/?x=1#old', parts);
		expect(url.startsWith('https://laticent.github.io/feybon/studio/?x=1#live=')).toBe(true);
		expect(parseFragment(new URL(url).hash)).toEqual(parts);
	});
	it('rejects anything that is not exactly a Tavola fragment', () => {
		const { room, secret, host } = mintLink(KEY.fingerprint);
		for (const bad of ['', '#', '#live=', `#live=${room}`, `#live=${room}.${secret}`, `#live=${room}.${secret}.${host}.x`, `#live=${room}.short.${host}`, `#live=${room.slice(1)}.${secret}.${host}`, `#live=${room}.${secret}.${host.slice(1)}`, `#live=${room}.${secret.slice(0, -1)}!.${host}`, `#other=${room}.${secret}.${host}`]) {
			expect(parseFragment(bad), bad).toBeNull();
		}
		expect(parseFragment(`#live=${room}.${secret}.${host}`)).toEqual({ room, secret, host });
	});
});

describe('handshake', () => {
	it('hello → lobby → knock → waiting → admit → live, with the deck synced', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const g = guest(net);
		expect(g.s.getState().stage).toBe('connecting');
		await settle(net);
		expect(g.s.getState().stage).toBe('lobby');
		expect(g.s.getState().invite).toEqual({ title: 'Q3 Board Review', hostName: 'Sharmarke', slides: 12 });
		// Nothing of the deck reaches the lobby.
		expect(g.text.toString()).toBe('');
		g.s.knock('  Amina  ');
		await settle(net);
		expect(g.s.getState().stage).toBe('waiting');
		expect(h.s.getState().waiting.map((w) => w.name)).toEqual(['Amina']);
		h.s.admit(h.s.getState().waiting[0].id);
		await settle(net);
		expect(g.s.getState().stage).toBe('live');
		expect(g.s.getState().me).toMatchObject({ name: 'Amina', role: 'edit', color: 2 });
		expect(g.text.toString()).toBe('# Q3 Board Review\n');
		expect(h.s.getState().members.map((m) => m.name)).toEqual(['Sharmarke', 'Amina']);
		expect(g.s.getState().members.map((m) => m.name)).toEqual(['Sharmarke', 'Amina']);
	});

	it('edits sync both ways once admitted', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const g = await joined(net, h, 'Amina');
		g.text.insert(g.text.length, 'guest edit\n');
		await settle(net);
		expect(h.text.toString()).toContain('guest edit');
		h.text.insert(h.text.length, 'host edit\n');
		await settle(net);
		expect(g.text.toString()).toContain('host edit');
	});

	it('deny ends the guest in `denied` and sends no state', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const g = guest(net);
		await settle(net);
		g.s.knock('Mallory');
		await settle(net);
		h.s.deny(h.s.getState().waiting[0].id);
		await settle(net);
		expect(g.s.getState().stage).toBe('denied');
		expect(g.text.toString()).toBe('');
		expect(h.s.getState().waiting).toEqual([]);
	});

	it('auto-admit lets people in without a click, under the link role', async () => {
		const net = createMemoryNetwork();
		const h = host(net, { host: { name: 'Sharmarke', invite: { title: 'T', hostName: 'Sharmarke' }, key: KEY, autoAdmit: true, linkRole: 'view' } });
		const g = guest(net);
		await settle(net);
		g.s.knock('Chen');
		await settle(net);
		expect(g.s.getState().stage).toBe('live');
		expect(g.s.getState().me?.role).toBe('view');
		expect(h.s.getState().waiting).toEqual([]);
	});

	it('autoKnockName knocks as soon as the host says hello', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const g = guest(net, { autoKnockName: 'Amina' });
		await settle(net);
		expect(g.s.getState().stage).toBe('waiting');
		expect(h.s.getState().waiting[0].name).toBe('Amina');
	});

	it('times out to `host-absent` when nobody hosts, and retry() waits again', async () => {
		const net = createMemoryNetwork();
		const clock = fakeClock();
		const g = guest(net, { clock, lobbyTimeoutMs: 5000 });
		await settle(net);
		clock.advance(5000);
		expect(g.s.getState().stage).toBe('host-absent');
		g.s.retry();
		expect(g.s.getState().stage).toBe('connecting');
		host(net);
		await settle(net);
		expect(g.s.getState().stage).toBe('lobby');
	});
});

describe('the gate', () => {
	it('drops stream bytes from a peer that holds the link but never knocked', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		await settle(net);
		// A raw intruder: joins with the link and pushes an edit straight at the host.
		const intruder = net.join(LINK.room, LINK.secret);
		const ids: string[] = [];
		intruder.onPeerJoin((id) => ids.push(id));
		intruder.onMessage(() => {});
		await settle(net);
		const evil = new Y.Doc();
		evil.getText('source').insert(0, 'INTRUDER ');
		for (const id of ids) intruder.send(frame(TAG_DOC, Y.encodeStateAsUpdate(evil)), id);
		await settle(net);
		expect(h.text.toString()).not.toContain('INTRUDER');
	});

	it('drops stream bytes from a knocker still in the waiting room', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const g = guest(net);
		await settle(net);
		g.s.knock('Mallory');
		await settle(net);
		const evil = new Y.Doc();
		evil.getText('source').insert(0, 'EARLY ');
		g.t.send(frame(TAG_DOC, Y.encodeStateAsUpdate(evil)), h.t.selfId);
		await settle(net);
		expect(h.text.toString()).not.toContain('EARLY');
	});

	it("ignores a view-only member's document edits on every honest peer", async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		const c = await joined(net, h, 'Chen');
		h.s.setRole(c.s.getState().selfId, 'view');
		await settle(net);
		expect(c.s.getState().me?.role).toBe('view');
		// Even a modified client that sends anyway is refused by host and members.
		const evil = new Y.Doc();
		evil.getText('source').insert(0, 'VIEWER ');
		for (const target of [h, a]) c.t.send(frame(TAG_DOC, Y.encodeStateAsUpdate(evil)), target.t.selfId);
		await settle(net);
		expect(h.text.toString()).not.toContain('VIEWER');
		expect(a.text.toString()).not.toContain('VIEWER');
		// And the honest client does not even send.
		c.text.insert(0, 'LOCAL ');
		await settle(net);
		expect(h.text.toString()).not.toContain('LOCAL');
	});

	it('accepts a roster only from the host', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		const c = await joined(net, h, 'Chen');
		// Chen forges a roster that removes the host.
		c.t.send(encodeControl({ t: 'roster', members: [{ id: c.t.selfId, name: 'Chen', role: 'host', color: 1 }], term: 0 }), a.t.selfId);
		await settle(net);
		expect(a.s.getState().members.map((m) => m.name)).toEqual(['Sharmarke', 'Amina', 'Chen']);
	});
});

describe('the cap', () => {
	it('holds 4 people, host included, and tells the fifth the session is full', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		await joined(net, h, 'A');
		await joined(net, h, 'B');
		await joined(net, h, 'C');
		expect(h.s.getState().members).toHaveLength(4);
		const e = guest(net);
		await settle(net);
		e.s.knock('E');
		await settle(net);
		expect(e.s.getState().stage).toBe('full');
		expect(h.s.getState().waiting).toEqual([]);
	});

	it('assigns the four colors once each, reusing a freed one', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'A');
		await joined(net, h, 'B');
		expect(h.s.getState().members.map((m) => m.color)).toEqual([1, 2, 3]);
		h.s.remove(a.s.getState().selfId);
		await settle(net);
		await joined(net, h, 'C');
		expect(h.s.getState().members.map((m) => [m.name, m.color])).toEqual([
			['Sharmarke', 1],
			['B', 3],
			['C', 2],
		]);
	});
});

describe('mesh', () => {
	it('three people converge, whatever order they learn of each other', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		a.text.insert(a.text.length, 'from amina\n');
		const c = await joined(net, h, 'Chen');
		c.text.insert(c.text.length, 'from chen\n');
		await settle(net);
		for (const p of [h, a, c]) {
			expect(p.text.toString()).toContain('from amina');
			expect(p.text.toString()).toContain('from chen');
		}
		expect(new Set([h, a, c].map((p) => p.text.toString())).size).toBe(1);
	});

	it('guests keep editing each other while the host is away', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		const c = await joined(net, h, 'Chen');
		net.drop(h.t.selfId);
		await settle(net);
		expect(a.s.getState().hostAway).toBe(true);
		a.text.insert(0, 'while away ');
		await settle(net);
		expect(c.text.toString()).toContain('while away');
	});
});

describe('management', () => {
	it('remove disconnects the member and every peer stops trusting it', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		const c = await joined(net, h, 'Chen');
		const chenId = c.s.getState().selfId;
		h.s.remove(chenId);
		await settle(net);
		expect(c.s.getState().stage).toBe('removed');
		expect(a.s.getState().members.map((m) => m.name)).toEqual(['Sharmarke', 'Amina']);
		// Its old token no longer re-admits it.
		const back = guest(net, { token: 'whatever', autoKnockName: 'Chen' });
		await settle(net);
		expect(back.s.getState().stage).toBe('waiting');
	});

	it('a dropped member rejoins with its token, keeping name, role and color, without a knock', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		const token = a.s.getState().token;
		expect(token).toBeTruthy();
		net.drop(a.t.selfId);
		await settle(net);
		const again = guest(net, { token: token as string });
		await settle(net);
		expect(again.s.getState().stage).toBe('live');
		expect(again.s.getState().me).toMatchObject({ name: 'Amina', color: 2, role: 'edit' });
		expect(h.s.getState().members.map((m) => m.name)).toEqual(['Sharmarke', 'Amina']);
		expect(again.text.toString()).toBe('# Q3 Board Review\n');
	});

	it('a member renames itself: the host cleans the name, the roster and the token follow, and a reconnect keeps it', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		const token = a.s.getState().token as string;
		a.s.rename('  Amina\u202e   Okafor  ');
		await settle(net);
		expect(h.s.getState().members.map((m) => m.name)).toEqual(['Sharmarke', 'Amina Okafor']);
		expect(a.s.getState().me?.name).toBe('Amina Okafor');
		net.drop(a.t.selfId);
		await settle(net);
		const again = guest(net, { token });
		await settle(net);
		expect(again.s.getState().me?.name).toBe('Amina Okafor');
	});

	it('a second rename inside a second is ignored (one rename is one roster broadcast), and an empty name never blanks anyone', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		a.s.rename('First');
		await settle(net);
		a.s.rename('Second');
		await settle(net);
		expect(h.s.getState().members.map((m) => m.name)).toEqual(['Sharmarke', 'First']);
		a.s.rename('   ');
		await settle(net);
		expect(h.s.getState().members.map((m) => m.name)).toEqual(['Sharmarke', 'First']);
	});

	it('the host renames itself with no rate limit, and everyone sees it', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		h.s.rename('Sharmarke A.');
		h.s.rename('Sharmarke Aden');
		await settle(net);
		expect(h.s.getState().me?.name).toBe('Sharmarke Aden');
		expect(a.s.getState().members.find((m) => m.role === 'host')?.name).toBe('Sharmarke Aden');
	});

	it('a member cannot take another member\'s name, the host\'s included, in any case', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		const c = await joined(net, h, 'Chen');
		a.s.rename('sharmarke');
		c.s.rename('AMINA');
		await settle(net);
		expect(h.s.getState().members.map((m) => m.name)).toEqual(['Sharmarke', 'Amina', 'Chen']);
		h.s.rename('Chen');
		await settle(net);
		expect(h.s.getState().me?.name).toBe('Sharmarke');
	});

	it('a rename sent by a peer that is not a member is ignored by the host (raw message, past the public guard)', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		const stranger = guest(net, {});
		await settle(net);
		const send = (from: { t: Transport }, name: string) => from.t.send(encodeControl({ t: 'rename', name }), h.t.selfId);
		send(stranger, 'Intruder');
		await settle(net);
		expect(h.s.getState().members.map((m) => m.name)).toEqual(['Sharmarke', 'Amina']);
		h.s.remove(a.t.selfId);
		await settle(net);
		send(a, 'Ghost');
		await settle(net);
		expect(h.s.getState().members.map((m) => m.name)).toEqual(['Sharmarke']);
	});

	it('end() moves every member to `ended`', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		h.s.end();
		await settle(net);
		expect(a.s.getState().stage).toBe('ended');
		expect(h.s.getState().stage).toBe('ended');
	});

	it('two rooms on one network never meet', async () => {
		const net = createMemoryNetwork();
		host(net);
		const other = guest(net, {}, { room: 'room', secret: 'different' });
		await settle(net);
		expect(other.s.getState().stage).toBe('connecting');
	});
});

describe('links that come and go (checker findings, 2026-10-06)', () => {
	it('a member link that forms late still syncs both ways', async () => {
		const net = createMemoryNetwork();
		const h = host(net, { host: { name: 'H', invite: { title: 'T', hostName: 'H' }, key: KEY, autoAdmit: true } });
		const a = guest(net, { autoKnockName: 'A' });
		await settle(net);
		// B arrives with its link to A cut, so the roster sync between them is lost.
		const b = guest(net, { autoKnockName: 'B' });
		net.cut(a.t.selfId, b.t.selfId);
		await settle(net);
		a.text.insert(0, 'A1 ');
		await settle(net);
		net.heal(a.t.selfId, b.t.selfId);
		await settle(net);
		a.text.insert(0, 'A2 ');
		await settle(net);
		expect(b.text.toString()).toBe(h.text.toString());
		expect(b.text.toString()).toContain('A2 A1');
	});

	it('a blip that keeps the same ids re-admits the guest instead of splitting the session', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const g = await joined(net, h, 'Amina');
		net.cut(h.t.selfId, g.t.selfId);
		await settle(net);
		net.heal(h.t.selfId, g.t.selfId);
		await settle(net);
		expect(h.s.getState().members.map((m) => m.name)).toEqual(['Sharmarke', 'Amina']);
		expect(g.s.getState().stage).toBe('live');
		g.text.insert(0, 'after ');
		h.text.insert(h.text.length, ' host');
		await settle(net);
		expect(g.text.toString()).toBe(h.text.toString());
	});

	it('a rejoin token never breaks the cap or doubles a color', async () => {
		const net = createMemoryNetwork();
		const h = host(net, { cap: 2 });
		const a = await joined(net, h, 'A');
		const token = a.s.getState().token as string;
		net.drop(a.t.selfId);
		await settle(net);
		await joined(net, h, 'B');
		const back = guest(net, { token });
		await settle(net);
		expect(back.s.getState().stage).toBe('full');
		expect(h.s.getState().members).toHaveLength(2);
		const colors = h.s.getState().members.map((m) => m.color);
		expect(new Set(colors).size).toBe(colors.length);
	});

	it('a guest waiting at the door learns the host left', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const g = guest(net);
		await settle(net);
		g.s.knock('Amina');
		await settle(net);
		net.drop(h.t.selfId);
		await settle(net);
		expect(g.s.getState().stage).toBe('host-absent');
	});

	it('an ending host lets nobody in', async () => {
		const net = createMemoryNetwork();
		const h = host(net, { host: { name: 'H', invite: { title: 'T', hostName: 'H' }, key: KEY, autoAdmit: true } });
		const g = guest(net);
		await settle(net);
		h.s.end();
		g.s.knock('Late');
		await settle(net);
		expect(g.s.getState().stage).not.toBe('live');
		expect(h.s.getState().members).toHaveLength(1);
	});
});

describe('host reload', () => {
	it('a host that reloads with its tokens re-admits members without a knock', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		const tokens = h.s.exportTokens();
		net.drop(h.t.selfId);
		await settle(net);
		expect(a.s.getState().hostAway).toBe(true);
		// The reloaded host: a new peer id, the same room, its tokens and its document state.
		const doc = new Y.Doc();
		Y.applyUpdate(doc, Y.encodeStateAsUpdate(h.doc));
		const t = net.join(LINK.room, LINK.secret);
		const h2 = track(createSession({ transport: t, host: { name: 'Sharmarke', invite: { title: 'T', hostName: 'Sharmarke' }, key: KEY, tokens }, doc: yStream(doc) }));
		await settle(net);
		expect(h2.getState().members.map((m) => m.name)).toEqual(['Sharmarke', 'Amina']);
		expect(a.s.getState()).toMatchObject({ stage: 'live', hostAway: false });
		// Same document lineage, so nothing doubles.
		expect(doc.getText('source').toString()).toBe('# Q3 Board Review\n');
		expect(a.text.toString()).toBe('# Q3 Board Review\n');
	});
});

describe('the host is whoever holds the key (red-team, 2026-10-06)', () => {
	/** A link holder posing as host: a session signed with a DIFFERENT key, same room and secret. */
	const impostor = (net: MemoryNetwork) => {
		const doc = new Y.Doc();
		doc.getText('source').insert(0, 'PWNED');
		const t = net.join(LINK.room, LINK.secret);
		const s = track(createSession({ transport: t, host: { name: 'Sharmarke', invite: { title: 'Q3 Board Review', hostName: 'Sharmarke' }, key: OTHER, autoAdmit: true }, doc: yStream(doc) }));
		return { s, doc, t };
	};

	it('a fake host in the lobby is never believed', async () => {
		const net = createMemoryNetwork();
		impostor(net);
		const g = guest(net, { autoKnockName: 'Amina' });
		await settle(net);
		expect(g.s.getState().stage).toBe('connecting');
		const h = host(net);
		await settle(net);
		expect(g.s.getState().stage).toBe('waiting');
		expect(h.s.getState().waiting.map((w) => w.name)).toEqual(['Amina']);
	});

	it('a fake host cannot take over while the real host is away, and never sees the token', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const g = await joined(net, h, 'Amina');
		net.drop(h.t.selfId);
		await settle(net);
		expect(g.s.getState().hostAway).toBe(true);
		const fake = impostor(net);
		const seen: string[] = [];
		fake.t.onMessage((d) => seen.push(new TextDecoder().decode(d.subarray(1))));
		await settle(net);
		expect(g.s.getState().hostAway).toBe(true);
		expect(g.text.toString()).not.toContain('PWNED');
		expect(seen.some((m) => m.includes('token'))).toBe(false);
	});

	it('a hello signed for someone else is refused (no replay across recipients)', async () => {
		const net = createMemoryNetwork();
		const g = guest(net, { autoKnockName: 'Amina' });
		const raw = net.join(LINK.room, LINK.secret);
		raw.onMessage(() => {});
		raw.onPeerJoin(() => {});
		await settle(net);
		const sig = await signHello(KEY, raw.selfId, 'somebody-else');
		raw.send(encodeControl({ t: 'hello', v: PROTOCOL_VERSION, invite: { title: 'T', hostName: 'H' }, chain: [], key: toBase64Url(KEY.publicRaw), sig }), g.t.selfId);
		await settle(net);
		expect(g.s.getState().stage).toBe('connecting');
	});

	it('a copied token cannot evict a member who is still connected', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		const thief = guest(net, { token: a.s.getState().token as string });
		await settle(net);
		expect(thief.s.getState().stage).toBe('denied');
		expect(h.s.getState().members.map((m) => m.id)).toContain(a.t.selfId);
		a.text.insert(0, 'still here ');
		await settle(net);
		expect(h.text.toString()).toContain('still here');
	});

	it('a denied peer cannot knock its way back into the waiting room', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const g = guest(net);
		await settle(net);
		g.s.knock('Mallory');
		await settle(net);
		h.s.deny(h.s.getState().waiting[0].id);
		await settle(net);
		for (let i = 0; i < 5; i++) g.t.send(encodeControl({ t: 'knock', v: PROTOCOL_VERSION, name: 'Mallory' }), h.t.selfId);
		await settle(net);
		expect(h.s.getState().waiting).toEqual([]);
	});

	it('a promoted viewer resyncs, so its later edits are not stranded', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const v = await joined(net, h, 'Chen');
		h.s.setRole(v.t.selfId, 'view');
		await settle(net);
		// While view-only, Chen's local changes go nowhere (here: a stray local edit).
		v.text.insert(0, 'while viewing ');
		await settle(net);
		h.s.setRole(v.t.selfId, 'edit');
		await settle(net);
		v.text.insert(0, 'after promotion ');
		await settle(net);
		expect(h.text.toString()).toContain('after promotion');
		expect(h.text.toString()).toBe(v.text.toString());
	});

	it('malformed or oversized stream bytes from a member are dropped without breaking the session', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		a.t.send(frame(TAG_DOC, new Uint8Array([1, 2, 3])), h.t.selfId);
		a.t.send(frame(TAG_DOC, new Uint8Array(4 * 1024 * 1024 + 1)), h.t.selfId);
		await settle(net);
		a.text.insert(0, 'fine ');
		await settle(net);
		expect(h.text.toString()).toContain('fine');
	});
});

describe('round 2 (red-team + checker, 2026-10-06)', () => {
	/** A raw transport that answers nothing: a link holder with its own code. */
	const raw = (net: MemoryNetwork, id?: string) => {
		const t = net.join(LINK.room, LINK.secret, id);
		const got: Uint8Array[] = [];
		t.onMessage((d) => got.push(d));
		t.onPeerJoin(() => {});
		t.onPeerLeave(() => {});
		return { t, got };
	};
	const text = (s: string) => new TextEncoder().encode(s);

	it("a link holder reconnecting under the host's old id is obeyed in nothing until a fresh signed hello", async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const g = await joined(net, h, 'Amina');
		const hostId = h.t.selfId;
		net.drop(hostId);
		await settle(net);
		const squat = raw(net, hostId);
		await settle(net);
		const evil = new Y.Doc();
		Y.applyUpdate(evil, Y.encodeStateAsUpdate(g.doc));
		evil.getText('source').insert(0, 'PWNED ');
		squat.t.send(frame(TAG_DOC, Y.encodeStateAsUpdate(evil)), g.t.selfId);
		squat.t.send(encodeControl({ t: 'roster', members: [{ id: hostId, name: 'Sharmarke', role: 'host', color: 1 }, { id: g.t.selfId, name: 'Amina', role: 'view', color: 2 }], term: 0 }), g.t.selfId);
		squat.t.send(encodeControl({ t: 'sync' }), g.t.selfId);
		squat.t.send(encodeControl({ t: 'removed' }), g.t.selfId);
		await settle(net);
		const st = g.s.getState();
		expect(st.stage).toBe('live');
		expect(st.me?.role).toBe('edit');
		expect(g.text.toString()).not.toContain('PWNED');
		g.text.insert(0, 'typed while the host is away ');
		await settle(net);
		// The guest's deck never went to the squatter.
		expect(squat.got.some((d) => d[0] === TAG_DOC)).toBe(false);
	});

	it('a link holder reconnecting under a departed MEMBER id gets nothing from the others', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		const b = await joined(net, h, 'Bo');
		const aId = a.t.selfId;
		net.drop(aId);
		await settle(net);
		expect(b.s.getState().members.some((m) => m.id === aId)).toBe(false);
		const squat = raw(net, aId);
		await settle(net);
		squat.t.send(encodeControl({ t: 'sync' }), b.t.selfId);
		await settle(net);
		b.text.insert(0, 'secret ');
		await settle(net);
		expect(squat.got.some((d) => d[0] === TAG_DOC)).toBe(false);
	});

	it('a member whose seat was taken while its link was down is told so, not left editing into nothing', async () => {
		const net = createMemoryNetwork();
		const h = host(net, { cap: 2 });
		const a = await joined(net, h, 'Amina');
		net.cut(h.t.selfId, a.t.selfId);
		await settle(net);
		await joined(net, h, 'Bo');
		net.heal(h.t.selfId, a.t.selfId);
		await settle(net);
		expect(a.s.getState().stage).toBe('full');
		expect(a.s.getState().members).toEqual([]);
	});

	it('a hello from another protocol version says so instead of timing out as a network problem', async () => {
		const net = createMemoryNetwork();
		const g = guest(net);
		const r = raw(net);
		await settle(net);
		r.t.send(encodeControl({ t: 'hello', v: PROTOCOL_VERSION + 1, invite: { title: '', hostName: '' }, key: '', chain: [], sig: '' }), g.t.selfId);
		await settle(net);
		expect(g.s.getState().stage).toBe('outdated');
		// A real host of this version still takes the guest on.
		host(net);
		await settle(net);
		expect(g.s.getState().stage).toBe('lobby');
	});

	describe('a host that comes back in a newer version', () => {
		/** The hellos `t` sends to `to` from now on. */
		const hellosTo = (t: Transport, to: string) => {
			const sent: Extract<Control, { t: 'hello' }>[] = [];
			const send = t.send.bind(t);
			t.send = (data, peer) => {
				const m = data[0] === TAG_CONTROL ? (JSON.parse(new TextDecoder().decode(data.subarray(1))) as Control) : null;
				if (m?.t === 'hello' && peer === to) sent.push(m);
				return send(data, peer);
			};
			return sent;
		};

		it('a member that is live is told, and keeps nobody for company: it neither goes on alone nor takes over', async () => {
			const net = createMemoryNetwork();
			const h = host(net);
			const g = await joined(net, h, 'Amina');
			h.s.leave();
			await settle(net);
			expect(g.s.getState()).toMatchObject({ stage: 'live', hostAway: true });
			const newer = raw(net);
			await settle(net);
			const to = g.t.selfId;
			const hello = async (key: HostKey) => newer.t.send(encodeControl({ t: 'hello', v: PROTOCOL_VERSION + 1, invite: { title: 'T', hostName: 'H' }, chain: [], key: toBase64Url(key.publicRaw), sig: await signHello(key, newer.t.selfId, to) }), to);
			await hello(OTHER); // not this session's host
			await settle(net);
			expect(g.s.getState().stage).toBe('live');
			await hello(KEY);
			await settle(net);
			expect(g.s.getState()).toMatchObject({ stage: 'outdated', members: [] });
			expect(g.s.getState().token).not.toBeNull(); // the reload joins again without a knock
		});

		it('a version 2 tab, which takes no notice of a newer hello, hears one in its own version and is turned down', async () => {
			const net = createMemoryNetwork();
			const old = raw(net);
			const heard: Control[] = [];
			old.t.onMessage((d) => heard.push(JSON.parse(new TextDecoder().decode(d.subarray(1))) as Control));
			const back = host(net, { host: { name: 'Sharmarke', key: KEY, invite: { title: 'T', hostName: 'Sharmarke' }, tokens: [['id', { name: 'Amina', role: 'edit', color: 2 }]] } });
			await settle(net);
			const two = heard.find((m) => m.t === 'hello' && m.v === 2) as Extract<Control, { t: 'hello' }>;
			expect(await verifyHostHello(KEY.fingerprint, two.key, two.chain, two.sig, back.t.selfId, old.t.selfId)).not.toBeNull();
			old.t.send(encodeControl({ t: 'knock', name: 'Amina', token: 'theirs' }), back.t.selfId);
			await settle(net);
			expect(heard.at(-1)).toEqual({ t: 'deny', reason: 'denied' });
			expect(back.s.getState().members).toHaveLength(1);
		});

		it('a new session says hello in its own version only, and a tab of this one is never told to reload by the other', async () => {
			const net = createMemoryNetwork();
			const h = host(net);
			const seen = new Set<string>();
			const g = guest(net);
			const sent = hellosTo(h.t, g.t.selfId);
			g.s.subscribe(() => void seen.add(g.s.getState().stage));
			await settle(net);
			expect(new Set(sent.map((m) => m.v))).toEqual(new Set([PROTOCOL_VERSION]));
			h.s.leave();
			const back = host(net, { host: { name: 'Sharmarke', key: KEY, invite: { title: 'T', hostName: 'Sharmarke' }, tokens: [['id', { name: 'Amina', role: 'edit', color: 2 }]] } });
			const again = hellosTo(back.t, g.t.selfId);
			await settle(net);
			expect(new Set(again.map((m) => m.v))).toEqual(new Set([PROTOCOL_VERSION, 2]));
			expect(g.s.getState().stage).toBe('lobby');
			expect(seen).not.toContain('outdated');
		});
	});

	it(`the host holds at most ${MAX_WAITING} knocks at once`, async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		for (let i = 0; i < MAX_WAITING + 3; i++) guest(net, { autoKnockName: `G${i}` });
		await settle(net);
		expect(h.s.getState().waiting.length).toBe(MAX_WAITING);
	});

	it('names lose bidi overrides and zero-width characters', () => {
		expect(cleanName('Ann\u202Eeb\u200B')).toBe('Anneb');
		expect(cleanName('\u200B\u200F')).toBe('Guest');
	});

	it('the roster binds each member to the client id it knocked with, and refuses a taken one', async () => {
		const net = createMemoryNetwork();
		const h = host(net, { client: 111 });
		const a = await joined(net, h, 'Amina', { client: 222 });
		const m = await joined(net, h, 'Mallory', { client: 111 });
		const byName = Object.fromEntries(a.s.getState().members.map((x) => [x.name, x.client]));
		expect(byName).toEqual({ Sharmarke: 111, Amina: 222, Mallory: undefined });
		expect(m.s.getState().stage).toBe('live');
	});

	it('a client id belongs to the token that first claimed it: a newcomer cannot take a dropped member\'s id, and the member gets it back', async () => {
		const net = createMemoryNetwork();
		const h = host(net, { client: 111 });
		const a = await joined(net, h, 'Amina', { client: 222 });
		const token = a.s.getState().token as string;
		net.drop(a.t.selfId);
		await settle(net);
		// While Amina is away, someone else knocks claiming her client id (it travels in the clear in awareness).
		const eve = await joined(net, h, 'Eve', { client: 222 });
		expect(eve.s.getState().stage).toBe('live');
		expect(h.s.getState().members.find((m) => m.name === 'Eve')?.client).toBeUndefined();
		// Amina rejoins with her token and speaks for her id again.
		const again = guest(net, { token, client: 222 });
		await settle(net);
		expect(again.s.getState().stage).toBe('live');
		expect(h.s.getState().members.find((m) => m.name === 'Amina')?.client).toBe(222);
	});

	it('a roster that names one client id twice keeps it for the first member only', () => {
		const m = (id: string, client?: number) => ({ id, name: id, role: 'edit' as const, color: 1 as const, ...(client !== undefined ? { client } : {}) });
		expect(uniqueClients([m('a', 5), m('b', 5), m('c', 6), m('d')]).map((x) => x.client)).toEqual([5, undefined, 6, undefined]);
	});

	it('posts reach members only, with the transport sender, never from a stranger', async () => {
		const net = createMemoryNetwork();
		const posts: Array<[string, string]> = [];
		const h = host(net, { onPost: (d, from) => posts.push([new TextDecoder().decode(d), from]) });
		const a = await joined(net, h, 'Amina');
		const r = raw(net);
		await settle(net);
		a.s.post(text('hi'));
		r.t.send(frame(TAG_POST, text('spam')), h.t.selfId);
		await settle(net);
		expect(posts).toEqual([['hi', a.t.selfId]]);
		// ...and a stranger is never sent one.
		h.s.post(text('to all'));
		await settle(net);
		expect(r.got.some((d) => d[0] === TAG_POST)).toBe(false);
	});

	it('awareness bytes are gated like the document', async () => {
		const net = createMemoryNetwork();
		const seen: string[] = [];
		const hDoc = new Y.Doc();
		const t = net.join(LINK.room, LINK.secret);
		track(createSession({ transport: t, doc: yStream(hDoc), awareness: { encodeAll: () => new Uint8Array(), applyRemote: (_u, from) => seen.push(from), onLocal: () => () => {} }, host: { name: 'H', invite: { title: 'T', hostName: 'H' }, key: KEY } }));
		const r = raw(net);
		await settle(net);
		r.t.send(frame(TAG_AWARENESS, new Uint8Array([0])), t.selfId);
		await settle(net);
		expect(seen).toEqual([]);
	});

	it("after a host reload, the host's OLD id is nobody: a squatter on it gets nothing and is obeyed in nothing", async () => {
		const net = createMemoryNetwork();
		const h1 = host(net);
		const g = await joined(net, h1, 'Amina');
		const oldId = h1.t.selfId;
		net.drop(oldId);
		await settle(net);
		// The host reloads WITHOUT the guest's token (its save was older than the admission).
		const h2 = host(net);
		await settle(net);
		expect(g.s.getState().members.some((m) => m.id === oldId)).toBe(false);
		const squat = raw(net, oldId);
		await settle(net);
		const evil = new Y.Doc();
		Y.applyUpdate(evil, Y.encodeStateAsUpdate(g.doc));
		evil.getText('source').insert(0, 'PWNED ');
		squat.t.send(frame(TAG_DOC, Y.encodeStateAsUpdate(evil)), g.t.selfId);
		g.text.insert(0, 'secret ');
		await settle(net);
		expect(g.text.toString()).not.toContain('PWNED');
		expect(squat.got.some((d) => d[0] === TAG_DOC)).toBe(false);
		expect(h2.s.getState().waiting.map((w) => w.name)).toEqual(['Amina']);
	});

	it('a hello whose link dropped while it was being verified is not trusted', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const g = await joined(net, h, 'Amina');
		const hostId = h.t.selfId;
		net.drop(hostId);
		await settle(net);
		// The real host's link comes back and says hello, then drops before the guest has verified it…
		const back = raw(net, hostId);
		await net.settle();
		const sig = await signHello(KEY, hostId, g.t.selfId);
		// Sent and dropped in the same turn: the guest is still verifying when the leave lands.
		back.t.send(encodeControl({ t: 'hello', v: PROTOCOL_VERSION, invite: { title: 'T', hostName: 'H' }, chain: [], key: toBase64Url(KEY.publicRaw), sig }), g.t.selfId);
		net.drop(hostId);
		await settle(net);
		// …and a squatter takes the id.
		const squat = raw(net, hostId);
		await settle(net);
		squat.t.send(encodeControl({ t: 'removed' }), g.t.selfId);
		await settle(net);
		expect(g.s.getState().stage).toBe('live');
		expect(g.s.getState().hostAway).toBe(true);
	});

	it('two guests whose own link blips converge again, vouched for by the host', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		const b = await joined(net, h, 'Bo');
		net.cut(a.t.selfId, b.t.selfId);
		await settle(net);
		net.heal(a.t.selfId, b.t.selfId);
		await settle(net);
		b.text.insert(0, 'from Bo ');
		await settle(net);
		expect(a.text.toString()).toBe(b.text.toString());
		expect(a.s.getState().members.map((m) => m.name).sort()).toEqual(['Amina', 'Bo', 'Sharmarke']);
	});

	it('a host that sees a member join again without a leave treats it as a fresh link', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		// Trystero's "peer replaced": the guest saw the host's link go and come back, but the host
		// gets only a join for a member it still counts — so without handling it, nobody would ever
		// say hello again and the guest would stay "host away" for good.
		net.announce(a.t.selfId, h.t.selfId, 'leave');
		net.announce(a.t.selfId, h.t.selfId, 'join');
		net.announce(h.t.selfId, a.t.selfId, 'join');
		await settle(net);
		expect(a.s.getState().hostAway).toBe(false);
		expect(a.s.getState().stage).toBe('live');
		expect(h.s.getState().members.map((m) => m.name)).toEqual(['Sharmarke', 'Amina']);
		a.text.insert(0, 'still here ');
		await settle(net);
		expect(h.text.toString()).toContain('still here');
	});

	it('the session clock: a member whose own clock is 90 s off reads the host\'s time', async () => {
		const net = createMemoryNetwork();
		const hostClock = fakeClock(1_000_000);
		const guestClock = fakeClock(1_000_000 - 90_000);
		const h = host(net, { clock: hostClock });
		const g = await joined(net, h, 'Amina', { clock: guestClock });
		await settle(net);
		expect(g.s.getState().stage).toBe('live');
		expect(g.s.now()).toBe(h.s.now());
		// It keeps tracking as both clocks run.
		hostClock.advance(5000);
		guestClock.advance(5000);
		expect(g.s.now()).toBe(h.s.now());
	});
});

describe('connection paths (two-network check)', () => {
	it('reports the path to members only, never to a stranger holding the link', async () => {
		const net = createMemoryNetwork();
		const doc = new Y.Doc();
		doc.getText('source').insert(0, 'x');
		const inner = net.join(LINK.room, LINK.secret);
		const t: Transport = { ...inner, selfId: inner.selfId, send: (d, to) => inner.send(d, to), onMessage: (cb) => inner.onMessage(cb), onPeerJoin: (cb) => inner.onPeerJoin(cb), onPeerLeave: (cb) => inner.onPeerLeave(cb), leave: () => inner.leave(), paths: async () => Object.fromEntries(['peer2', 'peer3'].map((id) => [id, { local: 'srflx', remote: 'host', protocol: 'udp' }])) };
		const h = { s: track(createSession({ transport: t, doc: yStream(doc), host: { name: 'Sharmarke', invite: { title: 'T', hostName: 'Sharmarke' }, key: KEY } })) } as Peer;
		await joined(net, h, 'Amina');
		guest(net); // peer3: holds the link, never knocks
		await settle(net);
		const paths = await h.s.paths();
		expect(Object.keys(paths)).toEqual(['peer2']);
		expect(linkKind(paths.peer2)).toBe('direct');
		expect(linkKind({ local: 'host', remote: 'host', protocol: 'udp' })).toBe('local');
		expect(linkKind({ local: 'srflx', remote: 'relay', protocol: 'udp' })).toBe('relay');
	});
});

describe('succession: a regency while the host is away (2026-10-07)', () => {
	/** Advance in 500 ms steps, settling between, so timers set by timers fire too. */
	const until = async (net: MemoryNetwork, clock: ReturnType<typeof fakeClock>, ms: number) => {
		for (let left = ms; left > 0; left -= 500) {
			clock.advance(Math.min(500, left));
			await settle(net);
		}
	};
	const ROUND = HANDOFF_GRACE_MS + HOST_POLL_MS;
	const hostOf = (p: Peer) => p.s.getState().members.find((m) => m.role === 'host');
	/** Host + Amina (edit, so the heir) + Chen, all on one fake clock. */
	async function trio(extra: Partial<SessionOptions> = {}) {
		const net = createMemoryNetwork();
		const clock = fakeClock(1_000_000);
		const h = host(net, { clock, ...extra });
		const a = await joined(net, h, 'Amina', { clock });
		const c = await joined(net, h, 'Chen', { clock });
		await settle(net);
		return { net, clock, h, a, c };
	}
	/** A hello from a raw transport, signed by `key` at the end of `chain`. */
	const helloFrom = async (raw: Transport, key: HostKey, chain: Awaited<ReturnType<typeof signCert>>[], to: string) =>
		raw.send(encodeControl({ t: 'hello', v: PROTOCOL_VERSION, invite: { title: 'T', hostName: 'H' }, chain, key: toBase64Url(KEY.publicRaw), sig: await signHello(key, raw.selfId, to) }), to);

	it('the host names the first editor as heir, and everyone sees who it is', async () => {
		const { h, a, c } = await trio();
		for (const p of [h, a, c]) expect(p.s.getState().heir).toBe(a.t.selfId);
	});

	it('after the grace period the heir hosts: members rejoin it by token, edits flow, and a newcomer can knock', async () => {
		const { net, clock, h, a, c } = await trio();
		net.drop(h.t.selfId);
		await settle(net);
		expect(a.s.getState().hostAway).toBe(true);
		await until(net, clock, HANDOFF_GRACE_MS - 1000);
		expect(a.s.getState().isHost).toBe(false);
		await until(net, clock, 1000 + HOST_POLL_MS);
		expect(a.s.getState()).toMatchObject({ isHost: true, stage: 'live', hostAway: false });
		expect(a.s.getState().me).toMatchObject({ name: 'Amina', role: 'host', color: 2 });
		expect(c.s.getState().members.map((m) => [m.name, m.role])).toEqual([['Amina', 'host'], ['Chen', 'edit']]);
		expect(c.s.getState().me).toMatchObject({ name: 'Chen', role: 'edit', color: 3 });
		c.text.insert(0, 'C ');
		a.text.insert(0, 'A ');
		await settle(net);
		expect(a.text.toString()).toBe(c.text.toString());
		const d = guest(net, { clock });
		await settle(net);
		d.s.knock('Dana');
		await settle(net);
		a.s.admit(a.s.getState().waiting[0].id);
		await settle(net);
		expect(d.s.getState().stage).toBe('live');
		expect(d.text.toString()).toBe(a.text.toString());
		expect(a.s.getState().heir).toBe(c.t.selfId);
	});

	it('the first host coming back from a reload takes the session back; the regent hands back the people it let in', async () => {
		const { net, clock, h, a, c } = await trio();
		const saved = h.s.succession();
		const tokens = h.s.exportTokens();
		net.drop(h.t.selfId);
		await settle(net);
		await until(net, clock, ROUND);
		expect(a.s.getState().isHost).toBe(true);
		// Amina's regency lets Dana in.
		const d = guest(net, { clock });
		await settle(net);
		d.s.knock('Dana');
		await settle(net);
		a.s.admit(a.s.getState().waiting[0].id);
		await settle(net);
		expect(d.s.getState().stage).toBe('live');
		// The first host's tab returns from its save.
		const { key: _k, selfToken, ...succession } = saved as NonNullable<typeof saved>;
		const back = host(net, { clock, host: { name: 'Sharmarke', invite: { title: 'Q3', hostName: 'Sharmarke' }, key: KEY, tokens, selfToken, succession } });
		await settle(net);
		await until(net, clock, 2000);
		expect(back.s.getState().isHost).toBe(true);
		expect(a.s.getState()).toMatchObject({ isHost: false, stage: 'live' });
		expect(back.s.getState().members.map((m) => m.name).sort()).toEqual(['Amina', 'Chen', 'Dana', 'Sharmarke']);
		for (const p of [a, c, d]) expect(hostOf(p)?.id).toBe(back.t.selfId);
		// Dana walked back in by the token Amina gave her: no knock waiting.
		expect(back.s.getState().waiting).toEqual([]);
		back.text.insert(0, 'S ');
		await settle(net);
		for (const p of [a, c, d]) expect(p.text.toString()).toBe(back.text.toString());
	});

	it('a first host that comes back in an older tab: the regent and its members are told, a host it does not outrank is not', async () => {
		const { net, clock, h, a, c } = await trio();
		const older = async (term: number, to: string) => {
			const t = net.join(LINK.room, LINK.secret);
			await settle(net);
			const chain = term ? [await signCert(KEY, toBase64Url(KEY.publicRaw), term, 2 ** 40)] : [];
			t.send(encodeControl({ t: 'hello', v: PROTOCOL_VERSION - 1, invite: { title: 'T', hostName: 'H' }, chain, key: toBase64Url(KEY.publicRaw), sig: await signHello(KEY, t.selfId, to) }), to);
			await settle(net);
		};
		await older(0, c.t.selfId); // its own second tab, left open
		expect(c.s.getState().stage).toBe('live');
		net.drop(h.t.selfId);
		await settle(net);
		await until(net, clock, ROUND);
		expect(a.s.getState().isHost).toBe(true);
		await older(0, a.t.selfId); // not yet back above the regent
		expect(a.s.getState().stage).toBe('live');
		for (const p of [a, c]) {
			await older(2 ** 30, p.t.selfId);
			expect(p.s.getState()).toMatchObject({ stage: 'outdated', hostIsOlder: true, members: [] });
		}
	});

	it('a newer hello from whoever the session took over from moves nobody, nor does one at the first host', async () => {
		const { net, h, a, c } = await trio();
		h.s.remove(a.t.selfId);
		await settle(net);
		const floor = c.s.getState().minTerm;
		const ex = await createHostKey();
		const chain = [await signCert(KEY, toBase64Url(ex.publicRaw), 1, floor - 1)];
		const t = net.join(LINK.room, LINK.secret);
		await settle(net);
		for (const [to, key, certs] of [[c.t.selfId, ex, chain], [h.t.selfId, KEY, []]] as const) {
			t.send(encodeControl({ t: 'hello', v: PROTOCOL_VERSION + 1, invite: { title: 'T', hostName: 'H' }, chain: [...certs], key: toBase64Url(KEY.publicRaw), sig: await signHello(key, t.selfId, to) }), to);
		}
		await settle(net);
		for (const p of [h, c]) expect(p.s.getState().stage).toBe('live');
	});

	it('a first host that `yields` leaves the session to whoever took it over, and still ends one nobody did', async () => {
		for (const takenOver of [true, false]) {
			const { net, clock, h, a, c } = await trio();
			const saved = h.s.succession();
			const tokens = h.s.exportTokens();
			net.drop(h.t.selfId);
			await settle(net);
			if (takenOver) await until(net, clock, ROUND);
			expect(a.s.getState().isHost).toBe(takenOver);
			const { key: _k, selfToken, ...succession } = saved as NonNullable<typeof saved>;
			const back = host(net, { clock, host: { name: 'Sharmarke', invite: { title: 'Q3', hostName: 'Sharmarke' }, key: KEY, tokens, selfToken, succession, yields: true } });
			await settle(net);
			await until(net, clock, 2000);
			expect(back.s.getState().isHost).toBe(!takenOver);
			expect(a.s.getState().isHost).toBe(takenOver);
			if (takenOver) expect(hostOf(c)?.id).toBe(a.t.selfId);
			back.s.end();
			await settle(net);
			for (const p of [a, c]) expect(p.s.getState().stage).toBe(takenOver ? 'live' : 'ended');
		}
	});

	/** Counts how often `p` leaves the room. */
	const leaves = (p: { t: Transport }) => {
		const n = { left: 0 };
		const leave = p.t.leave;
		p.t.leave = () => {
			n.left++;
			return leave();
		};
		return n;
	};

	// A host that ends just after its own reload, or while a member's link is down, reached only whoever was connected at
	// that moment: the others stayed "live", and the heir took the ended session over.
	it('end() also reaches a member whose link is down, when it comes back, and its heir never takes over', async () => {
		const { net, clock, h, a, c } = await trio();
		net.cut(h.t.selfId, a.t.selfId);
		await settle(net);
		h.s.end();
		await settle(net);
		expect(c.s.getState().stage).toBe('ended');
		expect(a.s.getState().stage).toBe('live');
		await until(net, clock, END_WAIT_MS - 2000);
		// Whoever finds the link now is turned away at once, not told that somebody was asked to let them in.
		const stranger = guest(net, { clock, autoKnockName: 'Eve' });
		await settle(net);
		expect(stranger.s.getState().stage).toBe('denied');
		net.heal(h.t.selfId, a.t.selfId);
		await settle(net);
		expect(a.s.getState().stage).toBe('ended');
		await until(net, clock, ROUND);
		expect(a.s.getState().isHost).toBe(false);
	});

	it('a host back from a reload that ends before anyone is back tells each of them, then goes', async () => {
		const { net, clock, h, a, c } = await trio();
		const tokens = h.s.exportTokens();
		const { key: _k, selfToken, ...succession } = h.s.succession() as NonNullable<ReturnType<Session['succession']>>;
		net.drop(h.t.selfId);
		await settle(net);
		const back = host(net, { clock, host: { name: 'Sharmarke', invite: { title: 'Q3', hostName: 'Sharmarke' }, key: KEY, tokens, selfToken, succession } });
		back.s.end();
		await settle(net);
		for (const p of [a, c]) expect(p.s.getState().stage).toBe('ended');
		// Both are told, so it does not wait out the rest.
		const n = leaves(back);
		await until(net, clock, 1000);
		expect(n.left).toBe(1);
	});

	it('end() goes half a second later when everyone is there', async () => {
		const { net, clock, h } = await trio();
		const n = leaves(h);
		h.s.end();
		await settle(net);
		expect(n.left).toBe(0);
		await until(net, clock, 1000);
		expect(n.left).toBe(1);
	});

	// A link can be dead for ten seconds and more before the transport says so.
	it('end() reaches a member on a dead link nobody has noticed yet', async () => {
		const { net, clock, h, a } = await trio();
		const send = h.t.send;
		h.t.send = (data, to) => (to === a.t.selfId ? undefined : send(data, to));
		h.s.end();
		await until(net, clock, 5000);
		expect(a.s.getState().stage, 'witness: it did not hear the first one').toBe('live');
		net.cut(h.t.selfId, a.t.selfId);
		await settle(net);
		h.t.send = send;
		net.heal(h.t.selfId, a.t.selfId);
		await settle(net);
		expect(a.s.getState().stage).toBe('ended');
	});

	// Lost within moments of `end`, which looks as if it was heard. While the host is still there, the answer is the truth,
	// not that it refuses them. And a link the transport replaces without a word is greeted again.
	it.each(['lost a moment later', 'replaced without a word'])('end() is told again to a member whose link was %s', async (how) => {
		const { net, clock, h, a, c } = await trio();
		net.cut(h.t.selfId, c.t.selfId); // so the host has somebody to wait for
		await settle(net);
		const send = h.t.send;
		h.t.send = (data, to) => (to === a.t.selfId ? undefined : send(data, to));
		h.s.end();
		await until(net, clock, 1000);
		expect(a.s.getState().stage, 'witness: it did not hear the first one').toBe('live');
		h.t.send = send;
		if (how === 'replaced without a word') {
			net.announce(a.t.selfId, h.t.selfId, 'leave');
			await settle(net);
			net.announce(a.t.selfId, h.t.selfId, 'join');
			net.announce(h.t.selfId, a.t.selfId, 'join');
		} else {
			net.cut(h.t.selfId, a.t.selfId);
			await settle(net);
			net.heal(h.t.selfId, a.t.selfId);
		}
		await settle(net);
		expect(a.s.getState().stage).toBe('ended');
	});

	it('end() stops waiting for a member who never comes back', async () => {
		const { net, clock, h, a } = await trio();
		net.cut(h.t.selfId, a.t.selfId);
		await settle(net);
		const n = leaves(h);
		h.s.end();
		await until(net, clock, END_WAIT_MS - 1000);
		expect(n.left).toBe(0);
		await until(net, clock, 2000);
		expect(n.left).toBe(1);
		// Longer than the grace, and the heir would take the session over before it hears that it is over.
		expect(END_WAIT_MS).toBeLessThan(HANDOFF_GRACE_MS);
	});

	it('a first host whose tab was frozen (links come back, no reload) takes the session back the same way', async () => {
		const { net, clock, h, a, c } = await trio();
		net.cut(h.t.selfId, a.t.selfId);
		net.cut(h.t.selfId, c.t.selfId);
		await settle(net);
		await until(net, clock, ROUND);
		expect(a.s.getState().isHost).toBe(true);
		expect(hostOf(c)?.id).toBe(a.t.selfId);
		net.heal(h.t.selfId, a.t.selfId);
		net.heal(h.t.selfId, c.t.selfId);
		await settle(net);
		await until(net, clock, 2000);
		expect(h.s.getState().isHost).toBe(true);
		expect(a.s.getState().isHost).toBe(false);
		expect(hostOf(a)?.id).toBe(h.t.selfId);
		expect(hostOf(c)?.id).toBe(h.t.selfId);
	});

	it('an heir cut off from the host alone waits while an editor still reaches it, for a bounded number of rounds', async () => {
		const { net, clock, h, a } = await trio();
		net.cut(h.t.selfId, a.t.selfId);
		await settle(net);
		await until(net, clock, ROUND);
		expect(a.s.getState().isHost).toBe(false);
		expect(h.s.getState().isHost).toBe(true);
		// The cut lasts: after MAX_POLL_ROUNDS she hosts anyway; the first host takes it back on healing.
		await until(net, clock, ROUND * MAX_POLL_ROUNDS);
		expect(a.s.getState().isHost).toBe(true);
		net.heal(h.t.selfId, a.t.selfId);
		await settle(net);
		await until(net, clock, 2000);
		expect(h.s.getState().isHost).toBe(true);
		expect(a.s.getState()).toMatchObject({ isHost: false, stage: 'live' });
	});

	it("a viewer's word that the host is still here does not hold the handoff off", async () => {
		const net = createMemoryNetwork();
		const clock = fakeClock(1_000_000);
		const h = host(net, { clock });
		const a = await joined(net, h, 'Amina', { clock });
		h.s.setLinkRole('view');
		const v = await joined(net, h, 'Vik', { clock });
		expect(v.s.getState().me?.role).toBe('view');
		net.cut(h.t.selfId, a.t.selfId);
		await settle(net);
		await until(net, clock, ROUND);
		// Vik still reaches the host and says so, but a viewer's word does not count.
		expect(a.s.getState().isHost).toBe(true);
	});

	it('a withdrawn heir never wins, even by certifying itself past its range', async () => {
		const { net, clock, h, a, c } = await trio();
		h.s.remove(a.t.selfId);
		await settle(net);
		expect(h.s.getState().heir).toBe(c.t.selfId);
		const termAfter = c.s.getState().minTerm;
		expect(termAfter).toBeGreaterThan(1);
		// A copy of a withdrawn cert (a range at the start), and the same key certifying itself far above it.
		const ex = await createHostKey();
		const pub = toBase64Url(ex.publicRaw);
		const first = await signCert(KEY, pub, 1, termAfter - 1);
		const chains = [[first], [first, await signCert(ex, pub, termAfter + 1000, termAfter + 1000)]];
		const raw = net.join(LINK.room, LINK.secret);
		await settle(net);
		for (const chain of chains) {
			await helloFrom(raw, ex, chain, c.t.selfId);
			await helloFrom(raw, ex, chain, h.t.selfId);
		}
		await settle(net);
		expect(h.s.getState().isHost).toBe(true);
		expect(hostOf(c)?.id).toBe(h.t.selfId);
		await until(net, clock, 2000);
		expect(h.s.getState().isHost).toBe(true);
	});

	it('an heir that challenges a first host still here is followed for a moment, then the host takes it back and never names it again', async () => {
		const { net, h, a, c } = await trio();
		const raw = net.join(LINK.room, LINK.secret);
		await settle(net);
		// A cert in the first heir range: what Amina's own cert looks like.
		const ex = await createHostKey();
		const chain = [await signCert(KEY, toBase64Url(ex.publicRaw), 1, 1 << 20)];
		await helloFrom(raw, ex, chain, c.t.selfId);
		await helloFrom(raw, ex, chain, h.t.selfId);
		await settle(net);
		expect(h.s.getState().isHost).toBe(true);
		expect(hostOf(c)?.id).toBe(h.t.selfId);
		expect(c.s.getState().minTerm).toBeGreaterThan(1 << 20);
		expect(h.s.getState().heir).toBe(a.t.selfId);
	});

	it('a real heir that challenges a first host still here loses the session back and is never heir again', async () => {
		const net = createMemoryNetwork();
		const clock = fakeClock(1_000_000);
		const h = host(net, { clock, host: { name: 'Sharmarke', invite: { title: 'Q3', hostName: 'Sharmarke' }, key: KEY, autoAdmit: true } });
		// Mallory: a raw transport speaking the protocol, admitted first, so she is the heir.
		const raw = net.join(LINK.room, LINK.secret);
		const got: Control[] = [];
		raw.onMessage((d) => {
			const m = d[0] === 0 ? decodeControl(d.subarray(1)) : null;
			if (m) got.push(m);
		});
		raw.onPeerJoin(() => {});
		raw.onPeerLeave(() => {});
		await settle(net);
		const mk = await createHostKey();
		raw.send(encodeControl({ t: 'knock', v: PROTOCOL_VERSION, name: 'Mallory' }), h.t.selfId);
		await settle(net);
		raw.send(encodeControl({ t: 'heir-key', pub: toBase64Url(mk.publicRaw) }), h.t.selfId);
		await settle(net);
		const heir = got.find((m): m is Extract<Control, { t: 'heir' }> => m.t === 'heir');
		expect(heir).toBeDefined();
		const c = await joined(net, h, 'Chen', { clock });
		await settle(net);
		// With Chen still connected to the host, Mallory uses her real cert to take over.
		await helloFrom(raw, mk, (heir as Extract<Control, { t: 'heir' }>).chain, h.t.selfId);
		await settle(net);
		expect(h.s.getState().isHost).toBe(true);
		expect(h.s.getState().heir).toBe(c.t.selfId);
		expect(hostOf(c)?.id).toBe(h.t.selfId);
	});

	it('the host keeps rejoin tokens only by id, so the heir it hands them to cannot knock with one', async () => {
		const { h, c } = await trio();
		const tok = c.s.getState().token as string;
		const ids = h.s.exportTokens().map(([id]) => id);
		expect(ids).not.toContain(tok);
		expect(ids).toContain(tokenId(tok));
	});

	it('a host back from a save with a cert still out withdraws it before its first hello', async () => {
		const { net, clock, h } = await trio();
		const saved = h.s.succession() as NonNullable<ReturnType<Session['succession']>>;
		expect(saved.top).toBeGreaterThanOrEqual(1);
		const { key: _k, selfToken, ...succession } = saved;
		h.s.leave();
		await settle(net);
		const back = host(net, { clock, host: { name: 'Sharmarke', invite: { title: 'Q3', hostName: 'Sharmarke' }, key: KEY, tokens: h.s.exportTokens(), selfToken, succession } });
		await settle(net);
		const chain = (back.s.succession() as NonNullable<ReturnType<Session['succession']>>).chain;
		expect(chain.at(-1)?.term).toBeGreaterThan(saved.top);
	});

	it('a view-only member is never heir, and a session with no other editor waits for its host', async () => {
		const net = createMemoryNetwork();
		const clock = fakeClock(1_000_000);
		const h = host(net, { clock, host: { name: 'Sharmarke', invite: { title: 'Q3', hostName: 'Sharmarke' }, key: KEY, linkRole: 'view' } });
		const v = await joined(net, h, 'Vik', { clock });
		expect(h.s.getState().heir).toBeNull();
		net.drop(h.t.selfId);
		await settle(net);
		await until(net, clock, ROUND);
		expect(v.s.getState()).toMatchObject({ isHost: false, hostAway: true });
	});
});

describe('cert chains (hostkey.ts)', () => {
	it('start at the link key, rise in term, and never leave the range of the key before them', async () => {
		const root = toBase64Url(KEY.publicRaw);
		const a = await createHostKey();
		const pa = toBase64Url(a.publicRaw);
		const ok = [await signCert(KEY, pa, 5, 100), await signCert(a, pa, 50, 100)];
		expect(await verifyChain(KEY.fingerprint, root, ok)).toEqual({ pub: pa, term: 50, max: 100 });
		expect(await verifyChain(KEY.fingerprint, root, [])).toMatchObject({ pub: root, term: 0 });
		// Wrong link, falling term, a ceiling raised, a term past its own ceiling, a bad signature.
		expect(await verifyChain(OTHER.fingerprint, root, ok)).toBeNull();
		expect(await verifyChain(KEY.fingerprint, root, [ok[0], await signCert(a, pa, 5, 100)])).toBeNull();
		expect(await verifyChain(KEY.fingerprint, root, [ok[0], await signCert(a, pa, 50, 101)])).toBeNull();
		expect(await verifyChain(KEY.fingerprint, root, [await signCert(KEY, pa, 101, 100)])).toBeNull();
		expect(await verifyChain(KEY.fingerprint, root, [await signCert(OTHER, pa, 5, 100)])).toBeNull();
	});
	it('tokenId is SHA-256', () => {
		expect(tokenId('abc')).toBe('ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0');
		expect(tokenId('')).toBe('47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU');
	});
});

describe('media: audio rides the same gate (S4, 2026-10-07)', () => {
	/** A stand-in stream: the memory network hands the objects over as they are. */
	const fakeStream = (label: string) => {
		const track = { kind: 'audio', id: label } as unknown as MediaStreamTrack;
		return { stream: { getTracks: () => [track], getAudioTracks: () => [track], id: label } as unknown as MediaStream, track };
	};
	const mediaLog = () => {
		const log: string[] = [];
		return { log, media: { add: (s: MediaStream, from: string) => log.push(`add ${s.id} ${from}`), drop: (from: string) => log.push(`drop ${from}`) } };
	};

	it('a stream goes only to admitted members, and one from a stranger is held until it is admitted', async () => {
		const net = createMemoryNetwork();
		const hm = mediaLog();
		const h = host(net, { media: hm.media });
		const am = mediaLog();
		const a = await joined(net, h, 'Amina', { media: am.media });
		// Chen holds the link and sends a stream before anyone lets him in.
		const cm = mediaLog();
		const c = guest(net, { media: cm.media });
		await settle(net);
		const hs = fakeStream('host-mic');
		h.s.setMedia(hs.stream);
		const cs = fakeStream('chen-mic');
		c.t.addTrack?.(cs.track, cs.stream, h.t.selfId);
		await settle(net);
		expect(am.log).toEqual([`add host-mic ${h.t.selfId}`]);
		expect(cm.log).toEqual([]);
		expect(hm.log).toEqual([]);
		// Chen knocks and is let in: he hears the host, and the host now takes his held stream.
		c.s.knock('Chen');
		await settle(net);
		h.s.admit(h.s.getState().waiting[0].id);
		await settle(net);
		expect(cm.log).toEqual([`add host-mic ${h.t.selfId}`]);
		expect(hm.log).toEqual([`add chen-mic ${c.t.selfId}`]);
		// Removed: his stream is dropped on the host's side.
		h.s.remove(c.t.selfId);
		await settle(net);
		expect(hm.log.at(-1)).toBe(`drop ${c.t.selfId}`);
		expect(a.s.hasMedia).toBe(true);
	});

	it('setMedia passes its bitrate cap to every send, including to a member admitted later', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		const a = await joined(net, h, 'Amina');
		const sends: string[] = [];
		const add = h.t.addTrack?.bind(h.t);
		h.t.addTrack = (tr, st, to, o) => {
			sends.push(`${to === a.t.selfId ? 'amina' : 'chen'} ${o?.maxBitrate}`);
			add?.(tr, st, to, o);
		};
		h.s.setMedia(fakeStream('host-mic').stream, { maxBitrate: 64000 });
		await settle(net);
		await joined(net, h, 'Chen');
		expect(sends).toEqual(['amina 64000', 'chen 64000']);
	});

	it('the host never sends its tracks to a peer that holds the link but was not admitted', async () => {
		const net = createMemoryNetwork();
		const h = host(net);
		await joined(net, h, 'Amina');
		const raw = net.join(LINK.room, LINK.secret);
		let got = 0;
		raw.onTrack?.(() => got++);
		raw.onMessage(() => {});
		raw.onPeerJoin(() => {});
		raw.onPeerLeave(() => {});
		await settle(net);
		h.s.setMedia(fakeStream('host-mic').stream);
		await settle(net);
		expect(got).toBe(0);
	});
});

describe('media keeps flowing across a takeover and a blip (checker, 2026-10-07)', () => {
	const stream = (label: string) => {
		const track = { kind: 'audio', id: label } as unknown as MediaStreamTrack;
		return { getTracks: () => [track], getAudioTracks: () => [track], id: label } as unknown as MediaStream;
	};
	/** What the app is playing, failing on a second `add` for a peer without a `drop` between:
	 *  that would be a stream the app never let go of. */
	const heardBy = () => {
		const live = new Map<string, string>();
		return {
			live,
			media: {
				add: (s: MediaStream, from: string) => {
					if (live.has(from)) throw new Error(`a second add for ${from} without a drop`);
					live.set(from, s.id);
				},
				drop: (from: string) => live.delete(from),
			},
		};
	};
	const until = async (net: MemoryNetwork, clock: ReturnType<typeof fakeClock>, ms: number) => {
		for (let left = ms; left > 0; left -= 500) {
			clock.advance(Math.min(500, left));
			await settle(net);
		}
	};

	it('after the heir takes over, it still hears the members and they still hear it', async () => {
		const net = createMemoryNetwork();
		const clock = fakeClock(1_000_000);
		const h = host(net, { clock });
		const ah = heardBy();
		const ch = heardBy();
		const a = await joined(net, h, 'Amina', { clock, media: ah.media });
		const c = await joined(net, h, 'Chen', { clock, media: ch.media });
		a.s.setMedia(stream('amina'));
		c.s.setMedia(stream('chen'));
		await settle(net);
		net.drop(h.t.selfId);
		await settle(net);
		await until(net, clock, HANDOFF_GRACE_MS + HOST_POLL_MS + 1000);
		expect(a.s.getState().isHost).toBe(true);
		expect(ah.live.get(c.t.selfId)).toBe('chen');
		expect(ch.live.get(a.t.selfId)).toBe('amina');
	});

	it('after a blip that keeps the ids, the host hears the guest again', async () => {
		const net = createMemoryNetwork();
		const hh = heardBy();
		const h = host(net, { media: hh.media });
		const g = await joined(net, h, 'Amina');
		g.s.setMedia(stream('amina'));
		await settle(net);
		expect(hh.live.get(g.t.selfId)).toBe('amina');
		net.cut(h.t.selfId, g.t.selfId);
		await settle(net);
		expect(hh.live.has(g.t.selfId)).toBe(false);
		net.heal(h.t.selfId, g.t.selfId);
		await settle(net);
		expect(g.s.getState().stage).toBe('live');
		expect(hh.live.get(g.t.selfId)).toBe('amina');
	});

	it('nothing is handed on, or sent, once the session has ended', async () => {
		const net = createMemoryNetwork();
		const gh = heardBy();
		const h = host(net);
		const g = await joined(net, h, 'Amina', { media: gh.media });
		h.s.setMedia(stream('host'));
		await settle(net);
		expect(gh.live.get(h.t.selfId)).toBe('host');
		h.s.end();
		await settle(net);
		expect(g.s.getState().stage).toBe('ended');
		expect(gh.live.size).toBe(0);
	});

	it('a host that ends lets go of every stream at once, not when it closes a beat later', async () => {
		const net = createMemoryNetwork();
		const hh = heardBy();
		const h = host(net, { media: hh.media });
		const g = await joined(net, h, 'Amina');
		g.s.setMedia(stream('amina'));
		await settle(net);
		expect(hh.live.size).toBe(1);
		h.s.end();
		expect(hh.live.size).toBe(0);
	});

	it('a member the host removes is dropped at once, before anything else runs', async () => {
		const net = createMemoryNetwork();
		const hh = heardBy();
		const h = host(net, { media: hh.media });
		const g = await joined(net, h, 'Amina');
		g.s.setMedia(stream('amina'));
		await settle(net);
		h.s.remove(g.t.selfId);
		expect(hh.live.has(g.t.selfId)).toBe(false);
	});
});
