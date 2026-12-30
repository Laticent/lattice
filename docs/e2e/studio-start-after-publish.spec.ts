import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { expect, type Page, type PlaywrightTestArgs, type PlaywrightWorkerArgs, type PlaywrightWorkerOptions, type TestInfo, test } from '@playwright/test';
import { ENTRIES, findEntryChunk, MARKER, resolveTransitiveDeps } from '../scripts/inject-modulepreload.mjs';
import { askWorker, cutNetwork, DIST, serveDist, workerInControl, workerStoreSettled } from './serve-dist';
import { waitForStudioPaint } from './studio-fixture';

// For some seconds after a publish the host can serve the NEW page while one of its scripts is still a 404 (#4651: 404s from
// 10 to 21 s after a real publish, and one visit in 127 never started). The page then waits for its files and replaces itself
// (src/lib/stale-deploy-recovery.js, WHEN THE START FAILED). Each case here has a server of its own that lacks files on
// command. The page's `data-start-wait` says where the wait stands.

/** The page as production builds it. The e2e build leaves out the preload links, and they are the list of startup files. */
function withPreloads(html: string): string {
	if (html.includes(MARKER)) return html;
	const graph = JSON.parse(readFileSync(join(DIST, 'chunk-graph.json'), 'utf8'));
	const entry = findEntryChunk(graph, ENTRIES[0].sourceSuffix);
	const links = resolveTransitiveDeps(graph, entry).jsChunks.map((f: string) => `<link rel="modulepreload" href="/${f}">`);
	return html.replace('</head>', `${MARKER}${links.join('')}</head>`);
}
/** The page without its preload links, which a production build has in its file. */
const withoutPreloads = (html: string) => html.replace(/<link rel="modulepreload"[^>]*>/g, '');
const PAGE = withPreloads(readFileSync(join(DIST, 'studio/index.html'), 'utf8'));
const MAIN = /component-url="(\/_astro\/StudioIsland\.[^"]+)"/.exec(PAGE)?.[1] ?? '';
const NAMED = [...PAGE.matchAll(/<link rel="modulepreload" href="(\/_astro\/[^"]+)"/g)].map((m) => m[1]);
const IMPORTED = NAMED.find((f) => f !== MAIN) ?? '';
/** A file the app shares with a module script of the page, which imports it on its own. */
const SHARED = NAMED.find((f) => f.includes('/crash-sentinel.')) ?? '';

/** A server that lacks `gone`, with a list of what was asked for. A path in `once` is served one time and is then gone.
 *  `secondTry`: the files are there again for Astro's second try, which asks under `?astro-retry=`. */
async function publishedSite({ page, editWorker, secondTry, keeps }: { keeps?: boolean; secondTry?: boolean; page?: (html: string, url: URL) => string; editWorker?: (source: string) => string } = {}) {
	const gone = new Set<string>();
	const once = new Set<string>();
	const asked: string[] = [];
	const { server, origin } = await serveDist(DIST, editWorker, {
		gone: (url) => {
			asked.push(url.pathname + url.search);
			if (once.delete(url.pathname)) {
				gone.add(url.pathname);
				return false;
			}
			return gone.has(url.pathname) && !(secondTry && url.searchParams.has('astro-retry'));
		},
		keeps,
		page: (html, url) => (page ? page(html, url) : withPreloads(html)),
	});
	const times = (path: string) => asked.filter((a) => a === path).length;
	return { server, url: `${origin}/studio/`, gone, once, asked, times };
}

function stop(server: Server) {
	server.closeAllConnections();
	server.close();
}

/** Counts the pages this tab asks for, one it leaves before it is parsed included. */
function loadsOf(page: Page) {
	const seen = { n: 0 };
	page.on('request', (r) => {
		if (r.isNavigationRequest() && r.frame() === page.mainFrame()) seen.n++;
	});
	return seen;
}

const waitIs = (page: Page, state: string) => expect(page.locator('html')).toHaveAttribute('data-start-wait', state, { timeout: 30_000 });

