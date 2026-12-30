// @vitest-environment node
// A fingerprinted file whose request is lost is asked for again by the worker (docs/public/sw.js, A LOST FILE IS ASKED FOR AGAIN),
// because the browser would remember the failed import until the page goes.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runSw } from './sw-sandbox.test-helper';

const ORIGIN = 'https://feybon.test';
const FILE = `${ORIGIN}/_astro/a.11111111.js`;
const lost = () => Promise.reject(new TypeError('Load failed'));
const good = () => Promise.resolve(new Response('export {}', { headers: { 'content-type': 'text/javascript' } }));
/** The first half arrives, then the connection breaks. */
const cutAs = (headers: Record<string, string>) => () =>
	Promise.resolve(
		new Response(new ReadableStream({
			pull(c) {
				if (this.sent) c.error(new TypeError('Load failed'));
				else c.enqueue(new TextEncoder().encode('expo'));
				this.sent = true;
			},
		} as UnderlyingSource & { sent?: boolean }), { headers }),
	);
const cut = cutAs({ 'content-type': 'text/javascript' });
/** Fails or answers only after `ms`. */
const later = (ms: number, then: () => Promise<Response>) => () => new Promise<void>((ok) => setTimeout(ok, ms)).then(then); // flaky-ok: vi.useFakeTimers() drives this clock; no real time passes

function worker(answers: Array<() => Promise<Response>>, opts: { onLine?: boolean; stored?: boolean } = {}) {
	const store = new Map<string, Response>();
	const urlOf = (r: string | { url: string }) => (typeof r === 'string' ? r : r.url);
	const cache = { put: async (r: { url: string }, res: Response) => void store.set(r.url, res), match: async (r: { url: string }) => store.get(urlOf(r))?.clone(), keys: async () => [...store.keys()].map((url) => ({ url })), add: async () => {}, delete: async (r: { url: string }) => store.delete(urlOf(r)) };
	const caches = { open: async () => cache, keys: async () => [], match: cache.match, delete: async () => true };
	const fetch = vi.fn((_request: unknown) => (answers.shift() ?? lost)());
	const handlers = runSw(caches, fetch, { onLine: opts.onLine });
	const get = async (url: string, init: { mode?: string; signal?: AbortSignal } = {}) => {
		let answer: Promise<Response> | undefined;
		const waits: Promise<unknown>[] = [];
		handlers.fetch({ request: { url, method: 'GET', mode: 'cors', cache: 'default', headers: new Headers(), ...init }, respondWith: (p: Promise<Response>) => (answer = p), waitUntil: (p: Promise<unknown>) => waits.push(p) });
		const from = Date.now();
		const said = await answer!.then(async (r) => ({ status: r.status, text: await r.text() })).catch((e: Error) => ({ failed: e.name }));
		return { said, took: Date.now() - from, waits };
	};
	return { get, fetch, store };
}
/** Runs the timers the worker sleeps on until `p` settles. */
async function settled<T>(p: Promise<T>): Promise<T> {
	let done = false;
	void p.finally(() => (done = true)).catch(() => {});
	for (let i = 0; i < 400 && !done; i++) await vi.advanceTimersByTimeAsync(50);
	return p;
}

