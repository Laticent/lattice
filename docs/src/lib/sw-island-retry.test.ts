// @vitest-environment node
// A second try for a file that failed to load: Astro's `?astro-retry=<time>` for an island, the engine's `?retry=<n>`
// (docs/public/sw.js, `secondTry`).

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runSw } from './sw-sandbox.test-helper';

const ORIGIN = 'https://feybon.test';
const FILE = `${ORIGIN}/_astro/StudioIsland.abc123.js`;
const ENGINE = `${ORIGIN}/playground/v/0123abcd/esm/engine.js`;

/** The worker with `stored` in its cache. `ask` returns the answer to one page request. */
function worker(stored: string[], network: 'up' | 'gone from the server' | 'offline') {
	const held = new Map(stored.map((url) => [url, { ok: true, from: 'cache', url }]));
	const puts: string[] = [];
	const urlOf = (r: string | { url: string }) => (typeof r === 'string' ? r : r.url);
	const cache = { match: async (r: string) => held.get(urlOf(r)), keys: async () => [...held.keys()].map((url) => ({ url })), put: async (r: string) => void puts.push(urlOf(r)), delete: async () => false };
	const caches = { open: async () => cache, keys: async () => ['feybon-v1-assets'], match: cache.match };
	const fetch = async (r: { url: string }) => {
		if (network === 'offline') throw new TypeError('offline');
		const answer = { ok: network === 'up', from: 'network', url: urlOf(r), clone: () => answer };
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

describe("sw.js: the engine's second try", () => {
	it('is answered offline with the stored copy of the same file', async () => {
		expect(await worker([ENGINE], 'offline').ask(`${ENGINE}?retry=1`)).toMatchObject({ from: 'cache', url: ENGINE });
	});

	it('goes to the network when there is one, and stores the answer once, under the plain address', async () => {
		const sw = worker([ENGINE], 'up');
		expect(await sw.ask(`${ENGINE}?retry=1`)).toMatchObject({ from: 'network', url: `${ENGINE}?retry=1` });
		await expect.poll(() => sw.puts).toEqual([ENGINE]);
	});

	it('is answered with a copy an older worker stored under the retry address, when that is the only one', async () => {
		expect(await worker([`${ENGINE}?retry=1`], 'offline').ask(`${ENGINE}?retry=1`)).toMatchObject({ from: 'cache', url: `${ENGINE}?retry=1` });
	});

	it('is answered with the stored copy when the server no longer has the file', async () => {
		expect(await worker([ENGINE], 'gone from the server').ask(`${ENGINE}?retry=2`)).toMatchObject({ from: 'cache', url: ENGINE });
	});

	it('still fails offline when the file was never stored', async () => {
		await expect(worker([], 'offline').ask(`${ENGINE}?retry=1`)).rejects.toThrow('offline');
	});
});

it('knows every retry address the site asks for', () => {
	const known = /const RETRY_PARAMS = \[([^\]]+)\]/.exec(readFileSync('public/sw.js', 'utf8'))?.[1].match(/[\w-]+/g) ?? [];
	const sources = ['src', '../lib'].flatMap((dir) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((file) => join(dir, file)));
	const used = new Set<string>();
	for (const file of sources) {
		if (!/\.(m?js|tsx?|astro)$/.test(file) || /\.test\.|node_modules|vendor/.test(file)) continue;
		// `retry=${n}` in an address, or `searchParams.set('retry', …)`.
		for (const [, a, b] of readFileSync(file, 'utf8').matchAll(/([\w-]*retry)=\$\{|searchParams\.(?:set|append)\(\s*['"]([\w-]*retry[\w-]*)['"]/gi)) used.add(a ?? b);
	}
	expect([...used]).toEqual(['retry']);
	expect(known).toEqual(['astro-retry', ...used]);
});