/** Each case runs in Chromium and Firefox, and in WebKit, whose module loader remembers a failure until the page goes. */
type Args = Pick<PlaywrightTestArgs & PlaywrightWorkerArgs & PlaywrightWorkerOptions, 'page' | 'playwright' | 'browserName'>;
function inEveryBrowser(title: string, body: (args: Args, info: TestInfo) => Promise<void>) {
	test(`${title} @gecko`, ({ page, playwright, browserName }, info) => body({ page, playwright, browserName }, info));
	test(`${title} (WebKit) @webkit-tablet`, ({ page, playwright, browserName }, info) => body({ page, playwright, browserName }, info));
}

inEveryBrowser('the Studio starts by itself when its main script arrives late', async ({ page }) => {
	test.setTimeout(120_000);
	const site = await publishedSite();
	const loads = loadsOf(page);
	try {
		site.gone.add(MAIN);
		// Astro's own words, once its second try has failed too.
		const failed = page.waitForEvent('console', { predicate: (m) => m.text().includes('Error hydrating'), timeout: 30_000 });
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		await failed;
		expect(loads.n).toBe(1);
		site.gone.delete(MAIN);
		await waitForStudioPaint(page);
		expect(loads.n).toBe(2);
		expect(page.url()).not.toContain('__fresh');
	} finally {
		stop(site.server);
	}
});

// The next page may reach a server that still lacks the file, so it has to start from the copy the wait left in this browser.
// A profile on disk: the usual test page is a private one, and there WebKit keeps nothing between pages.
inEveryBrowser('the new page starts from the files the wait fetched', async ({ playwright, browserName }, info) => {
	test.setTimeout(120_000);
	const site = await publishedSite();
	const context = await playwright[browserName].launchPersistentContext(info.outputPath('profile'), { viewport: { width: 1180, height: 703 }, serviceWorkers: 'block' });
	try {
		const page = context.pages()[0] ?? (await context.newPage());
		site.gone.add(MAIN);
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		await waitIs(page, 'waiting');
		site.gone.delete(MAIN);
		site.once.add(MAIN);
		await waitForStudioPaint(page);
		expect(site.gone.has(MAIN), 'the script was served once, then gone again').toBe(true);
	} finally {
		await context.close();
		stop(site.server);
	}
});

inEveryBrowser('the Studio waits for every startup file, not only its main script', async ({ page }) => {
	test.setTimeout(120_000);
	const site = await publishedSite();
	const loads = loadsOf(page);
	try {
		site.gone.add(MAIN).add(IMPORTED);
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		await waitIs(page, 'waiting');
		site.gone.delete(MAIN);
		// Two more rounds of asking, with the main script there and the file it imports not.
		const before = site.times(IMPORTED);
		await expect.poll(() => site.times(IMPORTED), { timeout: 30_000 }).toBeGreaterThan(before + 1);
		expect(loads.n).toBe(1);
		site.gone.delete(IMPORTED);
		await waitForStudioPaint(page);
		expect(loads.n).toBe(2);
	} finally {
		stop(site.server);
	}
});

inEveryBrowser('a script that never arrives causes no reload, and the page stops asking', async ({ page }) => {
	test.setTimeout(120_000);
	const site = await publishedSite();
	const loads = loadsOf(page);
	try {
		site.gone.add(MAIN);
		await page.clock.install();
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		await waitIs(page, 'waiting');
		await page.clock.fastForward(60_000);
		await waitIs(page, 'stopped');
		const asked = site.times(MAIN);
		await page.clock.fastForward(60_000);
		// The bar comes up 20 s after the page did, by a CSS delay the clock above does not move.
		await expect(page.getByRole('status').getByRole('link', { name: 'Reload' })).toBeVisible({ timeout: 40_000 });
		expect(site.times(MAIN)).toBe(asked);
		expect(loads.n).toBe(1);
	} finally {
		stop(site.server);
	}
});

