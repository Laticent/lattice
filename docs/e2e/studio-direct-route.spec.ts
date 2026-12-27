import { rmSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { DEPLOYED, serveDist, stageStudio } from './serve-dist';
import { waitForStudioPaint } from './studio-fixture';

// THE DIRECT ROUTE on the Studio's own origin (public/sw.js, DIRECT). Chromium answers the Studio's scripts from the
// worker's store without the worker, and the Studio reports the ones the store lacked (report-loaded.ts). The server sends
// `no-store`, so the browser's own cache can hide nothing. Chromium only: a browser without static routing keeps the
// fetch handler, which studio-warm-offline.spec.ts covers on WebKit and Firefox too.
test.use({ serviceWorkers: 'allow' });

let root: string;
test.beforeAll(() => {
	root = stageStudio();
});
test.afterAll(() => rmSync(root, { recursive: true, force: true }));

type Answer = { path: string; by: string };
/** Who answered each of the page's own scripts: 'cache' is the store itself, 'network' means the store lacked it, '' the worker or no worker. */
const answers = (page: Page): Promise<Answer[]> =>
	page.evaluate(() =>
		(performance.getEntriesByType('resource') as Array<PerformanceResourceTiming & { workerFinalRouterSource: string }>)
			.map((e) => ({ path: new URL(e.name).pathname, by: e.workerFinalRouterSource }))
			.filter((e) => /^\/_astro\/[^/]+\.js$/.test(e.path)),
	);
const stored = (page: Page): Promise<string[]> =>
	page.evaluate(async () => {
		const name = (await caches.keys()).find((k) => k.includes('assets'));
		return name ? (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname) : [];
	});
/** Which of `paths` the store does not hold yet. */
const notStored = async (page: Page, paths: string[]) => {
	const have = new Set(await stored(page));
	return paths.filter((p) => !have.has(p));
};
const open = async (page: Page, origin: string) => {
	// The Studio loads more files than a page's 250-entry record holds by default.
	await page.addInitScript(() => performance.setResourceTimingBufferSize(5000));
	await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
};
const relaunch = async (page: Page) => {
	await page.reload({ waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
};
/** Wait until the store holds every script this page has loaded. */
const settled = (page: Page) => expect.poll(async () => notStored(page, (await answers(page)).map((e) => e.path)), { timeout: 60_000, message: 'scripts the page loaded that the store never got' }).toEqual([]);
const cut = async (server: import('node:http').Server) => {
	server.closeAllConnections();
	await new Promise<void>((resolve) => server.close(() => resolve()));
};

test('from the second launch on, the store answers every startup script itself', async ({ page }) => {
	test.setTimeout(180_000);
	const { server, origin, hits } = await serveDist(root);
	try {
		// The first launch loads its scripts before any worker is in control, so only the report can have stored them.
		await open(page, origin);
		await settled(page);
		hits.length = 0;

		await relaunch(page);
		const loaded = await answers(page);
		expect(loaded.length).toBeGreaterThan(50);
		expect(loaded.filter((e) => e.by !== 'cache')).toEqual([]);
		expect(hits.filter((p) => loaded.some((e) => e.path === p)), 'a stored script was downloaded again').toEqual([]);
	} finally {
		server.closeAllConnections();
		server.close();
	}
});

// The class the route could break: a script answered past the worker that nobody reports, such as one a preview frame or a
// background worker loads. So this asks the server, which sees every download whoever made it.
const PAGES = [
	{ path: '/', name: 'the Studio', open: waitForStudioPaint, warm: [/^\/_astro\/ShareSheet\./, /^\/_astro\/PresentOverlay\./] },
	{ path: '/gift/', name: 'the gift page', open: async (page: Page) => void (await expect(page.locator('.gift-card')).toBeVisible()), warm: [/^\/_astro\/gift\./] },
];
for (const target of PAGES) {
	test(`every file ${target.name} downloads is stored for offline use, whoever asked for it`, async ({ page }) => {
		test.setTimeout(180_000);
		// The Studio's own Full setting: this browser would run as Lite, which leaves Present to its first use.
		await page.addInitScript(() => {
			for (const key of ['feybon-device-tier', 'feybon-device-tier-override']) localStorage.setItem(key, 'full');
		});
		const { server, origin, hits } = await serveDist(root);
		const visit = async () => {
			await page.goto(`${origin}${target.path}`, { waitUntil: 'domcontentloaded' });
			await target.open(page);
			// The last things the page loads on its own, in the background.
			await expect.poll(async () => { const have = await stored(page); return target.warm.filter((re) => !have.some((p) => re.test(p))).length; }, { timeout: 60_000 }).toBe(0);
		};
		try {
			await visit();
			// Only from here on: a first visit's frames load before any worker is in control, today too.
			hits.length = 0;
			await visit();
			await expect.poll(() => notStored(page, [...new Set(hits)].filter((p) => /^\/(_astro|playground\/v)\//.test(p))), { timeout: 60_000, message: 'downloaded, never stored' }).toEqual([]);
			await cut(server);
			await page.goto(`${origin}${target.path}`);
			await target.open(page);
		} finally {
			server.closeAllConnections();
			server.close();
		}
	});
}

test('a panel never opened online opens offline, and its script came straight from the store', async ({ page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist(root);
	try {
		await open(page, origin);
		const share = /^\/_astro\/ShareSheet\.[\w-]+\.js$/;
		await expect.poll(async () => (await stored(page)).some((p) => share.test(p)), { timeout: 60_000, message: 'the warm-up never stored the Share panel' }).toBe(true);
		await settled(page);
		await relaunch(page); // the page itself is stored from the second launch on: the first one loads it before any worker is in control
		await cut(server);

		await relaunch(page);
		await page.getByRole('button', { name: 'Share', exact: true }).first().click();
		await expect(page.locator('[data-panel-shell]')).toHaveCount(0, { timeout: 15_000 });
		await expect(page.getByRole('alert').filter({ has: page.getByRole('button', { name: /reload/i }) })).toHaveCount(0);
		expect((await answers(page)).find((e) => share.test(e.path))?.by).toBe('cache');
	} finally {
		server.closeAllConnections();
		server.close();
	}
});

test('a deploy between two launches: the new page runs only new scripts, and then opens offline', async ({ page }) => {
	test.setTimeout(180_000);
	const { server, origin, deploy } = await serveDist(root);
	const old = (list: Answer[]) => list.filter((e) => !e.path.endsWith(DEPLOYED));
	try {
		await open(page, origin);
		await settled(page);
		expect(old(await answers(page)).length).toBeGreaterThan(50);
		await deploy();

		await relaunch(page);
		await settled(page);
		expect(old(await answers(page)), 'the new page ran a script of the old deploy').toEqual([]);
		await cut(server);

		await relaunch(page);
		const offline = await answers(page);
		expect(offline.length).toBeGreaterThan(50);
		expect(old(offline)).toEqual([]);
		expect(offline.filter((e) => e.by !== 'cache')).toEqual([]);
	} finally {
		server.closeAllConnections();
		server.close();
	}
});

test('a Studio closed as soon as its slide shows still gets its scripts stored', async ({ page, context }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist(root);
	try {
		// A worker in control and an empty store: what the first launch after a deploy meets. The offline page, whose scripts
		// report nothing, holds the origin open to read the store after the Studio has gone.
		await open(page, origin);
		await settled(page);
		await page.goto(`${origin}/offline/`);
		await page.evaluate(async () => {
			const cache = await caches.open((await caches.keys()).find((k) => k.includes('assets')) as string);
			for (const key of await cache.keys()) await cache.delete(key);
		});
		const studio = await context.newPage();
		// No pause ever comes, so the report on closing is the only one.
		await studio.addInitScript(() => {
			const keepBusy = () => window.dispatchEvent(new PointerEvent('pointerdown'));
			setInterval(keepBusy, 500); // flaky-ok: input the pause gate must see as a busy user, never a wait
		});
		await open(studio, origin);
		const loaded = (await answers(studio)).map((e) => e.path);
		expect(await notStored(page, loaded), 'something reported before the page closed').toEqual(loaded);
		await studio.close();
		await expect.poll(() => notStored(page, loaded), { timeout: 60_000 }).toEqual([]);
	} finally {
		server.closeAllConnections();
		server.close();
	}
});
