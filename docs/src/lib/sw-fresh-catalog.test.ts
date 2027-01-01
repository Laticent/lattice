// @vitest-environment node
// The Studio's layout catalog is fetched NETWORK-FIRST by docs/public/sw.js (2026-11-23). It used to
// ride the stale-while-revalidate branch, so the first add-slide gallery open after a deploy searched the
// previous deploy's catalog. Loaded the way sw-version-evict.test.ts loads the worker: its own source,
// run against mock `self`, `caches` and `fetch`.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runSw } from './sw-sandbox.test-helper';

const ORIGIN = 'https://feybon.test';
type Res = { ok: boolean; body: string; clone: () => Res };

function loadSw() {
	const stores = new Map<string, Map<string, Res>>();
	const caches = {
		open: async (n: string) => {
			if (!stores.has(n)) stores.set(n, new Map());
			const s = stores.get(n)!;
			return { put: async (r: string | { url: string }, v: Res) => void s.set(typeof r === 'string' ? r : r.url, v), keys: async () => [...s.keys()].map((url) => ({ url })), delete: async (r: { url: string }) => s.delete(r.url), match: async (r: { url: string }) => s.get(r.url) };
		},
		keys: async () => [...stores.keys()],
		delete: async (n: string) => stores.delete(n),
		match: async (r: string | { url: string }, o?: { ignoreSearch?: boolean }) => {
			const raw = typeof r === 'string' ? r : r.url;
			const url = o?.ignoreSearch ? raw.replace(/\?.*$/, '') : raw;
			for (const s of stores.values()) if (s.has(url)) return s.get(url);
			return undefined;
		},
	};
	// The "server": the deploy's current bytes, or offline.
	const net = { deploy: 'v1', offline: false, status: 200, silent: undefined as Promise<void> | undefined };
	const res = (body: string, ok: boolean): Res => ({ ok, body, clone: () => res(body, ok) });
	const fetch = async () => {
		await net.silent;
		if (net.offline) throw new TypeError('offline');
		return res(net.deploy, net.status < 400);
	};
	const handlers = runSw(caches, fetch, { origin: ORIGIN, globals: { Response: { error: () => res('ERROR', false) } } });
	const get = async (path: string, mode = 'cors', onAnswer?: (body: string) => void): Promise<Res> => {
		let responded: Promise<Res> | undefined;
		const waits: unknown[] = [];
		handlers.fetch({ request: { url: ORIGIN + path, method: 'GET', mode, cache: 'default', headers: { has: () => false } }, respondWith: (p: Promise<Res>) => (responded = p), waitUntil: (p: unknown) => waits.push(p) });
		const out = await responded!;
		onAnswer?.(out.body);
		await Promise.all(waits.map((p) => Promise.resolve(p).catch(() => {})));
		return out;
	};
	return { get, net, stores };
}

describe('sw.js: the Studio catalog is network-first', () => {
	it('the first request after a deploy gets the NEW catalog, not the cached one', async () => {
		const sw = loadSw();
		expect((await sw.get('/studio/component-catalog.json')).body).toBe('v1');
		sw.net.deploy = 'v2';
		expect((await sw.get('/studio/component-catalog.json')).body).toBe('v2');
		expect((await sw.get('/studio/modifier-vocab.json')).body).toBe('v2');
	});

	it('offline, it serves the last good copy, so the gallery still opens', async () => {
		const sw = loadSw();
		await sw.get('/studio/component-catalog.json');
		sw.net.offline = true;
		expect((await sw.get('/studio/component-catalog.json')).body).toBe('v1');
	});

	it('a failed response is passed through and never replaces the good copy', async () => {
		const sw = loadSw();
		await sw.get('/studio/component-catalog.json');
		sw.net.deploy = 'broken';
		sw.net.status = 500;
		expect((await sw.get('/studio/component-catalog.json')).ok).toBe(false);
		sw.net.offline = true;
		expect((await sw.get('/studio/component-catalog.json')).body).toBe('v1');
	});

	it('works under a base path, and other same-origin assets stay stale-while-revalidate', async () => {
		const sw = loadSw();
		await sw.get('/feybon/studio/component-catalog.json');
		await sw.get('/logo.svg');
		sw.net.deploy = 'v2';
		expect((await sw.get('/feybon/studio/component-catalog.json')).body).toBe('v2');
		expect((await sw.get('/logo.svg')).body).toBe('v1'); // the cached copy now; the refreshed one next time
	});
});

// A tour or a lesson finds its recordings through its list. A list kept from the last deploy names the last recordings.
describe('sw.js: a list of recordings is network-first', () => {
	const LIST = '/lesson-voice/tour/voice.json';
	afterEach(() => void vi.useRealTimers());

	it('the first tour after a deploy speaks with the NEW recordings', async () => {
		const sw = loadSw();
		await sw.get(LIST);
		sw.net.deploy = 'v2';
		expect((await sw.get(LIST)).body).toBe('v2');
		sw.net.offline = true;
		expect((await sw.get(LIST)).body, 'offline, the last good list').toBe('v2');
	});

	it('a server that stays silent for 8 s gives way to the saved list, and its late answer is kept for next time', async () => {
		vi.useFakeTimers();
		const sw = loadSw();
		await sw.get(LIST);
		let speak = () => {};
		sw.net.silent = new Promise((r) => (speak = r));
		sw.net.deploy = 'v2';
		let got = '';
		const asked = sw.get(LIST, 'cors', (body) => (got = body));
		await vi.advanceTimersByTimeAsync(7_900);
		expect(got).toBe('');
		await vi.advanceTimersByTimeAsync(200);
		expect(got).toBe('v1');
		speak();
		await asked;
		sw.net.silent = undefined;
		sw.net.offline = true;
		expect((await sw.get(LIST)).body).toBe('v2');
	});

	it('with nothing saved, a slow server is waited for', async () => {
		vi.useFakeTimers();
		const sw = loadSw();
		let speak = () => {};
		sw.net.silent = new Promise((r) => (speak = r));
		const asked = sw.get(LIST);
		await vi.advanceTimersByTimeAsync(9_000);
		speak();
		expect((await asked).body).toBe('v1');
	});
});

describe('sw.js: a Studio address that names only its deck refreshes the offline page', () => {
	const pages = (sw: ReturnType<typeof loadSw>) => [...sw.stores.entries()].filter(([n]) => n.includes('pages')).flatMap(([, m]) => [...m.keys()]);

	it('?deck=<id> alone is stored under the bare path, and offline any deck gets it', async () => {
		const sw = loadSw();
		await sw.get('/studio/?deck=deck-a1', 'navigate');
		expect(pages(sw)).toEqual([`${ORIGIN}/studio/`]);
		sw.net.deploy = 'v2';
		await sw.get('/studio/?deck=deck-b2', 'navigate');
		sw.net.offline = true;
		expect((await sw.get('/studio/?deck=deck-c3', 'navigate')).body, 'the copy follows the deploy').toBe('v2');
	});

	it('any other query is never stored (the OAuth ?code= callback)', async () => {
		const sw = loadSw();
		await sw.get('/studio/?code=secret', 'navigate');
		await sw.get('/studio/?deck=deck-a1&code=secret', 'navigate');
		expect(pages(sw)).toEqual([]);
	});
});
