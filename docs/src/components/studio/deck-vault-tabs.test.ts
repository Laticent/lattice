// @vitest-environment node
// Several tabs on one deck, in random orders, on the real deck engine (#4617, #4661, #4660). Every read and write of the vault is a
// step the test picks, so a tab can stall, fall asleep, be refused a write or be closed between any two of them. A line whose
// save the browser accepted (this page's record, or deck.md) must be there exactly once at the end; a deleted one must be gone.

import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Entry } from '@/lib/vault';
import { random } from '@/test/seeded';
import { TYPED_PREFIX } from './deck-shelf-bridge';
import { DeckVault, deckPath } from './deck-vault';
import { EARLY_PREFIX, type Early, type EarlyTyped, earlyTyped } from './typed-early';
import { SETTLE_MS, typedRecords } from './typed-records';

vi.mock('@/lib/vault/path', async (real) => (await import('@/test/hash-now')).hashNow(real));

const ID = 'deck';
const DECK_LOCK = `feybon-deck-doc:${ID}`;
const START = '# A\n\n## S1\n\nx\n\n## S2\n\ny\n';
const count = (text: string, line: string) => text.split('\n').filter((l) => l === line).length;
/** Let every promise that can settle do so: nothing here waits on a clock or the disk. */
const drain = () => new Promise<void>((r) => setImmediate(r));

