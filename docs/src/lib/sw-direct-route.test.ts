// @vitest-environment node
// The direct route (docs/public/sw.js, DIRECT): Chromium answers a page's scripts from the worker's store without the
// worker, and the Studio reports the ones the store lacked so they still work offline. Runs the real worker in the sandbox,
// as the Studio's origin serves it.

import { describe, expect, it } from 'vitest';
import { studioWorker } from '../../scripts/stage-studio-origin.mjs';
import { runSw } from './sw-sandbox.test-helper';

const ORIGIN = 'https://feybon.test';
const ASSETS = 'feybon-v1-assets';

class FakePattern {
	constructor(readonly init: { pathname: string; baseURL: string }) {}
}
class Routing {
	addRoutes() {}
}
class Timing {
	get workerFinalRouterSource() {
		return '';
	}
}
/** What a browser with static routing gives the worker. */
const CHROMIUM = { InstallEvent: Routing, PerformanceResourceTiming: Timing, URLPattern: FakePattern };

function load(globals: Record<string, unknown>, opts: { stored?: string[]; fails?: string[]; site?: boolean } = {}) {
	const store = new Map<string, unknown>((opts.stored ?? []).map((path) => [ORIGIN + path, 'old copy']));
	let listings = 0;
	const cache = {
		add: async () => {},
		put: async (url: string, res: unknown) => void store.set(url, res),
		keys: async () => {
			listings++;
			return [...store.keys()].map((url) => ({ url }));
		},
		delete: async (key: { url: string }) => store.delete(key.url),
	};
	const empty = { ...cache, keys: async () => [] };
	const fetched: string[] = [];
	const fetchMock = async (url: string) => {
		fetched.push(url.replace(ORIGIN, ''));
		if (opts.fails?.includes(url.replace(ORIGIN, ''))) throw new TypeError('offline');
		return { ok: true };
	};
	const handlers = runSw({ open: async (name: string) => (name === ASSETS ? cache : empty), keys: async () => [ASSETS] }, fetchMock, { origin: ORIGIN, globals, edit: opts.site ? undefined : studioWorker });
	const send = async (type: string, event: Record<string, unknown>) => {
		const work: Promise<unknown>[] = [];
		handlers[type]?.({ ...event, waitUntil: (p: Promise<unknown>) => work.push(p) });
		await Promise.all(work);
	};
	return {
		fetched,
		paths: () => [...store.keys()].map((url) => url.replace(ORIGIN, '')),
		listings: () => listings,
		/** The browser drops a stored file by itself, as it may when the device runs short of storage. */
		evict: (path: string) => store.delete(ORIGIN + path),
		install: async () => {
			const routes: unknown[] = [];
			await send('install', { addRoutes: async (r: unknown) => void routes.push(r) });
			return routes;
		},
		report: (paths: string[]) => send('message', { data: { loaded: paths.map((p) => (p.startsWith('http') ? p : ORIGIN + p)) } }),
	};
}

describe('sw.js: a page script comes straight from the store', () => {
	it("registers one route: this origin's page scripts, from the store", async () => {
		const [route, ...more] = (await load(CHROMIUM).install()) as { condition: unknown; source: unknown }[];
		expect(more).toEqual([]);
		expect(route.source).toEqual({ cacheName: ASSETS });
		// One folder deep, so `/_astro/worker/` stays with the fetch handler. What the browser makes of it: e2e/studio-direct-route.spec.ts.
		expect(route.condition).toEqual({ urlPattern: new FakePattern({ pathname: '/_astro/:file', baseURL: ORIGIN }), requestDestination: 'script' });
	});

	it('stores what a page reports, with one listing of the store however many files it names', async () => {
		const sw = load(CHROMIUM, { stored: ['/_astro/kept.1.js'] });
		const names = Array.from({ length: 40 }, (_, i) => `/_astro/chunk${i}.a.js`);
		await sw.report(['/_astro/kept.1.js', ...names]);
		expect(sw.fetched).toEqual(names);
		expect(sw.paths().sort()).toEqual(['/_astro/kept.1.js', ...names].sort());
		expect(sw.listings(), 'one to learn what is stored, one shared sweep').toBeLessThanOrEqual(3);
	});

	it('stores only content-hashed files of its own origin, whatever a page reports', async () => {
		const sw = load(CHROMIUM);
		await sw.report(['/studio/component-catalog.json', '/', 'https://elsewhere.test/_astro/a.js']);
		expect(sw.fetched).toEqual([]);
	});

	it('keeps the rest of a report when one file fails, and takes that file when it is reported again', async () => {
		const fails = ['/_astro/b.1.js'];
		const sw = load(CHROMIUM, { fails });
		await sw.report(['/_astro/a.1.js', '/_astro/b.1.js']);
		expect(sw.paths()).toEqual(['/_astro/a.1.js']);
		fails.length = 0;
		await sw.report(['/_astro/b.1.js']);
		expect(sw.paths()).toEqual(['/_astro/a.1.js', '/_astro/b.1.js']);
	});

	it('stores a file again when the browser evicted it, though this worker remembers storing it', async () => {
		const sw = load(CHROMIUM);
		await sw.report(['/_astro/a.1.js']);
		sw.evict('/_astro/a.1.js');
		await sw.report(['/_astro/a.1.js']);
		expect(sw.paths()).toEqual(['/_astro/a.1.js']);
	});

	it('after a deploy, stores the new files beside the old: a tab still open on the old page keeps its own', async () => {
		const sw = load(CHROMIUM, { stored: ['/_astro/Island.old.js'] });
		await sw.report(['/_astro/Island.new.js']);
		expect(sw.paths()).toEqual(['/_astro/Island.old.js', '/_astro/Island.new.js']);
	});

	it('is off on feybon.com, whose pages do not report: no route, even in Chromium', async () => {
		const sw = load(CHROMIUM, { site: true });
		expect(await sw.install()).toEqual([]);
		await sw.report(['/_astro/a.1.js']);
		expect(sw.fetched).toEqual([]);
	});

	const without = { 'no static routing': { PerformanceResourceTiming: Timing }, 'routing a page cannot read back': { InstallEvent: Routing, PerformanceResourceTiming: class {}, URLPattern: FakePattern } };
	for (const [name, globals] of Object.entries(without)) {
		it(`changes nothing with ${name}: no route, and a report is ignored`, async () => {
			const sw = load(globals);
			expect(await sw.install()).toEqual([]);
			await sw.report(['/_astro/a.1.js']);
			expect(sw.fetched).toEqual([]);
		});
	}
});
