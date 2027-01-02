import { expect, test } from '@playwright/test';
import { askWorker, cutNetwork, PROBE_HEADER, serveDist, workerInControl } from './serve-dist';

// PWA surface: no page links the manifest (the Studio origin does), the manifest is valid, the service worker activates
// on the built site, and offline navigation is served from the runtime cache.
//
// The shared config BLOCKS service workers (see playwright.config.ts); this
// file opts back in — it exists to exercise the worker.
//
// The offline test does NOT use context.setOffline(): Playwright's offline
// emulation applies to page-originated requests only, and a controlling
// worker re-originates navigations, so setOffline "passes" while the network
// silently keeps serving (a false positive we hit when this spec was first
// written). Instead the test serves dist/ from its own throwaway HTTP server
// and KILLS it — a real connection failure the worker must absorb.
test.use({ serviceWorkers: 'allow' });

test('the site links no manifest from any page shell, and the manifest the Studio origin links parses', async ({ page, request }) => {
	// The Studio's origin, feybon.studio, is the one installable app: docs/scripts/stage-studio-origin.mjs adds the link
	// to its copy (tested there). A page here linking it would install an app whose start page is on another origin.
	for (const route of ['/', '/overview/', '/features/', '/studio/']) {
		await page.goto(route);
		await expect(page.locator('head link[rel="apple-touch-icon"]'), route).toHaveCount(1);
		await expect(page.locator('head link[rel="manifest"]'), route).toHaveCount(0);
	}

	const manifest = await (await request.get('/site.webmanifest')).json();
	// The Studio IS the app: installing launches the editor, not the homepage
	// (2026-07-03-pwa-studio-identity.md). Scope stays site-wide so docs open
	// inside the installed window.
	expect(manifest.name).toBe('Feybon Studio');
	expect(manifest.start_url).toBe('/studio/');
	expect(manifest.scope).toBe('/');
	expect(manifest.display).toBe('standalone');
	for (const icon of manifest.icons) {
		expect((await request.get(icon.src)).status()).toBe(200);
	}
	for (const shortcut of manifest.shortcuts) {
		expect((await request.get(shortcut.url)).status()).toBe(200);
	}
});

