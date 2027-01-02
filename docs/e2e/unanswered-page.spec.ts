import { readdirSync } from 'node:fs';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { expect, type Page, type PlaywrightTestArgs, test } from '@playwright/test';
import { DIST, serveDist, workerInControl, workerStoreSettled } from './serve-dist';
import { waitForStudioPaint } from './studio-fixture';

// A connection can be dead without anyone noticing: on a train the server takes the request and never answers. No request
// fails then, so a browser shows a blank page for minutes, although the Studio is saved on the device. The worker waits
// PAGE_WAIT_MS for the first word and then opens the saved page (docs/public/sw.js, `networkFirst`).

test.use({ serviceWorkers: 'allow' });

const ENGINE = /(\/playground\/v\/)[0-9a-f]{8,}/g;
const NEW_ENGINE = 'ffffffffffff';
const PRESENT = /\/_astro\/PresentOverlay\./;

/** The built site on a server that stops answering while `mute` is set: it takes every request and says nothing,
 *  and `answerAll` answers them after all. Requests from before the cut can hang too and hold every connection the browser
 *  allows, so the page's own may never reach the server. `newer`: the page it has now is another version than before.
 *  `published`: the engine's directory has a new name too, and the old one is gone. `slow`: a page takes longer than the
 *  worker waits. `noPresenter`: the presenter's file never arrives, and once `published` is set it is gone (the other scripts
 *  keep their names, as the ones a release did not touch do). */
