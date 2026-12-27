// @vitest-environment node
// What a full file store evicts (docs/public/sw.js, `sweepEntries`): only files the live deploy no longer has, never one a
// launch still needs. #4607: the cap used to evict whatever was stored first, and a file no deploy has changed is as old as
// any leftover. Runs the real worker in the sandbox.

import { describe, expect, it } from 'vitest';
import { runSw } from './sw-sandbox.test-helper';

const ORIGIN = 'https://feybon.test';
const ASSETS = 'feybon-v1-assets';
const CAP = 800;
const CEILING = 3200;
const LIST = '/_site-files.json';
const files = (stem: string, n: number, version = 'v1') => Array.from({ length: n }, (_, i) => `/_astro/${stem}${i}.${version}.js`);
const engine = Array.from({ length: 80 }, (_, i) => `/playground/v/aaaaaaaa/esm/part${i}.js`);

/** A worker on a site whose live deploy is `site.live` (every path it serves). `list` overrides what the list file answers. */
function open(live: string[], list?: () => unknown) {
	/** `now`: the server's clock in seconds, a minute on at each load. `listAge`: for how long a CDN has held the list it answers with; NaN when it does not say. */
	const site = { live, online: true, now: 0, listAge: 0 };
	const store = new Map<string, unknown>();
	const cache = {
		add: async () => {},
		put: async (req: string | { url: string }, res: unknown) => void store.set(typeof req === 'string' ? req : req.url, res),
		keys: async () => [...store.keys()].map((url) => ({ url })),
		match: async (req: { url: string }) => store.get(req.url),
		delete: async (key: { url: string }) => store.delete(key.url),
	};
	const lists: string[] = [];
	const fetchMock = async (req: string | { url: string }) => {
		if (!site.online) throw new TypeError('offline');
		const path = (typeof req === 'string' ? req : req.url).replace(ORIGIN, '');
		const answer = (ok: boolean, json?: () => unknown) => {
			const headers = new Headers({ date: new Date(site.now * 1000).toUTCString(), ...(json && site.listAge !== 0 ? { age: String(site.listAge) } : {}) });
			const res = { ok, headers, json: async () => json?.(), clone: () => res };
			return res;
		};
		if (path === LIST) {
			lists.push(path);
			return answer(true, list ?? (() => site.live.filter((p) => p !== '/no-slash').map((p) => (p.endsWith('/') ? `${p}index.html` : p).slice(1))));
		}
		return answer(site.live.includes(path));
	};
	const empty = { ...cache, keys: async () => [], match: async () => undefined };
	const handlers = runSw({ open: async (name: string) => (name === ASSETS ? cache : empty), keys: async () => [ASSETS], match: cache.match }, fetchMock, { origin: ORIGIN });
	/** One page asking for `paths`; returns those it could not get. */
	const load = async (paths: string[]) => {
		site.now += 60;
		const work: Promise<unknown>[] = [];
		const failed: string[] = [];
		await Promise.all(
			paths.map(async (path) => {
				let responded: Promise<{ ok: boolean }> | undefined;
				handlers.fetch({
					request: { url: ORIGIN + path, method: 'GET', mode: 'cors', headers: { has: () => false } },
					respondWith: (p: Promise<{ ok: boolean }>) => (responded = p),
					waitUntil: (p: Promise<unknown>) => work.push(p),
				});
				const res = await responded?.catch(() => null);
				if (!res?.ok) failed.push(path);
			}),
		);
		// A put is handed over only after its response, and joins a sweep: settle until nothing new was handed over.
		for (let seen = -1; seen !== work.length; ) {
			seen = work.length;
			await Promise.allSettled(work);
		}
		return failed;
	};
	return { site, load, lists, stored: () => [...store.keys()].map((url) => url.replace(ORIGIN, '')) };
}