/** Web Locks for tabs that can be closed: a closed tab's locks are free at once. */
function lockTable() {
	const lines = new Map<string, { tab: object; go: () => void }[]>();
	return {
		free: (name: string) => !lines.get(name)?.length,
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

type Tab = { name: string; dv: DeckVault; steps: ((fail: boolean) => void)[]; text: string; base: string; saving: boolean; asleep: boolean; changing?: () => void; changes?: number; unsure: Map<string, 'in' | 'out'>; handed: Map<string, 'in' | 'out'>; early: EarlyTyped };

/** `first`: nobody has opened the deck before. `empty`: it is a new one, made here with nothing in it, and now and then emptied. */
async function run(seed: number, o: { steps: number; first: boolean; more?: boolean; empty?: boolean }): Promise<string[]> {
	const r = random(seed);
	vi.spyOn(Math, 'random').mockImplementation(random(seed ^ 0x5eed)); // page ids: Yjs orders two inserts at one place by id
	/** A letter of its own in each: a line made of others' letters (`l3` to `l13`) is a line that was typed in, not a new one. */
	const label = (c: string) => c + String.fromCharCode(0x100 + lines++).repeat(3);
	const log = (...a: unknown[]) => process.env.TABS_LOG && console.log(...a);
	const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
	const files = new Map<string, { data: Uint8Array; revision: number }>();
	const trash = new Map<string, { data: Uint8Array; revision: number; purgeAt?: number }>();
	const local = new Map<string, string>();
	/** The store as it was after each change: another tab can see it up to 1.5 s late (Firefox, WebKit). */
	const past: { at: number; was: Map<string, string> }[] = [{ at: 0, was: new Map() }];
	const changed = () => void past.push({ at: clock, was: new Map(local) });
	const locks = lockTable();
	let tabs: Tab[] = [];
	let histories = 0; // times the deck's history was dropped
	let replaced = 0;
	const want = new Map<string, 'in' | 'out' | 'any'>(o.empty ? [] : [['x', 'in'], ['y', 'in']]);
	let [names, lines, seq, revision, clock, noRoom] = [0, 0, 0, 0, 1_000_000, false];
	const md = () => (files.has(deckPath(ID)) ? new TextDecoder().decode(files.get(deckPath(ID))?.data) : null);
	/** The state deck.md was written from. */
	const stamped = () => {
		const stamp = files.get(`.feybon/decks/${ID}/head.json`);
		type Stamp = { sha256: string; head: string; prev?: Stamp };
		const now = stamp && (JSON.parse(new TextDecoder().decode(stamp.data)) as Stamp);
		const sha = createHash('sha256').update(md() ?? '').digest('hex');
		return [now, now?.prev].find((h) => h?.sha256 === sha)?.head; // the stamp goes first: a stop between the two leaves deck.md behind
	};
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
			list: (dir: string, opts?: { tombstones?: boolean }) =>
				step(() => {
					const under = (m: typeof trash) => [...m].filter(([p]) => p.startsWith(`${dir}/`)).map(([path, f]) => ({ path, revision: f.revision, ...(f.purgeAt && { purgeAt: f.purgeAt }) }) as Entry);
					return [...under(files), ...(opts?.tombstones ? under(trash) : [])];
				}),
			read: (p: string) => step(() => {
				const f = files.get(p);
				if (!f) throw missing();
				return new Blob([f.data as BlobPart]);
			}),
			write: (p: string, d: Uint8Array | string) => step(() => {
				files.set(p, { data: typeof d === 'string' ? new TextEncoder().encode(d) : d.slice(), revision: ++revision });
				return { path: p, revision } as Entry;
			}, true),
			remove: (p: string, opts?: { trash?: boolean }) => step(() => {
				const f = files.get(p);
				if (!f) throw missing();
				if (opts?.trash !== false) trash.set(p, { ...f, purgeAt: ++revision });
				files.delete(p);
			}),
			restore: (p: string) => step(() => {
				const f = trash.get(p);
				if (!f) throw missing();
				if (files.has(p)) throw Object.assign(new Error('taken'), { code: 'exists' });
				trash.delete(p);
				files.set(p, { data: f.data, revision: ++revision });
			}),
			watch: () => () => {},
		};
		// Another tab's entry can show late: a read sees either the store or how it was a while ago. A tab always sees its own.
		const mine = (k: string) => [TYPED_PREFIX, EARLY_PREFIX].some((p) => k.startsWith(`${p}${tab.name}-`));
		const seen = () => {
			const old = past[Math.max(0, past.findLastIndex((x) => x.at <= clock - Math.floor(r() * 1500)))].was;
			return new Map([...[...old].filter(([k]) => !mine(k)), ...[...local].filter(([k]) => mine(k))]);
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
		tab.early = earlyTyped(tab.name, { local: storage });
		vi.stubGlobal('navigator', { locks: locks.forTab(tab) });
		tab.dv = new DeckVault({
			vault: vault as never,
			slot: names,
			now: () => clock,
			timers: { setTimeout: () => 0, clearTimeout: () => {} },
			hidden: () => tab.asleep,
			records: typedRecords({ early: tab.early, pages: async () => new Set(tabs.map((t) => t.name)), local: storage as never, now: () => clock }),
		});
		vi.unstubAllGlobals();
		tab.text = tab.base = md() ?? (o.empty ? '' : START);
		// The Studio learns the state of the text it shows, from its startup copy or the stamp.
		const head = stamped();
		if (head) tab.early.know(ID, tab.text, { on: { head }, runs: [], from: '' });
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
		// In its doc and record, or, before the doc is open, in a record that names the state it was typed on.
		const taken = t.dv.edit(ID, e);
		// Nothing is a state every page knows.
		const early = JSON.parse(local.get(`${EARLY_PREFIX}${t.name}-${ID}`) ?? 'null') as { list: Early[] } | null;
		const placed = early?.list.every(({ on }) => 'head' in on || ('text' in on && !on.text));
		if ((taken || placed) && !noRoom) sure(t, t.text);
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
					if (landed !== null) sure(t, landed, handed);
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
		t.changing?.(); // a delete it had under way may have been done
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

	/** What else changes a deck beside the tabs that type in it. */
	const more = (t: Tab) => {
		// The deck is deleted, brought back from the Trash, or given a new history. Which of the lines from before are left
		// depends on who typed them where; none may be doubled, and what is typed from here on counts as before.
		const unsay = () => {
			replaced++;
			for (const l of want.keys()) want.set(l, 'any');
			for (const x of tabs) x.unsure.clear();
		};
		const only = process.env.TABS_ONLY;
		const k = only ? Number(only) : r();
		if (k < 0.35) void t.dv.syncCompact(ID).catch(() => {});
		else if (k < 0.7) {
			// Another program edited the synced deck.md: sync hands over its text and the state that deck.md was written from.
			const text = md();
			if (text === null || !locks.free(DECK_LOCK)) return;
			const l = label('o');
			log(t.name, 'adopts', l);
			want.set(l, 'any');
			const head = stamped();
			if (!head) return;
			const history = histories;
			void t.dv.syncAdopt(ID, [{ text: text.replace('## S2\n', `## S2\n${l}\n`), key: l }], head).then(() => {
				// The state it was made on went with the old history: its text stands, and the person is asked (outside-review).
				if (histories !== history) unsay();
				want.set(l, 'in');
			}, () => {});
		} else if (k < 0.9 || !tabs.some((x) => x !== t && x.dv.hasWaiting(ID))) {
			unsay();
			t.changing = unsay;
			t.changes = (t.changes ?? 0) + 1;
			histories += Number(k >= 0.9);
			log(t.name, k < 0.8 ? 'syncRemove' : k < 0.9 ? 'restore' : 'dropHistory');
			void (k < 0.8 ? t.dv.syncRemove(ID) : k < 0.9 ? t.dv.restore(ID) : t.dv.dropHistory(ID)).catch(() => {}).then(() => {
				unsay();
				t.changes = (t.changes ?? 1) - 1;
				if (!t.changes) t.changing = undefined;
			});
		}
	};
	if (!o.first) {
		const t = open();
		void t.dv.moveIn(ID, START).then(() => (t.saving = false));
		t.saving = true;
		await finish(t);
	} else open();
	const type = (t: Tab) => {
		const l = label('l');
		const at = pick(['# A\n', '## S1\n', '## S2\n']);
		if (o.empty) t.text = r() < 0.5 ? `${l}\n${t.text}` : `${t.text}${l}\n`;
		else t.text = t.text.replace(at, `${at}${l}\n`);
		want.set(l, 'any');
		t.unsure.set(l, 'in');
	};
	const cut = (t: Tab) => {
		const here = t.text.split('\n').filter((l) => want.get(l) === 'in' || t.unsure.get(l) === 'in');
		if (!here.length) return;
		const l = pick(here);
		t.text = t.text.split('\n').filter((x) => x !== l).join('\n');
		want.set(l, 'any');
		for (const x of tabs) x.unsure.delete(l);
		t.unsure.set(l, 'out');
	};
	const clear = (t: Tab) => {
		for (const l of t.text.split('\n').filter((x) => want.has(x))) {
			want.set(l, 'any');
			for (const x of tabs) x.unsure.delete(l);
			t.unsure.set(l, 'out');
		}
		t.text = '';
	};
	/** What a step does, each up to its share of the draw. */
	const acts: [below: number, act: (t: Tab) => void][] = [
		[0.12, type],
		[0.16, cut],
		[0.22, save],
		[0.32, (t) => {
			save(t);
			land(t);
		}],
		[0.9, () => {
			const busy = tabs.filter((x) => !x.asleep && x.steps.length);
			if (busy.length) pick(busy).steps.shift()?.(r() < 0.03);
		}],
		[0.915, close],
		[0.94, (t) => {
			save(t); // the event that hides the page
			if (r() < 0.5) land(t);
			t.asleep = true;
		}],
		[0.955, () => {
			const a = tabs.filter((x) => x.asleep);
			if (a.length) close(pick(a));
		}],
		[0.965, () => {
			for (const x of tabs) x.asleep = false;
		}],
		[0.97, hear],
		[0.977, (t) => void t.dv.promoteAll().catch(() => {})],
		[0.985, (t) => void t.dv.syncRefresh(ID).catch(() => {})],
		[1, () => {
			noRoom = !noRoom;
		}],
	];
	const step = async () => {
		const awake = tabs.filter((t) => !t.asleep);
		if (!awake.length || (tabs.length < 4 && r() < 0.06)) return void open();
		const t = pick(awake);
		const k = r();
		clock += Math.floor(r() * 1500);
		acts.find(([below]) => k < below)?.[1](t);
		if (o.empty && r() < 0.03 && tabs.includes(t) && !t.asleep) clear(t);
		if (o.more && r() < 0.03 && tabs.includes(t) && !t.asleep) more(t);
		await drain();
	};
	/** Every tab saves what it has and closes, and a last one opens the deck. */
	const end = async () => {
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
		// Once to take the records in, once to clear them, and once more for one whose last words came late.
		for (const wait of [0, SETTLE_MS, SETTLE_MS]) {
			clock += wait;
			land(last);
			await finish(last);
		}
		return last;
	};
	/** What is wrong with a line that has to be in the deck, or out of it. */
	const wrongWith = (l: string, w: 'in' | 'out' | 'any', c: number) => {
		// A tab that never learned another one had saved its line brings the line back with a deck deleted under it, so it can
		// be there twice (and once after one copy is deleted).
		const before = replaced && /^[lo]/.test(l);
		if (c > 1 && !before) return `${l} doubled`;
		if (w === 'in' && !c && !(local.size && before)) return `${l} lost`;
		return w === 'out' && c && !before ? `${l} back` : null;
	};

	for (let i = 0; i < o.steps; i++) await step();
	noRoom = false;
	const last = await end();
	const typedIn = (l: string, w: string) => w === 'in' && l.startsWith('l');
	if (!files.size && ![...want].some(([l, w]) => typedIn(l, w))) return []; // a first visit that saved nothing
	// Deleted, and nobody typed on. A record typed on the old history waits for step 5 of #4693, which recovers it into a deck of its own.
	if (md() === null && ![...want].some(([l, w]) => w === 'in' && !(replaced && local.size && typedIn(l, w)))) return [];
	const text = md() ?? '';
	const bad = [...want].map(([l, w]) => wrongWith(l, w, count(text, l))).filter((x) => x !== null);
	if (text !== last.dv.textOf(ID)) bad.push('deck.md trails the doc');
	if (!o.empty && count(text, '# A') !== 1) bad.push(`the deck is there ${count(text, '# A')} times`);
	// Steps typed on a text no state is known for go in only while deck.md still is that text, as on `main`.
	const AT = `${EARLY_PREFIX}at-`;
	const waits = (k: string) => !!(JSON.parse(local.get(k) ?? '{}').list as Early[] | undefined)?.some((e) => 'text' in e.on && e.on.text);
	const stuck = [...local.keys()].filter((k) => !k.startsWith(EARLY_PREFIX) || !waits(k.replace(AT, EARLY_PREFIX)));
	if (stuck.length && !replaced) bad.push(`${stuck.length} records left`);
	return bad;
}

describe('several tabs on one deck, in random orders', () => {
	const [from, n] = [Number(process.env.TABS_FROM ?? 1), Number(process.env.TABS_N ?? 60)];
	it.each([
		{ first: false, more: false },
		{ first: true, more: false },
		{ first: false, more: true },
		{ first: true, more: false, empty: true },
	])('every accepted line once, every deleted line gone (first visit: $first, other changes: $more, a new empty deck: $empty)', async ({ first, more, empty }) => {
		const wrong: string[] = [];
		for (let s = from; s < from + n; s++) {
			const bad = await run(s, { steps: 160, first, more, empty });
			if (bad.length) wrong.push(`${s}: ${bad.join(', ')}`);
		}
		if (process.env.TABS_ALL) console.log(wrong.join("\n"));
		expect(wrong.slice(0, 12), `${wrong.length} of ${n}`).toEqual([]);
	}, 1_200_000);
});
