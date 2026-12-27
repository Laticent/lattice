// @vitest-environment node
// The runtime tier: a fully fake window (jsdom's navigator.hardwareConcurrency would report the RUNNER's
// cores, HARD RULE #32 F8), a fake store, a fixed clock, and a probe the test resolves by hand.

import { describe, expect, it, vi } from 'vitest';
import { browserTierDeps, CONTINUE_KEY, CPU_KEY, CPU_MAX_AGE_MS, continueAnyway, decide, OVERRIDE_KEY, probeAllowed, probeWhileVisible, readCachedCpu, setTierOverride, startDeviceTier, TIER_KEY, type TierDeps, type VisibilityDoc, writeCachedCpu } from './device-tier';

const NOON = Date.UTC(2026, 10, 13, 12, 0, 0);

function fakeStore(seed: Record<string, string> = {}) {
	const data = new Map(Object.entries(seed));
	return {
		data,
		getItem: (k: string) => data.get(k) ?? null,
		setItem: (k: string, v: string) => {
			data.set(k, v);
		},
		removeItem: (k: string) => {
			data.delete(k);
		},
	};
}

/** A fake window for a strong Chromium machine; `renderer` and `search` vary per test. */
function fakeWin({ renderer = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)', search = '' } = {}) {
	const attrs: Record<string, string> = {};
	const gl = {
		RENDERER: 1,
		getExtension: (n: string) => (n === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 2 } : null),
		getParameter: () => renderer,
	};
	const win = {
		navigator: { deviceMemory: 16, hardwareConcurrency: 8, userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0 Safari/537.36' },
		CSS: { supports: () => true, registerProperty: () => {} },
		Worker: function Worker() {},
		indexedDB: {},
		structuredClone: () => null,
		location: { search },
		document: { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) }, createElement: () => ({ getContext: () => gl }) },
	};
	return { win: win as unknown as Window & typeof globalThis, attrs };
}

/** A probe the test settles by hand, so nothing waits on a clock. */
function manualProbe() {
	let settle: (v: number | null) => void = () => {};
	let calls = 0;
	const probe = () => {
		calls++;
		return new Promise<number | null>((r) => {
			settle = r;
		});
	};
	return { probe, settle: (v: number | null) => settle(v), calls: () => calls };
}

function deps(over: Partial<TierDeps> & { win: TierDeps['win'] }): TierDeps {
	return { store: fakeStore(), now: () => NOON, probe: () => Promise.resolve(null), ...over };
}

describe('readCachedCpu', () => {
	it.each<[string, string | undefined, number | null]>([
		['fresh', JSON.stringify({ score: 180, at: NOON - 1000 }), 180],
		['one ms short of a day', JSON.stringify({ score: 180, at: NOON - CPU_MAX_AGE_MS + 1 }), 180],
		['exactly a day old', JSON.stringify({ score: 180, at: NOON - CPU_MAX_AGE_MS }), null],
		['from the future (a clock moved back)', JSON.stringify({ score: 180, at: NOON + 1000 }), null],
		['missing', undefined, null],
		['garbage', '{not json', null],
		['negative score', JSON.stringify({ score: -1, at: NOON }), null],
	])('%s', (_name, raw, expected) => {
		expect(readCachedCpu(fakeStore(raw === undefined ? {} : { [CPU_KEY]: raw }), NOON)).toBe(expected);
	});

	it('round-trips what writeCachedCpu stores', () => {
		const s = fakeStore();
		writeCachedCpu(s, 392, NOON);
		expect(readCachedCpu(s, NOON + 60_000)).toBe(392);
	});
});

describe('decide', () => {
	const profile = { tier: 'full' as const, detected: 'full' as const, reasons: [] };
	it('saves the detected tier', () => expect(decide(profile, null)).toEqual({ tier: 'full', save: true }));
	it('shows a pin but never saves it', () => expect(decide(profile, 'lite')).toEqual({ tier: 'lite', save: false }));
});

