// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
// Gate for the service worker's cross-deploy VERSION EVICTION (docs/public/sw.js).
// A content deploy re-hashes every `playground/v/<hash>/…` asset; without eviction
// the ASSETS cache keeps every past deploy's engine bundle / theme sheets, bloating
// Cache Storage across the lifetime a returning visitor spans. The eviction runs at
// `put()` time (NOT `activate`, which only fires on a SW-strategy bump): caching a
// current-hash asset drops every OLDER-hash copy of the SAME logical asset.
//
// We load the REAL sw.js into a sandbox with mocked caches/fetch/self and drive two
// deploys, so this tests the shipped code, not a re-implementation.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SW_SRC = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'sw.js'), 'utf8');
const ORIGIN = 'https://lattice.test';
const ASSETS = 'lattice-v1-assets';

class MockCache {
	store = new Map<string, unknown>();
	keysCalls = 0;
	/** URLs whose put stores at once but resolves only when the gate opens: a write that lands before its put returns. */
	held = new Map<string, Promise<void>>();
	async put(req: { url: string }, res: unknown) {
		this.store.set(req.url, res);
		await this.held.get(req.url);
	}
	async keys() {
		this.keysCalls++;
		return [...this.store.keys()].map((url) => ({ url }));
	}
	async match(req: string | { url: string }) {
		return this.store.get(typeof req === 'string' ? req : req.url);
	}
	async delete(req: string | { url: string }) {
		return this.store.delete(typeof req === 'string' ? req : req.url);
	}
}
class MockCaches {
	map = new Map<string, MockCache>();
	async open(name: string) {
		if (!this.map.has(name)) this.map.set(name, new MockCache());
		return this.map.get(name)!;
	}
	async keys() {
		return [...this.map.keys()];
	}
	async delete(name: string) {
		return this.map.delete(name);
	}
	async match(req: string | { url: string }) {
		for (const c of this.map.values()) {
			const m = await c.match(req);
			if (m) return m;
		}
		return undefined;
	}
}

function loadSw() {
	const cachesMock = new MockCaches();
	const handlers: Record<string, (e: unknown) => void> = {};
	const selfMock = {
		location: { origin: ORIGIN },
		addEventListener: (type: string, fn: (e: unknown) => void) => {
			handlers[type] = fn;
		},
		skipWaiting: () => {},
		clients: { claim: () => {} },
	};
	const fetchMock = (req: string | { url: string }) => {
		const url = typeof req === 'string' ? req : req.url;
		const res = { ok: true, clone: () => res, _url: url };
		return Promise.resolve(res);
	};
	// eslint-disable-next-line no-new-func
	new Function('self', 'caches', 'fetch', SW_SRC)(selfMock, cachesMock, fetchMock);

	// Every promise the worker hands to waitUntil, including one handed over after `asset` returned (cacheFirst's put).
	const handed: unknown[] = [];
	const asset = async (path: string) => {
		const request = { url: ORIGIN + path, method: 'GET', mode: 'cors', headers: { has: () => false } };
		const waits: unknown[] = [];
		let responded: unknown;
		handlers.fetch({
			request,
			respondWith: (p: unknown) => (responded = p),
			waitUntil: (p: unknown) => {
				waits.push(p);
				handed.push(p);
			},
		});
		await Promise.all([responded, ...waits].map((p) => Promise.resolve(p).catch(() => {})));
		// cacheFirst hands its put to waitUntil only after its own awaits, so `waits` above can miss it. Settle
		// everything the worker handed over, the put and the sweep it joined, before the caller reads the cache.
		await settled();
	};
	/** Settle every waitUntil promise handed over so far: the worker's own end of a put, not a guess at its length. */
	const settled = async () => {
		while (handed.length) await Promise.resolve(handed.shift()).catch(() => {});
	};
	const assetKeys = () => [...(cachesMock.map.get(ASSETS)?.store.keys() ?? [])];
	const assetCache = () => cachesMock.map.get(ASSETS);
	return { asset, assetKeys, assetCache, settled };
}

/** A worker whose ASSETS cache holds an a-hash `seed.js` and 805 older entries: five over the cap. */
async function overCap() {
	const sw = loadSw();
	await sw.asset('/playground/v/aaaaaaaa1111/seed.js');
	const cache = sw.assetCache()!;
	for (let i = 0; i < 805; i++) cache.store.set(`${ORIGIN}/_astro/old-${i}.js`, {});
	return sw;
}