// Without the service worker the next page comes over the network and could get lost, so there is no second reload then.
for (const [who, serviceWorkers, pages] of [
	['reloads once, then stops and offers Reload', 'block', 2],
	['reloads twice with the service worker in charge, then stops and offers Reload', 'allow', 3],
] as const)
inEveryBrowser(`a release that never starts ${who}`, async ({ playwright, browserName }, info) => {
	test.setTimeout(120_000);
	// The missing file is one the page does not name, so everything it names is here and the start still fails.
	const site = await publishedSite({ page: () => PAGE.replace(`<link rel="modulepreload" href="${IMPORTED}">`, '') });
	const context = await playwright[browserName].launchPersistentContext(info.outputPath('profile'), { viewport: { width: 1180, height: 703 }, serviceWorkers });
	try {
		const page = context.pages()[0] ?? (await context.newPage());
		const loads = loadsOf(page);
		let failures = 0;
		page.on('console', (m) => {
			if (m.text().includes('Error hydrating')) failures++;
		});
		// The named main script is missing first, so the page waits until the test has the worker it wants.
		site.gone.add(IMPORTED).add(MAIN);
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		await waitIs(page, 'waiting');
		if (serviceWorkers === 'allow') await workerInControl(page);
		site.gone.delete(MAIN);
		// The last page fails as well, and its script has decided by then: it runs before Astro logs the failure.
		await expect.poll(() => failures, { timeout: 60_000 }).toBe(pages);
		expect(loads.n).toBe(pages);
		await expect(page.locator('html')).not.toHaveAttribute('data-start-wait');
		await expect(page.getByRole('status').getByRole('link', { name: 'Reload' })).toBeVisible({ timeout: 40_000 });
		// The checks above wait, and one more page would pass them too.
		expect([loads.n, failures]).toEqual([pages, pages]);
	} finally {
		await context.close();
		stop(site.server);
	}
});

// The page checks that the server answers just before it leaves. A connection that drops after that answer must not leave the
// person on the browser's error page (#4772).
inEveryBrowser('the new page opens even when the server never answers for it again: the service worker held it', async ({ playwright, browserName }, info) => {
	test.setTimeout(120_000);
	const site = await publishedSite();
	const context = await playwright[browserName].launchPersistentContext(info.outputPath('profile'), { viewport: { width: 1180, height: 703 }, serviceWorkers: 'allow' });
	let lost = 0;
	site.server.prependListener('request', (req) => {
		if (!req.url?.includes('__fresh=') || !req.headers.accept?.includes('text/html')) return;
		lost++;
		req.socket.destroy();
	});
	try {
		const page = context.pages()[0] ?? (await context.newPage());
		site.gone.add(MAIN);
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		await waitIs(page, 'waiting');
		await workerInControl(page);
		site.gone.delete(MAIN);
		await waitForStudioPaint(page);
		expect(lost, 'the browser did not ask for the page it already held').toBe(0);
	} finally {
		await context.close();
		stop(site.server);
	}
});

/** From `arm()` on, the first two answers for `path` stop halfway and their connection dies. Two, because a browser heals one
 *  by itself: the import asks again for what the preload link lost. */
function cutTwice(server: Server, path: string) {
	const state = { left: 0, cuts: 0, arm: () => (state.left = 2) };
	server.prependListener('request', (req, res) => {
		if (!state.left || new URL(req.url ?? '', 'http://x').pathname !== path) return;
		state.left--;
		state.cuts++;
		res.end = ((body: Buffer) => {
			res.write(body.subarray(0, body.length >> 1), () => req.socket.destroy());
			return res;
		}) as typeof res.end;
	});
	return state;
}

