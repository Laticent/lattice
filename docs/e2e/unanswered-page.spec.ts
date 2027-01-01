import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { expect, type Page, type PlaywrightTestArgs, test } from '@playwright/test';
import { serveDist, workerInControl, workerStoreSettled } from './serve-dist';
import { waitForStudioPaint } from './studio-fixture';

// A connection can be dead without anyone noticing: on a train the server takes the request and never answers. No request
// fails then, so a browser shows a blank page for minutes, although the Studio is saved on the device. The worker waits
// PAGE_WAIT_MS for the first word and then opens the saved page (docs/public/sw.js, `networkFirst`).

test.use({ serviceWorkers: 'allow' });

/** The built site on a server that stops answering while `mute` is set: it takes every request and says nothing. `asked`
 *  lists those, and `answerAll` answers them after all. `newer`: the page it has now is another version than before. */
async function site() {
	const line = { mute: false, newer: false, asked: [] as string[] };
	const { server, origin } = await serveDist(undefined, undefined, { gone: () => false, keeps: false, page: (html) => (line.newer ? html.replace('<html', '<html data-newer') : html) });
	const [answer] = server.listeners('request') as ((req: IncomingMessage, res: ServerResponse) => void)[];
	const waiting: (() => void)[] = [];
	server.removeAllListeners('request');
	server.on('request', (req: IncomingMessage, res: ServerResponse) => {
		if (!line.mute) return answer(req, res);
		line.asked.push(req.url ?? '');
		waiting.push(() => answer(req, res));
	});
	return { server, url: `${origin}/studio/`, line, answerAll: () => waiting.splice(0).forEach((go) => void go()) };
}

function stop(server: Server) {
	server.closeAllConnections();
	server.close();
}

/** Opens the Studio twice, so that the worker holds the page and its files. */
async function visit(page: Page, url: string) {
	await page.goto(url);
	await waitForStudioPaint(page);
	await workerInControl(page);
	await page.reload();
	await waitForStudioPaint(page);
	await workerStoreSettled(page);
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
		expect(s.line.asked, 'the server was asked for the page first').toContain('/studio/');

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