describe('sw.js — cross-deploy version eviction', () => {
	let sw: ReturnType<typeof loadSw>;
	beforeEach(() => {
		sw = loadSw();
	});

	it('a new-hash copy evicts the old-hash copy of the SAME asset', async () => {
		await sw.asset('/playground/v/aaaaaaaa1111/lattice-runtime.js');
		expect(sw.assetKeys()).toContain(`${ORIGIN}/playground/v/aaaaaaaa1111/lattice-runtime.js`);

		await sw.asset('/playground/v/bbbbbbbb2222/lattice-runtime.js'); // a redeploy
		const keys = sw.assetKeys();
		expect(keys).toContain(`${ORIGIN}/playground/v/bbbbbbbb2222/lattice-runtime.js`);
		expect(keys).not.toContain(`${ORIGIN}/playground/v/aaaaaaaa1111/lattice-runtime.js`);
		expect(keys).toHaveLength(1);
	});

	it('keeps DIFFERENT assets under the current hash (only same-suffix siblings evict)', async () => {
		await sw.asset('/playground/v/cccccccc3333/lattice-runtime.js');
		await sw.asset('/playground/v/cccccccc3333/palettes/indaco.css');
		expect(sw.assetKeys()).toHaveLength(2); // different suffixes, both current → both kept
	});

	it('does NOT touch a non-versioned same-origin asset', async () => {
		await sw.asset('/_astro/chunk.js');
		await sw.asset('/playground/v/dddddddd4444/lattice-runtime.js');
		expect(sw.assetKeys()).toContain(`${ORIGIN}/_astro/chunk.js`); // untouched by version eviction
	});

	it('does NOT evict itself when the SAME current-hash asset is re-cached (SWR revalidate)', async () => {
		await sw.asset('/playground/v/eeeeeeee5555/lattice-runtime.js');
		await sw.asset('/playground/v/eeeeeeee5555/lattice-runtime.js'); // revalidation re-put, same URL
		const keys = sw.assetKeys();
		expect(keys).toContain(`${ORIGIN}/playground/v/eeeeeeee5555/lattice-runtime.js`);
		expect(keys).toHaveLength(1); // survived — the self-skip (key.url === request.url) held
	});

	// The ESM engine's chunks are named by their own content hash, so a redeploy never caches the same
	// suffix and the same-suffix rule could never reach an old one (engineering/decisions/
	// 2026-10-14-engine-spine.md). A fresh engine file evicts the old deploy's chunks instead.
	it('a new-deploy engine file evicts the old deploy\'s engine chunks, and keeps its own', async () => {
		await sw.asset('/playground/v/aaaaaaaa1111/esm/engine.js');
		await sw.asset('/playground/v/aaaaaaaa1111/esm/chunk-OLD1.js');
		await sw.asset('/playground/v/aaaaaaaa1111/esm/chunk-OLD2.js');
		await sw.asset('/playground/v/bbbbbbbb2222/esm/chunk-NEW1.js'); // same deploy's chunks stay together
		await sw.asset('/playground/v/bbbbbbbb2222/esm/engine.js');
		expect(sw.assetKeys().sort()).toEqual([`${ORIGIN}/playground/v/bbbbbbbb2222/esm/chunk-NEW1.js`, `${ORIGIN}/playground/v/bbbbbbbb2222/esm/engine.js`]);
	});

	it('does not touch the current deploy\'s other chunks or a non-engine asset', async () => {
		await sw.asset('/playground/v/cccccccc3333/esm/chunk-A.js');
		await sw.asset('/playground/v/cccccccc3333/esm/chunk-B.js');
		await sw.asset('/playground/v/cccccccc3333/palettes/indaco.css');
		await sw.asset('/playground/v/cccccccc3333/esm/chart-bar.js');
		expect(sw.assetKeys()).toHaveLength(4);
	});
});

