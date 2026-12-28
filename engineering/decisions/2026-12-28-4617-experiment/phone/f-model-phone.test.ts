// @vitest-environment node

import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import * as Y from 'yjs';
import { applyLineDiff, DECK_TEXT, deckDoc, docText, headOf, loadDoc, localSave } from '@/lib/vault/deck-doc';

const OUT = process.env.OUT ?? '/dev/stdout';
type Step = { client: number; text: string };
type Rec = { head: Uint8Array; base: string; steps: Step[] };
type How = 'F' | 'text' | 'F, waiting step replaced' | 'F, identity set before loading' | 'F, any record deleted';
type Op = { rec: Rec; own: boolean; from?: string; phase: number; delta?: Uint8Array; after?: Rec };
type Page = { id: string; client: number; dev: number; rec: Rec; stored: number; text: string; op?: Op; frozen: boolean; pend: Map<string, 'add' | 'del'> };
type Dev = { files: Map<string, Uint8Array>; md: { text: string; head: Uint8Array }; ls: Map<string, Rec>; old: Map<string, Rec>; lock?: string; lsFull: boolean; full: boolean };
const START = '# A\n\n## S1\n\nx\n\n## S2\n\ny\n';
const cnt = (t: string, l: string) => t.split('\n').filter((x) => x === l).length;
function random(seed: number) { let s = seed; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function forkAt(doc: Y.Doc, head: Uint8Array, early: number | null): Y.Doc | null {
	const snap = Y.decodeSnapshot(head); const have = Y.decodeStateVector(Y.encodeStateVector(doc));
	for (const [c, k] of snap.sv) if ((have.get(c) ?? 0) < k) return null;
	return Y.createDocFromSnapshot(doc, snap, deckDoc(early ?? 1073741823)); }
/** Works the steps out on a copy at `head`; the same record gives the same bytes. Returns the update and the state after the steps. */
function chain(doc: Y.Doc, rec: Rec, how: How): { delta: Uint8Array | null; head: Uint8Array; text: string } | null {
	const fork = forkAt(doc, rec.head, how === 'F, identity set before loading' ? rec.steps[0]?.client ?? 5 : null); if (!fork) return null;
	if (docText(fork) !== rec.base) throw new Error('fork is not at the base');
	const sv = Y.encodeStateVector(fork); let any = false;
	for (const s of rec.steps) { const t = docText(fork); if (t === s.text) continue; if (how !== 'F, identity set before loading') fork.clientID = s.client; fork.transact(() => applyLineDiff(fork.getText(DECK_TEXT), t, s.text)); any = true; }
	return { delta: any ? Y.encodeStateAsUpdate(fork, sv) : null, head: headOf(fork), text: docText(fork) };
}
export function run(seed: number, how: How, o: { devs: number; locks: boolean; steps: number }): { bad: string[]; saw: Record<string, number> } {
	const r = random(seed); const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)]; const saw: Record<string, number> = {}; const did = (k: string) => { saw[k] = (saw[k] ?? 0) + 1; };
	const d0 = deckDoc(1); localSave(d0, '', START); const root = Y.encodeStateAsUpdate(d0);
	const devs: Dev[] = Array.from({ length: o.devs }, () => ({ files: new Map([['base', root]]), md: { text: START, head: headOf(d0) }, ls: new Map(), old: new Map(), lsFull: false, full: false }));
	const load = (d: Dev) => loadDoc(1073741823, null, [...d.files].map(([name, bytes]) => ({ name, bytes }))).doc;
	const every: { dev: number; rec: Rec }[] = []; let pages: Page[] = []; let ids = 0, lines = 0, fileNo = 0;
	const want = new Map<string, 'in' | 'out' | 'any'>([['x', 'in'], ['y', 'in']]);
	const store = (p: Page) => { const d = devs[p.dev]; if (r() < 0.5) d.old = new Map(d.ls); if (d.lsFull) { did('record refused'); return false; } const copy = { ...p.rec, steps: [...p.rec.steps] }; d.ls.set(p.id, copy); every.push({ dev: p.dev, rec: copy }); p.stored = p.rec.steps.length; const kept = p.rec.steps.at(-1)?.text ?? p.rec.base; for (const [l, k] of [...p.pend]) if ((k === 'add') === cnt(kept, l) > 0) { want.set(l, k === 'add' ? 'in' : 'out'); p.pend.delete(l); } return true; };
	const sure = (p: Page, l: string, k: 'add' | 'del') => { want.set(l, 'any'); p.pend.set(l, k); };
	const gone = (id: string) => !pages.some((p) => p.id === id);
	const open = (dev: number) => { const d = devs[dev]; const id = `p${ids++}`; const client = 2 ** 32 + Math.floor(r() * 2 ** 42) * 1024 + ids; const view = r() < 0.5 ? d.ls : d.old; const c = [...view.values()].filter((x) => x.steps.length); const from = c.length && r() < 0.6 ? pick(c) : null; if (from) did('opened on unsaved text');
		const rec: Rec = from ? { ...from, steps: [...from.steps] } : { head: d.md.head, base: d.md.text, steps: [] }; pages.push({ id, client, dev, rec, stored: 0, text: rec.steps.at(-1)?.text ?? rec.base, frozen: false, pend: new Map() }); };
	const save = (p: Page) => { const last = p.rec.steps.at(-1); if (p.text === (last?.text ?? p.rec.base)) return;
		if (how === 'F, waiting step replaced' && last?.client === p.client && !p.op) p.rec = { ...p.rec, steps: [...p.rec.steps.slice(0, -1), { client: p.client, text: p.text }] }; else p.rec = { ...p.rec, steps: [...p.rec.steps, { client: p.client, text: p.text }] };
		store(p); };
	const start = (p: Page, other: string | null) => { const d = devs[p.dev]; if (p.op || (o.locks && d.lock)) return; const rec = other ? d.ls.get(other) : p.rec; if (!rec) return; if (o.locks) d.lock = p.id; p.op = { rec: { ...rec, steps: [...rec.steps] }, own: !other, from: other ?? undefined, phase: 0 }; };
	const end = (p: Page) => { if (devs[p.dev].lock === p.id) devs[p.dev].lock = undefined; p.op = undefined; };
	const advance = (p: Page) => { const d = devs[p.dev], q = p.op!;
		if (q.phase === 0) { const g = load(d); if (how === 'text') { let b = q.rec.base; const sv = Y.encodeStateVector(g); g.clientID = p.client; for (const s of q.rec.steps) { localSave(g, b, s.text); b = s.text; } q.delta = Y.encodeStateAsUpdate(g, sv); q.after = { head: headOf(g), base: b, steps: [] }; } else { const c = chain(g, q.rec, how); if (!c) { did('does not fit'); return end(p); } q.delta = c.delta ?? undefined; q.after = { head: c.head, base: c.text, steps: [] }; } }
		else if (q.phase === 1) { if (q.delta) { if (d.full) { did('deck write refused'); return end(p); } d.files.set(`u${fileNo++}`, q.delta); } }
		else if (q.phase === 2) { if (d.full) { did('deck write refused'); return end(p); } const g = load(d); d.md = { text: docText(g), head: headOf(g) }; }
		else { if (q.own) { for (const [l, k] of p.pend) if (q.rec.steps.length === p.rec.steps.length && p.text === (p.rec.steps.at(-1)?.text ?? p.rec.base)) want.set(l, k === 'add' ? 'in' : 'out'); if (p.rec.steps.length === q.rec.steps.length && p.text === (p.rec.steps.at(-1)?.text ?? p.rec.base)) { p.pend.clear(); const g = load(d); p.rec = { head: headOf(g), base: docText(g), steps: [] }; p.text = p.rec.base; d.ls.delete(p.id); p.stored = 0; } else if (p.rec.steps.length > q.rec.steps.length) { p.rec = { ...q.after!, steps: p.rec.steps.slice(q.rec.steps.length) }; if (d.ls.has(p.id)) store(p); did('trimmed'); } }
			else if (o.locks && gone(q.from!) && (how === 'F, any record deleted' || (d.ls.get(q.from!)?.steps.length === q.rec.steps.length && d.ls.get(q.from!)?.steps.at(-1)?.text === q.rec.steps.at(-1)?.text && d.ls.get(q.from!)?.base === q.rec.base))) d.ls.delete(q.from!); return end(p); }
		q.phase++; };
	const crash = (p: Page) => { if (p.op) did(`crash after step ${p.op.phase}`); if (devs[p.dev].lock === p.id) devs[p.dev].lock = undefined; pages = pages.filter((x) => x !== p); };
	const sync = () => { if (devs.length < 2) return; did('sync'); const [a, b] = r() < 0.5 ? devs : [...devs].reverse(); for (const [n, u] of a.files) if (!b.files.has(n) && r() < 0.7) b.files.set(n, u); };
	const compact = (d: Dev) => { if ((o.locks && d.lock) || d.full) return; did('compaction'); const l = loadDoc(1073741823, null, [...d.files].map(([name, bytes]) => ({ name, bytes }))); const names = [...d.files.keys()].filter((n) => !l.pending.includes(n)); d.files.set(`c${fileNo++}`, Y.encodeStateAsUpdate(l.doc)); if (r() < 0.3) { did('crash in compaction'); return; } if (o.locks) for (const n of names) d.files.delete(n); };
	open(0);
	for (let i = 0; i < o.steps; i++) {
		const awake = pages.filter((p) => !p.frozen); if (!awake.length || (pages.length < 3 * o.devs && r() < 0.1)) { open(Math.floor(r() * o.devs)); continue; }
		const p = pick(awake), d = devs[p.dev], k = r();
		if (k < 0.17) { const l = `l${lines++}`; const at = pick(['# A\n', '## S1\n', '## S2\n']); p.text = p.text.replace(at, `${at}${l}\n`); sure(p, l, 'add'); }
		else if (k < 0.24) { const here = p.text.split('\n').filter((l) => want.get(l) === 'in' || p.pend.get(l) === 'add'); if (here.length) { const l = pick(here); p.text = p.text.split('\n').filter((x) => x !== l).join('\n'); sure(p, l, 'del'); for (const q of pages) if (q !== p) q.pend.delete(l); } }
		else if (k < 0.36) save(p); else if (k < 0.44) { save(p); start(p, null); }
		else if (k < 0.5) { const c = [...d.ls.keys()].filter((x) => x !== p.id); if (c.length) { if (!gone(c[0])) did('delivered for a live tab'); start(p, pick(c)); } }
		else if (k < 0.8) { const q = awake.filter((x) => x.op); if (q.length) advance(pick(q)); }
		else if (k < 0.84) crash(p); else if (k < 0.87) { p.frozen = true; did('frozen'); }
		// A phone: the tab leaves the front, writes its record in the hide event, may have started a save, and never runs again unless woken.
		else if (k < 0.885 && process.env.PHONE) { const typed = p.pend.size > 0 || p.text !== (p.rec.steps.at(-1)?.text ?? p.rec.base); if (process.env.PHONE !== 'norecord') save(p); if (r() < 0.5) start(p, null); p.frozen = true; did(typed ? 'hid with unsaved text' : 'hid'); }
		else if (k < 0.895 && process.env.PHONE) { const f = pages.filter((q) => q.frozen); if (f.length) { const q = pick(f); did(q.rec.steps.length ? 'killed asleep, record not delivered' : 'killed asleep'); if (process.env.PHONE === 'norecord') for (const [l] of q.pend) want.set(l, 'in'); crash(q); } }
		else if (k < 0.9) { for (const q of pages) q.frozen = false; }
		else if (k < 0.94) sync(); else if (k < 0.95) compact(d); else if (k < 0.97) d.lsFull = !d.lsFull; else if (k < 0.99) d.full = !d.full;
		else if (!p.op && !p.rec.steps.length && p.text === p.rec.base) { const g = load(d); p.rec = { head: headOf(g), base: docText(g), steps: [] }; p.text = p.rec.base; }
	}
	for (const d of devs) d.full = d.lsFull = false; if (process.env.PHONE) for (const q of pages.filter((x) => x.frozen)) if (r() < 0.6) { did(q.rec.steps.length ? 'killed asleep, record not delivered' : 'killed asleep'); crash(q); } for (const p of pages) p.frozen = false;
	const finish = (p: Page) => { while (p.op) advance(p); };
	for (const p of pages) finish(p);
	for (const p of pages) { save(p); start(p, null); finish(p); }
	for (let v = 0; v < devs.length; v++) { open(v); const p = pages.at(-1)!; for (const id of [...devs[v].ls.keys()]) { start(p, id); finish(p); } }
	for (let i = 0; i < 2; i++) for (const a of devs) for (const b of devs) for (const [n, u] of a.files) b.files.set(n, u);
	const bad: string[] = []; const texts = devs.map((d) => docText(load(d))); if (new Set(texts).size > 1) bad.push('devices differ');
	const t = texts[0]; for (const [l, w] of want) { const c = cnt(t, l); if (c > 1) bad.push('doubled'); else if (w === 'in' && !c) bad.push('lost'); else if (w === 'out' && c) bad.push('back'); }
	if (how !== 'text') { const g = load(devs[0]); for (const e of every) if (e.dev === 0) { const c = chain(g, e.rec, how); if (c?.delta) Y.applyUpdate(g, c.delta); } if (docText(g) !== t) bad.push('changed when every old record was handed in again'); }
	return { bad, saw };
}
it('model', () => {
	const N = +(process.env.N ?? 1500), FROM = +(process.env.FROM ?? 0);
	for (const o of [{ devs: 1, locks: true, steps: 60 }, { devs: 2, locks: true, steps: 90 }, { devs: 1, locks: false, steps: 60 }, { devs: 2, locks: false, steps: 90 }])
		for (const how of (process.env.HOW ? process.env.HOW.split(';') : ['text', 'F, identity set before loading', 'F, waiting step replaced', 'F']) as How[]) {
			const n: Record<string, number> = {}; const all: Record<string, number> = {}; const ex: string[] = []; let wrong = 0;
			for (let s = FROM + 1; s <= FROM + N; s++) { let b: string[]; try { const x = run(s, how, o); b = x.bad; for (const [k, v] of Object.entries(x.saw)) all[k] = (all[k] ?? 0) + v; } catch (e) { b = [`threw ${String(e).slice(0, 60)}`]; } if (b.length) { wrong++; if (ex.length < 4) ex.push(`${s}:${b[0]}`); } for (const x of new Set(b)) n[x] = (n[x] ?? 0) + 1; }
			appendFileSync(OUT, `${o.devs} device(s), ${o.locks ? 'locks' : 'NO locks'} | ${how} | wrong ${wrong} of ${N} ${JSON.stringify(n)} ${ex}\n`); if (how === 'F') appendFileSync(OUT, `   saw ${JSON.stringify(all)}\n`);
		}
}, 3_000_000);
