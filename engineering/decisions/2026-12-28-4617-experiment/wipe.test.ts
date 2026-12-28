// @vitest-environment node
// "Delete everything" beside other tabs, some asleep mid-save. The rule: the count of such deletes goes in each deck's stamp and in each
// record. A page that learns of a higher count (a load, a storage event, waking) drops what it holds from before, and removes every deck
// and record marked with a lower one, under the deck's lock. A save does the same to its own deck first, and learns from its stamp. Nothing written before the delete may be left; nothing accepted after it,
// by a page that knew of it, may go.
import { expect, it } from 'vitest';

const BREAK = process.env.BREAK ?? '';
function random(seed: number) { let s = seed; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
type Files = { pend: Map<string, string[]>; stamp?: { gen: number }; md?: string[] };
type Page = { id: string; gen: number; asleep: boolean; deck: string; doc: string[]; own: string[]; loaded: boolean; steps: (() => void)[]; };
export function run(seed: number): { bad: string[]; saw: Record<string, number> } {
	const r = random(seed), pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
	const saw: Record<string, number> = {}; const did = (k: string) => { saw[k] = (saw[k] ?? 0) + 1; };
	const disk = new Map<string, Files>(); const recs = new Map<string, { gen: number; deck: string; text: string[] }>();
	let count = 0, clock = 0, n = 0; const raised: { at: number; count: number }[] = []; const locks = new Map<string, { page: string; go: () => void; on?: true }[]>();
	let pages: Page[] = []; const old = new Set<string>(), want = new Map<string, 'in' | 'any'>();
	/** What a page reads of the count: another tab's change can show up to 1.5 s late. */
	const seen = (p: Page) => { let c = p.gen; for (const x of raised) if (x.at <= clock - r() * 1500) c = Math.max(c, x.count); return c; };
	const take = (p: Page, deck: string, go: () => void) => { const q = locks.get(deck) ?? []; locks.set(deck, q); q.push({ page: p.id, go }); wake(deck); };
	const free = (deck: string) => { const q = locks.get(deck)!; q.shift(); wake(deck); };
	const wake = (deck: string) => { const q = locks.get(deck) ?? []; while (q.length && !pages.some((p) => p.id === q[0].page)) q.shift(); const h = q[0]; if (h && !h.on) { h.on = true; pages.find((x) => x.id === h.page)!.steps.push(h.go); } };
	const files = (deck: string) => { let f = disk.get(deck); if (!f) disk.set(deck, (f = { pend: new Map() })); return f; };
	const record = (p: Page) => { if (p.own.length) recs.set(p.id, { gen: BREAK === 'norecordgen' ? 1e9 : p.gen, deck: p.deck, text: [...p.own] }); else recs.delete(p.id); };
	/** Remove every deck and record with a lower count. Under each deck's lock, so never between another page's writes. */
	const sweep = (p: Page) => { const c = p.gen; for (const [k, v] of [...recs]) if (v.gen < c) { recs.delete(k); did('an old record removed'); }
		for (const deck of [...disk.keys()]) { const go = () => { const f = disk.get(deck); if (f && (BREAK === 'mdfirst' ? !!f.md && (f.stamp?.gen ?? 0) < c : (f.stamp?.gen ?? 0) < c)) { disk.delete(deck); did('an old deck removed'); } free(deck); }; if (BREAK === 'nolock') p.steps.push(() => { const f = disk.get(deck); if (f && (f.stamp?.gen ?? 0) < c) disk.delete(deck); }); else take(p, deck, go); } };
	const learn = (p: Page, c: number) => { if (c <= p.gen) return; did('a page learns of the delete'); p.gen = c; for (const l of p.own) want.set(l, 'any'); p.own = []; p.doc = []; p.loaded = false; record(p); if (BREAK !== 'nosweep') sweep(p); };
	const open = () => { const p: Page = { id: `p${n++}`, gen: 0, asleep: false, deck: pick(['a', 'b']), doc: [], own: [], loaded: false, steps: [] }; pages.push(p); p.gen = Math.max(0, seen(p)); if (p.gen && BREAK !== 'noload') sweep(p); return p; };
	const land = (p: Page) => { const deck = p.deck; let own: string[] = [], gen = 0;
		const writes: (() => void)[] = [
			() => { learn(p, Math.max(seen(p), BREAK === 'nolearn' ? 0 : (disk.get(deck)?.stamp?.gen ?? 0), ...(BREAK === 'nolearn' ? [] : [...recs.values()].map((v) => v.gen)))); if (BREAK !== 'trustold' && p.gen > (disk.get(deck)?.stamp?.gen ?? 0)) disk.delete(deck); const f = disk.get(deck); for (const t of [f?.md ?? [], ...(f?.pend.values() ?? [])]) for (const l of t) if (!p.doc.includes(l)) p.doc.push(l); p.loaded = true; for (const [k, v] of recs) if (v.deck === deck && v.gen === p.gen && !pages.some((x) => x.id === k)) { for (const l of v.text) if (!p.doc.includes(l)) { p.doc.push(l); p.own.push(l); } } record(p); own = [...p.own]; gen = p.gen; if (!own.length && !f?.md) writes.length = 0; },
			() => { files(deck).stamp = { gen: BREAK === 'nostamp' ? 1e9 : gen }; },
			() => { files(deck).pend.set(p.id, [...(files(deck).pend.get(p.id) ?? []), ...own]); },
			() => { files(deck).md = [...new Set([...(files(deck).md ?? []), ...p.doc.filter((l) => !p.own.includes(l) || own.includes(l)), ...own])]; if (p.gen === gen) { p.own = p.own.filter((l) => !own.includes(l)); record(p); } for (const [k, v] of [...recs]) if (v.deck === deck && v.gen === gen && !pages.some((x) => x.id === k) && v.text.every((l) => files(deck).md!.includes(l))) recs.delete(k); } ];
		const next = (i: number) => () => { writes[i]?.(); if (i + 1 < writes.length) p.steps.push(next(i + 1)); else free(deck); };
		take(p, deck, next(0)); };
	const type = (p: Page) => { const l = `l${n++}`; p.doc.push(l); p.own.push(l); const fresh = p.gen === count; want.set(l, fresh ? 'in' : 'any'); if (!fresh) old.add(l); record(p); };
	const close = (p: Page) => { if (p.asleep && p.steps.length) did('closed asleep, mid-save'); pages = pages.filter((x) => x !== p); for (const [d, q] of locks) { locks.set(d, q.filter((x) => x.page !== p.id)); wake(d); } };
	const wipe = (p: Page) => { count++; did('delete everything'); if (pages.some((x) => x.asleep && [...locks.values()].some((q) => q[0]?.page === x.id))) did('deleted while a sleeper held a lock'); raised.push({ at: clock, count }); for (const [l] of want) { old.add(l); want.set(l, 'any'); } learn(p, count); };
	const waken = (p: Page) => { p.asleep = false; learn(p, seen(p)); };
	open();
	for (let i = 0; i < 90; i++) { clock += r() * 900; const up = pages.filter((p) => !p.asleep), k = r(); if (!up.length || (pages.length < 4 && k < 0.08)) { open(); continue; } const p = pick(up);
		if (k < 0.25) type(p); else if (k < 0.36) land(p); else if (k < 0.78) { const b = up.filter((x) => x.steps.length); if (b.length) pick(b).steps.shift()!(); }
		else if (k < 0.82) close(p); else if (k < 0.88) p.asleep = true; else if (k < 0.9) { const a = pages.filter((x) => x.asleep); if (a.length) close(pick(a)); } else if (k < 0.93) { for (const x of pages) if (x.asleep) waken(x); } else if (k < 0.95) wipe(p); else learn(p, seen(p)); }
	for (const p of pages.filter((x) => x.asleep)) if (r() < 0.6) close(p); else waken(p); clock += 1e5;
	const drain = () => { for (let i = 0; i < 5000 && pages.some((p) => p.steps.length); i++) for (const p of pages) p.steps.shift()?.(); if (pages.some((p) => p.steps.length)) throw new Error('never ends'); };
	for (const p of pages) learn(p, seen(p)); drain(); for (const p of pages) land(p); drain(); for (const p of [...pages]) if (r() < 0.5) close(p);
	for (const d of ['a', 'b']) { const p = open(); p.deck = d; drain(); land(p); drain(); }
	const bad: string[] = []; const left = new Map<string, string[]>(); for (const [d, f] of disk) left.set(d, [...(f.md ?? []), ...[...f.pend.values()].flat()]); for (const [k, v] of recs) left.set(k, v.text); const all = new Set([...left.values()].flat());
	if (count) for (const l of all) if (old.has(l)) { bad.push('left behind'); break; } for (const [l, w] of want) if (w === 'in' && !all.has(l)) { bad.push('lost'); break; } return { bad, saw }; }
it('model', () => { const N = +(process.env.N ?? 5000), t: Record<string, number> = {}, all: Record<string, number> = {}; let ex = ''; for (let s = 1; s <= N; s++) { const x = run(s); for (const b of x.bad) { t[b] = (t[b] ?? 0) + 1; ex ||= `${s}`; } for (const [k, v] of Object.entries(x.saw)) all[k] = (all[k] ?? 0) + v; } console.log(BREAK || 'the rule', N, JSON.stringify(t), ex, BREAK ? '' : JSON.stringify(all)); if (!BREAK) expect(t).toEqual({}); }, 600000);
