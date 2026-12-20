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

function session(tabsN: number, ops: Op[]): void {
	const tabs: Tab[] = Array.from({ length: tabsN }, () => {
		const doc = new Y.Doc();
		const t: Tab = { doc, cache: new WeakMap(), view: [], outbox: Array.from({ length: tabsN }, () => []) };
		return t;
	});
	const created = new Set<string>();
	const backups: ChatMessage[][] = []; // views as a backup would have taken them, for `restore`
	const refresh = (t: Tab) => {
		t.view = D.viewOf(D.messagesOf(t.doc), t.cache);
	};
	tabs.forEach((t, i) => {
		const arr = D.messagesOf(t.doc);
		arr.observeDeep((events) => {
			for (const e of events) if (e.target !== arr) t.cache.delete(e.target as DocModule.MessageMap);
		});
		t.doc.on('updateV2', (u: Uint8Array, origin: unknown) => {
			if (origin === 'local') for (let k = 0; k < tabsN; k++) if (k !== i) t.outbox[k].push(u);
		});
	});
	// The harness's own ledger of deletions, never the document's record of them (a mutant changes that record along
	// with the code). Each operation may delete only what it names (`entitled`); the cap only what it trims.
	const deleted = new Set<string>();
	const liveIds = (t: Tab) => new Set(D.messagesOf(t.doc).map((ym) => ym.get('id') as string));
	const local = (t: Tab, fn: () => void, entitled: readonly (string | undefined)[] = []) => {
		t.doc.transact(() => {
			const before = liveIds(t);
			fn();
			const afterOp = liveIds(t);
			for (const id of before) {
				if (afterOp.has(id)) continue;
				if (!entitled.includes(id)) throw new Error(`message ${id} was deleted by an operation that never asked to delete it`);
				deleted.add(id);
			}
			D.normalize(D.messagesOf(t.doc));
			for (const id of afterOp) if (!liveIds(t).has(id)) deleted.add(id); // trimmed by the cap
		}, 'local');
	};
	const mk = (role: ChatMessage['role'], content: string): ChatMessage => {
		const m: ChatMessage = { id: D.newMessageId(), role, content };
		created.add(m.id as string);
		return m;
	};
	for (const op of ops) {
		if (op.kind === 'deliver') {
			if (op.from === op.to) continue;
			const box = tabs[op.from].outbox[op.to];
			// The change reaches the document; the panel shows it only at its next `look` (or its own next action).
			for (const u of box.splice(0, op.count)) Y.applyUpdateV2(tabs[op.to].doc, u, 'remote');
			continue;
		}
		if (op.kind === 'look') {
			refresh(tabs[op.tab]);
			continue;
		}
		const t = tabs[op.tab];
		const base = t.view;
		switch (op.kind) {
			case 'send': {
				local(t, () => D.applyDiff(Y, t.doc, [...base, mk('user', `q${op.words}`)], { base }));
				break;
			}
			case 'reply': {
				const qs = base.filter((m) => m.role === 'user');
				const q = qs[op.pick % Math.max(1, qs.length)];
				local(t, () => D.addReplyOp(Y, t.doc, q?.id, mk('assistant', `r${op.pick}`)));
				break;
			}
			case 'apply': {
				const rs = base.filter((m) => m.role === 'assistant');
				const r = rs[op.pick % Math.max(1, rs.length)];
				if (r) local(t, () => D.applyDiff(Y, t.doc, base.map((m) => (m === r ? { ...m, applied: op.value || undefined } : m)), { base }));
				break;
			}
			case 'regenerate': {
				const rs = base.filter((m) => m.role === 'assistant' && m.replyTo);
				const r = rs[op.pick % Math.max(1, rs.length)];
				if (r) local(t, () => D.addReplyOp(Y, t.doc, r.replyTo, mk('assistant', `again${op.pick}`), [r.id as string]), [r.id]);
				break;
			}
			case 'compact': {
				if (base.length <= op.keep) break;
				const kept = base.slice(-op.keep);
				const next = [{ ...kept[0], compacted: { summary: 's', count: base.length - op.keep, saved: 1 } }, ...kept.slice(1)];
				local(
					t,
					() => D.applyDiff(Y, t.doc, next, { base }),
					base.slice(0, -op.keep).map((m) => m.id),
				);
				break;
			}
			case 'restore': {
				// A backup taken earlier, restored add-only (chat-store.ts `writeChat` with no base): it may only add.
				const b = backups[op.pick % Math.max(1, backups.length)];
				if (b) local(t, () => D.applyDiff(Y, t.doc, b.map((m) => ({ ...m }))));
				break;
			}
			case 'flood': {
				const add = Array.from({ length: op.n }, (_, k) => mk('user', `f${k}`));
				local(t, () => D.applyDiff(Y, t.doc, [...base, ...add], { base }));
				break;
			}
		}
		refresh(t);
		backups.push(t.view);
	}
	// Full sync, every pair, until nothing moves (each tab's whole state to every other).
	for (let round = 0; round < 2; round++) {
		for (const a of tabs) for (const b of tabs) if (a !== b) Y.applyUpdateV2(b.doc, Y.encodeStateAsUpdateV2(a.doc, Y.encodeStateVector(b.doc)), 'remote');
	}
	const views = tabs.map((t) => D.viewOf(D.messagesOf(t.doc), new WeakMap()));
	const ids = views.map((v) => v.map((m) => m.id));
	// 1. one thread
	for (const v of ids) expect(v).toEqual(ids[0]);
	const present = new Set(ids[0] as string[]);
	// 2. nothing lost
	for (const id of created) if (!present.has(id) && !deleted.has(id)) throw new Error(`message ${id} was lost: not in the thread and never deleted`);
	// 3. nothing deleted comes back
	for (const id of present) if (deleted.has(id)) throw new Error(`message ${id} was deleted and came back`);
	// 4. replies sit under their questions
	const v = views[0];
	for (let i = 0; i < v.length; i++) {
		const m = v[i];
		if (!m.replyTo || !present.has(m.replyTo)) continue;
		let j = i - 1;
		while (j >= 0 && v[j].replyTo === m.replyTo) j--;
		if (v[j]?.id !== m.replyTo) throw new Error(`reply ${m.content} is not under its question`);
	}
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
