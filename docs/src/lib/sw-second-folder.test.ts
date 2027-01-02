// @vitest-environment node
// The engine's second folder, `/playground/r<n>/v/<hash>/…` (docs/public/sw.js `SECOND_FOLDER`, engine-module.ts).

import { describe, expect, it } from 'vitest';
import { runSw } from './sw-sandbox.test-helper';

const ORIGIN = 'https://feybon.test';
const PLAIN = `${ORIGIN}/playground/v/0123abcd/esm/chunk-AAAA1111.js`;
const SECOND = PLAIN.replace('/v/', '/r1/v/');

function worker(stored: boolean, network: () => Promise<Response>) {
	const puts: string[] = [];
	const asked: string[] = [];
	const urlOf = (r: string | { url: string }) => (typeof r === 'string' ? r : r.url);
	const cache = {
		match: async (r: string) => (stored && urlOf(r) === PLAIN ? new Response('stored', { headers: { 'content-type': 'text/javascript' } }) : undefined),
		keys: async () => [],
		put: async (r: string) => void puts.push(urlOf(r)),
		delete: async () => false,
	};
	const fetch = (r: string | { url: string }) => {
		asked.push(urlOf(r));
		return network();
	};
	const handlers = runSw({ open: async () => cache, keys: async () => ['feybon-v1-assets'], match: cache.match }, fetch, { origin: ORIGIN, globals: { Response } });
	const waits: Promise<unknown>[] = [];
	const ask = async (url: string) => {
		let answer: Promise<Response> | undefined;
		handlers.fetch({ request: { url, method: 'GET', mode: 'cors', cache: 'default', headers: { has: () => false } }, respondWith: (p: Promise<Response>) => (answer = p), waitUntil: (p: Promise<unknown>) => waits.push(p) });
		const got = await answer;
		await Promise.all(waits);
		return got;
	};
	return { ask, puts, asked };
}
const script = (body: string, type = 'text/javascript', status = 200) => async () => new Response(body, { status, headers: { 'content-type': type } });
const offline = async () => { throw new TypeError('offline'); };

describe("sw.js: the engine's second folder", () => {
	it('answers from the stored plain copy, without the network', async () => {
		const sw = worker(true, offline);
		const got = await sw.ask(SECOND);
		expect(await got?.text()).toBe('stored');
		expect(got?.headers.get('content-type')).toBe('text/javascript');
		expect(sw.asked).toEqual([]);
		expect(sw.puts).toEqual([]);
	});

	it('gives an answer that names no address, so the imports in it stay in the second folder', async () => {
		expect((await worker(true, offline).ask(SECOND))?.url).toBe('');
	});

	it('asks the network for the plain address when no copy is stored, and stores it there alone', async () => {
		const sw = worker(false, script('network'));
		expect(await (await sw.ask(SECOND))?.text()).toBe('network');
		expect(sw.asked).toEqual([PLAIN]);
		expect(sw.puts).toEqual([PLAIN]);
	});

	it('passes a missing file on as missing, and stores neither that nor a page some network answered with', async () => {
		const gone = worker(false, script('no', 'text/plain', 404));
		expect((await gone.ask(SECOND))?.status).toBe(404);
		expect(gone.puts).toEqual([]);
		const portal = worker(false, script('<html>', 'text/html'));
		await portal.ask(SECOND);
		expect(portal.puts).toEqual([]);
	});

	it("passes the running engine's own files on, so a chart joins that engine, and loads the rest anew", async () => {
		const list = JSON.stringify({ entries: { 'engine.js': ['chunk-AAAA1111.js'], 'chart-bar.js': ['chunk-AAAA1111.js', 'chunk-BBBB2222.js'] } });
		const sw = worker(false, async () => new Response(list, { headers: { 'content-type': 'application/json' } }));
		const text = async (folder: string, file: string) => (await sw.ask(PLAIN.replace('/v/', `/${folder}/v/`).replace('chunk-AAAA1111.js', file)))?.text();
		expect(await text('r2e0', 'chunk-AAAA1111.js')).toBe('export * from "/playground/v/0123abcd/esm/chunk-AAAA1111.js";');
		expect(await text('r2e1', 'chunk-AAAA1111.js')).toBe('export * from "/playground/r1/v/0123abcd/esm/chunk-AAAA1111.js";');
		expect(await text('r2e1', 'chunk-BBBB2222.js')).toBe(list);
		expect(sw.asked.at(-1)).toBe(PLAIN.replace('AAAA1111', 'BBBB2222'));
	});

	it('fails when there is neither a copy nor a network', async () => {
		await expect(worker(false, offline).ask(SECOND)).rejects.toThrow('offline');
	});
});
