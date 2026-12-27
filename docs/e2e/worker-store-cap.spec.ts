import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { walk } from '../scripts/site-files.mjs';
import { DIST, serveDist, stageStudio } from './serve-dist';
import { waitForStudioPaint } from './studio-fixture';

// A full file store evicts old deploys' leftovers, never a file the page still needs (public/sw.js, `evictLeftovers`; #4607).
// It used to evict whatever was stored first: a file that no deploy had changed is among the oldest, so the page stopped
// opening offline. The rule's cases are in src/lib/sw-store-cap.test.ts; this is the browser's own store and the real
// list file, on the built site and on feybon.studio's copy of it, in the three engines. Without a list, nothing is evicted.
test.use({ serviceWorkers: 'allow' });

const assets = (page: Page): Promise<string[]> =>
	page.evaluate(async () => {
		const name = (await caches.keys()).find((k) => k.includes('assets'));
		return name ? (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname) : [];
	});

const SITES = [
	{ name: 'the built site', stage: () => undefined, ready: async (page: Page) => void (await expect(page.locator('h1').first()).toBeVisible()) },
	{ name: 'feybon.studio', stage: stageStudio, ready: waitForStudioPaint },
	{
		name: 'feybon.studio without its file list',
		stage: () => {
			const root = stageStudio();
			rmSync(join(root, '_site-files.json'));
			return root;
		},
		ready: waitForStudioPaint,
		noList: true,
	},
];
for (const site of SITES) {
	test(`@crosswidth @webkit-phone @gecko ${site.name} still opens offline after its store fills up with old deploys' files`, async ({ page }) => {
		test.setTimeout(180_000);
		const root = site.stage();
		const { server, origin, hits } = await serveDist(root);
		const cut = async () => {
			server.closeAllConnections();
			await new Promise<void>((resolve) => server.close(() => resolve()));
		};
		try {
			await page.goto(`${origin}/`);
			await page.evaluate(() => navigator.serviceWorker.ready);
			await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
			// The second visit goes through the worker, so it stores the page and everything the page loads.
			await page.reload();
			await site.ready(page);
			const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((p) => p.startsWith('/_astro/') || p.startsWith('/playground/v/')));
			expect(loaded.length).toBeGreaterThan(5);
			const notStored = async () => {
				const have = new Set(await assets(page));
				return loaded.filter((p) => !have.has(p));
			};
			await expect.poll(notStored, { timeout: 60_000 }).toEqual([]);

			// Whatever the page stores is a file on the list: one that is not would keep the store from ever being cleaned.
			const listed = new Set(walk(root ?? DIST).map((f) => `/${f}`));
			expect((await assets(page)).filter((p) => !listed.has(p.replace(/\/$/, '/index.html')))).toEqual([]);

			// Earlier deploys' files fill the store. They come after the page's own, as a file no deploy changed is stored first.
			// One left the server after the list will: a newer deploy's, so it is no leftover.
			await page.evaluate(async (count) => {
				const cache = await caches.open((await caches.keys()).find((k) => k.includes('assets')) as string);
				const from = (ms: number) => new Response('', { headers: { date: new Date(ms).toUTCString() } });
				await cache.put('/_astro/newer.js', from(Date.now() + 3_600_000));
				for (let i = 0; i < count; i++) await cache.put(`/_astro/gone${i}.old.js`, from(0));
			}, 799 - (await assets(page)).length);
			const before = new Set(await assets(page));

			// One more file, and the store is over its cap.
			const extra = [...listed].find((p) => p.startsWith('/_astro/') && !before.has(p)) as string;
			await page.evaluate(async (path) => void (await (await fetch(path)).arrayBuffer()), extra);
			await expect.poll(() => hits.includes('/_site-files.json'), { timeout: 30_000 }).toBe(true);
			const evicted = async () => {
				const have = new Set(await assets(page));
				return [...before].filter((p) => !have.has(p));
			};
			if (!site.noList) await expect.poll(async () => (await evicted()).length, { timeout: 30_000 }).toBeGreaterThan(0);
			expect((await evicted()).filter((p) => !/^\/_astro\/gone\d+\.old\.js$/.test(p)), 'files of the live deploy that were evicted').toEqual([]);
			if (site.noList) expect(await evicted(), 'evicted without a list').toEqual([]);
			expect(await assets(page)).toContain(extra);

			await cut();
			await page.reload();
			await site.ready(page);
		} finally {
			server.closeAllConnections();
			server.close();
			if (root) rmSync(root, { recursive: true, force: true });
		}
	});
}
