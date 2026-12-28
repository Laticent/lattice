// Two faults on main (067761af1): copy into docs/src/components/studio/ there and run. TABS=2 or 3. Results go to m4.out in the path below.
// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openMemoryVault, type VaultHandle } from '@/lib/vault';
import { installMemoryStorage } from '@/test/memory-storage';
import { shelfEngine } from './deck-shelf-io';
import { DeckVault, deckPath } from './deck-vault';
import { moveDecksIntoVault } from './deck-vault-move';
import { pinStudioVault } from './media-vault';
import { BOOT_SRC_LS, decksReady, deckVaultSettled, loadSource, onDeckMerged, resetShelfForTests, SRC_PREFIX, saveActiveDeck, saveSource } from './studio-store';

const mods = import.meta.glob('./typed-records.ts') as Record<string, () => Promise<any>>;
const mem = installMemoryStorage();
const T = '# Alpha\n\n- one\n- two\n';
const T2 = '# Beta\n\n- three\n';
let vault: VaultHandle;
// Web Locks shared by "tabs"; a closed tab's locks go.
type W = { tab: object; go: () => void };
let held: Map<string, W[]>;
const forTab = (tab: object) => ({
	request: async (name: string, o: any, f?: any) => {
		const fn = f ?? o; const opt = f ? o : {};
		const line = held.get(name) ?? []; held.set(name, line);
		if (opt?.ifAvailable && line.length) return fn(null);
		const w: W = { tab, go: () => {} }; const ready = new Promise<void>((r) => (w.go = r));
		line.push(w); if (line[0] === w) w.go(); await ready;
		try { return await fn({}); } finally { const was = line[0] === w; const i = line.indexOf(w); if (i >= 0) line.splice(i, 1); if (was) line[0]?.go(); }
	},
	query: async () => ({ held: [...held].filter(([, l]) => l.length).map(([name]) => ({ name })) }),
});
const closeTab = (tab: object) => { for (const l of held.values()) { const was = l[0]; l.splice(0, l.length, ...l.filter((w) => w.tab !== tab)); if (l[0] !== was) l[0]?.go(); } };
let me = {};
const load = () => { closeTab(me); me = {}; vi.stubGlobal('navigator', { locks: forTab(me) }); resetShelfForTests(); };
const text = async (id = 'deck-a') => (await vault.read(deckPath(id))).text();
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
/** Another page: its own engine on the shared vault, locks and localStorage; `stop(path)` hangs a write. */
async function other(name: string, slot: number, stop: (p: string) => boolean) {
	const tab = {}; const lk = forTab(tab);
	const mine = globalThis.navigator;
	vi.stubGlobal('navigator', { locks: lk });
	void lk.request(`feybon-tab-${name}`, () => new Promise(() => {}));
	void lk.request(`feybon-deck-slot-${slot}`, () => new Promise(() => {}));
	const v = new Proxy(vault, { get: (t: any, k) => (k === 'write' ? (p: string, d: any, m: any) => (stop(p) ? new Promise(() => {}) : t.write(p, d, m)) : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
	const m = mods['./typed-records.ts'] ? await mods['./typed-records.ts']() : null;
	const records = m?.typedRecords({ page: name, pages: async () => new Set([...held].filter(([, l]) => l.length).map(([n]) => n).filter((n) => n.startsWith('feybon-tab-')).map((n) => n.slice(11))) });
	const dv = new DeckVault({ vault: v, slot, records } as never);
	vi.stubGlobal('navigator', mine);
	return { dv, close: () => closeTab(tab), stop: (f: typeof stop) => (stop = f) };
}
beforeEach(async () => {
	mem.clear(); held = new Map(); vault = await openMemoryVault(); pinStudioVault(vault as never); load();
	mem.set('feybon-studio-deck-index', JSON.stringify([{ id: 'deck-a', title: 'A', builtin: false }, { id: 'deck-b', title: 'B', builtin: false }]));
	mem.set(SRC_PREFIX + 'deck-a', JSON.stringify(T)); mem.set(SRC_PREFIX + 'deck-b', JSON.stringify(T2));
	await moveDecksIntoVault({ pack: async () => new Blob(['z']) }); await deckVaultSettled();
	load(); await decksReady(); await deckVaultSettled(); saveActiveDeck('deck-a', 0);
});
afterEach(() => { pinStudioVault(undefined); vi.unstubAllGlobals(); });

const OUT4: string[] = [];
it('M1 a deck deleted, made again, deleted again, then restored', async () => {
	for (const [name, again, extra] of [['made again with new text', '# New\n\n- n0\n', '- n1\n'], ['made again with the same text', T, '- n1\n']] as const) {
		const id = `x${OUT4.length}`; const { dv } = await other(`t${id}`, 20 + OUT4.length, () => false);
		await dv.save(id, '', T); await dv.save(id, T, `${T}- old1\n`); await dv.promoteAll?.(); await dv.save(id, `${T}- old1\n`, `${T}- old1\n- old2\n`);
		await dv.remove(id); await tick(5); await dv.save(id, '', again); await dv.save(id, again, again + extra); await tick(5); await dv.remove(id); await tick(5); await dv.restore(id);
		const md = await text(id); const f = await other(`f${id}`, 40 + OUT4.length, () => false); const { merged } = await f.dv.save(id, md, `${md}- after\n`);
		OUT4.push(`${name}: restored ${JSON.stringify(md)}; next page saves ${JSON.stringify(merged)}; file ${JSON.stringify(await text(id))}`);
	}
});
it('M2 random typing in three tabs on main: does any file set load short?', async () => {
	let short = 0, runs = 0; const ex: string[] = [];
	for (let seed = 1; seed <= 900; seed++) {
		let s = seed; const r = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
		const id = `r${seed}`; const tabs: any[] = []; for (let i = 0; i < +(process.env.TABS ?? 3); i++) tabs.push({ dv: (await other(`s${seed}-${i}`, 10 + i, () => false)).dv, t: '' });
		await tabs[0].dv.save(id, '', T); for (const x of tabs) x.t = T; const all: string[] = []; const log: string[] = [];
		for (let i = 0; i < 14; i++) { const x = tabs[Math.floor(r() * tabs.length)]; const k = r();
			if (k < 0.75) { const l = `- l${i}`; all.push(l); const ls = x.t.split('\n'); ls.splice(3 + Math.floor(r() * (ls.length - 3)), 0, l); x.t = (await x.dv.save(id, x.t, ls.join('\n'))).merged; log.push(`${i} tab ${tabs.indexOf(x)} ${l} -> ${JSON.stringify(x.t)}`); }
			else if (k < 0.9) { await x.dv.promoteAll(); log.push(`${i} promote ${tabs.indexOf(x)}`); } else { const j = tabs.indexOf(x); tabs[j] = { dv: (await other(`s${seed}-${j}-${i}`, 10 + j, () => false)).dv, t: await text(id) }; log.push(`${i} reopened ${j}`); } }
		const f = await other(`e${seed}`, 30, () => false); const md = await text(id); const { merged } = await f.dv.save(id, md, `${md}- end\n`); runs++;
		const bad = all.filter((l) => merged.split('\n').filter((y: string) => y === l).length !== 1); const p = [...((f.dv as any).docs?.get(id)?.pending ?? [])]; if (bad.length || p.length) { short++; if (ex.length < 1) ex.push(`${seed}: merged ${JSON.stringify(merged)} md ${JSON.stringify(md)}\n${log.join('\n')}`); }
	}
	OUT4.push(`random: ${short} of ${runs} short ${ex.join(' | ')}`);
}, 280000);
it('write', async () => { (await import('node:fs')).writeFileSync('/tmp/claude-0/s/542513059597/scratchpad/m4.out', OUT4.join('\n')); });
