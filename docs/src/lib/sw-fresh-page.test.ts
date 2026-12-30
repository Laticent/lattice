// @vitest-environment node
// The page load after a stale-deploy check (`?__fresh=<n>`, stale-deploy-recovery.js) gets the stored page when the
// connection has dropped. The check itself reaches only the server (docs/public/sw.js, the fetch listener).

import { describe, expect, it } from 'vitest';
import { runSw } from './sw-sandbox.test-helper';

const ORIGIN = 'https://feybon.test';
const PAGE = `${ORIGIN}/studio/`;
const OFFLINE = '/offline/';

/** A worker that holds `stored`. `ask` returns the source of its answer, or 'not answered' when it leaves the request alone. */
function worker(stored: string[], online: boolean) {
	const puts: string[] = [];
	const bare = (url: string) => url.split('?')[0];
	const match = async (r: string | { url: string }, opts?: { ignoreSearch?: boolean }) => {
		const url = typeof r === 'string' ? r : r.url;
		const hit = stored.find((s) => s === url || (opts?.ignoreSearch && s === bare(url)));
		return hit && { from: `stored ${hit}` };
	};
	const cache = { match, keys: async () => [], put: async (r: { url: string }) => void puts.push(r.url), delete: async () => false };
	const fetch = async () => {
		if (!online) throw new TypeError('offline');
		const answer = { ok: true, from: 'network', clone: () => answer, headers: new Headers() };
		return answer;
	};
	const handlers = runSw({ open: async () => cache, keys: async () => ['feybon-v1-pages'], match }, fetch, { origin: ORIGIN });
	const ask = async (mode: string, cacheMode = 'default') => {
		let answer: Promise<unknown> = Promise.resolve({ from: 'not answered' });
		handlers.fetch({ request: { url: `${PAGE}?__fresh=17`, method: 'GET', mode, cache: cacheMode, headers: { has: () => false } }, respondWith: (p: Promise<unknown>) => (answer = p), waitUntil: () => {} });
		return ((await answer) as { from: string }).from;
	};
	return { ask, puts };
}

describe('sw.js: a `?__fresh=` page', () => {
	it('loads from the store when the connection dropped, and shows the offline page when nothing is stored', async () => {
		expect(await worker([PAGE, OFFLINE], false).ask('navigate')).toBe(`stored ${PAGE}`);
		expect(await worker([OFFLINE], false).ask('navigate')).toBe(`stored ${OFFLINE}`);
	});

	it('loads from the network when there is one, and is not stored under its one-off address', async () => {
		const sw = worker([PAGE], true);
		expect(await sw.ask('navigate')).toBe('network');
		expect(sw.puts).toEqual([]);
	});

	it('leaves the check before it to the server', async () => {
		expect(await worker([PAGE], false).ask('cors')).toBe('not answered');
		expect(await worker([PAGE], false).ask('cors', 'no-store')).toBe('not answered');
	});
});
