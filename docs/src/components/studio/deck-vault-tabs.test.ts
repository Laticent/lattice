// @vitest-environment node
// Several tabs on one deck, in random orders, on the real deck engine (#4617, #4661, #4660). Every read and write of the vault is a
// step the test picks, so a tab can stall, fall asleep, be refused a write or be closed between any two of them. A line whose
// save the browser accepted (this page's record, or deck.md) must be there exactly once at the end; a deleted one must be gone.
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Entry } from '@/lib/vault';
import { TYPED_PREFIX } from './deck-shelf-bridge';
import { DeckVault, deckPath } from './deck-vault';
import { SETTLE_MS, typedRecords } from './typed-records';

vi.mock('@/lib/vault/path', async (real) => ({ ...(await real<object>()), sha256: async (b: Uint8Array) => createHash('sha256').update(b).digest('hex') }));

const ID = 'deck';
const START = '# A\n\n## S1\n\nx\n\n## S2\n\ny\n';
const count = (text: string, line: string) => text.split('\n').filter((l) => l === line).length;
function random(seed: number) {
	let s = seed;
	return () => {
		s = (s + 0x6d2b79f5) | 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
/** Let every promise that can settle do so: nothing here waits on a clock or the disk. */
const drain = () => new Promise<void>((r) => setImmediate(r));

/** Web Locks for tabs that can be closed: a closed tab's locks are free at once. */
function lockTable() {
	const lines = new Map<string, { tab: object; go: () => void }[]>();
	return {
		forTab: (tab: object) => ({
			request: async (name: string, _o: unknown, fn: () => unknown) => {
				const line = lines.get(name) ?? [];
				lines.set(name, line);
				const turn = { tab, go: () => {} };
				const ready = new Promise<void>((r) => (turn.go = r));
				line.push(turn);
				if (line[0] === turn) turn.go();
				await ready;
				try {
					return await fn();
				} finally {
					const was = line[0] === turn;
					const at = line.indexOf(turn);
					if (at >= 0) line.splice(at, 1);
					if (was) line[0]?.go();
				}
			},
		}),
		close(tab: object) {
			for (const line of lines.values()) {
				const was = line[0];
				line.splice(0, line.length, ...line.filter((t) => t.tab !== tab));
				if (line[0] !== was) line[0]?.go();
			}
		},
	};
}

type Tab = { name: string; dv: DeckVault; steps: ((fail: boolean) => void)[]; text: string; base: string; saving: boolean; asleep: boolean; unsure: Map<string, 'in' | 'out'>; handed: Map<string, 'in' | 'out'> };

async function run(seed: number, o: { steps: number; first: boolean }): Promise<string[]> {
	const r = random(seed);
	const log = (...a: unknown[]) => process.env.TABS_LOG && console.log(...a);
	const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
	const files = new Map<string, { data: Uint8Array; revision: number }>();
	const local = new Map<string, string>();
	/** The store as it was after each change: another tab can see it up to 1.5 s late (Firefox, WebKit). */
	const past: { at: number; was: Map<string, string> }[] = [{ at: 0, was: new Map() }];
	const changed = () => void past.push({ at: clock, was: new Map(local) });
	const locks = lockTable();
	let tabs: Tab[] = [];
	const want = new Map<string, 'in' | 'out' | 'any'>([['x', 'in'], ['y', 'in']]);
	let [names, lines, seq, revision, clock, noRoom] = [0, 0, 0, 0, 1_000_000, false];
	const md = () => (files.has(deckPath(ID)) ? new TextDecoder().decode(files.get(deckPath(ID))?.data) : null);
	const missing = () => Object.assign(new Error('not found'), { code: 'not-found' });

	const open = () => {
		const tab = { name: `t${names++}`, steps: [], saving: false, asleep: false, unsure: new Map(), handed: new Map() } as unknown as Tab;
		const step = <T,>(fn: () => T, writes = false) =>
			new Promise<T>((ok, no) => {
				tab.steps.push((fail) => {
					if (fail && writes) return no(Object.assign(new Error('full'), { name: 'QuotaExceededError' }));
					try {
						ok(fn());
					} catch (e) {
						no(e as Error);
					}
				});
			});
		const vault = {
			deviceId: async () => 'dev',
			nextSeq: () => step(() => ++seq),
			list: (dir: string) => step(() => [...files].filter(([p]) => p.startsWith(`${dir}/`)).map(([path, f]) => ({ path, revision: f.revision }) as Entry)),
			read: (p: string) => step(() => {
				const f = files.get(p);
				if (!f) throw missing();
				return new Blob([f.data as BlobPart]);
			}),
			write: (p: string, d: Uint8Array | string) => step(() => {
				files.set(p, { data: typeof d === 'string' ? new TextEncoder().encode(d) : d.slice(), revision: ++revision });
				return { path: p, revision } as Entry;
			}, true),
			remove: (p: string) => step(() => {
				if (!files.delete(p)) throw missing();
			}),
			watch: () => () => {},
		};
		// Another tab's entry can show late: a read sees either the store or how it was a while ago. A tab always sees its own.
		const own = `${TYPED_PREFIX}${tab.name}-`;
		const seen = () => {
			const old = past[Math.max(0, past.findLastIndex((x) => x.at <= clock - Math.floor(r() * 1500)))].was;
			return new Map([...[...old].filter(([k]) => !k.startsWith(own)), ...[...local].filter(([k]) => k.startsWith(own))]);
		};
		let view = local;
		const storage = {
			get length() {
				view = seen();
				return view.size;
			},
			key: (i: number) => [...view.keys()][i] ?? null,
			getItem: (k: string) => view.get(k) ?? null,
			setItem: (k: string, v: string) => {
				if (noRoom) throw new Error('full');
				local.set(k, v);
				changed();
			},
			removeItem: (k: string) => {
				if (local.delete(k)) changed();
			},
		};
		vi.stubGlobal('navigator', { locks: locks.forTab(tab) });
		tab.dv = new DeckVault({
			vault: vault as never,
			slot: names,
			now: () => clock,
			timers: { setTimeout: () => 0, clearTimeout: () => {} },
			hidden: () => tab.asleep,
			records: typedRecords({ page: tab.name, pages: async () => new Set(tabs.map((t) => t.name)), storage: storage as never, now: () => clock }),
		});
		vi.unstubAllGlobals();
		tab.text = tab.base = md() ?? START;
		tabs.push(tab);
		log(tab.name, 'opens on', JSON.stringify(tab.text));
		return tab;
	};
	/** What the browser has accepted for sure: `kept` is in this tab's record or in deck.md, and `handed` was given to the
	 *  engine before that. */
	const sure = (t: Tab, kept: string, handed = t.handed) => {
		for (const [l, k] of t.unsure) if (handed.get(l) === k && (k === 'in') === count(kept, l) > 0) {
			want.set(l, k);
			log(t.name, 'sure', l, k);
			t.unsure.delete(l);
		}
	};
	const save = (t: Tab) => {
		if (t.text === t.base) return;
		const e = { base: t.base, next: t.text };
		log(t.name, 'save', t.dv.textOf(ID) === null ? 'waits' : 'in doc', noRoom ? 'NO ROOM' : '', JSON.stringify(t.text));
		t.base = t.text;
		t.handed = new Map(t.unsure);
		if (t.dv.edit(ID, e) && !noRoom) sure(t, t.text);
	};
	const land = (t: Tab) => {
		if (t.saving) return;
		t.saving = true;
		const handed = new Map(t.handed);
		void t.dv
			.land(ID)
			.then(
				(landed) => {
					log(t.name, 'landed', JSON.stringify(landed));
					sure(t, landed, handed);
				},
				() => log(t.name, 'refused'),
			)
			.then(() => {
				t.saving = false;
				save(t);
				const now = t.dv.textOf(ID);
				if (now !== null && now !== t.base) {
					t.text = t.base = now;
					log(t.name, 'takes', JSON.stringify(now));
				}
			});
	};
	const close = (t: Tab) => {
		log(t.name, 'closed', t.asleep ? 'asleep' : '');
		tabs = tabs.filter((x) => x !== t);
		locks.close(t);
		t.steps = [];
	};
	/** The tab shows what another one saved, as the Studio does when the vault's watch reports it. */
	const hear = (t: Tab) => {
		const was = t.base;
		void t.dv.hear(ID).then((now) => {
			if (now === null || t.base !== was || t.text !== was) return;
			t.text = t.base = now;
			log(t.name, 'hears', JSON.stringify(now));
		}, () => {});
	};
	const finish = async (t: Tab) => {
		for (let i = 0; i < 2000; i++) {
			await drain();
			const busy = tabs.filter((x) => x.steps.length); // another tab may hold the deck's lock
			if (!busy.length && !t.saving) return;
			for (const x of busy) x.steps.shift()?.(false);
		}
		throw new Error('a save never ended');
	};

	if (!o.first) {
		const t = open();
		void t.dv.moveIn(ID, START).then(() => (t.saving = false));
		t.saving = true;
		await finish(t);
	} else open();
	for (let i = 0; i < o.steps; i++) {
		const awake = tabs.filter((t) => !t.asleep);
		if (!awake.length || (tabs.length < 4 && r() < 0.06)) {
			open();
			continue;
		}
		const t = pick(awake);
		const k = r();
		clock += Math.floor(r() * 1500);
		if (k < 0.12) {
			const l = `l${lines++}`;
			const at = pick(['# A\n', '## S1\n', '## S2\n']);
			t.text = t.text.replace(at, `${at}${l}\n`);
			want.set(l, 'any');
			t.unsure.set(l, 'in');
		} else if (k < 0.16) {
			const here = t.text.split('\n').filter((l) => want.get(l) === 'in' || t.unsure.get(l) === 'in');
			if (here.length) {
				const l = pick(here);
				t.text = t.text.split('\n').filter((x) => x !== l).join('\n');
				want.set(l, 'any');
				for (const x of tabs) x.unsure.delete(l);
				t.unsure.set(l, 'out');
			}
		} else if (k < 0.22) save(t);
		else if (k < 0.32) {
			save(t);
			land(t);
		} else if (k < 0.9) {
			const busy = awake.filter((x) => x.steps.length);
			if (busy.length) pick(busy).steps.shift()?.(r() < 0.03);
		} else if (k < 0.915) close(t);
		else if (k < 0.94) {
			save(t); // the event that hides the page
			if (r() < 0.5) land(t);
			t.asleep = true;
		} else if (k < 0.955) {
			const a = tabs.filter((x) => x.asleep);
			if (a.length) close(pick(a));
		} else if (k < 0.965) for (const x of tabs) x.asleep = false;
		else if (k < 0.97) hear(t);
		else if (k < 0.977) void t.dv.promoteAll().catch(() => {});
		else if (k < 0.985) void t.dv.syncRefresh(ID).catch(() => {});
		else noRoom = !noRoom;
		await drain();
	}
	noRoom = false;
	for (const t of tabs.filter((x) => x.asleep)) if (r() < 0.5) close(t);
	for (const t of tabs) t.asleep = false;
	for (let i = 0; i < 3000 && tabs.some((t) => t.steps.length || t.saving); i++) {
		for (const t of tabs) t.steps.shift()?.(false);
		await drain();
	}
	for (const t of tabs) {
		save(t);
		land(t);
		await finish(t);
	}
	for (const t of [...tabs]) close(t);
	clock += 1500;
	const last = open();
	for (const wait of [0, SETTLE_MS]) {
		clock += wait;
		land(last);
		await finish(last);
	}
	const text = md() ?? '';
	if (!files.size && ![...want].some(([l, w]) => w === 'in' && l.startsWith('l'))) return []; // a first visit that saved nothing
	const bad: string[] = [];
	if (text !== last.dv.textOf(ID)) bad.push('deck.md trails the doc');
	if (count(text, '# A') !== 1) bad.push(`the deck is there ${count(text, '# A')} times`);
	for (const [l, w] of want) {
		const c = count(text, l);
		if (c > 1) bad.push(`${l} doubled`);
		else if (w === 'in' && !c) bad.push(`${l} lost`);
		else if (w === 'out' && c) bad.push(`${l} back`);
	}
	if ([...local.keys()].length) bad.push(`${local.size} records left`);
	return bad;
}

describe('several tabs on one deck, in random orders', () => {
	const [from, n] = [Number(process.env.TABS_FROM ?? 1), Number(process.env.TABS_N ?? 60)];
	it.each([{ first: false }, { first: true }])('every accepted line once, every deleted line gone (first visit: $first)', async ({ first }) => {
		const wrong: string[] = [];
		for (let s = from; s < from + n; s++) {
			const bad = await run(s, { steps: 160, first });
			if (bad.length) wrong.push(`${s}: ${bad.join(', ')}`);
		}
		expect(wrong.slice(0, 12), `${wrong.length} of ${n}`).toEqual([]);
	}, 1_200_000);
});