describe('startDeviceTier', () => {
	it('shows the tier from the synchronous signals, saves nothing until the probe lands, then applies and saves', async () => {
		const { win, attrs } = fakeWin();
		const store = fakeStore();
		const p = manualProbe();
		const seen: string[] = [];
		const { state, probed } = startDeviceTier(deps({ win, store, probe: p.probe }));
		expect(state.tier).toBe('full');
		expect(attrs['data-device-tier']).toBe('full');
		expect(store.data.has(TIER_KEY)).toBe(false);

		const { onDeviceTierChange } = await import('./device-tier');
		const off = onDeviceTierChange((s) => seen.push(s.tier));
		p.settle(10); // below the floor cut-off: one floor signal alone, so LITE, not a decline
		const after = await probed;
		off();
		expect(after.tier).toBe('lite');
		expect(after.profile.reasons.map((r) => r.code)).toEqual(['floor:cpu']);
		expect(attrs['data-device-tier']).toBe('lite');
		expect(store.data.get(TIER_KEY)).toBe('lite');
		expect(readCachedCpu(store, NOON)).toBe(10);
		expect(seen).toEqual(['lite']);
	});

	it('a fresh cached score skips the probe entirely', async () => {
		const { win } = fakeWin();
		const p = manualProbe();
		const store = fakeStore({ [CPU_KEY]: JSON.stringify({ score: 30, at: NOON - 1000 }) });
		const { state, probed } = startDeviceTier(deps({ win, store, probe: p.probe }));
		expect(p.calls()).toBe(0);
		expect(state.signals.cpuScore).toBe(30);
		expect(state.tier).toBe('lite');
		expect(await probed).toBe(state);
	});

	it('a stale cached score runs the probe again', () => {
		const { win } = fakeWin();
		const p = manualProbe();
		const store = fakeStore({ [CPU_KEY]: JSON.stringify({ score: 30, at: NOON - CPU_MAX_AGE_MS }) });
		startDeviceTier(deps({ win, store, probe: p.probe }));
		expect(p.calls()).toBe(1);
	});

	it('a ?tier= pin is shown, labeled as pinned, and never saved', () => {
		const { win, attrs } = fakeWin({ search: '?tier=lite' });
		const store = fakeStore({ [TIER_KEY]: 'full' });
		const { state } = startDeviceTier(deps({ win, store }));
		expect(attrs['data-device-tier']).toBe('lite');
		expect(state).toMatchObject({ tier: 'lite', pinned: 'lite' });
		expect(state.profile.tier).toBe('full');
		expect(store.data.get(TIER_KEY)).toBe('full');
	});

	it('a probe that cannot run keeps the tier the other signals give, and saves it', async () => {
		const { win, attrs } = fakeWin({ renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)' });
		const store = fakeStore();
		const p = manualProbe();
		const { probed } = startDeviceTier(deps({ win, store, probe: p.probe }));
		expect(store.data.has(TIER_KEY)).toBe(false);
		p.settle(null);
		expect((await probed).tier).toBe('lite');
		expect(attrs['data-device-tier']).toBe('lite');
		expect(store.data.get(TIER_KEY)).toBe('lite');
	});

	it('a probe that cannot run keeps a saved LITE: no CPU evidence is not evidence of a fast CPU', async () => {
		const { win } = fakeWin();
		const store = fakeStore({ [TIER_KEY]: 'lite' });
		const p = manualProbe();
		const { probed } = startDeviceTier(deps({ win, store, probe: p.probe }));
		p.settle(null);
		expect((await probed).tier).toBe('lite');
		expect(store.data.get(TIER_KEY)).toBe('lite');
	});

	it('a saved decline the signals no longer support lifts once the probe answers, even when it cannot run (review finding)', async () => {
		const { win, attrs } = fakeWin();
		const store = fakeStore({ [TIER_KEY]: 'unsupported' });
		const p = manualProbe();
		const { state, probed } = startDeviceTier(deps({ win, store, probe: p.probe }));
		expect(state.tier).toBe('unsupported');
		p.settle(null);
		expect((await probed).tier).toBe('lite');
		expect(attrs['data-device-tier']).toBe('lite');
		expect(store.data.get(TIER_KEY)).toBe('lite');
	});

	// The reviewer's scenario: LITE only because of the CPU, and the cached score has expired. Measurement may lower the
	// tier mid-session but never raise it, so the page must not flash FULL, or save FULL, while the probe re-measures.
	it('a device saved as LITE never shows or saves FULL while its expired score is re-measured', async () => {
		const { win } = fakeWin();
		const shown: string[] = [];
		const realWin = win as unknown as { document: { documentElement: { setAttribute: (k: string, v: string) => void } } };
		const set = realWin.document.documentElement.setAttribute;
		realWin.document.documentElement.setAttribute = (k: string, v: string) => {
			if (k === 'data-device-tier') shown.push(v);
			set(k, v);
		};
		const store = fakeStore({ [TIER_KEY]: 'lite', [CPU_KEY]: JSON.stringify({ score: 30, at: NOON - CPU_MAX_AGE_MS }) });
		const p = manualProbe();
		const { state, probed } = startDeviceTier(deps({ win, store, probe: p.probe }));
		expect(state.tier).toBe('lite');
		expect(store.data.get(TIER_KEY)).toBe('lite');
		p.settle(30);
		await probed;
		expect(shown).toEqual(['lite', 'lite']);
		expect(store.data.get(TIER_KEY)).toBe('lite');
	});

	it('a probe that cannot run keeps a saved LITE instead of raising it on no evidence', async () => {
		const { win, attrs } = fakeWin();
		const store = fakeStore({ [TIER_KEY]: 'lite' });
		const p = manualProbe();
		const { probed } = startDeviceTier(deps({ win, store, probe: p.probe }));
		p.settle(null);
		await probed;
		expect(attrs['data-device-tier']).toBe('lite');
		expect(store.data.get(TIER_KEY)).toBe('lite');
	});

	it('a good probe result is what raises a saved LITE back to FULL', async () => {
		const { win, attrs } = fakeWin();
		const store = fakeStore({ [TIER_KEY]: 'lite' });
		const p = manualProbe();
		const { probed } = startDeviceTier(deps({ win, store, probe: p.probe }));
		expect(attrs['data-device-tier']).toBe('lite');
		p.settle(200);
		await probed;
		expect(attrs['data-device-tier']).toBe('full');
		expect(store.data.get(TIER_KEY)).toBe('full');
	});

	it('works with storage blocked: applies the tier, saves nothing, still probes', () => {
		const { win, attrs } = fakeWin();
		const p = manualProbe();
		startDeviceTier(deps({ win, store: null, probe: p.probe }));
		expect(attrs['data-device-tier']).toBe('full');
		expect(p.calls()).toBe(1);
	});
});

/** A document whose visibility the test flips by hand, firing `visibilitychange` like the browser. */
function fakeDoc(hidden = false) {
	const fns = new Set<() => void>();
	const doc = {
		hidden,
		addEventListener: (_t: 'visibilitychange', fn: () => void) => fns.add(fn),
		removeEventListener: (_t: 'visibilitychange', fn: () => void) => fns.delete(fn),
	};
	return {
		doc: doc as VisibilityDoc,
		set(h: boolean) {
			doc.hidden = h;
			for (const fn of [...fns]) fn();
		},
		listeners: () => fns.size,
	};
}

describe('startDeviceTier — the GPU rank and the boot probe', () => {
	/** A FULL machine with a fresh fast CPU score, so only the measurement under test can move the tier. */
	const fast = () => fakeStore({ [CPU_KEY]: JSON.stringify({ score: 200, at: NOON - 1000 }) });

	it('a slow boot drops FULL to LITE with one weak reason, saves it, and says so once', async () => {
		const { win, attrs } = fakeWin();
		const store = fast();
		const drops: string[] = [];
		let boot: (v: boolean | null) => void = () => {};
		const { state, settled } = startDeviceTier(deps({ win, store, boot: () => new Promise((r) => (boot = r)), onDrop: (s) => drops.push(s.tier) }));
		expect(state.tier).toBe('full');
		boot(true);
		const after = await settled;
		expect(after.tier).toBe('lite');
		expect(after.profile.reasons.map((r) => r.code)).toEqual(['weak:boot']);
		expect(attrs['data-device-tier']).toBe('lite');
		expect(store.data.get(TIER_KEY)).toBe('lite');
		expect(drops).toEqual(['lite']);
	});

	it('a fast boot, or one it cannot measure, changes nothing', async () => {
		for (const result of [false, null]) {
			const { win } = fakeWin();
			const drops: string[] = [];
			const { settled } = startDeviceTier(deps({ win, store: fast(), boot: () => Promise.resolve(result), onDrop: (s) => drops.push(s.tier) }));
			expect((await settled).tier).toBe('full');
			expect(drops).toEqual([]);
		}
	});

	it('a GPU rank of 1 makes LITE; a rank of 0 for a real chip is a floor, so it declines only with a second floor', async () => {
		const { win } = fakeWin();
		const one = startDeviceTier(deps({ win, store: fast(), gpu: () => Promise.resolve(1) }));
		expect((await one.settled).profile.reasons.map((r) => r.code)).toEqual(['weak:gpu']);
		const zero = startDeviceTier(deps({ win: fakeWin().win, store: fast(), gpu: () => Promise.resolve(0) }));
		const z = await zero.settled;
		expect(z.tier).toBe('lite');
		expect(z.profile.reasons.map((r) => r.code)).toEqual(['floor:gpu']);
	});

	it('hands the GPU rank the renderer it read, and a pin is never dropped or toasted', async () => {
		const { win, attrs } = fakeWin({ search: '?tier=full' });
		const seen: (string | null)[] = [];
		const drops: string[] = [];
		const { settled } = startDeviceTier(deps({ win, store: fast(), gpu: (r) => (seen.push(r), Promise.resolve(1)), boot: () => Promise.resolve(true), onDrop: (s) => drops.push(s.tier) }));
		const after = await settled;
		expect(seen).toEqual(['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)']);
		expect(after.tier).toBe('full');
		expect(attrs['data-device-tier']).toBe('full');
		expect(drops).toEqual([]);
	});

	it('records where the GPU rank stands: pending, then ranked or unknown; none with no WebGL (for the System panel)', async () => {
		let answer: (v: number | null) => void = () => {};
		const run = startDeviceTier(deps({ win: fakeWin().win, store: fast(), gpu: () => new Promise((r) => (answer = r)) }));
		expect(run.state.gpuRank).toBe('pending');
		answer(2);
		expect((await run.settled).gpuRank).toBe('ranked');
		const unknown = startDeviceTier(deps({ win: fakeWin().win, store: fast(), gpu: () => Promise.resolve(null) }));
		expect((await unknown.settled).gpuRank).toBe('unknown');
		const failed = startDeviceTier(deps({ win: fakeWin().win, store: fast(), gpu: () => Promise.reject(new Error('x')) }));
		expect((await failed.settled).gpuRank).toBe('unknown');
		const noGl = fakeWin();
		(noGl.win.document as unknown as { createElement: () => unknown }).createElement = () => ({ getContext: () => null });
		const none = startDeviceTier(deps({ win: noGl.win, store: fast(), gpu: () => Promise.resolve(3) }));
		expect(none.state.gpuRank).toBe('none');
	});

	it('a failing GPU rank or boot probe leaves the tier as it was', async () => {
		const { win } = fakeWin();
		const { settled } = startDeviceTier(deps({ win, store: fast(), gpu: () => Promise.reject(new Error('x')), boot: () => Promise.reject(new Error('y')) }));
		expect((await settled).tier).toBe('full');
	});
});

describe('startDeviceTier — the person\'s choices (override, continue anyway)', () => {
	const fast = () => fakeStore({ [CPU_KEY]: JSON.stringify({ score: 200, at: NOON - 1000 }) });
	/** A browser with no CSS :has(): a missing feature, so a decline. */
	function oldWin(search = '') {
		const w = fakeWin({ search });
		(w.win as unknown as { CSS: { supports: (c: string) => boolean } }).CSS = { supports: (c: string) => !c.includes(':has(') };
		return w;
	}

	it('a stored Full or Lite wins over Auto, and the next visit paints it', () => {
		const lite = fakeWin({ renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))' });
		const store = fakeStore({ [CPU_KEY]: JSON.stringify({ score: 200, at: NOON - 1000 }), [OVERRIDE_KEY]: 'full' });
		expect(startDeviceTier(deps({ win: lite.win, store })).state.tier).toBe('full');
		expect(store.data.get(TIER_KEY)).toBe('full');
		const forced = fakeStore({ [CPU_KEY]: JSON.stringify({ score: 200, at: NOON - 1000 }), [OVERRIDE_KEY]: 'lite' });
		expect(startDeviceTier(deps({ win: fakeWin().win, store: forced })).state.tier).toBe('lite');
	});

	it('setTierOverride applies at once, silently, and never lifts a decline', () => {
		const { win, attrs } = fakeWin();
		const store = fast();
		const drops: string[] = [];
		startDeviceTier(deps({ win, store, onDrop: (s) => drops.push(s.tier) }));
		expect(setTierOverride(store, 'lite')?.tier).toBe('lite');
		expect(attrs['data-device-tier']).toBe('lite');
		expect(drops).toEqual([]);
		expect(setTierOverride(store, 'auto')?.tier).toBe('full');
		expect(store.data.get(OVERRIDE_KEY)).toBe('auto');

		const old = oldWin();
		const oldStore = fast();
		startDeviceTier(deps({ win: old.win, store: oldStore }));
		expect(setTierOverride(oldStore, 'full')?.tier).toBe('unsupported');
		expect(old.attrs['data-device-tier']).toBe('unsupported');
	});

	it('continue anyway runs the session as LITE, and saves the decline so the next session declines from its first paint', () => {
		const { win, attrs } = oldWin();
		const store = fast();
		const session = fakeStore();
		expect(startDeviceTier(deps({ win, store, session })).state.tier).toBe('unsupported');
		const after = continueAnyway(session);
		expect(after?.tier).toBe('lite');
		expect(after?.profile.detected).toBe('unsupported');
		expect(session.data.get(CONTINUE_KEY)).toBe('1');
		expect(attrs['data-device-tier']).toBe('lite');
		expect(store.data.get(TIER_KEY)).toBe('unsupported');
	});

	it('a feature decline is saved at once, while the probe is still pending (review finding)', () => {
		const { win } = oldWin();
		const store = fakeStore();
		expect(startDeviceTier(deps({ win, store, probe: manualProbe().probe })).state.tier).toBe('unsupported');
		expect(store.data.get(TIER_KEY)).toBe('unsupported');
	});

	it('a decline a later measurement finds holds this visit at LITE and is saved for the next (review finding)', async () => {
		const { win, attrs } = fakeWin();
		(win.navigator as { hardwareConcurrency: number }).hardwareConcurrency = 2; // a cores floor
		const store = fast();
		let rank: (v: number | null) => void = () => {};
		const { state, settled } = startDeviceTier(deps({ win, store, gpu: () => new Promise((r) => (rank = r)) }));
		expect(state.tier).toBe('lite');
		rank(0); // a real chip ranked 0: the second floor
		const after = await settled;
		expect(after.profile.detected).toBe('unsupported');
		expect(after.tier).toBe('lite');
		expect(attrs['data-device-tier']).toBe('lite');
		expect(store.data.get(TIER_KEY)).toBe('unsupported');
		// The next visit starts from that saved decline and shows it.
		const next = fakeWin();
		(next.win.navigator as { hardwareConcurrency: number }).hardwareConcurrency = 2;
		let rank2: (v: number | null) => void = () => {};
		const again = startDeviceTier(deps({ win: next.win, store, gpu: () => new Promise((r) => (rank2 = r)) }));
		expect(again.state.tier).toBe('unsupported');
		rank2(0);
		expect((await again.settled).tier).toBe('unsupported');
	});

	it('the continue flag is cleared once the browser is not declined, which takes the banner down', () => {
		const session = fakeStore({ [CONTINUE_KEY]: '1' });
		startDeviceTier(deps({ win: fakeWin().win, store: fast(), session }));
		expect(session.data.has(CONTINUE_KEY)).toBe(false);
	});

	it('continue anyway gets past a pinned decline too', () => {
		const { win } = fakeWin({ search: '?tier=unsupported' });
		const session = fakeStore();
		expect(startDeviceTier(deps({ win, store: fast(), session })).state.tier).toBe('unsupported');
		expect(continueAnyway(session)?.tier).toBe('lite');
	});

	it('a continued session whose saved tier is the decline does not fall back to it while the CPU is re-measured', () => {
		const { win } = oldWin();
		const store = fakeStore({ [TIER_KEY]: 'unsupported' });
		const session = fakeStore({ [CONTINUE_KEY]: '1' });
		expect(startDeviceTier(deps({ win, store, session, probe: manualProbe().probe })).state.tier).toBe('lite');
	});
});

describe('probeWhileVisible', () => {
	it('a visible page runs the probe and keeps its score, and leaves no listener behind', async () => {
		const d = fakeDoc(false);
		const p = manualProbe();
		const out = probeWhileVisible(d.doc, p.probe);
		expect(p.calls()).toBe(1);
		p.settle(200);
		expect(await out).toBe(200);
		expect(d.listeners()).toBe(0);
	});

	// A background tab is throttled: its score would read the machine as slow and be saved for a day.
	it('a page hidden at any point during the run throws the score away, even if shown again before it ends', async () => {
		const d = fakeDoc(false);
		const p = manualProbe();
		const out = probeWhileVisible(d.doc, p.probe);
		d.set(true);
		d.set(false);
		p.settle(12);
		expect(await out).toBeNull();
	});

	it('a page hidden at the start waits until it is shown, then runs', async () => {
		const d = fakeDoc(true);
		const p = manualProbe();
		const out = probeWhileVisible(d.doc, p.probe);
		expect(p.calls()).toBe(0);
		d.set(false);
		expect(p.calls()).toBe(1);
		p.settle(150);
		expect(await out).toBe(150);
	});

	it('a probe that rejects resolves null and leaves no listener behind', async () => {
		const d = fakeDoc(false);
		expect(await probeWhileVisible(d.doc, () => Promise.reject(new Error('worker died')))).toBeNull();
		expect(d.listeners()).toBe(0);
	});
});

describe('probeAllowed', () => {
	it('Save-Data skips the probe: nothing downloaded, the CPU stays unknown', () => {
		expect(probeAllowed({ connection: { saveData: true } })).toBe(false);
		expect(probeAllowed({ connection: { saveData: false } })).toBe(true);
		expect(probeAllowed({})).toBe(true);
	});
});

describe('a run that a first visit’s glows wait on (device-gate.ts)', () => {
	it('has its GPU rank while the CPU probe is still held back', async () => {
		const { win, attrs } = fakeWin();
		const probe = manualProbe();
		let rank: (tier: number | null) => void = () => {};
		const run = startDeviceTier(deps({ win, probe: probe.probe, gpu: () => new Promise((r) => (rank = r)) }));
		rank(1);
		await run.ranked;
		expect(attrs['data-device-tier']).toBe('lite');
		probe.settle(null);
		await run.settled;
	});

	it('starts no CPU probe before `probeAfter`', async () => {
		const { win } = fakeWin();
		const started = vi.fn();
		vi.stubGlobal('Worker', function Worker() {
			started();
			throw new Error('no worker here');
		});
		Object.assign(win.document, { hidden: false, addEventListener: () => {}, removeEventListener: () => {} });
		try {
			let release = () => {};
			const probed = browserTierDeps(win, () => new Promise<void>((r) => (release = r))).probe();
			await Promise.resolve();
			expect(started).not.toHaveBeenCalled();
			release();
			await expect(probed).resolves.toBeNull();
			expect(started).toHaveBeenCalledTimes(1);
		} finally {
			vi.unstubAllGlobals();
		}
	});

});
