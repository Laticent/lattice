// @vitest-environment node
// What a page typed and the vault lacks (typed-records.ts), and the engine rules the random orders cannot show (#4617, #4660).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openMemoryVault } from '@/lib/vault';
import { DECK_TEXT, deckDoc, encodeDoc, headOf, pageClient } from '@/lib/vault/deck-doc';
import { TYPED_PREFIX } from './deck-shelf-bridge';
import { DeckVault, deckPath } from './deck-vault';
import { earlyTyped } from './typed-early';
import { SETTLE_MS, typedRecords } from './typed-records';

/** A localStorage of `room` characters, with real locks out of the way (one tab at a time here). */
function store(room = Number.POSITIVE_INFINITY) {
	const m = new Map<string, string>();
	return {
		m,
		get length() {
			return m.size;
		},
		key: (i: number) => [...m.keys()][i] ?? null,
		getItem: (k: string) => m.get(k) ?? null,
		removeItem: (k: string) => void m.delete(k),
		setItem(k: string, v: string) {
			const used = [...m].reduce((n, [a, b]) => n + (a === k ? 0 : a.length + b.length), 0);
			if (used + k.length + v.length > room) throw new DOMException('full', 'QuotaExceededError');
			m.set(k, v);
		},
	};
}
const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7) % 256);
const waiting = (update: Uint8Array) => ({ update, from: '1:a', sum: '2:b' });
afterEach(() => vi.restoreAllMocks());

describe('a page’s record', () => {
	it('is read at its newest when this tab’s own storage and the shared one both have it', () => {
		const [local, session] = [store(), store()];
		for (const [s, n] of [[local, 1], [session, 2]] as const) typedRecords({ early: earlyTyped('b', { local: s }), pages: async () => new Set(), local: s as never }).keep('d', waiting(bytes(n)));
		const a = typedRecords({ early: earlyTyped('a', { local }), pages: async () => new Set(), local: local as never, session: session as never });
		expect(a.others('d').map((r) => r.update)).toEqual([bytes(2)]);
	});
	it('gives back every byte, and names its page and deck', () => {
		const s = store();
		typedRecords({ early: earlyTyped('a1', { local: s }), pages: async () => new Set(), local: s as never }).keep('my-deck', waiting(bytes(100_000)));
		const [r] = typedRecords({ early: earlyTyped('b2', { local: s }), pages: async () => new Set(), local: s as never }).others('my-deck');
		expect(r.page).toBe('a1');
		expect(r.update).toEqual(bytes(100_000));
	});
	it('with no room, frees the cache and tries again; still none, it says so and leaves the older record', () => {
		const s = store(1_000);
		const mine = typedRecords({ early: earlyTyped('a1', { local: s }), pages: async () => new Set(), local: s as never, spare: 'cache' });
		s.setItem('cache', 'x'.repeat(900));
		expect(mine.keep('d', waiting(bytes(300)))).toBe(true);
		expect(s.m.has('cache')).toBe(false);
		expect(mine.keep('d', waiting(bytes(5_000)))).toBe(false);
		expect(typedRecords({ early: earlyTyped('b2', { local: s }), pages: async () => new Set(), local: s as never }).others('d')[0].update).toEqual(bytes(300));
	});
	it('leaves alone an entry of a version it does not know', () => {
		const s = store();
		s.setItem(`${TYPED_PREFIX}a1-d`, '2 0\nlater');
		expect(typedRecords({ early: earlyTyped('b2', { local: s }), pages: async () => new Set(), local: s as never }).others('d')).toEqual([]);
		expect(s.m.size).toBe(1);
	});
	it('goes only when its page has been closed for a while and it has not changed since it was taken in', async () => {
		const s = store();
		let t = 0;
		let open = new Set(['a1']);
		const theirs = typedRecords({ early: earlyTyped('a1', { local: s }), pages: async () => open, local: s as never, now: () => t });
		const mine = typedRecords({ early: earlyTyped('b2', { local: s }), pages: async () => open, local: s as never, now: () => t });
		theirs.keep('d', waiting(bytes(3)));
		const [r] = mine.others('d');
		for (const at of [5, 7]) {
			t = SETTLE_MS * at;
			await mine.taken(r);
			expect(s.m.size).toBe(1); // its page is open, for however long
		}
		open = new Set();
		await mine.taken(r);
		expect(s.m.size).toBe(1); // just closed: its last words may not show here yet
		theirs.keep('d', waiting(bytes(4)));
		t += SETTLE_MS;
		await mine.taken(r);
		expect(s.m.size).toBe(1); // changed since
		await mine.taken(mine.others('d')[0]);
		expect(s.m.size).toBe(0);
	});
});

