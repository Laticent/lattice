import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FRESH_PARAM, installStaleDeployRecovery } from './stale-deploy-recovery.js';

const ORIGIN = 'https://feybon.com';
const STALE_CHUNK = '/_astro/StudioIsland.OLDHASH1.js';

/** `blocked`: a browser that refuses storage throws on a read. */
const fakeStorage = (store: Map<string, string>, blocked?: boolean) => ({
	getItem: (k: string) => {
		if (blocked) throw new Error('SecurityError');
		return store.get(k) ?? null;
	},
	setItem: (k: string, v: string) => store.set(k, v),
});

function fakeWindow(
	opts: { href?: string; hydrated?: boolean; freshHtml?: string; online?: boolean; lastSwap?: number; noStorage?: boolean; redirected?: boolean } = {},
) {
	const store = new Map<string, string>();
	if (opts.lastSwap) store.set(`feybon:stale-deploy-swap:/studio/${STALE_CHUNK}`, String(opts.lastSwap));
	let observe: ((records: unknown[]) => void) | null = null;
	class FakeObserver {
		constructor(cb: (records: unknown[]) => void) {
			observe = cb;
		}
		observe() {}
		takeRecords() {
			return [];
		}
		disconnect() {}
	}
	let onError: ((ev: unknown) => void) | null = null;
	const island = {
		getAttribute: () => STALE_CHUNK,
		hasAttribute: (n: string) => n === 'ssr' && !opts.hydrated,
	};
	const fetch = vi.fn((url: string, _init?: RequestInit) =>
		Promise.resolve({ ok: true, redirected: !!opts.redirected, text: () => Promise.resolve(url.includes(FRESH_PARAM) ? (opts.freshHtml ?? '') : '') }),
	);
	const win = {
		document: { readyState: 'loading', documentElement: { setAttribute: vi.fn() }, addEventListener: () => {}, querySelectorAll: () => [island] },
		MutationObserver: FakeObserver,
		location: { href: opts.href ?? `${ORIGIN}/studio/`, origin: ORIGIN, replace: vi.fn() },
		history: { state: null, replaceState: vi.fn() },
		navigator: { onLine: opts.online ?? true },
		sessionStorage: fakeStorage(store, opts.noStorage),
		fetch,
		addEventListener: (type: string, fn: (ev: unknown) => void, capture: boolean) => {
			if (type === 'error' && capture) onError = fn;
		},
	};
	// `parsed: false` is an element the page's scripts added after parsing (Vite's preload helper).
	const fail = (tag: string, attr: string, url: string, parsed = true) => {
		const el = { tagName: tag, getAttribute: (n: string) => (n === attr ? url : null) };
		if (parsed) observe?.([{ addedNodes: [el] }]);
		onError?.({ target: el });
	};
	// For a "nothing happens" check: the recovery's whole chain is promises on a fake fetch that answers at once (no timer), so one
	// macrotask turn drains it, and nothing it would do is left pending. A swap is awaited on its own signal (`swapped`).
	const settle = () => new Promise((r) => setTimeout(r, 0)); // flaky-ok: a 0 ms turn, not a duration: it drains a promise-only chain with no exposed end, for absence checks
	const swapped = () => vi.waitFor(() => expect(win.location.replace).toHaveBeenCalled(), { timeout: 10_000, interval: 1 });
	const lazy = (markers?: unknown) => (win as unknown as { __feybonStaleDeploy: (m?: unknown) => Promise<boolean> }).__feybonStaleDeploy(markers);
	return { win, fetch, store, fail, settle, swapped, lazy };
}

const FRESH_PAGE = '<link rel="modulepreload" href="/_astro/StudioIsland.NEWHASH2.js">';