// The page after a failed start can lose a file too (#4772). It asks again before Astro imports anything, so no third page is needed.
for (const [what, file] of [
	['a file', IMPORTED],
	['a file a script of the page needs as well', SHARED],
])
inEveryBrowser(`the new page asks again for ${what} it loses twice itself`, async ({ page }) => {
	test.setTimeout(120_000);
	expect(NAMED, 'the build still names this file').toContain(file);
	const site = await publishedSite({ keeps: false });
	const loads = loadsOf(page);
	const cut = cutTwice(site.server, file);
	site.server.prependListener('request', (req) => {
		if (req.headers.accept?.includes('text/html') && req.url?.includes('__fresh=')) cut.arm();
	});
	try {
		site.gone.add(IMPORTED);
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		await waitIs(page, 'waiting');
		site.gone.delete(IMPORTED);
		await waitForStudioPaint(page);
		expect(cut.cuts).toBe(2);
		expect(loads.n).toBe(2);
	} finally {
		stop(site.server);
	}
});

// Where the browser offers no service worker (an app's built-in browser on an iPhone, for one), nothing else asks again, and the
// request for a new page can get lost too. So the first page asks again itself, and no second one is needed.
for (const [what, file] of [
	['a file', IMPORTED],
	['a file a script of the page needs as well', SHARED],
])
inEveryBrowser(`with no service worker to be had, the first page asks again for ${what} it loses twice`, async ({ page }) => {
	test.setTimeout(120_000);
	await page.addInitScript(() => delete (Navigator.prototype as { serviceWorker?: unknown }).serviceWorker);
	const site = await publishedSite({ keeps: false });
	const loads = loadsOf(page);
	const cut = cutTwice(site.server, file);
	cut.arm();
	try {
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		expect(cut.cuts).toBe(2);
		expect(loads.n).toBe(1);
	} finally {
		stop(site.server);
	}
});

inEveryBrowser('a start that Astro’s second try saves is not reloaded', async ({ page }) => {
	test.setTimeout(120_000);
	const site = await publishedSite({ secondTry: true });
	const loads = loadsOf(page);
	try {
		site.gone.add(MAIN);
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		expect(site.asked.some((a) => a.startsWith(`${MAIN}?astro-retry=`)), 'the second try happened').toBe(true);
		expect(loads.n).toBe(1);
		await expect(page.locator('html')).not.toHaveAttribute('data-start-wait');
	} finally {
		stop(site.server);
	}
});

inEveryBrowser('an old page still moves to the new one at once', async ({ page }) => {
	test.setTimeout(120_000);
	const OLD = MAIN.replace('.', '.OLD');
	const site = await publishedSite({ page: (_html, url) => (url.searchParams.has('__fresh') ? PAGE : PAGE.replaceAll(MAIN, OLD)) });
	const loads = loadsOf(page);
	try {
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		expect(loads.n).toBe(2);
	} finally {
		stop(site.server);
	}
});

for (const worker of [true, false])
inEveryBrowser(`a normal start asks for nothing twice${worker ? '' : ', also with no service worker to be had'}`, async ({ page }) => {
	if (!worker) await page.addInitScript(() => delete (Navigator.prototype as { serviceWorker?: unknown }).serviceWorker);
	const site = await publishedSite();
	const loads = loadsOf(page);
	try {
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		expect(loads.n).toBe(1);
		expect(site.asked.filter((a) => a.includes('__fresh'))).toEqual([]);
		expect(NAMED.filter((f) => site.times(f) > 1)).toEqual([]);
	} finally {
		stop(site.server);
	}
});

