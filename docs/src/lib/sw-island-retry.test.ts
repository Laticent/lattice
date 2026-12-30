// @vitest-environment node
// Astro's second try for an island file asks for `?astro-retry=<time>` (docs/public/sw.js, `retriedIsland`).

import { describe, expect, it } from 'vitest';
import { runSw } from './sw-sandbox.test-helper';

const ORIGIN = 'https://feybon.test';
const FILE = `${ORIGIN}/_astro/StudioIsland.abc123.js`;

/** The worker with `stored` in its cache. `ask` returns the answer to one page request. */
function worker(stored: string[], network: 'up' | 'gone from the server' | 'offline') {
	const held = new Map(stored.map((url) => [url, { ok: true, from: 'cache', url }]));
	const puts: string[] = [];
	const urlOf = (r: string | { url: string }) => (typeof r === 'string' ? r : r.url);
	const cache = { match: async (r: string) => held.get(urlOf(r)), keys: async () => [...held.keys()].map((url) => ({ url })), put: async (r: string) => void puts.push(urlOf(r)), delete: async () => false };
	const caches = { open: async () => cache, keys: async () => ['feybon-v1-assets'], match: cache.match };
	const fetch = async (r: { url: string }) => {
		if (network === 'offline') throw new TypeError('offline');
		const answer = { ok: network === 'up', from: 'network', url: urlOf(r), clone: () => answer, headers: new Headers() };
		return answer;
	};
	const handlers = runSw(caches, fetch, { origin: ORIGIN });
	const ask = (url: string) => {
		let answer: Promise<unknown> = Promise.resolve(undefined);
		handlers.fetch({ request: { url, method: 'GET', mode: 'cors', cache: 'default', headers: { has: () => false } }, respondWith: (p: Promise<unknown>) => (answer = p), waitUntil: () => {} });
		return answer;
	};
	return { ask, puts };
}

describe("sw.js: Astro's second try for an island file", () => {
	it('is answered offline with the stored copy of the same file', async () => {
		expect(await worker([FILE], 'offline').ask(`${FILE}?astro-retry=1798494215212`)).toMatchObject({ from: 'cache', url: FILE });
	});

	it('goes to the network when there is one, for the stored copy may be what failed, and stores nothing under its own address', async () => {
		const sw = worker([FILE], 'up');
		expect(await sw.ask(`${FILE}?astro-retry=1798494215212`)).toMatchObject({ from: 'network' });
		expect(sw.puts).toEqual([]);
	});

	it('is answered with the stored copy when the server no longer has the file', async () => {
		expect(await worker([FILE], 'gone from the server').ask(`${FILE}?astro-retry=1798494215212`)).toMatchObject({ from: 'cache', url: FILE });
	});

	it('still fails offline when the file was never stored', async () => {
		await expect(worker([], 'offline').ask(`${FILE}?astro-retry=1798494215212`)).rejects.toThrow('offline');
	});
});
