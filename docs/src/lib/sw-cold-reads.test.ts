// @vitest-environment node
// A cold visit must not make the page's reads wait behind the worker's own writes (docs/public/sw.js).
//
// WebKit runs Cache Storage operations one after another. On a first visit every cache-first request misses and
// queues a put; when the next request first asked the cache (`caches.match`), that read waited behind every earlier
// put, and a chain of module imports paid the whole queue at each level. In the iOS Simulator the Studio's island
// then never loaded within 150 s (platform suite ios-safari-chat-storage-iphone, job 156511078975), the family of
// #4296's reload stall.
//
// The fake below runs every cache operation through ONE queue, each starting only after the one before it settled,
// and holds each put until the test releases it. The assertions are about ORDER (which call started while which was
// still held), never about time.

import { describe, expect, it } from 'vitest';
import { runSw } from './sw-sandbox.test-helper';

const ORIGIN = 'https://feybon.test';

type Req = string | { url: string };
const urlOf = (r: Req) => (typeof r === 'string' ? r : r.url);

/** Cache Storage as WebKit orders it: one operation at a time, in the order they were asked for. */
function serialCaches(opts: { holdKeys?: boolean } = {}) {
	const keyGates: Array<() => void> = [];
	let tail: Promise<unknown> = Promise.resolve();
	const log: string[] = [];
	const gates: Array<() => void> = [];
	const stores = new Map<string, Map<string, unknown>>();
	const run = <T>(name: string, op: () => Promise<T> | T): Promise<T> => {
		const next = tail.then(() => {
			log.push(`start ${name}`);
			return op();
		});
		tail = next.catch(() => {});
		return next;
	};
	const storeOf = (cache: string) => {
		if (!stores.has(cache)) stores.set(cache, new Map());
		return stores.get(cache)!;
	};
	const cacheApi = (cache: string) => ({
		put: (req: Req, res: unknown) =>
			run(`put ${urlOf(req)}`, () => new Promise<void>((resolve) => gates.push(() => {
				storeOf(cache).set(urlOf(req), res);
				log.push(`stored ${urlOf(req)}`);
				resolve();
			}))),
		match: (req: Req) => run(`match ${urlOf(req)}`, () => storeOf(cache).get(urlOf(req))),
		keys: () =>
			run('keys', () => {
				const list = () => [...storeOf(cache).keys()].map((url) => ({ url }));
				return opts.holdKeys ? new Promise<{ url: string }[]>((resolve) => keyGates.push(() => resolve(list()))) : list();
			}),
		delete: (req: Req) => run(`delete ${urlOf(req)}`, () => storeOf(cache).delete(urlOf(req))),
		add: (req: Req) => run(`add ${urlOf(req)}`, () => void storeOf(cache).set(urlOf(req), {})),
	});
	const caches = {
		open: async (name: string) => cacheApi(name),
		keys: () => run('caches.keys', () => [...stores.keys()]),
		delete: (name: string) => run('caches.delete', () => stores.delete(name)),
		match: (req: Req) =>
			run(`match ${urlOf(req)}`, () => {
				for (const s of stores.values()) if (s.has(urlOf(req))) return s.get(urlOf(req));
				return undefined;
			}),
	};
	/** Let every queued operation and promise callback run that can run without a held put. */
	const drain = async () => {
		for (let i = 0; i < 50; i++) await Promise.resolve();
	};
	const releaseOne = async () => {
		gates.shift()?.();
		await drain();
	};
	return { caches, log, gates, keyGates, drain, releaseOne, storeOf };
}

function loadSw(opts: { online?: boolean; seed?: string[]; status?: (url: string) => number; holdKeys?: boolean } = {}) {
	const sc = serialCaches({ holdKeys: opts.holdKeys });
	// Entries a previous worker stored: in the cache before this worker's script runs.
	for (const url of opts.seed ?? []) sc.storeOf('feybon-v1-assets').set(url, { ok: true, _url: url, from: 'cache' });
	let online = opts.online !== false;
	const fetched: string[] = [];
	const fetchMock = (req: Req) => {
		const url = urlOf(req);
		fetched.push(url);
		sc.log.push(`fetch ${url}`);
		if (!online) return Promise.reject(new TypeError('offline'));
		const status = opts.status?.(url) ?? 200;
		const res = { ok: status < 400, status, clone: () => res, headers: new Headers(), _url: url, from: 'network' };
		return Promise.resolve(res);
	};
	const handlers = runSw(sc.caches, fetchMock, { origin: ORIGIN });
	/** One fetch event for a same-origin path; resolves with what respondWith settled to (or the rejection). */
	const request = (path: string) => {
		const req = { url: ORIGIN + path, method: 'GET', mode: 'cors', cache: 'default', headers: { has: () => false } };
		let responded: Promise<unknown> = Promise.resolve(undefined);
		handlers.fetch({ request: req, respondWith: (p: Promise<unknown>) => (responded = Promise.resolve(p)), waitUntil: () => {} });
		return responded;
	};
	const setOnline = (on: boolean) => {
		online = on;
	};
	/** An entry the cache holds that this worker's start-up listing did not see (another worker stored it since). */
	const plant = (path: string) => sc.storeOf('feybon-v1-assets').set(ORIGIN + path, { ok: true, _url: ORIGIN + path, from: 'cache' });
	return { ...sc, request, fetched, setOnline, plant };
}