test.describe('with the service worker', () => {
	test.use({ serviceWorkers: 'allow' });
	// The worker keeps every file but fails the module loads, so the page finds all its files here while the server is off.
	const failModules = (source: string) => {
		const at = "self.addEventListener('fetch', (event) => {";
		if (source.split(at).length !== 2) throw new Error('sw.js no longer has one fetch listener written this way: update this edit');
		return source.replace(
			at,
			`let failing = '';
let answered = 0;
self.addEventListener('message', (event) => { failing = event.data.fail ?? failing; event.ports[0].postMessage(answered); });
${at}
	if (event.request.mode === 'navigate' && event.request.url.includes('__fresh=')) failing = '';
	if (failing && new URL(event.request.url).pathname === failing) {
		if (event.request.destination === 'script') return event.respondWith(Response.error());
		answered++;
	}`,
		);
	};

	// A file held in memory would start the page without asking the worker. So the server lets nothing be kept, and WebKit,
	// which keeps preloaded files all the same, gets the page without preload links.
	const workerOnlySite = (browserName: string, editWorker = failModules) => publishedSite({ editWorker, keeps: false, page: (html) => (browserName === 'webkit' ? withoutPreloads(html) : PAGE) });
	/** A Studio this browser has stored whole, whose main script fails from the next load on. */
	const storedButFailing = async (page: Page, url: string) => {
		await page.goto(url, { waitUntil: 'domcontentloaded' });
		await workerInControl(page);
		await page.reload({ waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		await workerStoreSettled(page);
		await askWorker<number>(page, { fail: MAIN });
	};

	inEveryBrowser('with the server off, a page the worker answers is not reloaded', async ({ page, browserName }) => {
		test.setTimeout(180_000);
		const site = await workerOnlySite(browserName);
		try {
			await storedButFailing(page, site.url);
			await cutNetwork(site.server);
			await page.clock.install();
			await page.reload({ waitUntil: 'domcontentloaded' });
			const loads = loadsOf(page);
			await waitIs(page, 'waiting');
			await expect.poll(() => askWorker<number>(page, {}), { timeout: 30_000 }).toBeGreaterThan(0);
			await page.clock.fastForward(60_000);
			await waitIs(page, 'stopped');
			expect(loads.n).toBe(0);
		} finally {
			stop(site.server);
		}
	});

	// A browser remembers a failed import until the page goes, so the worker asks again before it hands on the loss (#4772).
	inEveryBrowser('a startup file cut off halfway twice is asked for again, and the page is not reloaded', async ({ page, browserName }) => {
		test.setTimeout(180_000);
		const site = await publishedSite({ keeps: false, page: (html) => (browserName === 'webkit' ? withoutPreloads(html) : PAGE) });
		const cut = cutTwice(site.server, IMPORTED);
		try {
			await page.goto(site.url, { waitUntil: 'domcontentloaded' });
			await workerInControl(page);
			await workerStoreSettled(page);
			await page.evaluate(async () => {
				for (const name of await caches.keys()) await caches.delete(name);
			});
			const before = site.times(IMPORTED);
			cut.arm();
			await page.reload({ waitUntil: 'domcontentloaded' });
			const loads = loadsOf(page);
			await waitForStudioPaint(page);
			expect(cut.cuts).toBe(2);
			expect(site.times(IMPORTED) - before, 'the file was asked for again').toBe(3);
			expect(loads.n).toBe(0);
			await expect(page.locator('html')).not.toHaveAttribute('data-start-wait');
		} finally {
			stop(site.server);
		}
	});

	/** A worker the browser stopped between the page's last check and the load after it: the page it held is gone. */
	const forgetful = (source: string) => {
		const held = 'const held = heldPage;';
		if (source.split(held).length !== 2) throw new Error('sw.js no longer reads the held page this way: update this edit');
		return failModules(source.replace(held, 'const held = null;'));
	};

	// The server answers the page's last check, the browser stops the worker, and the connection drops before the reload that follows.
	inEveryBrowser('a connection that drops at the reload starts the Studio from the stored page, if the worker was stopped as well', async ({ page, browserName }) => {
		test.setTimeout(180_000);
		const site = await workerOnlySite(browserName, forgetful);
		let armed = false;
		let dropped = 0;
		site.server.prependListener('request', (req) => {
			// A page load asks for HTML; the check before it is a fetch, which does not.
			if (armed && (dropped || (req.url?.includes('__fresh=') && req.headers.accept?.includes('text/html')))) {
				dropped++;
				req.socket.destroy();
			}
		});
		try {
			await storedButFailing(page, site.url);
			armed = true;
			await page.reload({ waitUntil: 'domcontentloaded' });
			await expect.poll(() => dropped, { timeout: 30_000 }).toBeGreaterThan(0);
			await waitForStudioPaint(page);
			expect(page.url()).not.toContain('__fresh');
		} finally {
			stop(site.server);
		}
	});
});
