// @vitest-environment node
// A page whose server takes the request and says nothing (docs/public/sw.js, PAGE_WAIT_MS): the saved Studio opens after 5 s if it
// can start from what is stored, and the late answer is neither shown nor stored, but one of another version ends that. In the real browsers:
// e2e/unanswered-page.spec.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runSw } from './sw-sandbox.test-helper';

const SITE = 'https://feybon.test';
const PAGE = `${SITE}/studio/`;
const A = 'aaaaaaaaaaaa';
const engineFile = (version: string, file: string) => `${SITE}/playground/v/${version}/${file}`;
const APP = `${SITE}/_astro/app.js`;
const STYLE = `${SITE}/_astro/page.css`;
const html = (version: string, app = '/_astro/app.js') => `<link href="/_astro/page.css"><script src="${app}"></script><script>base = '/playground/v/${version}/'</script>`;

/** A store that keeps its entries in order, as Cache Storage does. */
class Store {
	entries = new Map<string, string>();
	match = async (r: string | { url: string }, opts?: { ignoreSearch?: boolean }) => {
		const url = typeof r === 'string' ? new URL(r, SITE).href : r.url;
		const body = this.entries.get(url) ?? (opts?.ignoreSearch ? this.entries.get(url.split('?')[0]) : undefined);
		return body === undefined ? undefined : new Response(body);
	};
	/** Runs while the next entry is being written. */
	meanwhile?: () => Promise<void>;
	put = async (r: string | { url: string }, response: Response) => {
		const meanwhile = this.meanwhile;
		this.meanwhile = undefined;
		await meanwhile?.();
		this.entries.set(typeof r === 'string' ? r : r.url, await response.text());
	};
	keys = async () => [...this.entries.keys()].map((url) => ({ url }));
	delete = async (r: string | { url: string }) => this.entries.delete(typeof r === 'string' ? r : r.url);
}

/** A worker whose server answers a page only when `answer` or `fail` is called, and any other file at once. */
function worker() {
	const pages = new Store();
	const assets = new Store();
	const broken = { now: false };
	const gone = new Set<string>();
	const open = async (name: string) => (name.includes('pages') ? pages : assets);
	const match = async (r: string | { url: string }, opts?: { ignoreSearch?: boolean }) => {
		if (broken.now) throw new Error('the store cannot be read');
		return (await pages.match(r, opts)) ?? assets.match(r, opts);
	};
	let answer = (_body?: string, _status?: number) => {};
	let fail = () => {};
	const fetch = (r: string | { url: string }) => {
		if (typeof r === 'string') return Promise.resolve(new Response('fetched'));
		if (/_astro|\/v\//.test(r.url)) return Promise.resolve(new Response('', { status: gone.has(r.url) ? 404 : 200 }));
		return new Promise<Response>((resolve, reject) => {
			answer = (body = 'server', status = 200) => resolve(new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode(body)), c.close()) }), { status }));
			fail = () => reject(new TypeError('the line dropped'));
		});
	};
	const handlers = runSw({ open, keys: async () => ['feybon-v1-pages'], match }, fetch, { globals: { setTimeout: (...a: Parameters<typeof setTimeout>) => setTimeout(...a) } });
	const shown: string[] = [];
	return {
		pages: pages.entries,
		assets: assets.entries,
		broken,
		gone,
		/** Does this while the worker writes its next file. */
		whileWriting: (act: () => Promise<void>) => void (assets.meanwhile = act),
		/** The page in use asks for one of its files. */
		async file(url: string) {
			const waits: Promise<unknown>[] = [];
			const request = { url, method: 'GET', mode: 'cors', cache: 'default', headers: { has: () => false } };
			handlers.fetch({ request, respondWith: (p: Promise<Response>) => void waits.push(p), waitUntil: (p: Promise<unknown>) => void waits.push(p) });
			await waits[0];
			await Promise.all(waits);
		},
		shown,
		answer: (body?: string, status?: number) => answer(body, status),
		fail: () => fail(),
		open(url = PAGE) {
			const request = { url, method: 'GET', mode: 'navigate', cache: 'default', headers: { has: () => false } };
			handlers.fetch({ request, respondWith: (p: Promise<Response>) => void p.then(async (r) => shown.push(await r.text())), waitUntil: (p: Promise<unknown>) => void p });
		},
		/** The page says that it drew a slide. */
		async started(engine = A, files = ['/_astro/page.css', '/_astro/app.js', '/_astro/later.js']) {
			let done: Promise<unknown> = Promise.resolve();
			handlers.message({ data: { type: 'studio-started', engine, files }, source: { url: `${PAGE}?deck=a` }, waitUntil: (p: Promise<unknown>) => void (done = p) });
			await done;
		},
	};
}
/** One that holds the Studio whole: its page, its files, and the note of a start. */
async function saved() {
	const sw = worker();
	sw.pages.set(`${SITE}/offline/`, 'offline');
	sw.pages.set(PAGE, html(A));
	for (const url of [APP, STYLE, engineFile(A, 'engine.js')]) sw.assets.set(url, '');
	await sw.started();
	return sw;
}