test('service worker activates and serves navigation offline', async ({ page }) => {
	const { server, origin } = await serveDist();
	try {
		await page.goto(`${origin}/`);
		await workerInControl(page);

		// A CONTROLLED navigation is what populates the page cache (the first
		// load ran before the worker claimed the page), and the cache write is
		// deferred via waitUntil — poll until both '/' and the offline fallback
		// are actually cached before cutting the network.
		await page.reload();
		await expect
			.poll(() =>
				page.evaluate(async () => {
					const home = await caches.match(`${location.origin}/`);
					const fallback = await caches.match('/offline/');
					return Boolean(home && fallback);
				}),
			)
			.toBe(true);

		// Real offline: no server at all.
		await cutNetwork(server);

		// Visited page → served from the runtime cache.
		await page.reload();
		await expect(page).toHaveTitle(/Feybon/);
		// Unvisited page → the branded offline fallback.
		await page.goto(`${origin}/never-visited-while-online/`);
		await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible();
		// In our own fonts, which the worker saved beside the page.
		await expect
			.poll(() => page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')).sort()))
			.toEqual(['Outfit', 'Playfair Display']);
	} finally {
		server.closeAllConnections();
		server.close();
	}
});

/** The site's worker, answering a message with how many first-visit writes it has under way. */
const tellWrites = (source: string) => `${source}\nself.addEventListener('message', (event) => event.ports[0].postMessage(coldWrites));`;

// Content-hashed assets — OUR /playground/v/<hash>/ bundle AND Astro's /_astro/ build
// chunks — are immutable, so the worker serves them CACHE-FIRST (2026-07-21): a
// warm-cache reload must not re-fetch them (the reload-revalidation storm the storage
// overlay surfaced). This proves such an asset serves with ZERO server hits, and — as a
// control that the counter works — that a NON-hashed same-origin asset (SWR) DOES fire a
// revalidation hit.
test('content-hashed assets are served cache-first; non-hashed stay stale-while-revalidate', async ({ page }) => {
	const { server, origin, probes } = await serveDist(undefined, tellWrites);
	try {
		await page.goto(`${origin}/`);
		await workerInControl(page);
		// A controlled reload populates the ASSETS cache (deferred via waitUntil).
		await page.reload();

		// Poll until BOTH immutable families are cached, capturing ONE path from each —
		// /playground/v/<hash>/ AND Astro's /_astro/ — so the added `_astro` branch (the one
		// with no version-eviction) is asserted deterministically, not left to insertion order.
		// The homepage reliably loads both (hero live-preview engine + its React island chunks).
		let paths: { versioned: string | null; astro: string | null } = { versioned: null, astro: null };
		await expect
			.poll(
				async () => {
					paths = await page.evaluate(async () => {
						const assetsName = (await caches.keys()).find((k) => k.includes('assets'));
						if (!assetsName) return { versioned: null, astro: null };
						const cache = await caches.open(assetsName);
						const ps = (await cache.keys()).map((r) => new URL(r.url).pathname);
						return {
							versioned: ps.find((p) => /\/playground\/v\/[0-9a-f]{8,}\//.test(p)) ?? null,
							astro: ps.find((p) => p.startsWith('/_astro/')) ?? null,
						};
					});
					return Boolean(paths.versioned && paths.astro);
				},
				{ timeout: 15000 },
			)
			.toBe(true);
		// The store shows a file a moment before the worker has noted that it holds it, and while a first visit's writes run
		// the worker asks the network for a file it has not noted (`readsCache` in sw.js; the store answers if that fails).
		// So wait until it has none under way: what the store showed above is noted by then.
		await expect.poll(() => askWorker<number>(page, {}), { timeout: 30_000 }).toBe(0);

		// CACHE-FIRST: fetching a cached immutable asset serves it from the cache with NO
		// network touch, so the server sees no hit FROM THAT FETCH — asserted for one asset of EACH family.
		// The fetches carry PROBE_HEADER, and the worker re-sends the page's own request when it goes to the network, so a
		// revalidation it (wrongly) started would reach the server tagged. A populate fetch the reload left in flight is
		// never tagged, so nothing needs to settle first. (It used to wait for `networkidle`, which never came: the homepage
		// opens sandboxed frames during that wait, and the wait ran out at 40 s with no request in flight, run 47657741151.)
		const assets = [paths.versioned as string, paths.astro as string];
		const probe = { [PROBE_HEADER]: '1' };
		for (const p of assets) await page.evaluate(([u, h]) => fetch(u, { headers: h }).then((r) => r.text()), [p, probe] as const);

		// CONTROL — SWR: the manifest is same-origin and NOT versioned, so fetching it
		// fires a background revalidation that DOES reach the server, tagged. Proves the zero below
		// is real cache-first behavior, not a dead counter, an HTTP-cache artifact or a header the worker drops.
		//
		// It is also the WITNESS for that zero (HARD RULE #32; it replaces a 600 ms wait per asset): the service
		// worker handles fetches in order, and a revalidation it (wrongly) started for an asset would start inside
		// that asset's fetch event, which finished before the manifest was even asked for. So once the manifest's
		// revalidation has reached the server, an asset's would have too.
		await page.evaluate((h) => fetch('/site.webmanifest', { headers: h }).then((r) => r.text()), probe);
		await expect.poll(() => probes.includes('/site.webmanifest'), { timeout: 5000 }).toBe(true);
		for (const p of assets) expect(probes.filter((h) => h === p), `${p} should serve cache-first (no server hit)`).toEqual([]);
	} finally {
		server.closeAllConnections();
		server.close();
	}
});