// #1930: `cache.keys()` on a full cache costs ~7 ms in Chromium and a cold load puts hundreds of
// assets, so put() lists the cache once and reuses the listing for the FIFO cap.
describe('sw.js — one cache listing per put', () => {
	it('a versioned put lists the cache once, not twice', async () => {
		const sw = loadSw();
		await sw.asset('/playground/v/aaaaaaaa1111/lattice-runtime.js');
		const cache = sw.assetCache()!;
		cache.keysCalls = 0;
		await sw.asset('/playground/v/bbbbbbbb2222/lattice-runtime.js');
		await vi.waitFor(() => expect(sw.assetKeys()).not.toContain(`${ORIGIN}/playground/v/aaaaaaaa1111/lattice-runtime.js`));
		// The eviction above proves the put is under way; wait for it to finish its cap pass too, then count the listings.
		await sw.settled();
		expect(cache.keysCalls).toBe(1);
	});

	it('the cap still trims from the reused listing, after the stale copies are gone', async () => {
		const sw = await overCap();
		await sw.asset('/playground/v/bbbbbbbb2222/seed.js'); // evicts the a-hash seed, then trims to the cap
		// cacheFirst hands put() to waitUntil only after its own awaits, so `asset` cannot wait on it.
		await vi.waitFor(() => expect(sw.assetKeys().length).toBeLessThanOrEqual(800));
		const keys = sw.assetKeys();
		expect(keys).toHaveLength(800);
		expect(keys).not.toContain(`${ORIGIN}/playground/v/aaaaaaaa1111/seed.js`);
		expect(keys).toContain(`${ORIGIN}/playground/v/bbbbbbbb2222/seed.js`);
		expect(keys).not.toContain(`${ORIGIN}/_astro/old-0.js`); // oldest goes first
	});
});


// #4296: a fresh profile's first Studio visit puts ~417 assets. One listing per put queued ~417 listings ahead of the
// next page's `caches.match` in WebKit (83 s in the iPhone Simulator; the reload then never fired `load`). Puts in a
// burst share one sweep, so the burst lists the cache a handful of times.
describe('sw.js — one sweep per burst of puts', () => {
	it('400 concurrent puts list the cache at most three times', async () => {
		const sw = loadSw();
		await sw.asset('/_astro/seed.js');
		const cache = sw.assetCache()!;
		cache.keysCalls = 0;
		await Promise.all(Array.from({ length: 400 }, (_, i) => sw.asset(`/_astro/chunk-${i}.js`)));
		await sw.settled();
		expect(sw.assetKeys()).toHaveLength(401);
		expect(cache.keysCalls).toBeLessThanOrEqual(3);
	});

	it('in one burst, the last hash put of an asset wins, and the cap still holds', async () => {
		const sw = await overCap();
		await Promise.all([
			sw.asset('/playground/v/bbbbbbbb2222/lattice-runtime.js'),
			sw.asset('/playground/v/cccccccc3333/lattice-runtime.js'),
			sw.asset('/playground/v/cccccccc3333/seed.js'),
		]);
		await sw.settled();
		const keys = sw.assetKeys();
		expect(keys).toContain(`${ORIGIN}/playground/v/cccccccc3333/lattice-runtime.js`);
		expect(keys).not.toContain(`${ORIGIN}/playground/v/bbbbbbbb2222/lattice-runtime.js`);
		expect(keys).not.toContain(`${ORIGIN}/playground/v/aaaaaaaa1111/seed.js`);
		expect(keys).toHaveLength(800);
		expect(keys).not.toContain(`${ORIGIN}/_astro/old-0.js`);
	});

	it('an entry a newer copy already evicted does not evict that newer copy when its own put returns late', async () => {
		const sw = loadSw();
		await sw.asset('/_astro/seed.js');
		const cache = sw.assetCache()!;
		const old = `${ORIGIN}/playground/v/aaaaaaaa1111/k.js`;
		let open!: () => void;
		cache.held.set(old, new Promise<void>((r) => (open = r)));
		const first = sw.asset('/playground/v/aaaaaaaa1111/k.js'); // put first, returns last
		await vi.waitFor(() => expect(sw.assetKeys()).toContain(old));
		await sw.asset('/playground/v/bbbbbbbb2222/k.js'); // newer: its sweep lists the old copy and evicts it
		expect(sw.assetKeys()).not.toContain(old);
		open();
		await first;
		await sw.settled();
		expect(sw.assetKeys()).toContain(`${ORIGIN}/playground/v/bbbbbbbb2222/k.js`);
	});
});