describe('sw.js: a full store evicts leftovers, never a file still in use', () => {
	const kept = files('vendor', 40);

	it('opens offline after a deploy that renamed every script but left the engine and shared files alone', async () => {
		const before = [...engine, ...kept, ...files('app', 380)];
		const after = [...engine, ...kept, ...files('app', 380, 'v2')];
		const sw = open(before);
		await sw.load(before);
		sw.site.live = after;
		await sw.load(after);
		sw.site.online = false;
		expect(await sw.load(after)).toEqual([]);
	});

	it('opens offline after each of 40 small deploys, and the store stays under its cap', async () => {
		const names = files('app', 380);
		const sw = open([...engine, ...kept, ...names]);
		await sw.load(sw.site.live);
		for (let deploy = 2; deploy <= 41; deploy++) {
			// 20 scripts change each time, always the same ones: the usual shape, and what leaves the most behind.
			for (let i = 0; i < 20; i++) names[i] = `/_astro/app${i}.v${deploy}.js`;
			sw.site.live = [...engine, ...kept, ...names];
			await sw.load(sw.site.live);
			sw.site.online = false;
			expect(await sw.load(sw.site.live), `offline after deploy ${deploy}`).toEqual([]);
			sw.site.online = true;
			expect(sw.stored().length).toBeLessThanOrEqual(CAP);
		}
		expect(sw.lists.length, 'the list is fetched when the store is full, not on every launch').toBeLessThan(10);
	});

	it('evicts the oldest leftovers first: a tab still open on the deploy before keeps what that deploy changed', async () => {
		const sw = open([...engine, ...kept, ...files('app', 300, 'v1')]);
		await sw.load(sw.site.live);
		for (const v of ['v2', 'v3']) {
			sw.site.live = [...engine, ...kept, ...files('app', 300, v)];
			await sw.load(sw.site.live);
		}
		// The tab on v2 opens a panel: its files are gone from the site, so only the store can answer.
		expect(await sw.load(files('app', 300, 'v2').slice(-50))).toEqual([]);
		sw.site.online = false;
		expect(await sw.load(sw.site.live), 'and the new deploy lost nothing').toEqual([]);
	});

	it('serves two tabs that straddle a deploy: the new one evicts nothing it needs itself', async () => {
		const v1 = [...engine, ...kept, ...files('app', 380)];
		const v2 = [...engine, ...kept, ...files('app', 380, 'v2')];
		const sw = open(v1);
		await sw.load(v1);
		sw.site.live = v2;
		await Promise.all([sw.load(v2), sw.load(v1.slice(-20))]);
		sw.site.online = false;
		expect(await sw.load(v2)).toEqual([]);
	});

	it('repairs a store the old rule damaged on the next online launch', async () => {
		const app = files('app', 380);
		const leftovers = files('old', 420);
		const sw = open([...app, ...leftovers]);
		await sw.load(app);
		await sw.load(leftovers); // full: the app's own files are the oldest, and the engine and shared files are gone
		const live = [...engine, ...kept, ...app];
		sw.site.live = live;
		await sw.load(live);
		sw.site.online = false;
		expect(await sw.load(live)).toEqual([]);
	});

	it('evicts nothing when the live files alone pass the cap', async () => {
		const live = [...engine, ...kept, ...files('page', 750)];
		const sw = open(live);
		await sw.load(live);
		expect(sw.stored()).toHaveLength(live.length);
	});

	it('clears every kind of leftover, not only build files: a re-recorded clip leaves its old name behind too', async () => {
		const clips = (v: string) => Array.from({ length: 50 }, (_, i) => `/lesson-voice/a/${v}clip${i}.mp3`);
		const sw = open([...engine, ...clips('v1')]);
		for (let deploy = 1; deploy <= 30; deploy++) {
			sw.site.live = [...engine, ...clips(`v${deploy}`)];
			await sw.load(sw.site.live);
			expect(sw.stored().length).toBeLessThanOrEqual(CAP);
		}
	});

	it('knows a page fetched by its folder, as a prefetch does, for a file of the live site', async () => {
		const before = ['/overview/', ...files('app', 500)];
		const sw = open(before);
		await sw.load(before);
		sw.site.live = ['/overview/', ...files('app', 500, 'v2')];
		await sw.load(sw.site.live);
		expect(sw.stored()).toContain('/overview/');
	});

	it('takes nothing the new deploy brought for a leftover while a CDN still answers with the list from before it', async () => {
		const panel = '/_astro/panel.same.js'; // no deploy changed it, and nobody opened it before
		const before = [...engine, panel, '/logo.svg', ...files('app', 380)];
		const after = [...engine, panel, '/logo.svg', ...files('app', 380, 'v2')];
		let cached = true;
		const sw = open(before, () => (cached ? before : after).map((p) => p.slice(1)));
		await sw.load(before.filter((p) => p !== panel));
		sw.site.live = after;
		// Each sweep stores something else: the new scripts, a file both deploys have, the panel. The list is older each time.
		for (const paths of [after.filter((p) => p !== panel), ['/logo.svg'], [panel]]) {
			sw.site.listAge += 60;
			await sw.load(paths);
		}
		sw.site.online = false;
		expect(await sw.load(after)).toEqual([]);

		sw.site.online = true;
		cached = false;
		sw.site.listAge = 0;
		await sw.load(['/logo.svg']);
		expect(sw.stored().length, 'and the new list cleans up').toBeLessThanOrEqual(CAP);
		sw.site.online = false;
		expect(await sw.load(after)).toEqual([]);
	});

	it('still cleans up when the site answers for an address that is not on the list', async () => {
		const sw = open([]);
		for (let deploy = 1; deploy <= 6; deploy++) {
			sw.site.live = [...engine, ...files('app', 380, `v${deploy}`), '/no-slash'];
			await sw.load(sw.site.live);
			sw.site.online = false;
			expect(await sw.load([...engine, ...files('app', 380, `v${deploy}`)])).toEqual([]);
			sw.site.online = true;
			expect(sw.stored().length).toBeLessThanOrEqual(CAP);
		}
	});

	it('stays under its ceiling when no list can be read for many deploys, then cleans up at the first list', async () => {
		let list: (() => unknown) | null = () => {
			throw new TypeError('blocked');
		};
		const sw = open([], () => (list ? list() : sw.site.live.map((p) => p.slice(1))));
		for (let deploy = 1; deploy <= 15; deploy++) {
			sw.site.live = [...engine, ...files('app', 380, `v${deploy}`)];
			await sw.load(sw.site.live);
			expect(sw.stored().length).toBeLessThanOrEqual(CEILING);
		}
		list = null;
		sw.site.live = [...engine, ...files('app', 380, 'v16')];
		await sw.load(sw.site.live);
		expect(sw.stored()).toHaveLength(CAP - 100);
		sw.site.online = false;
		expect(await sw.load(sw.site.live)).toEqual([]);
	});

	it('stays under its ceiling when the list never says when it left the server, and still keeps every live file', async () => {
		const sw = open([]);
		sw.site.listAge = Number.NaN;
		for (let deploy = 1; deploy <= 15; deploy++) {
			sw.site.live = [...engine, ...files('app', 380, `v${deploy}`)];
			await sw.load(sw.site.live);
			expect(sw.stored().length).toBeLessThanOrEqual(CEILING);
			sw.site.online = false;
			expect(await sw.load(sw.site.live), `offline after deploy ${deploy}`).toEqual([]);
			sw.site.online = true;
		}
	});

	const broken: Record<string, () => unknown> = {
		'cannot be fetched': () => {
			throw new TypeError('offline');
		},
		'is not a list of names': () => ({ files: 3 }),
		'is empty': () => [],
	};
	for (const [what, answer] of Object.entries(broken)) {
		it(`evicts nothing while the list ${what}, and cleans up once it is right`, async () => {
			let list: (() => unknown) | null = answer;
			const v2 = files('new', 400).map((p) => p.slice(1));
			const sw = open([...files('old', 500), ...files('new', 400), '/_astro/later.v1.js'], () => (list ? list() : [...v2, '_astro/later.v1.js']));
			await sw.load(files('old', 500));
			await sw.load(files('new', 400));
			expect(sw.stored()).toHaveLength(900);
			list = null;
			await sw.load(['/_astro/later.v1.js']);
			expect(sw.stored()).toEqual([...files('old', 500).slice(201), ...files('new', 400), '/_astro/later.v1.js']);
		});
	}
});
