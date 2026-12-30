import { expect, type Page, test } from '@playwright/test';
import { cutNetwork, DIST, serveDist, workerInControl } from './serve-dist';
import { waitForStudioPaint } from './studio-fixture';

// A browser can drop a file it was loading (seen in Chromium, 2026-12-28: three startup files ended in net::ERR_ABORTED on
// an offline reload that had worked seconds before). Astro then asks for the island once more under a new address. The worker has
// to know that address, or the Studio stays on its placeholders. The drop is forced here: once told to, the worker fails
// one startup file until that second try arrives. The engine that draws the slide asks again too, as `?retry=<n>`. Only tries after
// the drop count: a page cut short by the reload before it can ask again as well (seen in Firefox).
test.use({ serviceWorkers: 'allow' });

const dropUntilRetry = (source: string) => {
	const at = "self.addEventListener('fetch', (event) => {";
	if (source.split(at).length !== 2) throw new Error('sw.js no longer has one fetch listener written this way: update this edit');
	return source.replace(
		at,
		`let dropped = '';
const did = { armed: '', drops: 0, secondTries: 0, modules: 0 };
self.addEventListener('message', (event) => {
	if (event.data.drop) did.armed = dropped = event.data.drop;
	event.ports[0].postMessage(did);
});
${at}
	if (did.armed && /\\/_astro\\/|\\/esm\\//.test(event.request.url)) did.modules++;
	if (did.armed && /[?&](astro-)?retry=/.test(event.request.url)) { did.secondTries++; dropped = ''; }
	if (dropped && new URL(event.request.url).pathname === dropped) { did.drops++; return event.respondWith(Response.error()); }`,
	);
};

/** Send the edited worker a message and return what it has done so far. */
function askWorker(page: Page, message: { drop?: string }): Promise<{ armed: string; drops: number; secondTries: number; modules: number }> {
	return page.evaluate((data) => new Promise((resolve) => {
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = (event) => resolve(event.data);
		navigator.serviceWorker.controller?.postMessage(data, [port2]);
	}), message);
}