async function site() {
	const line = { mute: false, newer: false, published: false, slow: false, noPresenter: false };
	const { server, origin } = await serveDist(undefined, undefined, { gone: () => false, page: (html) => (line.newer ? html.replace('<html', '<html data-newer').replace(ENGINE, line.published ? `$1${NEW_ENGINE}` : '$&') : html) });
	const [answer] = server.listeners('request') as ((req: IncomingMessage, res: ServerResponse) => void)[];
	const oldEngine = readdirSync(join(DIST, 'playground/v'))[0];
	const waiting: (() => void)[] = [];
	server.removeAllListeners('request');
	server.on('request', (req: IncomingMessage, res: ServerResponse) => {
		if (line.noPresenter && PRESENT.test(req.url ?? '')) return void res.writeHead(line.published ? 404 : 503, { 'cache-control': 'no-store' }).end();
		if (line.published) {
			if (/\/playground\/v\//.test(req.url ?? '') && !req.url?.includes(NEW_ENGINE)) return void res.writeHead(404, { 'cache-control': 'no-store' }).end();
			req.url = req.url?.replace(NEW_ENGINE, oldEngine);
		}
		if (line.slow && req.headers.accept?.includes('text/html')) return void setTimeout(() => answer(req, res), 6500);
		if (!line.mute) return answer(req, res);
		waiting.push(() => answer(req, res));
	});
	return { server, url: `${origin}/studio/`, line, answerAll: () => waiting.splice(0).forEach((go) => void go()) };
}

function stop(server: Server) {
	server.closeAllConnections();
	server.close();
}

/** Whether the worker holds the note that the saved Studio starts. */
const startNoted = (page: Page) => page.evaluate(async () => (await (await caches.open('feybon-v1-assets')).keys()).some((key) => key.url.includes('/started/')));

/** Opens the Studio twice, so that the worker holds the page and its files. */
async function visit(page: Page, url: string) {
	await page.goto(url);
	await waitForStudioPaint(page);
	await workerInControl(page);
	await page.reload();
	await waitForStudioPaint(page);
	// The page tells the worker that it started once it idles, seconds after its first slide.
	await expect.poll(() => startNoted(page), { timeout: 60_000 }).toBe(true);
	await workerStoreSettled(page);
}

/** Saves the Studio, publishes a newer one, and opens it on a line too slow for every page: the older one comes. */
async function openOlder(page: Page, { url, line }: Awaited<ReturnType<typeof site>>) {
	await visit(page, url);
	Object.assign(line, { newer: true, published: true, slow: true });
	await page.goto(url);
	await waitForStudioPaint(page);
	await expect(page.locator('html[data-newer]')).toHaveCount(0);
}

function inEveryBrowser(title: string, body: (args: Pick<PlaywrightTestArgs, 'page'>) => Promise<void>) {
	test(`${title} @gecko`, ({ page }) => body({ page }));
	test(`${title} (WebKit) @webkit-tablet`, ({ page }) => body({ page }));
}

inEveryBrowser('the saved Studio opens when the server takes the request and never answers, and a late answer changes nothing', async ({ page }) => {
	test.setTimeout(180_000);
	const s = await site();
	const newer = page.locator('html[data-newer]');
	try {
		await visit(page, s.url);
		// A new version is out, and the connection is dead.
		s.line.newer = true;
		s.line.mute = true;
		await page.goto(s.url, { waitUntil: 'commit', timeout: 30_000 });
		// It paints only if every file it starts from was saved, for a missing one would never come.
		await waitForStudioPaint(page);
		await expect(newer).toHaveCount(0);

		// Reloaded on the dead line, it opens again.
		await page.reload({ waitUntil: 'commit', timeout: 30_000 });
		await waitForStudioPaint(page);

		// The answer comes after all: the page in use stays, and so does the saved one.
		await page.evaluate(() => Object.assign(window, { inUse: true }));
		s.line.mute = false;
		s.answerAll();
		await workerStoreSettled(page);
		expect(await page.evaluate(() => 'inUse' in window)).toBe(true);
		await expect(newer).toHaveCount(0);
		expect(await page.evaluate(async () => (await (await caches.match('/studio/'))?.text())?.includes('data-newer')), 'the saved page is the old one').toBe(false);

		// The next open is as always: the new version.
		await page.reload();
		await waitForStudioPaint(page);
		await expect(newer).toHaveCount(1);
	} finally {
		stop(s.server);
	}
});

inEveryBrowser('on a slow line, a saved Studio whose engine files a newer version replaced waits for the new one', async ({ page }) => {
	test.setTimeout(180_000);
	const s = await site();
	try {
		await visit(page, s.url);
		// A new version is published. It opens at an address the worker does not store, and its files replace the old ones.
		s.line.newer = true;
		s.line.published = true;
		await page.goto(`${s.url}?new=1`);
		await waitForStudioPaint(page);
		await workerStoreSettled(page);

		s.line.slow = true;
		for (const open of [() => page.goto(s.url), () => page.reload()]) {
			await open();
			await expect(page.locator('html[data-newer]')).toHaveCount(1);
			await waitForStudioPaint(page);
		}
	} finally {
		stop(s.server);
	}
});

inEveryBrowser('the saved Studio, opened on a slow line, lacks a part that was never stored: its Reload brings the new version', async ({ page }) => {
	test.setTimeout(180_000);
	const s = await site();
	try {
		// As on a phone that fetches nothing ahead: the presenter is not stored before the first press.
		s.line.noPresenter = true;
		await openOlder(page, s);
		await page.getByRole('button', { name: /^present/i }).first().click();
		await page.getByRole('button', { name: /^reload/i }).first().click();
		await expect(page.locator('html[data-newer]')).toHaveCount(1, { timeout: 30_000 });
		await waitForStudioPaint(page);
	} finally {
		stop(s.server);
	}
});

inEveryBrowser('on a line too slow for every page, a saved Studio opens as the older version once, and then as the new one', async ({ page }) => {
	test.setTimeout(180_000);
	const s = await site();
	try {
		await openOlder(page, s);
		// The late answer arrives while the older version is in use, and ends its right to open on silence.
		await expect.poll(() => startNoted(page), { timeout: 30_000 }).toBe(false);
		await page.reload();
		await expect(page.locator('html[data-newer]')).toHaveCount(1);
		await waitForStudioPaint(page);
	} finally {
		stop(s.server);
	}
});
