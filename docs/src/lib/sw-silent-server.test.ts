// @vitest-environment node
// A page whose server takes the request and says nothing (docs/public/sw.js, PAGE_WAIT_MS): the saved copy opens after 5 s, and
// the late answer is neither shown nor stored. In the real browsers: e2e/unanswered-page.spec.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runSw } from './sw-sandbox.test-helper';

const PAGE = 'https://feybon.test/studio/';

const ENGINE = (version: string, file: string) => `https://feybon.test/playground/v/${version}/${file}`;
const SCRIPT = 'https://feybon.test/_astro/app.js';

/**
 * A worker with `saved` in its store and a server that answers only when `answer` or `fail` is called. A saved page is `html`,
 * and `files` are the stored scripts and engine files, oldest first.
 */
function worker(saved: string[], { html = '', files = [] as string[], broken = false } = {}) {
	const puts: string[] = [];
	const dropped = vi.fn();
	const match = async (r: string | { url: string }, opts?: { ignoreSearch?: boolean }) => {
		if (broken) throw new Error('the store cannot be read');
		const url = typeof r === 'string' ? r : r.url;
		const hit = saved.find((s) => s === url || (opts?.ignoreSearch && s === url.split('?')[0]));
		return hit && { from: `saved ${hit}`, clone: () => ({ text: async () => html }) };
	};
	const cache = { match, keys: async () => files.map((url) => ({ url })), put: async (r: { url: string } | string) => void puts.push(typeof r === 'string' ? r : r.url), delete: async () => false };
	let answer = () => {};
	let fail = () => {};
	const fetch = () =>
		new Promise((resolve, reject) => {
			answer = () => resolve({ ok: true, from: 'server', headers: new Headers(), body: { cancel: dropped }, clone: () => ({ ok: true, headers: new Headers() }) });
			fail = () => reject(new TypeError('the line dropped'));
		});
	const handlers = runSw({ open: async () => cache, keys: async () => ['feybon-v1-pages'], match }, fetch, { globals: { setTimeout: (...a: Parameters<typeof setTimeout>) => setTimeout(...a) } });
	const shown: unknown[] = [];
	const open = (url = PAGE) => {
		const request = { url, method: 'GET', mode: 'navigate', cache: 'default', headers: { has: () => false } };
		handlers.fetch({ request, respondWith: (p: Promise<{ from: string }>) => void p.then((r) => shown.push(r?.from)), waitUntil: () => {} });
	};
	return { open, shown, puts, dropped, answer: () => answer(), fail: () => fail() };
}

describe('sw.js: a server that says nothing', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('opens the saved page after 5 s, not sooner', async () => {
		const sw = worker([PAGE]);
		sw.open(`${PAGE}?deck=a`);
		await vi.advanceTimersByTimeAsync(4999);
		expect(sw.shown).toEqual([]);
		await vi.advanceTimersByTimeAsync(1);
		expect(sw.shown).toEqual([`saved ${PAGE}`]);
	});

	it('throws the late answer away: not shown, not stored', async () => {
		const sw = worker([PAGE]);
		sw.open();
		await vi.advanceTimersByTimeAsync(5000);
		sw.answer();
		await vi.advanceTimersByTimeAsync(0);
		expect(sw.shown).toEqual([`saved ${PAGE}`]);
		expect(sw.puts).toEqual([]);
		expect(sw.dropped).toHaveBeenCalledOnce();
	});

	it('takes an answer within 5 s, and stores it', async () => {
		const sw = worker([PAGE]);
		sw.open();
		await vi.advanceTimersByTimeAsync(4900);
		sw.answer();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(sw.shown).toEqual(['server']);
		expect(sw.puts).toEqual([PAGE]);
	});

	it('keeps waiting for a page that is not saved, then shows and stores the answer', async () => {
		const sw = worker(['/offline/']);
		sw.open();
		await vi.advanceTimersByTimeAsync(120_000);
		expect(sw.shown).toEqual([]);
		sw.answer();
		await vi.advanceTimersByTimeAsync(0);
		expect(sw.shown).toEqual(['server']);
		expect(sw.puts).toEqual([PAGE]);
	});

	const PAGE_OF_A = `<script src="/_astro/app.js"></script><script>base = '/playground/v/aaaaaaaaaaaa'; "/playground/v/aaaaaaaaaaaa/engine.js"</script>`;
	it.each([
		['all its files are stored', [SCRIPT, ENGINE('aaaaaaaaaaaa', 'engine.js')], true],
		['only older versions were stored before them', [SCRIPT, ENGINE('bbbbbbbbbbbb', 'palettes/old.css'), ENGINE('aaaaaaaaaaaa', 'engine.js')], true],
		['a newer version was stored after them and may have evicted some', [SCRIPT, ENGINE('aaaaaaaaaaaa', 'palettes/a.css'), ENGINE('bbbbbbbbbbbb', 'engine.js')], false],
		['a file of its own came after the newer version', [SCRIPT, ENGINE('aaaaaaaaaaaa', 'palettes/a.css'), ENGINE('bbbbbbbbbbbb', 'engine.js'), ENGINE('aaaaaaaaaaaa', 'palettes/b.css')], false],
		['its engine is not stored', [SCRIPT], false],
		['a script it names is not stored', [ENGINE('aaaaaaaaaaaa', 'engine.js')], false],
	])('a saved page when %s: opens or keeps waiting for the new one', async (_, files, opens) => {
		const sw = worker([PAGE], { html: PAGE_OF_A, files });
		sw.open();
		await vi.advanceTimersByTimeAsync(6500);
		expect(sw.shown).toEqual(opens ? [`saved ${PAGE}`] : []);
		sw.answer();
		await vi.advanceTimersByTimeAsync(0);
		expect(sw.shown).toEqual([opens ? `saved ${PAGE}` : 'server']);
	});

	it('never opens the saved page for the recovery, which wants the new one', async () => {
		const sw = worker([PAGE]);
		sw.open(`${PAGE}?__fresh=1`);
		await vi.advanceTimersByTimeAsync(6500);
		sw.answer();
		await vi.advanceTimersByTimeAsync(0);
		expect(sw.shown).toEqual(['server']);
	});

	it('shows the answer when the store cannot be read', async () => {
		const sw = worker([PAGE], { broken: true });
		sw.open();
		await vi.advanceTimersByTimeAsync(6500);
		sw.answer();
		await vi.advanceTimersByTimeAsync(0);
		expect(sw.shown).toEqual(['server']);
	});

	it('opens the offline page when the line drops in the end, as before', async () => {
		const sw = worker(['/offline/']);
		sw.open();
		await vi.advanceTimersByTimeAsync(60_000);
		sw.fail();
		await vi.advanceTimersByTimeAsync(0);
		expect(sw.shown).toEqual(['saved /offline/']);
	});
});
