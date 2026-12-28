import { expect, type Page, test } from '@playwright/test';
import { cutNetwork, DIST, serveDist, workerInControl } from './serve-dist';
import { waitForStudioPaint } from './studio-fixture';

// A browser can drop a file it was loading (seen in Chromium, 2026-12-28: three startup files ended in net::ERR_ABORTED on
// an offline reload, with all of them stored). Astro then asks for the island once more under a new address. The worker has
// to know that address, or the Studio stays on its placeholders. The drop is forced here: once told to, the worker fails
// one startup file until that second try arrives.
test.use({ serviceWorkers: 'allow' });

const dropUntilRetry = (source: string) => {
	const at = "self.addEventListener('fetch', (event) => {";
	if (source.split(at).length !== 2) throw new Error('sw.js no longer has one fetch listener written this way: update this edit');
	return source.replace(
		at,
		`let dropped = '';
self.addEventListener('message', (event) => { dropped = event.data.drop; event.ports[0].postMessage('armed'); });
${at}
	if (event.request.url.includes('astro-retry')) dropped = '';
	if (dropped && new URL(event.request.url).pathname === dropped) return event.respondWith(Response.error());`,
	);
};

const startsWithout = (dropped: 'entry' | 'import') => async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist(DIST, dropUntilRetry);
	try {
		await page.goto(`${origin}/studio/`, { waitUntil: 'domcontentloaded' });
		await workerInControl(page);
		// The controlled load is the one whose files are kept.
		await page.reload({ waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		// The island's own file, which Astro names, or the first file that one imports.
		const file = await page.evaluate(async (which) => {
			const entry = [...document.querySelectorAll('astro-island[component-url]')].map((el) => el.getAttribute('component-url') ?? '').find((url) => url.includes('/StudioIsland.'));
			if (which === 'entry') return new URL(entry ?? '', location.href).pathname;
			const code = await (await fetch(entry ?? '')).text();
			return new URL(/["'](\.\/[^"']+\.js)["']/.exec(code)?.[1] ?? '', new URL(entry ?? '', location.href)).pathname;
		}, dropped);
		expect(file).toMatch(/^\/_astro\/.+\.js$/);
		// The worker stores each file after the page has it: wait for the ones this start needs.
		await expect
			.poll(() => page.evaluate(async () => {
				const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((url) => new URL(url).pathname.startsWith('/_astro/'));
				const kept = await Promise.all(loaded.map((url) => caches.match(url)));
				return kept.filter((hit) => !hit).length;
			}), { timeout: 60_000 })
			.toBe(0);
		await cutNetwork(server);

		await page.evaluate((drop) => new Promise((resolve) => {
			const { port1, port2 } = new MessageChannel();
			port1.onmessage = resolve;
			navigator.serviceWorker.controller?.postMessage({ drop }, [port2]);
		}), file);
		await page.reload({ waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('offline, the Studio starts though the browser dropped a file it imports @gecko', startsWithout('import'));
test('offline, the Studio starts though the browser dropped its own file @gecko', startsWithout('entry'));
// Only this case in WebKit: it remembers a failed import until the page reloads, so no second try can cure the other one.
test('offline, the Studio starts though the browser dropped its own file (WebKit) @webkit-tablet', startsWithout('entry'));
