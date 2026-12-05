import { describe, expect, it, vi } from 'vitest';
import { FRESH_PARAM, installStaleDeployRecovery } from './stale-deploy-recovery.js';

const ORIGIN = 'https://lattice.style';
const STALE_CHUNK = '/_astro/StudioIsland.OLDHASH1.js';

function fakeWindow(
	opts: { href?: string; hydrated?: boolean; freshHtml?: string; online?: boolean; lastSwap?: number; noStorage?: boolean; redirected?: boolean } = {},
) {
	const store = new Map<string, string>();
	if (opts.lastSwap) store.set(`lattice:stale-deploy-swap:/studio/${STALE_CHUNK}`, String(opts.lastSwap));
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
		sessionStorage: {
			getItem: (k: string) => {
				if (opts.noStorage) throw new Error('SecurityError');
				return store.get(k) ?? null;
			},
			setItem: (k: string, v: string) => store.set(k, v),
		},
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
	const lazy = (markers?: unknown) => (win as unknown as { __latticeStaleDeploy: (m?: unknown) => Promise<boolean> }).__latticeStaleDeploy(markers);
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
		expect(f.store.get(`lattice:stale-deploy-swap:/studio/${STALE_CHUNK}`)).toBeTruthy();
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
		f.fail('LINK', 'href', '/playground/v/0123456789ab/lattice-playground.js');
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
		f.store.set('lattice:stale-deploy-swap:/playground//_astro/PlaygroundIsland.OLD.js', String(Date.now()));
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
describe('__latticeStaleDeploy (the post-hydration hook)', () => {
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
		recent.store.set('lattice:stale-deploy-swap:/studio/#lazy', String(Date.now() - 5000));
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
		const swapping = (f.win as unknown as { __latticeStaleDeploy: (m: string[], b: () => Promise<void>) => Promise<boolean> }).__latticeStaleDeploy(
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
		const refused = (g.win as unknown as { __latticeStaleDeploy: (m: string[], b: () => Promise<void>) => Promise<boolean> }).__latticeStaleDeploy(
			[ENGINE],
			() => Promise.reject(new Error('the vault did not settle')),
		);
		await expect(refused).resolves.toBe(false);
		expect(g.win.location.replace).not.toHaveBeenCalled();
	});
});
