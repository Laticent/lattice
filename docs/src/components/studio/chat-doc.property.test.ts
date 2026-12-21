// The chat store's correctness gate (engineering/decisions/2026-11-12-chat-threads-crdt.md §8.3, §11; the bake-off's
// gate, §10.2, rebuilt against the real operations). 2–4 simulated tabs, each with its own Yjs document, act on the
// thread FROM THE VIEW THEY LAST SAW (often stale): send, reply, apply, discard, regenerate, compact, and push past the
// cap. Their changes reach the other tabs in random order, some only after a delay, some dropped until the final full
// sync. Afterwards:
//   1. every tab shows the same thread;
//   2. nothing is lost: every message ever created is either in the thread or recorded as deliberately deleted;
//   3. nothing deleted comes back: no id recorded as deleted is in the thread;
//   4. every reply sits right after its question (or that question's earlier replies).
// The operations are chat-doc.ts, what chat-store.ts runs. Seeds are printed and fixed, so every failure reproduces.
// `scripts/chat-doc-mutants.mjs` proves the gate can fail: it loads a mutated copy through CHAT_DOC_UNDER_TEST.
// Sessions per seed: CHAT_GATE_RUNS (default 300; the gate run on the PR used 1,500 on seeds 42, 7 and 1234).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type * as DocModule from './chat-doc';
import type { ChatMessage } from './studio-store';

const D: typeof DocModule = process.env.CHAT_DOC_UNDER_TEST ? await import(/* @vite-ignore */ process.env.CHAT_DOC_UNDER_TEST) : await import('./chat-doc');
const RUNS = Number(process.env.CHAT_GATE_RUNS) || 300;
const SEEDS = [42, 7, 1234];

type Op =
	| { kind: 'send'; tab: number; words: number }
	| { kind: 'reply'; tab: number; pick: number }
	| { kind: 'apply'; tab: number; pick: number; value: boolean }
	| { kind: 'regenerate'; tab: number; pick: number }
	| { kind: 'compact'; tab: number; keep: number }
	| { kind: 'flood'; tab: number; n: number }
	| { kind: 'restore'; tab: number; pick: number }
	| { kind: 'deliver'; from: number; to: number; count: number }
	| { kind: 'look'; tab: number };

const opArb = (tabs: number): fc.Arbitrary<Op> =>
	fc.oneof(
		{ weight: 5, arbitrary: fc.record({ kind: fc.constant('send' as const), tab: fc.nat(tabs - 1), words: fc.nat(1000) }) },
		{ weight: 4, arbitrary: fc.record({ kind: fc.constant('reply' as const), tab: fc.nat(tabs - 1), pick: fc.nat(100) }) },
		{ weight: 2, arbitrary: fc.record({ kind: fc.constant('apply' as const), tab: fc.nat(tabs - 1), pick: fc.nat(100), value: fc.boolean() }) },
		{ weight: 2, arbitrary: fc.record({ kind: fc.constant('regenerate' as const), tab: fc.nat(tabs - 1), pick: fc.nat(100) }) },
		{ weight: 1, arbitrary: fc.record({ kind: fc.constant('compact' as const), tab: fc.nat(tabs - 1), keep: fc.integer({ min: 1, max: 4 }) }) },
		{ weight: 1, arbitrary: fc.record({ kind: fc.constant('flood' as const), tab: fc.nat(tabs - 1), n: fc.integer({ min: 20, max: 45 }) }) },
		{ weight: 1, arbitrary: fc.record({ kind: fc.constant('restore' as const), tab: fc.nat(tabs - 1), pick: fc.nat(100) }) },
		{ weight: 6, arbitrary: fc.record({ kind: fc.constant('deliver' as const), from: fc.nat(tabs - 1), to: fc.nat(tabs - 1), count: fc.integer({ min: 1, max: 3 }) }) },
		{ weight: 2, arbitrary: fc.record({ kind: fc.constant('look' as const), tab: fc.nat(tabs - 1) }) },
	);

