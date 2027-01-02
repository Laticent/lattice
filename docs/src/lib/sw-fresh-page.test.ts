// @vitest-environment node
// The page load after a stale-deploy check (`?__fresh=<n>`, stale-deploy-recovery.js) opens the page the check
// brought, or the stored page when the connection has dropped. The check itself reaches only the server (docs/public/sw.js, `holdPage`).

import { describe, expect, it } from 'vitest';
import { runSw } from './sw-sandbox.test-helper';

const ORIGIN = 'https://feybon.test';
const PAGE = `${ORIGIN}/studio/`;
const OFFLINE = '/offline/';

/** A worker that holds `stored`. `ask` returns the source of its answer, or 'not answered' when it leaves the request alone. */
function worker(stored: string[], online: boolean, reply: { ok?: boolean; redirected?: boolean } = {}) {
	let up = online;
	let asked = 0;
	const puts: string[] = [];
	const bare = (url: string) => url.split('?')[0];
	const match = async (r: string | { url: string }, opts?: { ignoreSearch?: boolean }) => {
		const url = typeof r === 'string' ? r : r.url;
		const hit = stored.find((s) => s === url || (opts?.ignoreSearch && s === bare(url)));
		return hit && { from: `stored ${hit}` };
	};
	const cache = { match, keys: async () => [], put: async (r: { url: string }) => void puts.push(r.url), delete: async () => false };
	const fetch = async () => {
		asked++;
		if (!up) throw new TypeError('offline');
		const answer = { ok: true, ...reply, from: 'network', clone: () => ({ ...answer, from: 'held' }), headers: new Headers() };
		return answer;
	};
	const handlers = runSw({ open: async () => cache, keys: async () => ['feybon-v1-pages'], match }, fetch, { origin: ORIGIN });
	const ask = async (mode: string, cacheMode = 'default', at = 17, hash = '') => {
		let answer: Promise<unknown> = Promise.resolve({ from: 'not answered' });
		handlers.fetch({ request: { url: `${PAGE}?__fresh=${at}${hash}`, method: 'GET', mode, cache: cacheMode, headers: { has: () => false } }, respondWith: (p: Promise<unknown>) => (answer = p), waitUntil: () => {} });
		return ((await answer) as { from?: string }).from ?? 'failed';
	};
	return { ask, puts, asked: () => asked, drop: () => void (up = false) };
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

	it('sends the check before it to the server, never to the store', async () => {
		await expect(worker([PAGE], false).ask('cors', 'reload')).rejects.toThrow('offline');
		expect(await worker([PAGE], true).ask('cors', 'no-store')).toBe('network');
	});

	it('is the page that check brought, without a second request, once', async () => {
		const sw = worker([OFFLINE], true);
		await sw.ask('cors', 'reload');
		sw.drop();
		expect(await sw.ask('navigate')).toBe('held');
		expect(sw.asked()).toBe(1);
		expect(sw.puts).toEqual([]);
		expect(await sw.ask('navigate')).toBe(`stored ${OFFLINE}`);
	});

	it('is that page too when the address goes on after a `#`, which only the page load carries', async () => {
		const sw = worker([OFFLINE], true);
		await sw.ask('cors', 'reload');
		expect(await sw.ask('navigate', 'default', 17, '#live=abc')).toBe('held');
		expect(sw.asked()).toBe(1);
	});

	// Firefox never settles a fetch that a worker answers with a redirected response: the page would wait for ever.
	it('comes after a check that fails when the server sent it elsewhere', async () => {
		expect(await worker([PAGE], true, { redirected: true }).ask('cors', 'no-store')).toBe('failed');
	});

	it('is not the page another check brought, nor a refusal, nor a redirected answer', async () => {
		const other = worker([PAGE], true);
		await other.ask('cors', 'reload', 16);
		expect(await other.ask('navigate')).toBe('network');
		for (const reply of [{ ok: false }, { redirected: true }]) {
			const sw = worker([PAGE], true, reply);
			await sw.ask('cors', 'reload');
			sw.drop();
			expect(await sw.ask('navigate')).toBe(`stored ${PAGE}`);
		}
	});
});
