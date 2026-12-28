// @vitest-environment node
// The shape to build: a page works on its OWN Yjs doc, under its own client id, and what waits is Yjs updates. Only what was typed
// before the doc was loaded waits as text steps (the changed part only), worked out later on a copy at the state the page started from.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import * as Y from 'yjs';
import { applyLineDiff, clientIdFor, DECK_TEXT, deckDoc, docText, headOf, loadDoc, localSave } from '@/lib/vault/deck-doc';

const OUT = process.env.OUT ?? '/dev/stdout';
type Splice = [at: number, del: number, ins: string];
/** Typed before the doc was loaded. `after`: updates of the page whose unsaved text this page started from. `base`: the whole starting text, when no state is known. */
type Step = { client: number; s: Splice };
type Pre = { /** Copied from the old version's startup copy: no page may pass it on as a state. */ guess?: true; head?: Uint8Array; after: Uint8Array[]; base?: string; steps: Step[] };
type Rec = { client: number; n: number; pre?: Pre; ups: Uint8Array[] };
/** The startup copy: the text to show, and by itself the state that text stands on. No `state`: the old version wrote it. */
type Slot = { text: string; state?: Pre };
type Page = { id: string; client: number; dev: number; text: string; base: string; from: Pre; pre?: Pre; head?: Uint8Array; doc?: Y.Doc; ups: Uint8Array[]; n: number; op?: { kind: 'land' | 'take'; phase: number; files?: Uint8Array[]; recs?: [string, Rec][]; sent?: number; md?: { text: string; head: Uint8Array }; took?: Set<string> }; frozen: boolean; pend: Map<string, 'add' | 'del'> };
type Dev = { files: Map<string, Uint8Array>; md: { text: string; head: Uint8Array } | null; ls: Map<string, Rec>; old: Map<string, Rec>; slot?: Slot; oldSlot?: Slot; lock?: string; lsFull: boolean; full: boolean };
const START = '# A\n\n## S1\n\nx\n\n## S2\n\ny\n';
const BREAK = process.env.BREAK ?? '';
const cnt = (t: string, l: string) => t.split('\n').filter((x) => x === l).length;
function random(seed: number) { let s = seed; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const splice = (a: string, b: string): Splice => { let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++; let q = 0; while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++; return [p, a.length - p - q, b.slice(p, b.length - q)]; };
const apply = (t: string, [at, del, ins]: Splice) => t.slice(0, at) + ins + t.slice(at + del);
const has = (doc: Y.Doc, client: number) => (Y.decodeStateVector(Y.encodeStateVector(doc)).get(client) ?? 0) > 0;
function forkAt(doc: Y.Doc, head: Uint8Array): Y.Doc | null {
	const snap = Y.decodeSnapshot(head); const have = Y.decodeStateVector(Y.encodeStateVector(doc));
	for (const [c, k] of snap.sv) if ((have.get(c) ?? 0) < k) return null;
	return Y.createDocFromSnapshot(doc, snap, deckDoc(1073741823)); }
/** The deck's first version, made the same way by every page: named by its text. */
const firstOf = (text: string) => { const d = deckDoc(clientIdFor(BREAK === 'first' ? `genesis:${Math.random()}` : `genesis:deck:${text}`)); localSave(d, '', text); return Y.encodeStateAsUpdate(d); };
/** The state `pre` starts from, on a copy of `doc`, which already has `after`; null when `doc` does not hold it. */
const stateOf = (doc: Y.Doc, pre: Pre): Y.Doc | null => { if (pre.head) return forkAt(doc, pre.head); const f = deckDoc(1073741823); Y.applyUpdate(f, firstOf(pre.base!)); return forkAt(doc, headOf(f)); };
/** Works out what was typed before the doc was loaded, and puts it in `doc`. The same record gives the same bytes on every page that does it.
 *  Returns the updates; null when `doc` does not hold the state it was typed on. */
function workOut(doc: Y.Doc, pre: Pre): Uint8Array[] | null {
	const out: Uint8Array[] = [];
	if (pre.guess && doc.store.clients.size) return null;
	if (!pre.head && !doc.store.clients.size) { const f = firstOf(pre.base!); Y.applyUpdate(doc, f); out.push(f); }
	for (const u of pre.after) Y.applyUpdate(doc, u);
	const fork = stateOf(doc, pre); if (!fork) return null;
	const sv = Y.encodeStateVector(fork); for (const { client, s } of pre.steps) { const t = docText(fork); fork.clientID = client; fork.transact(() => applyLineDiff(fork.getText(DECK_TEXT), t, apply(t, s))); }
	out.push(...pre.after); if (pre.steps.length) { const u = Y.encodeStateAsUpdate(fork, sv); Y.applyUpdate(doc, u); out.push(u); } return out; }
/** The state is not in `doc` (the old version wrote the startup copy): merged as text. Only the page itself, or one that finds it gone, does this. */
function byText(doc: Y.Doc, client: number, pre: Pre): Uint8Array[] {
	if (pre.base === undefined || has(doc, client)) return [];
	const c = deckDoc(1073741823); Y.applyUpdate(c, Y.encodeStateAsUpdate(doc)); c.clientID = client; const sv = Y.encodeStateVector(c); let t = pre.base; for (const { s } of pre.steps) { const next = apply(t, s); localSave(c, t, next); t = next; } const u = Y.encodeStateAsUpdate(c, sv); Y.applyUpdate(doc, u); return [u]; }
export function run(seed: number, o: { devs: number; steps: number; first: boolean; oldSlots: boolean }): { bad: string[]; saw: Record<string, number> } {
	const r = random(seed); const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)]; const saw: Record<string, number> = {}; const did = (k: string) => { saw[k] = (saw[k] ?? 0) + 1; };
	const d0 = deckDoc(1); localSave(d0, '', START); const root = Y.encodeStateAsUpdate(d0);
	const devs: Dev[] = Array.from({ length: o.devs }, () => ({ files: o.first ? new Map() : new Map([['base', root]]), md: o.first ? null : { text: START, head: headOf(d0) }, ls: new Map(), old: new Map(), lsFull: false, full: false }));
	const load = (d: Dev) => loadDoc(1073741823, null, [...d.files].map(([name, bytes]) => ({ name, bytes }))).doc;
	let pages: Page[] = []; let ids = 0, lines = 0, fileNo = 0; const every: Rec[] = [];
	const want = new Map<string, 'in' | 'out' | 'any'>([['x', 'in'], ['y', 'in']]);
	const settle = (p: Page, kept: string) => { for (const [l, k] of [...p.pend]) if ((k === 'add') === cnt(kept, l) > 0) { want.set(l, k === 'add' ? 'in' : 'out'); p.pend.delete(l); } };
	const sure = (p: Page, l: string, k: 'add' | 'del') => { want.set(l, 'any'); p.pend.set(l, k); };
	const gone = (id: string) => !pages.some((p) => p.id === id);
	const waits = (p: Page) => p.ups.length > 0 || !!p.pre?.steps.length;
	const store = (p: Page) => { const d = devs[p.dev]; if (r() < 0.5) { d.old = new Map(d.ls); d.oldSlot = d.slot; } p.n++; if (d.lsFull) { did('record refused'); d.slot = undefined; return; } if (waits(p)) { const rec: Rec = { client: p.client, n: p.n, ups: [...p.ups], ...(p.pre?.steps.length ? { pre: { ...p.pre, steps: [...p.pre.steps] } } : {}) }; d.ls.set(p.id, rec); if (p.dev === 0) every.push(rec); settle(p, p.base); } else d.ls.delete(p.id);
		d.slot = { text: p.base, state: o.oldSlots && r() < 0.3 ? undefined : p.doc ? { head: headOf(p.doc), after: [...p.ups], steps: [] } : (p.pre ?? p.from).guess ? undefined : copy(p.pre ?? p.from) };
		if (p.doc && d.slot.state) { const f = stateOf(p.doc, d.slot.state); if (!f || docText(f) !== p.base) { did('startup copy without a state'); d.slot.state = undefined; } } };
	const copy = (x: Pre): Pre => ({ ...x, after: [...x.after], steps: [...x.steps] });
	/** Freeze: the text typed since goes in this page's doc (or, before it is loaded, waits as the changed part). Runs in one go, in the hide event too. */
	const freeze = (p: Page) => { if (p.text === p.base) return; if (p.doc) { const { delta } = localSave(p.doc, p.base, p.text); if (delta) p.ups.push(delta); p.base = p.text; } else { p.pre ??= copy(p.from); p.pre.steps.push({ client: p.client, s: splice(p.base, p.text) }); p.base = p.text; } store(p); };
	/** Others' text arrived in this page's doc: what was typed since is frozen first, then the editor takes the merge. */
	const show = (p: Page) => { if (p.text !== docText(p.doc!)) { p.text = p.base = docText(p.doc!); } };
	const open = (dev: number) => { const d = devs[dev]; const id = `p${ids++}`; const client = 2 ** 32 + Math.floor(r() * 2 ** 42) * 1024 + ids; const slot = r() < 0.4 ? d.oldSlot : d.slot;
		const p: Page = { id, client, dev, text: START, base: START, from: { base: START, after: [], steps: [] }, ups: [], n: 0, frozen: false, pend: new Map() };
		if (slot && r() < 0.7) { p.text = p.base = slot.text; if (slot.state) { p.from = copy(slot.state); if (p.from.after.length || p.from.steps.length) did('opened on unsaved text'); } else { p.from = { guess: true, base: slot.text, after: [], steps: [] }; did('opened on text with no known state'); } }
		else if (d.md) { p.text = p.base = d.md.text; p.from = { head: d.md.head, after: [], steps: [] }; }
		pages.push(p); };
	const start = (p: Page, kind: 'land' | 'take') => { const d = devs[p.dev]; if (p.op || d.lock) return; d.lock = p.id; p.op = { kind, phase: 0 }; };
	const end = (p: Page) => { if (devs[p.dev].lock === p.id) devs[p.dev].lock = undefined; p.op = undefined; };
	const advance = (p: Page) => { const d = devs[p.dev], q = p.op!;
		if (q.phase === 0) { q.files = [...d.files.values()]; q.recs = [...(r() < 0.3 ? d.old : d.ls)].filter(([id]) => id !== p.id); }
		else if (q.phase === 1) { // in one go: everything read goes in this page's doc, and the editor takes the merge
			freeze(p); const first = !p.doc; const doc = p.doc ?? deckDoc(1073741823); for (const u of q.files!) Y.applyUpdate(doc, u);
			if (first && p.pre) { const w = workOut(doc, p.pre) ?? byText(doc, p.client, p.pre); p.ups.push(...w); p.pre = undefined; }
			q.took = new Set(); for (const [id, rec] of q.recs!) { let add: Uint8Array[] | null = rec.pre ? workOut(doc, rec.pre) : [];
				if (!add) { /* a text merge is done once, so only on a record that can no longer change or be read late */ if (gone(id) && d.ls.get(id) === rec) add = byText(doc, rec.client, rec.pre!); else { did('left for its own page'); continue; } }
				q.took.add(id);
				for (const u of rec.ups) Y.applyUpdate(doc, u); add.push(...rec.ups); if (doc.store.pendingStructs || doc.store.pendingDs) did('parked'); if (add.length) { p.ups.push(...add); did(gone(id) ? "a gone page's record taken" : "a live page's record taken"); } }
			if (first) { if (!doc.store.clients.size) { const f = firstOf(START); Y.applyUpdate(doc, f); p.ups.push(f); } doc.clientID = p.client; p.doc = doc; }
			q.sent = p.ups.length; q.md = { text: docText(p.doc!), head: headOf(p.doc!) }; const had = p.text; show(p); if (had !== p.text) did('editor took a merge'); store(p); }
		else if (q.phase === 2) { if (d.full) { did('deck write refused'); return end(p); } if (q.sent) d.files.set(`u${fileNo++}`, Y.mergeUpdates(p.ups.slice(0, q.sent))); }
		else if (q.phase === 3) { if (d.full) { did('deck write refused'); return end(p); } /* the readable file and its stamp come from the same moment as the updates just written, never from the live doc */ d.md = BREAK === 'stamp' ? { text: docText(p.doc!), head: headOf(p.doc!) } : q.md!; }
		else { p.ups = p.ups.slice(q.sent); if (!p.ups.length) settle(p, p.base); store(p); for (const [id, rec] of q.recs!) if (q.took!.has(id) && gone(id) && (BREAK === 'delete' || d.ls.get(id) === rec)) { d.ls.delete(id); } return end(p); }
		q.phase++; };
	const crash = (p: Page) => { if (p.op) did(`crash after step ${p.op.phase}`); if (devs[p.dev].lock === p.id) devs[p.dev].lock = undefined; pages = pages.filter((x) => x !== p); };
	const sync = () => { if (devs.length < 2) return; did('sync'); const [a, b] = r() < 0.5 ? devs : [...devs].reverse(); for (const [n, u] of a.files) if (!b.files.has(n) && r() < 0.7) b.files.set(n, u); };
	const compact = (d: Dev) => { if (d.lock || d.full || !d.files.size) return; did('compaction'); const l = loadDoc(1073741823, null, [...d.files].map(([name, bytes]) => ({ name, bytes }))); const names = [...d.files.keys()].filter((n) => !l.pending.includes(n)); d.files.set(`c${fileNo++}`, Y.encodeStateAsUpdate(l.doc)); if (r() < 0.3) return; for (const n of names) d.files.delete(n); };
	open(0);
	for (let i = 0; i < o.steps; i++) {
		const awake = pages.filter((p) => !p.frozen); if (!awake.length || (pages.length < 3 * o.devs && r() < 0.1)) { open(Math.floor(r() * o.devs)); continue; }
		const p = pick(awake), d = devs[p.dev], k = r();
		if (k < 0.17) { const l = `l${lines++}`; const at = pick(['# A\n', '## S1\n', '## S2\n']); p.text = p.text.replace(at, `${at}${l}\n`); sure(p, l, 'add'); }
		else if (k < 0.24) { const here = p.text.split('\n').filter((l) => want.get(l) === 'in' || p.pend.get(l) === 'add'); if (here.length) { const l = pick(here); p.text = p.text.split('\n').filter((x) => x !== l).join('\n'); sure(p, l, 'del'); for (const q of pages) if (q !== p) q.pend.delete(l); } }
		else if (k < 0.36) freeze(p); else if (k < 0.49) { freeze(p); start(p, 'land'); }
		else if (k < 0.5) { // the doc is closed and opened again from the files: a failed open, a restore, an update that did not fit
			if (p.doc && !p.op) { did('doc opened again'); freeze(p); const had = p.text; p.doc = load(d); if (BREAK === 'reopen') p.doc.clientID = p.client; else { for (const u of p.ups) Y.applyUpdate(p.doc, u); p.doc.clientID = 2 ** 32 + Math.floor(r() * 2 ** 42) * 1024 + 1023 - ids; } show(p); if (had !== p.text) did('editor took a merge'); } }
		else if (k < 0.8) { const q = awake.filter((x) => x.op); if (q.length) advance(pick(q)); }
		else if (k < 0.84) crash(p); else if (k < 0.87) { p.frozen = true; did('frozen'); }
		else if (k < 0.885) { const typed = p.text !== p.base || waits(p); if (BREAK !== 'norecord') freeze(p); if (r() < 0.5) start(p, 'land'); p.frozen = true; did(typed ? 'hid with unsaved text' : 'hid'); }
		else if (k < 0.895) { const f = pages.filter((q) => q.frozen); if (f.length) { const q = pick(f); did(waits(q) ? 'killed asleep, text not delivered' : 'killed asleep'); if (BREAK === 'norecord') for (const [l] of q.pend) want.set(l, 'in'); crash(q); } }
		else if (k < 0.9) { for (const q of pages) q.frozen = false; }
		else if (k < 0.94) sync(); else if (k < 0.95) compact(d); else if (k < 0.97) d.lsFull = !d.lsFull; else if (k < 0.99) d.full = !d.full;
	}
	for (const d of devs) d.full = d.lsFull = false; for (const q of pages.filter((x) => x.frozen)) if (r() < 0.6) { did(waits(q) ? 'killed asleep, text not delivered' : 'killed asleep'); crash(q); } for (const p of pages) p.frozen = false;
	const finish = (p: Page) => { while (p.op) advance(p); };
	for (const p of pages) finish(p); for (const d of devs) d.old = d.ls;
	for (const p of pages) { freeze(p); start(p, 'land'); finish(p); }
	for (let v = 0; v < devs.length; v++) { open(v); const p = pages.at(-1)!; for (const d of devs) d.old = d.ls; start(p, 'land'); finish(p); }
	for (let i = 0; i < 2; i++) for (const a of devs) for (const b of devs) for (const [n, u] of a.files) b.files.set(n, u);
	const bad: string[] = []; const texts = devs.map((d) => docText(load(d))); if (new Set(texts).size > 1) bad.push('devices differ');
	const t = texts[0]; if (cnt(t, '# A') > 1) bad.push('deck doubled'); for (const [l, w] of want) { const c = cnt(t, l); if (c > 1) bad.push('doubled'); else if (w === 'in' && !c) bad.push('lost'); else if (w === 'out' && c) bad.push('back'); }
	const g = load(devs[0]); for (const e of every) { if (e.pre) workOut(g, e.pre); for (const u of e.ups) Y.applyUpdate(g, u); } if (docText(g) !== t) bad.push('changed when every old record was handed in again');
	return { bad, saw };
}
it('model', () => {
	const N = +(process.env.N ?? 1500), FROM = +(process.env.FROM ?? 0);
	for (const o of [{ devs: 1, steps: 60, first: false, oldSlots: false }, { devs: 2, steps: 90, first: false, oldSlots: false }, { devs: 1, steps: 60, first: true, oldSlots: false }, { devs: 2, steps: 90, first: true, oldSlots: false }, { devs: 1, steps: 60, first: false, oldSlots: true }]) {
		const n: Record<string, number> = {}; const all: Record<string, number> = {}; const ex: string[] = []; let wrong = 0;
		for (let s = FROM + 1; s <= FROM + N; s++) { let b: string[]; try { const x = run(s, o); b = x.bad; for (const [k, v] of Object.entries(x.saw)) all[k] = (all[k] ?? 0) + v; } catch (e) { b = [`threw ${String(e).slice(0, 80)}`]; } if (b.length) { wrong++; if (ex.length < 6) ex.push(`${s}:${b[0]}`); } for (const x of new Set(b)) n[x] = (n[x] ?? 0) + 1; }
		appendFileSync(OUT, `${JSON.stringify(o)} ${BREAK} | wrong ${wrong} of ${N} ${JSON.stringify(n)} ${ex}\n   saw ${JSON.stringify(all)}\n`);
	}
}, 3_000_000);