describe('sw.js: a server that says nothing', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('opens the saved Studio after 5 s, not sooner', async () => {
		const sw = await saved();
		sw.open(`${PAGE}?deck=a`);
		await vi.advanceTimersByTimeAsync(4999);
		expect(sw.shown).toEqual([]);
		await vi.advanceTimersByTimeAsync(1);
		expect(sw.shown).toEqual([html(A)]);
	});

	it('throws the late answer away: not shown, not stored', async () => {
		const sw = await saved();
		sw.open();
		await vi.advanceTimersByTimeAsync(5000);
		sw.answer();
		await vi.advanceTimersByTimeAsync(0);
		expect(sw.shown).toEqual([html(A)]);
		expect(sw.pages.get(PAGE)).toBe(html(A));
	});

	it.each<[string, string]>([
		['another engine', html('bbbbbbbbbbbb')],
		['other scripts', html(A, '/_astro/app2.js')],
	])('opens an older version once: after a late answer with %s the next open waits for the server', async (_, newer) => {
		const sw = await saved();
		sw.open();
		await vi.advanceTimersByTimeAsync(6500);
		sw.answer(newer);
		await vi.advanceTimersByTimeAsync(0);
		await sw.started(); // the older page's own message can come after it
		sw.open();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(sw.shown).toEqual([html(A)]);
		sw.answer(newer);
		await vi.advanceTimersByTimeAsync(0);
		expect(sw.shown).toEqual([html(A), newer]);
	});

	it.each<[string, string, number]>([
		['the same version', html(A), 200],
		['an error page', 'down', 503],
	])('opens it after 5 s again when the late answer was %s', async (_, body, status) => {
		const sw = await saved();
		sw.open();
		await vi.advanceTimersByTimeAsync(6500);
		sw.answer(body, status);
		await vi.advanceTimersByTimeAsync(0);
		sw.open();
		await vi.advanceTimersByTimeAsync(5000);
		expect(sw.shown).toEqual([html(A), html(A)]);
	});

	it('takes an answer within 5 s, and stores it', async () => {
		const sw = await saved();
		sw.open();
		await vi.advanceTimersByTimeAsync(4900);
		sw.answer();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(sw.shown).toEqual(['server']);
		expect(sw.pages.get(PAGE)).toBe('server');
	});

	it('opens the offline page when the line drops in the end and nothing is saved, as before', async () => {
		const sw = worker();
		sw.pages.set(`${SITE}/offline/`, 'offline');
		sw.open();
		await vi.advanceTimersByTimeAsync(60_000);
		sw.fail();
		await vi.advanceTimersByTimeAsync(0);
		expect(sw.shown).toEqual(['offline']);
	});

	it.each<[string, (sw: Awaited<ReturnType<typeof saved>>) => unknown]>([
		['is not saved', (sw) => sw.pages.delete(PAGE)],
		['never drew a slide, because the visit ended first', (sw) => sw.assets.delete(engineFile(A, 'started/studio/'))],
		['was stored again as a newer page that has not started yet', (sw) => sw.pages.set(PAGE, html(A, '/_astro/app2.js'))],
		['lost an engine file', (sw) => sw.assets.delete(engineFile(A, 'engine.js'))],
		['lost a script', (sw) => sw.assets.delete(APP)],
		['cannot be read', (sw) => void (sw.broken.now = true)],
	])('keeps waiting for a Studio that %s, and shows the answer', async (_, change) => {
		const sw = await saved();
		change(sw);
		sw.open();
		await vi.advanceTimersByTimeAsync(120_000);
		expect(sw.shown).toEqual([]);
		sw.answer();
		await vi.advanceTimersByTimeAsync(0);
		expect(sw.shown).toEqual(['server']);
	});

	it('keeps waiting for the address the recovery opens, which is there to get the new page', async () => {
		const sw = await saved();
		sw.open(`${PAGE}?__fresh=1`);
		await vi.advanceTimersByTimeAsync(6500);
		sw.answer();
		await vi.advanceTimersByTimeAsync(0);
		expect(sw.shown).toEqual(['server']);
	});

	it('still opens it when only older versions were stored before its own files', async () => {
		const sw = await saved();
		const own = [...sw.assets];
		sw.assets.clear();
		sw.assets.set(engineFile('bbbbbbbbbbbb', 'palettes/old.css'), '');
		for (const [url, body] of own) sw.assets.set(url, body);
		sw.open();
		await vi.advanceTimersByTimeAsync(5000);
		expect(sw.shown).toEqual([html(A)]);
	});

	it('stores a style the browser had taken from its own cache when the page says it started (Firefox)', async () => {
		const sw = await saved();
		sw.assets.delete(STYLE);
		await sw.started();
		expect(sw.assets.get(STYLE)).toBe('fetched');
		sw.open();
		await vi.advanceTimersByTimeAsync(5000);
		expect(sw.shown).toEqual([html(A)]);
	});

	it('keeps waiting once the server no longer has a file of the page in use, so that its Reload brings the new one', async () => {
		const sw = await saved();
		const present = `${SITE}/_astro/present.js`;
		sw.gone.add(present);
		await sw.file(present);
		await sw.started(); // the page's own message can come after it
		sw.open();
		await vi.advanceTimersByTimeAsync(6500);
		sw.answer();
		await vi.advanceTimersByTimeAsync(0);
		expect(sw.shown).toEqual(['server']);
	});

	it('keeps waiting when that file is found gone while the page\'s own message is still being noted', async () => {
		const sw = await saved();
		const present = `${SITE}/_astro/present.js`;
		sw.gone.add(present);
		sw.assets.delete(engineFile(A, 'started/studio/'));
		sw.whileWriting(() => sw.file(present));
		await sw.started();
		for (const _ of ['the first Reload', 'the next one']) {
			sw.open();
			await vi.advanceTimersByTimeAsync(6500);
		}
		expect(sw.shown).toEqual([]);
	});

	it('keeps waiting when the server answered with an error page since', async () => {
		const sw = await saved();
		const present = `${SITE}/_astro/present.js`;
		sw.gone.add(present);
		await sw.file(present);
		sw.open();
		sw.answer('down', 503);
		await vi.advanceTimersByTimeAsync(0);
		await sw.started();
		sw.open();
		await vi.advanceTimersByTimeAsync(6500);
		expect(sw.shown).toEqual(['down']);
	});

	it('still opens it after a file that never existed: the dark half of a palette that has none', async () => {
		const sw = await saved();
		const dark = engineFile(A, 'palettes/a11y-deuteranopia-dark.css');
		sw.gone.add(dark);
		await sw.file(dark);
		sw.open();
		await vi.advanceTimersByTimeAsync(5000);
		expect(sw.shown).toEqual([html(A)]);
	});

	it('opens it again once the new version has come and started', async () => {
		const sw = await saved();
		const present = `${SITE}/_astro/present.js`;
		sw.gone.add(present);
		await sw.file(present);
		sw.open();
		sw.answer(html(A));
		await vi.advanceTimersByTimeAsync(0);
		await sw.started();
		sw.open();
		await vi.advanceTimersByTimeAsync(5000);
		expect(sw.shown).toEqual([html(A), html(A)]);
	});

	it.each<[string, string, string[] | undefined]>([
		['another engine', 'bbbbbbbbbbbb', undefined],
		['other scripts', A, ['/_astro/page.css', '/_astro/app2.js']],
	])('takes no note of a start from a page with %s than the saved one', async (_, engine, files) => {
		const sw = await saved();
		sw.assets.delete(engineFile(A, 'started/studio/'));
		await sw.started(engine, files);
		expect([...sw.assets.keys()].filter((url) => url.includes('/started/'))).toEqual([]);
	});
});