describe('sw.js — a cold visit never queues a read behind its own writes', () => {
	it("a cache-first miss fetches while the previous miss's put is still in the cache queue", async () => {
		const sw = loadSw();
		const a = sw.request('/_astro/a.js');
		await sw.drain();
		expect(await a).toMatchObject({ _url: `${ORIGIN}/_astro/a.js`, from: 'network' });
		// a.js's put is queued and held: WebKit has not finished writing it.
		expect(sw.gates.length).toBe(1);
		const b = sw.request('/_astro/b.js'); // the module a.js imports
		await sw.drain();
		// The import's fetch has started although a.js's write has not finished.
		expect(sw.fetched).toContain(`${ORIGIN}/_astro/b.js`);
		expect(sw.log.indexOf(`fetch ${ORIGIN}/_astro/b.js`)).toBeLessThan(sw.log.indexOf(`stored ${ORIGIN}/_astro/a.js`) === -1 ? Number.POSITIVE_INFINITY : sw.log.indexOf(`stored ${ORIGIN}/_astro/a.js`));
		expect(await b).toMatchObject({ _url: `${ORIGIN}/_astro/b.js`, from: 'network' });
	});

	it('a chain of ten imports reaches the network ten times before any write lands', async () => {
		const sw = loadSw();
		for (let i = 0; i < 10; i++) {
			const r = sw.request(`/playground/v/aaaaaaaa1111/esm/m${i}.js`);
			// Answered with every earlier write still held, or blocked behind them: never a wait on the clock.
			expect(await Promise.race([r, sw.drain().then(() => 'blocked behind a write')])).toMatchObject({ from: 'network' });
		}
		expect(sw.fetched).toHaveLength(10);
		expect(sw.log.some((l) => l.startsWith('stored '))).toBe(false);
	});

	it('a stale-while-revalidate miss answers from the network while writes are queued', async () => {
		const sw = loadSw();
		void sw.request('/_astro/a.js');
		await sw.drain();
		const icon = sw.request('/icons/icon-192.png');
		await sw.drain();
		expect(await Promise.race([icon, Promise.resolve('still waiting')])).toMatchObject({ _url: `${ORIGIN}/icons/icon-192.png` });
	});

	it('once the writes have landed, a hit is served from the cache with no network call', async () => {
		const sw = loadSw();
		void sw.request('/_astro/a.js');
		await sw.drain();
		while (sw.gates.length) await sw.releaseOne();
		const before = sw.fetched.length;
		const again = sw.request('/_astro/a.js');
		await sw.drain();
		expect(await again).toMatchObject({ _url: `${ORIGIN}/_astro/a.js`, from: 'network' }); // the stored copy (the fake stores the response object)
		expect(sw.fetched.length).toBe(before);
	});

	it('while other writes are queued, a URL this worker already stored is read from the cache, not the network', async () => {
		const sw = loadSw();
		void sw.request('/_astro/a.js');
		await sw.drain();
		await sw.releaseOne(); // a.js is stored
		void sw.request('/_astro/b.js'); // b.js's write is queued and held
		await sw.drain();
		const before = sw.fetched.length;
		const again = sw.request('/_astro/a.js');
		await sw.drain();
		while (sw.gates.length) await sw.releaseOne();
		await again;
		expect(sw.fetched.length).toBe(before);
	});

	it('a URL the sweep evicted is forgotten: during a cold burst it goes to the network without reading the cache', async () => {
		const sw = loadSw();
		const old = `${ORIGIN}/playground/v/aaaaaaaa1111/feybon-runtime.js`;
		void sw.request('/playground/v/aaaaaaaa1111/feybon-runtime.js');
		await sw.drain();
		while (sw.gates.length) await sw.releaseOne(); // stored and swept
		void sw.request('/playground/v/bbbbbbbb2222/feybon-runtime.js'); // a redeploy: its sweep evicts the a-hash copy
		await sw.drain();
		while (sw.gates.length) await sw.releaseOne();
		expect(sw.log).toContain(`start delete ${old}`);
		void sw.request('/_astro/cold.js'); // a cold write, held
		await sw.drain();
		const mark = sw.log.length;
		const again = sw.request('/playground/v/aaaaaaaa1111/feybon-runtime.js');
		await sw.drain();
		expect(await Promise.race([again, sw.drain().then(() => 'blocked')])).toMatchObject({ from: 'network' });
		expect(sw.log.slice(mark)).not.toContain(`start match ${old}`);
	});

	it('a fresh worker on a warm cache serves a hit from the cache with no network call', async () => {
		// The browser stops an idle worker; the next one starts with an empty `storedHere`. With no cold write under way
		// it reads the cache as before. (While a cold write IS under way, a hit it never stored itself goes to the network:
		// the documented limit, engineering/gotchas/browser-engine.md.)
		const sw = loadSw();
		sw.storeOf('feybon-v1-assets').set(`${ORIGIN}/_astro/warm.js`, { ok: true, from: 'cache' });
		const hit = sw.request('/_astro/warm.js');
		await sw.drain();
		expect(await hit).toMatchObject({ from: 'cache' });
		expect(sw.fetched).toEqual([]);
	});

	it('during a cold burst, a request for a warm URL waits for the listing rather than guessing a miss', async () => {
		const sw = loadSw({ seed: [`${ORIGIN}/_astro/warm.js`], holdKeys: true });
		void sw.request('/_astro/new-after-deploy.js'); // the miss: its listing is held, its put queued behind it
		await sw.drain();
		const warm = sw.request('/_astro/warm.js');
		await sw.drain();
		expect(sw.fetched).toEqual([`${ORIGIN}/_astro/new-after-deploy.js`]); // the warm request has not gone to the network
		while (sw.keyGates.length) {
			sw.keyGates.shift()?.();
			await sw.drain();
		}
		while (sw.gates.length) await sw.releaseOne(); // a URL the cache holds is read there, after the writes ahead of it
		expect(await Promise.race([warm, sw.drain().then(() => 'blocked')])).toMatchObject({ from: 'cache' });
		expect(sw.fetched).toEqual([`${ORIGIN}/_astro/new-after-deploy.js`]);
	});

	it('a warm visit with no miss never lists the cache (a listing is slow in WebKit, #4296)', async () => {
		const warm = [0, 1, 2].map((i) => `${ORIGIN}/_astro/warm-${i}.js`);
		const sw = loadSw({ seed: warm });
		for (let i = 0; i < 3; i++) {
			const r = sw.request(`/_astro/warm-${i}.js`);
			await sw.drain();
			expect(await r).toMatchObject({ from: 'cache' });
		}
		expect(sw.log.filter((l) => l === 'start keys')).toEqual([]);
		expect(sw.fetched).toEqual([]);
	});

	it('offline mid-burst, a cache-first request the listing did not see falls back to the cached copy', async () => {
		const sw = loadSw();
		void sw.request('/_astro/cold.js'); // online: the burst starts, its write held
		await sw.drain();
		sw.plant('/_astro/kept.js');
		sw.setOnline(false);
		const kept = sw.request('/_astro/kept.js');
		await sw.drain();
		// The fallback reads the cache, so it may wait for the writes ahead of it: it only runs offline or on a 404.
		while (sw.gates.length) await sw.releaseOne();
		expect(await kept).toMatchObject({ from: 'cache' });
	});

	it('offline mid-burst, a stale-while-revalidate request the listing did not see falls back to the cached copy', async () => {
		const sw = loadSw();
		void sw.request('/_astro/cold.js');
		await sw.drain();
		sw.plant('/icons/icon-192.png');
		sw.setOnline(false);
		const icon = sw.request('/icons/icon-192.png');
		await sw.drain();
		// The fallback reads the cache, so it may wait for the writes ahead of it: it only runs offline or on a 404.
		while (sw.gates.length) await sw.releaseOne();
		expect(await icon).toMatchObject({ from: 'cache' });
	});

	it('mid-burst, an old deploy\'s chunk the origin now 404s is served from the cache, not as the 404', async () => {
		const sw = loadSw({ status: (url) => (url.endsWith('/gone.js') || url.endsWith('/gone.png') ? 404 : 200) });
		void sw.request('/_astro/cold.js');
		await sw.drain();
		sw.plant('/_astro/gone.js');
		sw.plant('/icons/gone.png');
		const chunk = sw.request('/_astro/gone.js');
		const image = sw.request('/icons/gone.png');
		await sw.drain();
		while (sw.gates.length) await sw.releaseOne();
		expect(await chunk).toMatchObject({ from: 'cache' });
		expect(await image).toMatchObject({ from: 'cache' });
	});

	it('a restarted worker on a warm cache serves the warm set from the cache during a cold burst: no fetch, no re-put', async () => {
		const warm = [0, 1, 2, 3, 4].map((i) => `${ORIGIN}/_astro/warm-${i}.js`);
		const sw = loadSw({ seed: warm });
		void sw.request('/_astro/new-after-deploy.js'); // the one miss: its write held
		await sw.drain();
		for (let i = 0; i < 5; i++) {
			const r = sw.request(`/_astro/warm-${i}.js`);
			void r;
		}
		while (sw.gates.length) await sw.releaseOne();
		expect(sw.fetched).toEqual([`${ORIGIN}/_astro/new-after-deploy.js`]);
		expect(sw.log.filter((l) => l.startsWith('start put ')).length).toBe(1);
	});
});