describe('a fingerprinted file whose request is lost', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it.each([['lost', lost], ['cut off halfway', cut]])('is asked for again when it is %s, and the page gets the whole file', async (_how, bad) => {
		const w = worker([bad, bad, good]);
		const r = await settled(w.get(FILE));
		expect(r.said).toEqual({ status: 200, text: 'export {}' });
		expect(w.fetch).toHaveBeenCalledTimes(3);
		await Promise.all(r.waits);
		expect(await w.store.get(FILE)?.text()).toBe('export {}');
	});

	it('gives up after 4 more tries and about 1.5 s, and asks once each time for the next minute', async () => {
		const w = worker([]);
		const r = await settled(w.get(FILE));
		expect(r.said).toEqual({ failed: 'TypeError' });
		expect(w.fetch).toHaveBeenCalledTimes(5);
		expect(r.took).toBeLessThan(1600);
		await settled(w.get(FILE));
		expect(w.fetch).toHaveBeenCalledTimes(6);
		await vi.advanceTimersByTimeAsync(60_000);
		await settled(w.get(FILE));
		expect(w.fetch).toHaveBeenCalledTimes(11);
	});

	it.each([['fails after 3 s', later(3000, lost)], ['hangs', later(60_000, lost)]])('is over 10 s after the first try, and rests a minute, when each try %s', async (how, slow) => {
		const w = worker(how === 'hangs' ? [lost, slow] : [lost, slow, slow, slow]);
		const r = await settled(w.get(FILE));
		expect(r.said).toEqual({ failed: 'TypeError' });
		expect(r.took).toBeLessThanOrEqual(10_000);
		const asked = w.fetch.mock.calls.length;
		await settled(w.get(FILE));
		expect(w.fetch).toHaveBeenCalledTimes(asked + 1);
	});

	it('is asked for about twice, not five times, when the server dies while the page loads 180 files', async () => {
		const w = worker([good]);
		await settled(w.get(FILE));
		const all = Promise.all(Array.from({ length: 180 }, (_, i) => w.get(`${ORIGIN}/_astro/f${i}.33333333.js`)));
		expect((await settled(all)).every((r) => 'failed' in r.said)).toBe(true);
		expect(w.fetch).toHaveBeenCalledTimes(1 + 180 * 2 + 9);
	});

	it.each([['a script over 1 MB', { 'content-type': 'text/javascript', 'content-length': '5000000' }], ['an image', { 'content-type': 'image/webp' }]])('goes to the page as it arrives when it is %s, and is not fetched again', async (_what, headers) => {
		const w = worker([cutAs(headers), good]);
		const r = await settled(w.get(FILE));
		expect(r.said).toEqual({ failed: 'TypeError' });
		expect(w.fetch).toHaveBeenCalledOnce();
	});

	it('is not fetched again once 1 MB of it is here, when the host does not say how large it is', async () => {
		const large = (size: number) => () => Promise.resolve(new Response(new ReadableStream({
			start(c) {
				for (let i = 0; i < size; i += 1e5) c.enqueue(new Uint8Array(1e5));
			},
			pull: (c) => c.error(new TypeError('Load failed')),
		}, { highWaterMark: 0 }), { headers: { 'content-type': 'text/javascript' } }));
		const w = worker([large(2e6), good]);
		expect((await settled(w.get(FILE))).said).toEqual({ failed: 'TypeError' });
		expect(w.fetch).toHaveBeenCalledOnce();
		const small = worker([large(9e5), good]);
		expect((await settled(small.get(FILE))).said).toMatchObject({ status: 200, text: 'export {}' });
		expect(small.fetch).toHaveBeenCalledTimes(2);
	});

	it('is asked for again after the person canceled a page load, which says nothing about the server', async () => {
		const w = worker([() => Promise.reject(new DOMException('gone', 'AbortError')), lost, good]);
		w.store.set(`${ORIGIN}/studio/`, new Response('the stored page'));
		await settled(w.get(`${ORIGIN}/studio/`, { mode: 'navigate' }));
		expect((await settled(w.get(FILE))).said).toMatchObject({ status: 200 });
	});

	it('takes a 404 as an answer', async () => {
		const w = worker([() => Promise.resolve(new Response('', { status: 404 }))]);
		expect((await settled(w.get(FILE))).said).toMatchObject({ status: 404 });
		expect(w.fetch).toHaveBeenCalledOnce();
	});

	it('is not asked for again offline', async () => {
		const w = worker([], { onLine: false });
		const r = await settled(w.get(FILE));
		expect(r).toMatchObject({ said: { failed: 'TypeError' }, took: 0 });
		expect(w.fetch).toHaveBeenCalledOnce();
	});

	it('is not asked for again when the server did not answer the page either, until it answers something', async () => {
		const w = worker([lost, lost, good, lost, good]);
		w.store.set(`${ORIGIN}/studio/`, new Response('the stored page'));
		expect((await settled(w.get(`${ORIGIN}/studio/`, { mode: 'navigate' }))).said).toMatchObject({ text: 'the stored page' });
		expect(await settled(w.get(FILE))).toMatchObject({ said: { failed: 'TypeError' }, took: 0 });
		expect((await settled(w.get(`${ORIGIN}/_astro/b.22222222.js`))).said).toMatchObject({ status: 200 });
		expect((await settled(w.get(FILE))).said).toMatchObject({ status: 200 });
		expect(w.fetch).toHaveBeenCalledTimes(5);
	});

	it('is not asked for again once the page has given it up, before or during a wait', async () => {
		const gaveUp = worker([() => Promise.reject(new DOMException('gone', 'AbortError'))]);
		await settled(gaveUp.get(FILE));
		expect(gaveUp.fetch).toHaveBeenCalledOnce();
		const stop = new AbortController();
		const w = worker([lost]);
		const asked = w.get(FILE, { signal: stop.signal });
		await vi.advanceTimersByTimeAsync(50);
		stop.abort();
		await settled(asked);
		expect(w.fetch).toHaveBeenCalledOnce();
	});

	it('is not asked for again when the first try took more than 10 s to fail', async () => {
		const w = worker([() => new Promise((_ok, no) => setTimeout(() => no(new TypeError('timed out')), 11_000))]);
		await settled(w.get(FILE));
		expect(w.fetch).toHaveBeenCalledOnce();
	});
});
