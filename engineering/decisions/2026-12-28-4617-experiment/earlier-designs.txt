// @vitest-environment node
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import * as Y from 'yjs';
import { adoptChain, applyUpdate, clientIdFor, deckDoc, docText, encodeDoc, headOf, localSave, threeWayText } from '@/lib/vault/deck-doc';

const OUT = '/tmp/claude-0/s/542513059597/scratchpad/y3.txt';
// Model: one deck (G), tabs with a record {head, steps}; a new tab may start from a live tab's or a closed tab's record; a
// record is handed in by its tab, or by anyone once its tab closed, any number of times, in any order.
function random(seed: number) { let s = seed; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
let ONE = false;
type Step = { key: string; text: string };
type Rec = { head: Uint8Array; base: string; steps: Step[] };
type Tab = Rec & { id: string; text: string; mine: Set<string> };
const START = '# A\n\n## S1\n\nx\n\n## S2\n\ny\n';
const cnt = (t: string, l: string) => t.split('\n').filter((x) => x === l).length;
function runSeed(seed: number, how: 'chain' | 'text'): string[] {
	const r = random(seed); const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
	const G = deckDoc(1); localSave(G, '', START); G.clientID = 99;
	const closed: Rec[] = []; const tabs: Tab[] = []; let ids = 0, lines = 0; const live = new Set<string>(['x', 'y']), gone = new Set<string>();
	const deliver = (rec: Rec) => { if (!rec.steps.length) return; if (how === 'chain') adoptChain(G, rec.head, rec.steps); else { let b = rec.base; for (const s of rec.steps) { localSave(G, b, s.text); b = s.text; } } };
	const open = () => { const from = r() < 0.6 ? pick([...tabs, ...closed.map((c) => ({ ...c, text: c.steps.at(-1)?.text ?? c.base }))].filter((t) => t.steps.length)) : undefined; const id = `t${ids++}`; if (from) { const text = from.steps.at(-1)!.text; tabs.push({ id, head: from.head, base: from.base, steps: [...from.steps], text, mine: new Set() }); } else tabs.push({ id, head: headOf(G), base: docText(G), steps: [], text: docText(G), mine: new Set() }); };
	const save = (t: Tab) => { if (t.text !== (t.steps.at(-1)?.text ?? t.base)) t.steps = [...t.steps, { key: ONE ? `${t.id}:${seed}` : `${t.id}:${t.steps.length}:${seed}:${lines}:${r()}`, text: t.text }]; };
	const land = (t: Tab) => { const last = t.steps.at(-1)?.text ?? t.base; deliver(t); if (t.text === last) { t.head = headOf(G); t.base = t.text = docText(G); t.steps = []; } };
	open();
	for (let i = 0; i < 30; i++) {
		if (!tabs.length || (tabs.length < 3 && r() < 0.12)) open();
		const t = pick(tabs), k = r();
		if (k < 0.25) { const l = `l${lines++}`; const at = pick(['# A\n', '## S1\n', '## S2\n']); t.text = t.text.replace(at, `${at}${l}\n`); live.add(l); t.mine.add(l); }
		else if (k < 0.35) { const here = t.text.split('\n').filter((l) => live.has(l)); const l = here.length ? pick(here) : ''; if (l) { t.text = t.text.split('\n').filter((x) => x !== l).join('\n'); live.delete(l); gone.add(l); } }
		else if (k < 0.6) save(t); else if (k < 0.8) { save(t); land(t); }
		else if (k < 0.9) { save(t); closed.push({ head: t.head, base: t.base, steps: t.steps }); tabs.splice(tabs.indexOf(t), 1); }
		else if (closed.length) deliver(pick(closed));
	}
	for (const t of tabs) { save(t); deliver(t); } for (const c of closed) { deliver(c); deliver(c); }
	const d = docText(G), bad: string[] = [];
	for (const l of live) if (cnt(d, l) !== 1) bad.push(cnt(d, l) ? 'doubled' : 'lost'); for (const l of gone) if (cnt(d, l)) bad.push('back');
	return bad;
}

// The design's record and note, as its tables say. `full`: B's `after` keeps A's own `after`; `sweep`: notes go once their tab is gone and has no record.
type R2 = { tab: string; n: number; from: string; text: string; after?: R2 };
function runD2(seed: number, o: { full: boolean; sweep: boolean; coalesce: boolean }): string[] {
	const r = random(seed); const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
	const G = deckDoc(1); localSave(G, '', START); G.clientID = 99; const notes = new Map<string, { n: number; u: Uint8Array | null }>();
	type T = { id: string; n: number; base: string; text: string; rec: R2[]; after?: R2 };
	const tabs: T[] = []; let closed: R2[] = []; let ids = 0, lines = 0; const live = new Set<string>(['x', 'y']), gone = new Set<string>();
	const deliver = (q: R2) => { const note = notes.get(q.tab); if (note && note.n >= q.n) { if (note.u) applyUpdate(G, note.u); return; } if (q.after) deliver(q.after); const { delta } = localSave(G, q.from, q.text); notes.set(q.tab, { n: q.n, u: delta }); };
	const sweep = () => { if (o.sweep) for (const k of [...notes.keys()]) if (!tabs.some((t) => t.id === k) && !closed.some((c) => c.tab === k)) notes.delete(k); };
	const open = () => { const c = [...tabs.filter((t) => t.rec.length).map((t) => t.rec.at(-1)!), ...closed]; const f = r() < 0.6 && c.length ? pick(c) : undefined; const id = `t${ids++}`; if (f) tabs.push({ id, n: 0, base: f.text, text: f.text, rec: [], after: o.full ? f : { tab: f.tab, n: f.n, from: f.from, text: f.text } }); else tabs.push({ id, n: 0, base: docText(G), text: docText(G), rec: [] }); };
	const save = (t: T) => { const last = t.rec.at(-1); if (t.text === (last?.text ?? t.base)) return; if (last && o.coalesce) t.rec = [{ ...last, n: ++t.n, text: t.text }]; else t.rec = [...t.rec, { tab: t.id, n: ++t.n, from: last?.text ?? t.base, text: t.text, after: last ?? t.after }]; };
	const land = (t: T) => { const last = t.rec.at(-1); if (last) deliver(last); else if (t.after) deliver(t.after); if (t.text === (last?.text ?? t.base)) { t.base = t.text = docText(G); t.rec = []; t.after = undefined; } };
	open();
	for (let i = 0; i < 30; i++) {
		if (!tabs.length || (tabs.length < 3 && r() < 0.12)) open();
		const t = pick(tabs), k = r();
		if (k < 0.25) { const l = `l${lines++}`; const at = pick(['# A\n', '## S1\n', '## S2\n']); t.text = t.text.replace(at, `${at}${l}\n`); live.add(l); }
		else if (k < 0.35) { const here = t.text.split('\n').filter((l) => live.has(l)); const l = here.length ? pick(here) : ''; if (l) { t.text = t.text.split('\n').filter((x) => x !== l).join('\n'); live.delete(l); gone.add(l); } }
		else if (k < 0.6) save(t); else if (k < 0.8) { save(t); land(t); }
		else if (k < 0.9) { save(t); const l = t.rec.at(-1); if (l) closed.push(l); tabs.splice(tabs.indexOf(t), 1); }
		else if (closed.length) { const c = pick(closed); deliver(c); closed = closed.filter((x) => x !== c); }
		sweep();
	}
	for (const t of tabs) { save(t); land(t); } for (const c of closed) deliver(c);
	const d = docText(G), bad: string[] = [];
	for (const l of live) if (cnt(d, l) !== 1) bad.push(cnt(d, l) ? 'doubled' : 'lost'); for (const l of gone) if (cnt(d, l)) bad.push('back');
	return bad;
}
it('random', () => {
	for (const how of ['chain', 'text'] as const) { const n: Record<string, number> = { seeds: 0, lost: 0, doubled: 0, back: 0 }; const ex: number[] = []; for (let s = 1; s <= 4000; s++) { n.seeds++; const b = new Set(runSeed(s, how)); for (const x of b) n[x]++; if (b.size && ex.length < 5) ex.push(s); } appendFileSync(OUT, `${how} ${JSON.stringify(n)} first ${ex}\n`); }
	{ ONE = true; const n: Record<string, number> = { seeds: 0, lost: 0, doubled: 0, back: 0 }; for (let s = 1; s <= 4000; s++) { n.seeds++; for (const x of new Set(runSeed(s, 'chain'))) n[x]++; } appendFileSync(OUT, `chain, one client per page ${JSON.stringify(n)}\n`); const d = deckDoc(1); localSave(d, '', START); const h0 = headOf(d).length, b0 = encodeDoc(d).length; let tx = START; for (let i = 0; i < 500; i++) { const nx = tx.replace(/^x.*$/m, `x ${i}`); adoptChain(d, headOf(d), [{ key: 'page', text: nx }]); tx = nx; } appendFileSync(OUT, `one client per page: doc bytes per save ${(encodeDoc(d).length - b0) / 500}, head bytes per save ${(headOf(d).length - h0) / 500}\n`); }
	for (const [name, o] of Object.entries({ 'D2 as written': { full: false, sweep: true, coalesce: true }, 'D2, full after': { full: true, sweep: true, coalesce: true }, 'D2, full after, notes kept': { full: true, sweep: false, coalesce: true }, 'D2, full after, notes kept, every step kept': { full: true, sweep: false, coalesce: false } })) { const n: Record<string, number> = { seeds: 0, lost: 0, doubled: 0, back: 0 }; for (let s = 1; s <= 4000; s++) { n.seeds++; for (const x of new Set(runD2(s, o))) n[x]++; } appendFileSync(OUT, `${name} ${JSON.stringify(n)}\n`); }
	void Y; void applyUpdate; void clientIdFor; void encodeDoc; void threeWayText;
}, 300000);