describe('installStaleDeployRecovery', () => {
	it('swaps onto the fresh page when a boot chunk 404s and the live page no longer names it', async () => {
		const f = fakeWindow({ freshHtml: FRESH_PAGE });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		f.fail('LINK', 'href', STALE_CHUNK);
		await f.swapped();
		expect(f.fetch).toHaveBeenCalledTimes(2);
		expect(f.fetch.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
		expect(f.fetch.mock.calls[1]).toEqual(['/studio/', expect.objectContaining({ cache: 'reload' })]);
		expect(f.win.location.replace).toHaveBeenCalledOnce();
		expect(f.win.location.replace.mock.calls[0][0]).toMatch(/^\/studio\/\?__fresh=\d+$/);
		expect(f.store.get(`feybon:stale-deploy-swap:/studio/${STALE_CHUNK}`)).toBeTruthy();
	});

	it('does not swap when the live page still names the missing chunk (broken deploy, not a stale page)', async () => {
		const f = fakeWindow({ freshHtml: `<link rel="modulepreload" href="${STALE_CHUNK}">` });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		f.fail('SCRIPT', 'src', STALE_CHUNK);
		await f.settle();
		expect(f.fetch).toHaveBeenCalledOnce();
		expect(f.win.location.replace).not.toHaveBeenCalled();
	});

	it('leaves a failure after hydration to chunk-load.ts', async () => {
		const f = fakeWindow({ hydrated: true, freshHtml: FRESH_PAGE });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		f.fail('LINK', 'href', STALE_CHUNK);
		await f.settle();
		expect(f.fetch).not.toHaveBeenCalled();
	});

	it('ignores other origins, non-chunk assets, and an offline visitor', async () => {
		const f = fakeWindow({ freshHtml: FRESH_PAGE });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		f.fail('SCRIPT', 'src', 'https://cdn.example.com/_astro/x.js');
		f.fail('LINK', 'href', '/_astro/outfit-300.abc.woff2');
		f.fail('LINK', 'href', '/playground/v/0123456789ab/feybon-playground.js');
		f.fail('IMG', 'src', STALE_CHUNK);
		await f.settle();
		expect(f.fetch).not.toHaveBeenCalled();

		const off = fakeWindow({ online: false, freshHtml: FRESH_PAGE });
		installStaleDeployRecovery(off.win as unknown as Window, { island: 'StudioIsland' });
		off.fail('LINK', 'href', STALE_CHUNK);
		await off.settle();
		expect(off.fetch).not.toHaveBeenCalled();
	});

	it('swaps at most once a minute per tab, so it cannot loop', async () => {
		const f = fakeWindow({ freshHtml: FRESH_PAGE, lastSwap: Date.now() - 5000 });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		f.fail('LINK', 'href', STALE_CHUNK);
		await f.settle();
		expect(f.fetch).not.toHaveBeenCalled();
	});

	it('ignores a preload the page added at run time, which the HTML never named', async () => {
		const f = fakeWindow({ freshHtml: FRESH_PAGE });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		f.fail('LINK', 'href', '/_astro/lazy-panel.ABC.js', false);
		await f.settle();
		expect(f.fetch).not.toHaveBeenCalled();
	});

	it('keys the guard by page and chunk, so a Playground swap never blocks the Studio', async () => {
		const f = fakeWindow({ freshHtml: FRESH_PAGE });
		f.store.set('feybon:stale-deploy-swap:/playground//_astro/PlaygroundIsland.OLD.js', String(Date.now()));
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		f.fail('LINK', 'href', STALE_CHUNK);
		await f.swapped();
		expect(f.win.location.replace).toHaveBeenCalledOnce();
	});

	it('never swaps without sessionStorage, since nothing could stop a loop', async () => {
		const f = fakeWindow({ freshHtml: FRESH_PAGE, noStorage: true });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		f.fail('LINK', 'href', STALE_CHUNK);
		await f.settle();
		expect(f.fetch).not.toHaveBeenCalled();
	});

	it('strips its own parameter on boot and keeps the others', () => {
		const f = fakeWindow({ href: `${ORIGIN}/studio/?new=1&${FRESH_PARAM}=123#s2` });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		expect(f.win.history.replaceState).toHaveBeenCalledWith(null, '', '/studio/?new=1#s2');
	});

	it('runs from its own source text, as the Astro component inlines it', async () => {
		const f = fakeWindow({ freshHtml: FRESH_PAGE });
		new Function('window', `(${installStaleDeployRecovery.toString()})(window, {"island":"StudioIsland"});`)(f.win);
		f.fail('LINK', 'href', STALE_CHUNK);
		await f.swapped();
		expect(f.win.location.replace).toHaveBeenCalledOnce();
	});
});

// AFTER HYDRATION: a lazy load (a chart kernel, a panel) failed in a tab that is already up.
describe('__feybonStaleDeploy (the post-hydration hook)', () => {
	const ENGINE = '/playground/v/0123456789ab/';
	const LIVE_SAME = `<link rel="modulepreload" href="${STALE_CHUNK}"><script>var base="${ENGINE}"</script>`;

	it('swaps when the live page no longer names the engine directory this tab loaded from', async () => {
		const f = fakeWindow({ hydrated: true, freshHtml: `<link rel="modulepreload" href="${STALE_CHUNK}"><script>var base="/playground/v/fedcba987654/"</script>` });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		await expect(f.lazy([ENGINE])).resolves.toBe(true);
		await f.swapped();
		expect(f.fetch.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
		expect(f.win.document.documentElement.setAttribute).toHaveBeenCalledWith('data-stale-deploy', 'swapping');
		expect(f.fetch.mock.calls[1]).toEqual(['/studio/', expect.objectContaining({ cache: 'reload' })]);
		expect(f.win.location.replace.mock.calls[0][0]).toMatch(/^\/studio\/\?__fresh=\d+$/);
	});

	it('swaps when the live page no longer names this page’s island bundle', async () => {
		const f = fakeWindow({ hydrated: true, freshHtml: `${FRESH_PAGE}<script>var base="${ENGINE}"</script>` });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		await expect(f.lazy([ENGINE])).resolves.toBe(true);
		await f.swapped();
	});

	it('answers false and stays when the live page still names everything (the failure is the network’s)', async () => {
		const f = fakeWindow({ hydrated: true, freshHtml: LIVE_SAME });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		await expect(f.lazy([ENGINE])).resolves.toBe(false);
		expect(f.fetch).toHaveBeenCalledOnce();
		expect(f.win.location.replace).not.toHaveBeenCalled();
		expect(f.win.document.documentElement.setAttribute).toHaveBeenCalledWith('data-stale-deploy', 'current');
	});

	it('answers false without asking when offline, with no answer, or a minute after its last swap', async () => {
		const off = fakeWindow({ hydrated: true, online: false, freshHtml: FRESH_PAGE });
		installStaleDeployRecovery(off.win as unknown as Window, { island: 'StudioIsland' });
		await expect(off.lazy([ENGINE])).resolves.toBe(false);
		expect(off.fetch).not.toHaveBeenCalled();

		const empty = fakeWindow({ hydrated: true, freshHtml: '' });
		installStaleDeployRecovery(empty.win as unknown as Window, { island: 'StudioIsland' });
		await expect(empty.lazy([ENGINE])).resolves.toBe(false);
		expect(empty.win.location.replace).not.toHaveBeenCalled();

		const recent = fakeWindow({ hydrated: true, freshHtml: FRESH_PAGE });
		recent.store.set('feybon:stale-deploy-swap:/studio/#lazy', String(Date.now() - 5000));
		installStaleDeployRecovery(recent.win as unknown as Window, { island: 'StudioIsland' });
		await expect(recent.lazy([ENGINE])).resolves.toBe(false);
		expect(recent.fetch).not.toHaveBeenCalled();
	});

	it('never swaps without sessionStorage, and ignores a marker that is not a same-origin path', async () => {
		const f = fakeWindow({ hydrated: true, noStorage: true, freshHtml: FRESH_PAGE });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		await expect(f.lazy([ENGINE])).resolves.toBe(false);
		expect(f.fetch).not.toHaveBeenCalled();

		const g = fakeWindow({ hydrated: true, freshHtml: LIVE_SAME });
		installStaleDeployRecovery(g.win as unknown as Window, { island: 'StudioIsland' });
		await expect(g.lazy(['https://cdn.example.com/x/', 42, ENGINE])).resolves.toBe(false);
		expect(g.win.location.replace).not.toHaveBeenCalled();
	});

	it('runs from its own source text, as the Astro component inlines it', async () => {
		const f = fakeWindow({ hydrated: true, freshHtml: FRESH_PAGE });
		new Function('window', `(${installStaleDeployRecovery.toString()})(window, {"island":"StudioIsland"});`)(f.win);
		await expect(f.lazy([ENGINE])).resolves.toBe(true);
		await f.swapped();
	});

	it('never swaps onto a page that is not this app: a captive portal’s sign-in page, or a redirect', async () => {
		const portal = fakeWindow({ hydrated: true, freshHtml: '<title>Sign in to Train Wi-Fi</title><form action="/login"></form>' });
		installStaleDeployRecovery(portal.win as unknown as Window, { island: 'StudioIsland' });
		await expect(portal.lazy([ENGINE])).resolves.toBe(false);
		expect(portal.win.location.replace).not.toHaveBeenCalled();

		const moved = fakeWindow({ hydrated: true, redirected: true, freshHtml: FRESH_PAGE });
		installStaleDeployRecovery(moved.win as unknown as Window, { island: 'StudioIsland' });
		await expect(moved.lazy([ENGINE])).resolves.toBe(false);
		expect(moved.win.location.replace).not.toHaveBeenCalled();
	});

	it('asks one probe at a time, and a "current" answer holds for a minute, so each edit does not fetch the page again', async () => {
		const f = fakeWindow({ hydrated: true, freshHtml: LIVE_SAME });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		const [a, b] = [f.lazy([ENGINE]), f.lazy([ENGINE])];
		await expect(a).resolves.toBe(false);
		await expect(b).resolves.toBe(false);
		expect(f.fetch).toHaveBeenCalledOnce();
		await expect(f.lazy([ENGINE])).resolves.toBe(false);
		expect(f.fetch).toHaveBeenCalledOnce();
	});

	it('swaps only after the app’s beforeSwap settles, and not at all when it rejects', async () => {
		let release!: () => void;
		const f = fakeWindow({ hydrated: true, freshHtml: FRESH_PAGE });
		installStaleDeployRecovery(f.win as unknown as Window, { island: 'StudioIsland' });
		const swapping = (f.win as unknown as { __feybonStaleDeploy: (m: string[], b: () => Promise<void>) => Promise<boolean> }).__feybonStaleDeploy(
			[ENGINE],
			() => new Promise<void>((r) => (release = r)),
		);
		await vi.waitFor(() => expect(release).toBeTypeOf('function'), { timeout: 10_000, interval: 1 });
		expect(f.win.location.replace).not.toHaveBeenCalled();
		release();
		await expect(swapping).resolves.toBe(true);
		expect(f.win.location.replace).toHaveBeenCalledOnce();

		const g = fakeWindow({ hydrated: true, freshHtml: FRESH_PAGE });
		installStaleDeployRecovery(g.win as unknown as Window, { island: 'StudioIsland' });
		const refused = (g.win as unknown as { __feybonStaleDeploy: (m: string[], b: () => Promise<void>) => Promise<boolean> }).__feybonStaleDeploy(
			[ENGINE],
			() => Promise.reject(new Error('the vault did not settle')),
		);
		await expect(refused).resolves.toBe(false);
		expect(g.win.location.replace).not.toHaveBeenCalled();
	});
});

// WHEN THE START FAILED (#4651): the page is the new one, and one of its scripts is not on the host yet.
describe('waitForStart', () => {
	const MAIN = '/_astro/StudioIsland.NEW.js';
	const FILES = [MAIN, '/_astro/client.R.js', '/_astro/dep.D.js'];
	const NOT_LOADED = 'Failed to fetch dynamically imported module: https://feybon.com/_astro/StudioIsland.NEW.js';

	function failedStart(opts: { missing?: string[]; html?: string | null; online?: boolean; noStorage?: boolean; type?: string } = {}) {
		const store = new Map<string, string>();
		const missing = new Set(opts.missing ?? []);
		const site = { main: MAIN, html: opts.html === undefined ? `<astro-island component-url="${MAIN}">` : opts.html };
		const island = { getAttribute: (n: string) => (n === 'renderer-url' ? FILES[1] : site.main), hasAttribute: () => true };
		const fetch = vi.fn((url: string, _init?: RequestInit) => {
			if (url.includes(FRESH_PARAM)) return site.html === null ? Promise.reject(new TypeError('no network')) : Promise.resolve({ ok: true, redirected: false, text: () => Promise.resolve(site.html) });
			return Promise.resolve({ ok: !missing.has(url), blob: () => Promise.resolve({}), headers: new Headers({ 'content-type': opts.type ?? 'text/javascript' }) });
		});
		const listeners: Record<string, (ev: unknown) => void> = {};
		const setAttribute = vi.fn();
		const replace = vi.fn();
		const win = {
			document: {
				readyState: 'complete',
				documentElement: { setAttribute },
				querySelectorAll: (q: string) => (q.startsWith('link') ? [MAIN, FILES[2]].map((f) => ({ getAttribute: () => f })) : [island]),
			},
			location: { href: `${ORIGIN}/studio/?new=1#s2`, origin: ORIGIN, replace },
			navigator: { onLine: opts.online ?? true },
			sessionStorage: fakeStorage(store, opts.noStorage),
			setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
			fetch,
			addEventListener: (type: string, fn: (ev: unknown) => void) => (listeners[type] = fn),
		};
		const install = (waitForStart = true) => installStaleDeployRecovery(win as unknown as Window, { island: 'StudioIsland', waitForStart });
		const fail = (message = NOT_LOADED, target: unknown = island) => listeners['astro:hydration-error']?.({ target, detail: { error: new TypeError(message) } });
		const times = (file: string) => fetch.mock.calls.filter(([u]) => u === file).length;
		const states = () => setAttribute.mock.calls.filter(([n]) => n === 'data-start-wait').map(([, v]) => v);
		return { win: win as unknown as Window & { __feybonStaleDeploy?: (markers: string[]) => Promise<boolean> }, install, fail, fetch, times, replace, missing, site, states, listeners };
	}

	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('asks again only for the files still missing, then loads the page anew once', async () => {
		const f = failedStart({ missing: [MAIN] });
		f.install();
		f.fail();
		await vi.advanceTimersByTimeAsync(6500);
		expect(FILES.map(f.times)).toEqual([3, 1, 1]);
		expect(f.fetch.mock.calls.filter(([u]) => u === MAIN).map(([, init]) => init?.cache)).toEqual(['default', 'no-cache', 'no-cache']);
		expect(f.replace).not.toHaveBeenCalled();
		f.missing.clear();
		await vi.advanceTimersByTimeAsync(3000);
		expect(f.replace).toHaveBeenCalledOnce();
		expect(f.replace.mock.calls[0][0]).toMatch(/^\/studio\/\?new=1&__fresh=\d+#s2$/);
		await vi.advanceTimersByTimeAsync(120_000);
		expect(f.replace).toHaveBeenCalledOnce();
		// The page it had was the right one: no second fetch of it, which would only delay the move.
		expect(f.fetch.mock.calls.some(([, init]) => init?.cache === 'reload')).toBe(false);
	});

	const OTHER = '<script src="/_astro/StudioIsland.OTHER.js"></script><script src="/_astro/other.O.js"></script>';
	const OWN = `<astro-island component-url="${MAIN}">`;

	it('stays while the server answers with one build and then the other, and starts anew once its own page answers', async () => {
		const f = failedStart({ missing: [MAIN], html: OTHER });
		f.install();
		f.fail();
		for (const html of [OTHER, OWN, OTHER, OTHER, OWN]) {
			f.site.html = html;
			await vi.advanceTimersByTimeAsync(3000);
		}
		expect(f.replace).not.toHaveBeenCalled();
		f.missing.clear();
		await vi.advanceTimersByTimeAsync(3000);
		expect(f.replace).toHaveBeenCalledOnce();
	});

	it('moves to another build after three looks in a row that found it, once its files are here', async () => {
		const f = failedStart({ missing: [MAIN, '/_astro/other.O.js'], html: OTHER });
		f.install();
		f.fail();
		await vi.advanceTimersByTimeAsync(12_500);
		expect(f.replace).not.toHaveBeenCalled();
		expect(f.times('/_astro/other.O.js')).toBe(3);
		f.missing.delete('/_astro/other.O.js');
		await vi.advanceTimersByTimeAsync(3000);
		expect(f.replace).toHaveBeenCalledOnce();
	});

	it('asks for longer before each further move, and moves five times in an hour at most', async () => {
		const f = failedStart({ missing: [MAIN], html: OTHER });
		const waits: number[] = [];
		for (let n = 1; n <= 5; n++) {
			f.install(); // the move landed on the old page again
			f.fail();
			let looks = 0;
			for (await vi.advanceTimersByTimeAsync(100); f.replace.mock.calls.length < n && looks < 20; looks++) await vi.advanceTimersByTimeAsync(3000);
			waits.push(looks);
		}
		expect(waits).toEqual([2, 4, 6, 8, 10]);
		f.install();
		f.fail();
		await vi.advanceTimersByTimeAsync(400_000);
		expect(f.replace).toHaveBeenCalledTimes(5);
	});

	describe('a part that did not load, after the start', () => {
		const PART = '/_astro/Editor.OLD.js';
		const part = (f: ReturnType<typeof failedStart>, words = `Failed to fetch dynamically imported module: https://feybon.studio${PART}`) => (f.win as unknown as { __feybonPartFailed: (words: string) => void }).__feybonPartFailed(words);

		it('leaves the old page for the new one, after 3 s on the card', async () => {
			const f = failedStart({ missing: [PART], html: OTHER });
			f.install();
			part(f);
			await vi.advanceTimersByTimeAsync(2900);
			expect(f.fetch).not.toHaveBeenCalled();
			await vi.advanceTimersByTimeAsync(6500);
			expect(f.replace).toHaveBeenCalledOnce();
		});

		it('loads this build anew once the file is there, and not before', async () => {
			const f = failedStart({ missing: [PART] });
			f.install();
			part(f);
			await vi.advanceTimersByTimeAsync(120_000);
			expect(f.replace).not.toHaveBeenCalled();
			f.missing.clear();
			await vi.advanceTimersByTimeAsync(30_000);
			expect(f.replace).toHaveBeenCalledOnce();
		});

		it('loads this build anew once in an hour when the browser does not name the file', async () => {
			const f = failedStart();
			f.install();
			part(f, 'Importing a module script failed.');
			await vi.advanceTimersByTimeAsync(3100);
			expect(f.replace).toHaveBeenCalledOnce();
			f.install();
			part(f, 'Importing a module script failed.');
			await vi.advanceTimersByTimeAsync(300_000);
			expect(f.replace).toHaveBeenCalledOnce();
		});

		it('asks for nothing while offline, and goes on when the network is back', async () => {
			const f = failedStart({ online: false });
			f.install();
			part(f);
			await vi.advanceTimersByTimeAsync(1_200_000);
			expect(f.fetch).not.toHaveBeenCalled();
			expect(f.replace).not.toHaveBeenCalled();
			(f.win.navigator as { onLine: boolean }).onLine = true;
			await vi.advanceTimersByTimeAsync(3000);
			expect(f.replace).toHaveBeenCalledOnce();
		});
	});

	it('waits again when the next page in the tab is another build', async () => {
		const f = failedStart();
		f.install();
		f.fail();
		await vi.advanceTimersByTimeAsync(100);
		expect(f.replace).toHaveBeenCalledOnce();
		f.site.main = '/_astro/StudioIsland.OTHER.js';
		f.site.html = `<astro-island component-url="${f.site.main}">`;
		f.install(); // the next page, same tab
		f.fail();
		await vi.advanceTimersByTimeAsync(100);
		expect(f.replace).toHaveBeenCalledTimes(2);
	});

	it('leaves once when two checks both find a reason to', async () => {
		const f = failedStart();
		f.install();
		f.fail();
		const lazy = f.win.__feybonStaleDeploy?.(['/playground/v/OLD/']);
		await vi.advanceTimersByTimeAsync(100);
		expect(await lazy).toBe(true);
		expect(f.replace).toHaveBeenCalledOnce();
	});

	it('asks less often after a minute when a file never comes, and stops after ten', async () => {
		const f = failedStart({ missing: [MAIN] });
		f.install();
		f.fail();
		await vi.advanceTimersByTimeAsync(60_500);
		expect(f.times(MAIN)).toBe(21);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(f.times(MAIN)).toBe(23);
		expect(f.states()).toEqual(['waiting']);
		await vi.advanceTimersByTimeAsync(500_000);
		expect(f.states()).toEqual(['waiting', 'stopped']);
		const asked = f.fetch.mock.calls.length;
		await vi.advanceTimersByTimeAsync(600_000);
		expect(f.fetch.mock.calls.length).toBe(asked);
		expect(f.replace).not.toHaveBeenCalled();
	});

	it('counts an answer that is not JavaScript as missing', async () => {
		const f = failedStart({ type: 'text/html' });
		f.install();
		f.fail();
		await vi.advanceTimersByTimeAsync(66_000);
		expect(f.replace).not.toHaveBeenCalled();
	});

	it('waits for the server’s own answer about the page, however many files are here', async () => {
		const f = failedStart({ html: null });
		f.install();
		f.fail();
		await vi.advanceTimersByTimeAsync(9500);
		expect(f.replace).not.toHaveBeenCalled();
		expect(f.fetch.mock.calls.filter(([u]) => u.includes(FRESH_PARAM)).every(([, init]) => init?.cache === 'no-store')).toBe(true);
		f.site.html = `<astro-island component-url="${MAIN}">`;
		await vi.advanceTimersByTimeAsync(3000);
		expect(f.replace).toHaveBeenCalledOnce();
	});

	it('looks once more after a sleep longer than the minute', async () => {
		const f = failedStart({ missing: [MAIN] });
		f.install();
		f.fail();
		await vi.advanceTimersByTimeAsync(100);
		vi.setSystemTime(Date.now() + 3_600_000);
		f.missing.clear();
		await vi.advanceTimersByTimeAsync(3000);
		expect(f.replace).toHaveBeenCalledOnce();
	});

	it('at the end, moves off a page that turns out to be an old one', async () => {
		const f = failedStart({ missing: [MAIN] });
		f.install();
		f.fail();
		await vi.advanceTimersByTimeAsync(30_000);
		f.site.html = '<astro-island component-url="/_astro/StudioIsland.NEWER.js">';
		expect(f.replace).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(36_000);
		expect(f.replace).toHaveBeenCalledOnce();
	});

	it('does not load the same build again within an hour of a reload that did not help, but still takes a new one', async () => {
		const f = failedStart();
		f.install();
		f.fail();
		await vi.advanceTimersByTimeAsync(100);
		expect(f.replace).toHaveBeenCalledOnce();
		f.install(); // the next page, same tab
		f.fail();
		await vi.advanceTimersByTimeAsync(120_000);
		expect(f.replace).toHaveBeenCalledOnce();
		f.site.html = OTHER;
		await vi.advanceTimersByTimeAsync(91_000);
		expect(f.replace).toHaveBeenCalledTimes(2);
	});

	it('a release that never works reloads once in the two hours after it, whichever way it fails', async () => {
		const f = failedStart();
		const part = () => (f.win as unknown as { __feybonPartFailed: (words: string) => void }).__feybonPartFailed('Importing a module script failed.');
		f.install();
		f.fail();
		// Every page it loads fails again, at the start or later, by turns.
		let pages = 0;
		for (let minute = 0; minute < 120; minute++) {
			await vi.advanceTimersByTimeAsync(60_000);
			while (pages < f.replace.mock.calls.length) {
				f.install();
				if (pages++ % 2) f.fail();
				else part();
			}
		}
		expect(f.replace).toHaveBeenCalledOnce();
	});

	it('a phone that slept for an hour still finds the new build', async () => {
		const f = failedStart({ missing: [MAIN], html: `<astro-island component-url="${MAIN}">` });
		f.install();
		f.fail();
		await vi.advanceTimersByTimeAsync(5000);
		vi.setSystemTime(Date.now() + 3_600_000);
		f.site.html = OTHER;
		await vi.advanceTimersByTimeAsync(10_000);
		expect(f.replace).toHaveBeenCalledOnce();
	});

	it('does nothing for a script that throws, another island, no network, no sessionStorage, or a page that did not ask for it', async () => {
		const quiet = async (f: ReturnType<typeof failedStart>, act: () => void, on = true) => {
			f.install(on);
			act();
			await vi.advanceTimersByTimeAsync(66_000);
			expect(f.fetch).not.toHaveBeenCalled();
			expect(f.states()).toEqual([]);
		};
		const throws = failedStart();
		await quiet(throws, () => throws.fail("Cannot read properties of undefined (reading 'x')"));
		const other = failedStart();
		await quiet(other, () => other.fail(NOT_LOADED, {}));
		const offline = failedStart({ online: false });
		await quiet(offline, () => offline.fail());
		const bare = failedStart({ noStorage: true });
		await quiet(bare, () => bare.fail());
		const playground = failedStart();
		await quiet(playground, () => playground.fail(), false);
	});

	it.each([NOT_LOADED, 'error loading dynamically imported module: https://feybon.com/_astro/x.js', 'Importing a module script failed.'])('knows each browser’s words: %s', async (words) => {
		const f = failedStart();
		f.install();
		f.fail(words);
		await vi.advanceTimersByTimeAsync(100);
		expect(f.replace).toHaveBeenCalledOnce();
	});
});