describe('the engine', () => {
	it.each([['of a deck that is gone', false], ['typed on another history of the deck', true]])('a record %s goes after seven days, and not before', async (_, here) => {
		const vault = await openMemoryVault();
		const s = store();
		let now = 0;
		const of = (page: string) => typedRecords({ early: earlyTyped(page, { local: s }), pages: async () => new Set(), local: s as never, now: () => now });
		const other = new DeckVault({ vault: await openMemoryVault(), slot: 0, records: of('a1') });
		await other.save('d', '', 'one\n');
		other.edit('d', { base: 'one\n', next: 'one\ntwo\n' });
		expect(s.m.size).toBe(1);
		const dv = new DeckVault({ vault, slot: 1, records: of('b2') });
		if (here) await dv.save('d', '', 'x\n');
		for (const [days, left] of [[6.9, 1], [7.1, 0]]) {
			now = days * 24 * 3600e3;
			if (here) await dv.save('d', 'x\n', `x\n${days}\n`);
			else await dv.expireRecords('d');
			expect([...s.m.keys()].filter((k) => k.includes('-a1-')), `${days} days`).toHaveLength(left);
		}
	});
	it('two devices that type into the same shipped deck keep one copy of its text and both lines (#4660)', async () => {
		const shipped = '# Hi\n\n- one\n';
		const [here, there] = [await openMemoryVault(), await openMemoryVault()];
		await new DeckVault({ vault: here, slot: 0 }).save('w', shipped, `${shipped}- typed here\n`);
		await new DeckVault({ vault: there, slot: 0 }).save('w', shipped, shipped.replace('# Hi\n', '# Hi\ntyped there\n'));
		for (const e of await there.list('.feybon/decks/w', { recursive: true })) if (/\.yjsu?$/.test(e.path)) await here.write(e.path, await there.read(e.path));
		expect(await new DeckVault({ vault: here, slot: 1 }).fullText('w')).toBe('# Hi\ntyped there\n\n- one\n- typed here\n');
	});
	it('an edit made while a landing is out is in neither deck.md nor its stamp until its own landing', async () => {
		const vault = await openMemoryVault();
		const dv = new DeckVault({ vault, slot: 0 });
		await dv.save('d', '', 'a\n');
		const write = vault.write.bind(vault);
		let late = true;
		vault.write = (async (p: string, d: never, m: never) => {
			if (late) {
				late = false;
				dv.edit('d', { base: 'a\nb\n', next: 'a\nb\nc\n' });
			}
			return write(p, d, m);
		}) as never;
		await dv.save('d', 'a\n', 'a\nb\n');
		expect(await (await vault.read(deckPath('d'))).text()).toBe('a\nb\n');
		// The page closes here: the next one reads what the files hold, and does not take the stamp's word for more.
		expect(await new DeckVault({ vault, slot: 1 }).fullText('d')).toBe('a\nb\n');
		expect(dv.textOf('d')).toBe('a\nb\nc\n');
		expect(await dv.land('d')).toBe('a\nb\nc\n');
	});
	it('an edit whose deck another tab deleted meanwhile brings back the whole text', async () => {
		const vault = await openMemoryVault();
		const dv = new DeckVault({ vault, slot: 0 });
		await dv.save('d', '', '# N\n\n- one\n');
		await new DeckVault({ vault, slot: 1 }).remove('d');
		await dv.save('d', '# N\n\n- one\n', '# N\n\n- one\n- typed after\n');
		expect(await new DeckVault({ vault, slot: 2 }).fullText('d')).toBe('# N\n\n- one\n- typed after\n');
	});
	it('a deck with no stamp, a page that stops between its stamp and deck.md: what it typed is there', async () => {
		const vault = await openMemoryVault();
		await new DeckVault({ vault, slot: 0 }).save('d', '', '# A\n\none\n');
		await vault.remove('.feybon/decks/d/head.json', { trash: false });
		const write = vault.write.bind(vault);
		vault.write = (async (p: string, d: never, m: never) => {
			if (p === deckPath('d')) throw new Error('the page stopped');
			return write(p, d, m);
		}) as never;
		await expect(new DeckVault({ vault, slot: 1 }).save('d', '# A\n\none\n', '# A\n\none\ntwo\n')).rejects.toThrow('stopped');
		vault.write = write as never;
		expect(await new DeckVault({ vault, slot: 2 }).fullText('d')).toBe('# A\n\none\ntwo\n');
	});
	it('another page deleted the deck and has it on a new history, in the file it always wrote: an open page shows that one', async () => {
		const vault = await openMemoryVault();
		const [here, there] = [new DeckVault({ vault, slot: 0 }), new DeckVault({ vault, slot: 1 })];
		await here.save('d', '', '# A\n\none\n');
		await there.save('d', '# A\n\none\n', '# A\n\none\ntwo\n');
		expect(await here.hear('d')).toBe('# A\n\none\ntwo\n');
		await there.remove('d');
		await there.save('d', '', '# A\n\none\n');
		await there.save('d', '# A\n\none\n', '# A\n\none\nthree\n');
		expect(await here.hear('d')).toBe('# A\n\none\nthree\n');
	});
	it('saves a deck that 20,000 page loads have edited: its stamp is written in pieces', async () => {
		const doc = deckDoc(1);
		const t = doc.getText(DECK_TEXT);
		// One transaction: Yjs tidies up after each, over every client so far.
		doc.transact(() => {
			for (let i = 0; i < 20_000; i++) {
				doc.clientID = pageClient();
				t.insert(t.length, `${i}\n`);
			}
		});
		const text = t.toString();
		expect(headOf(doc).length).toBeGreaterThan(124_000);
		const vault = await openMemoryVault();
		await vault.write('.feybon/decks/d/base-0.yjs', encodeDoc(doc));
		expect((await new DeckVault({ vault, slot: 0 }).save('d', text, `${text}more\n`)).merged).toBe(`${text}more\n`);
		expect(JSON.parse(await (await vault.read('.feybon/decks/d/head.json')).text()).head.length).toBeGreaterThan(124_000);
	});
});