type Tab = { doc: Y.Doc; cache: WeakMap<DocModule.MessageMap, ChatMessage>; view: ChatMessage[]; outbox: Uint8Array[][] };

/** One session: the tabs, what each has seen, and the harness's own ledgers of what was created and deleted. */
class Sim {
	tabs: Tab[];
	created = new Set<string>();
	// The harness's own ledger of deletions, never the document's record of them (a mutant changes that record along
	// with the code). Each operation may delete only what it names (`entitled`); the cap only what it trims.
	deleted = new Set<string>();
	backups: ChatMessage[][] = []; // views as a backup would have taken them, for `restore`

	constructor(n: number) {
		this.tabs = Array.from({ length: n }, () => ({ doc: new Y.Doc(), cache: new WeakMap(), view: [], outbox: Array.from({ length: n }, () => []) }));
		this.tabs.forEach((t, i) => {
			const arr = D.messagesOf(t.doc);
			arr.observeDeep((events) => {
				for (const e of events) if (e.target !== arr) t.cache.delete(e.target as DocModule.MessageMap);
			});
			t.doc.on('updateV2', (u: Uint8Array, origin: unknown) => {
				if (origin === 'local') for (let k = 0; k < n; k++) if (k !== i) t.outbox[k].push(u);
			});
		});
	}
	refresh(t: Tab): void {
		t.view = D.viewOf(D.messagesOf(t.doc), t.cache);
	}
	liveIds(t: Tab): Set<string> {
		return new Set(D.messagesOf(t.doc).map((ym) => ym.get('id') as string));
	}
	/** A tab's own change, as the store makes it: the operation, then `normalize`, in one transaction. */
	local(t: Tab, fn: () => void, entitled: readonly (string | undefined)[] = []): void {
		t.doc.transact(() => {
			const before = this.liveIds(t);
			fn();
			const afterOp = this.liveIds(t);
			for (const id of before) {
				if (afterOp.has(id)) continue;
				if (!entitled.includes(id)) throw new Error(`message ${id} was deleted by an operation that never asked to delete it`);
				this.deleted.add(id);
			}
			D.normalize(D.messagesOf(t.doc));
			const after = this.liveIds(t);
			for (const id of afterOp) if (!after.has(id)) this.deleted.add(id); // trimmed by the cap
		}, 'local');
	}
	mk(role: ChatMessage['role'], content: string): ChatMessage {
		const m: ChatMessage = { id: D.newMessageId(), role, content };
		this.created.add(m.id as string);
		return m;
	}
	act(op: Op): void {
		if (op.kind === 'deliver') {
			// The change reaches the document; the panel shows it only at its next `look` (or its own next action).
			if (op.from !== op.to) for (const u of this.tabs[op.from].outbox[op.to].splice(0, op.count)) Y.applyUpdateV2(this.tabs[op.to].doc, u, 'remote');
			return;
		}
		const t = this.tabs[op.tab];
		if (op.kind !== 'look') ACTIONS[op.kind](this, t, t.view, op as never);
		this.refresh(t);
		if (op.kind !== 'look') this.backups.push(t.view);
	}
	/** Full sync, every pair, until nothing moves (each tab's whole state to every other). */
	sync(): void {
		for (let round = 0; round < 2; round++) {
			for (const a of this.tabs) for (const b of this.tabs) if (a !== b) Y.applyUpdateV2(b.doc, Y.encodeStateAsUpdateV2(a.doc, Y.encodeStateVector(b.doc)), 'remote');
		}
	}
	check(): void {
		const views = this.tabs.map((t) => D.viewOf(D.messagesOf(t.doc), new WeakMap()));
		const ids = views.map((v) => v.map((m) => m.id));
		// 1. one thread
		for (const v of ids) expect(v).toEqual(ids[0]);
		const present = new Set(ids[0] as string[]);
		// 2. nothing lost
		for (const id of this.created) if (!present.has(id) && !this.deleted.has(id)) throw new Error(`message ${id} was lost: not in the thread and never deleted`);
		// 3. nothing deleted comes back
		for (const id of present) if (this.deleted.has(id)) throw new Error(`message ${id} was deleted and came back`);
		// 4. replies sit under their questions
		checkReplies(views[0], present);
	}
}