const startsWithout = (dropped: 'entry' | 'import' | 'engine' | 'engine import') => async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist(DIST, dropUntilRetry);
	// The list of loaded files read below holds 250 by default, and an online load asks for more.
	await page.addInitScript(() => performance.setResourceTimingBufferSize(5000));
	try {
		await page.goto(`${origin}/studio/`, { waitUntil: 'domcontentloaded' });
		await workerInControl(page);
		// The controlled load is the one whose files are kept.
		await page.reload({ waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		// The island's own file, which Astro names, or the first file that one imports. The same for the engine.
		const file = await page.evaluate(async (which) => {
			const entry = [...document.querySelectorAll('astro-island[component-url]')].map((el) => el.getAttribute('component-url') ?? '').find((url) => url.includes('/StudioIsland.'));
			const engine = performance.getEntriesByType('resource').map((e) => e.name).find((url) => url.endsWith('/esm/engine.js')) ?? '';
			if (which === 'engine') return new URL(engine).pathname;
			if (which === 'engine import') return new URL((await (await fetch(new URL('chunks.json', engine))).json()).entries['engine.js'][0], engine).pathname;
			if (which === 'entry') return new URL(entry ?? '', location.href).pathname;
			const code = await (await fetch(entry ?? '')).text();
			return new URL(/["'](\.\/[^"']+\.js)["']/.exec(code)?.[1] ?? '', new URL(entry ?? '', location.href)).pathname;
		}, dropped);
		expect(file).toMatch(/^\/(_astro|playground\/v\/\w+\/esm)\/.+\.js$/);
		// The slide seen above can be the page's saved one, with the start still under way: it loads some 80 files on demand, the
		// preview's `pane-run` among them, and a cut before one arrives fails the offline start for that reason alone (3 WebKit
		// runs under load). So wait until the start is over, which is when the warm-up asks for its first file, `ClipNotice`,
		// and until the worker has stored every file loaded so far: it does so after the page has it.
		await expect
			.poll(() => page.evaluate(async () => {
				const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((url) => /^\/(_astro|playground\/v)\//.test(new URL(url).pathname));
				const kept = await Promise.all(loaded.map((url) => caches.match(url)));
				const coming = ['pane-run', 'ClipNotice'].filter((name) => !loaded.some((url) => url.includes(`/_astro/${name}.`)));
				return [...coming, ...loaded.filter((_, i) => !kept[i])];
			}), { timeout: 60_000, message: 'files not loaded or not stored yet' })
			.toEqual([]);
		await cutNetwork(server);

		await askWorker(page, { drop: file });
		await page.reload({ waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		// The worker's own account, since a browser may not report a request its worker answered. Without a drop and a
		// second try the page above proved nothing.
		const did = await askWorker(page, {});
		expect(did, `the worker's account: ${JSON.stringify(did)}`).toMatchObject({ armed: file, secondTries: 1 });
		expect(did.drops, `the worker's account: ${JSON.stringify(did)}`).toBeGreaterThan(0);
	} finally {
		server.closeAllConnections();
		server.close();
	}
};

// Online the second try goes to the network, and its answer has to end up in the store under the plain address: under its own
// it would push the plain copy out, and the next start without a network would find no engine.
const drawsOnline = async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist(DIST, dropUntilRetry);
	const engines = () => page.evaluate(async () => {
		const stores = await Promise.all((await caches.keys()).map(async (name) => (await caches.open(name)).keys()));
		return stores.flat().map((request) => request.url).filter((url) => new URL(url).pathname.endsWith('/esm/engine.js'));
	});
	const drawn = async (load: () => Promise<unknown>) => {
		await load();
		await waitForStudioPaint(page);
		await page.waitForFunction(() => 'FeybonPlayground' in window);
	};
	try {
		await page.goto(`${origin}/studio/`, { waitUntil: 'domcontentloaded' });
		await workerInControl(page);
		await drawn(() => page.reload({ waitUntil: 'domcontentloaded' }));
		await expect.poll(engines, { message: 'the engine is stored' }).toHaveLength(1);
		const [plain] = await engines();
		// The copy goes too, so only the second try can bring it back.
		await page.evaluate(async (url) => { for (const name of await caches.keys()) await (await caches.open(name)).delete(url); }, plain);
		await askWorker(page, { drop: new URL(plain).pathname });
		await drawn(() => page.reload({ waitUntil: 'domcontentloaded' }));
		const did = await askWorker(page, {});
		expect(did.drops, `the worker's account: ${JSON.stringify(did)}`).toBeGreaterThan(0);
		expect(did.secondTries, `the worker's account: ${JSON.stringify(did)}`).toBe(1);
		await expect.poll(engines, { message: 'the engine is stored once, under its plain address' }).toEqual([plain]);

		await cutNetwork(server);
		await drawn(() => page.reload({ waitUntil: 'domcontentloaded' }));
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('offline, the Studio starts though the browser dropped a file it imports @gecko', startsWithout('import'));
test('offline, the Studio starts though the browser dropped its own file @gecko', startsWithout('entry'));
// Only this case in WebKit: it remembers a failed import until the page reloads, so no second try can cure the other one.
test('offline, the Studio starts though the browser dropped its own file (WebKit) @webkit-tablet', startsWithout('entry'));
test('offline, the slide is drawn though the browser dropped the engine @gecko', startsWithout('engine'));
test('offline, the slide is drawn though the browser dropped a file the engine imports @gecko', startsWithout('engine import'));
test('offline, the slide is drawn though the browser dropped the engine (WebKit) @webkit-tablet', startsWithout('engine'));
test('online, the slide is drawn though the browser dropped the engine, and the next start needs no network @gecko', drawsOnline);
test('online, the slide is drawn though the browser dropped the engine, and the next start needs no network (WebKit) @webkit-tablet', drawsOnline);