function checkReplies(v: ChatMessage[], present: Set<string>): void {
	v.forEach((m, i) => {
		if (!m.replyTo || !present.has(m.replyTo)) return;
		let j = i - 1;
		while (j >= 0 && v[j].replyTo === m.replyTo) j--;
		if (v[j]?.id !== m.replyTo) throw new Error(`reply ${m.content} is not under its question`);
	});
}

const pick = <T>(list: T[], n: number): T | undefined => list[n % Math.max(1, list.length)];
type Act<K extends Op['kind']> = (s: Sim, t: Tab, base: ChatMessage[], op: Extract<Op, { kind: K }>) => void;
/** Each tab action, from the view the tab last saw (often stale), as the panel makes it. */
const ACTIONS: { [K in Exclude<Op['kind'], 'deliver' | 'look'>]: Act<K> } = {
	send: (s, t, base, op) => s.local(t, () => D.applyDiff(Y, t.doc, [...base, s.mk('user', `q${op.words}`)], { base })),
	reply: (s, t, base, op) => {
		const q = pick(base.filter((m) => m.role === 'user'), op.pick);
		s.local(t, () => D.addReplyOp(Y, t.doc, q?.id, s.mk('assistant', `r${op.pick}`)));
	},
	apply: (s, t, base, op) => {
		const r = pick(base.filter((m) => m.role === 'assistant'), op.pick);
		if (r) s.local(t, () => D.applyDiff(Y, t.doc, base.map((m) => (m === r ? { ...m, applied: op.value || undefined } : m)), { base }));
	},
	regenerate: (s, t, base, op) => {
		const r = pick(base.filter((m) => m.role === 'assistant' && m.replyTo), op.pick);
		if (r) s.local(t, () => D.addReplyOp(Y, t.doc, r.replyTo, s.mk('assistant', `again${op.pick}`), [r.id as string]), [r.id]);
	},
	compact: (s, t, base, op) => {
		if (base.length <= op.keep) return;
		const kept = base.slice(-op.keep);
		const next = [{ ...kept[0], compacted: { summary: 's', count: base.length - op.keep, saved: 1 } }, ...kept.slice(1)];
		s.local(t, () => D.applyDiff(Y, t.doc, next, { base }), base.slice(0, -op.keep).map((m) => m.id));
	},
	// A backup taken earlier, restored add-only (chat-store.ts `writeChat` with no base): it may only add.
	restore: (s, t, _base, op) => {
		const b = pick(s.backups, op.pick);
		if (b) s.local(t, () => D.applyDiff(Y, t.doc, b.map((m) => ({ ...m }))));
	},
	flood: (s, t, base, op) => {
		const add = Array.from({ length: op.n }, (_, k) => s.mk('user', `f${k}`));
		s.local(t, () => D.applyDiff(Y, t.doc, [...base, ...add], { base }));
	},
};

function session(tabsN: number, ops: Op[]): void {
	const sim = new Sim(tabsN);
	for (const op of ops) sim.act(op);
	sim.sync();
	sim.check();
}

describe('the chat store converges (2–4 tabs, stale views, any delivery order)', () => {
	for (const seed of SEEDS) {
		it(`seed ${seed}: ${RUNS} sessions`, () => {
			fc.assert(
				fc.property(
					fc.integer({ min: 2, max: 4 }).chain((n) => fc.tuple(fc.constant(n), fc.array(opArb(n), { minLength: 5, maxLength: 60 }))),
					([n, ops]) => session(n, ops),
				),
				{ seed, numRuns: RUNS },
			);
		}, 120_000);
	}
});
