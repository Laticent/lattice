import { readFileSync } from 'node:fs';
import type { IncomingMessage, Server } from 'node:http';
import { join } from 'node:path';
import { expect, type Page, type PlaywrightTestArgs, type PlaywrightWorkerArgs, type PlaywrightWorkerOptions, type TestInfo, test } from '@playwright/test';
import { ENTRIES, findEntryChunk, MARKER, resolveTransitiveDeps } from '../scripts/inject-modulepreload.mjs';
import { askWorker, cutNetwork, DIST, serveDist, workerInControl, workerStoreSettled } from './serve-dist';
import { waitForStudioPaint } from './studio-fixture';

// For some seconds after a publish the host can serve the NEW page while one of its scripts is still a 404 (#4651: 404s from
// 10 to 21 s after a real publish, and one visit in 127 never started). The page then waits for its files and replaces itself
// once (src/lib/stale-deploy-recovery.js, WHEN THE START FAILED). Each case here has a server of its own that lacks files on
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

/** A server that lacks `gone`, with a list of what was asked for. A path in `once` is served one time and is then gone.
 *  `secondTry`: the files are there again for Astro's second try, which asks under `?astro-retry=`. */
async function publishedSite({ page, editWorker, secondTry, keeps, redirect, missing, alias }: { missing?: (url: URL) => boolean; alias?: (pathname: string) => string; redirect?: (url: URL) => string | undefined; keeps?: boolean; secondTry?: boolean; page?: (html: string, url: URL) => string; editWorker?: (source: string) => string } = {}) {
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
			if (missing?.(url)) return true;
			return gone.has(url.pathname) && !(secondTry && url.searchParams.has('astro-retry'));
		},
		keeps,
		redirect,
		alias,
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

/** Ten minutes of looking. Each look sets the timer of the next one, so the clock goes on in steps until the page stops. */
async function tenMinutes(page: Page) {
	await expect(async () => {
		await page.clock.fastForward(30_000);
		expect(await page.locator('html').getAttribute('data-start-wait')).toBe('stopped');
	}).toPass({ timeout: 60_000, intervals: [100] });
}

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

inEveryBrowser('a script that never arrives causes no reload, and the page stops asking after ten minutes', async ({ page }) => {
	test.setTimeout(120_000);
	const site = await publishedSite();
	const loads = loadsOf(page);
	try {
		site.gone.add(MAIN);
		await page.clock.install();
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		await waitIs(page, 'waiting');
		await tenMinutes(page);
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

inEveryBrowser('a release that never starts reloads once, not for ever', async ({ page, browserName }) => {
	test.setTimeout(120_000);
	// The missing file is one the page does not name, so everything it names is here and the start still fails.
	const site = await publishedSite({ page: () => PAGE.replace(`<link rel="modulepreload" href="${IMPORTED}">`, '') });
	const loads = loadsOf(page);
	let failures = 0;
	page.on('console', (m) => {
		if (m.text().includes('Error hydrating')) failures++;
	});
	try {
		site.gone.add(IMPORTED);
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		// The second page fails as well, and its script has decided by then: it runs before Astro logs the failure.
		// Firefox names the file that is missing, not the one that asked for it, so there the page waits for it and never reloads.
		const pages = browserName === 'firefox' ? 1 : 2;
		await expect.poll(() => failures, { timeout: 30_000 }).toBe(pages);
		// It goes on looking, for a newer build. Three more looks find this one, and none of them loads it again.
		await waitIs(page, 'waiting');
		const looks = () => site.asked.filter((a) => a.includes('__fresh=')).length;
		const before = looks();
		await expect.poll(looks, { timeout: 30_000 }).toBeGreaterThan(before + 2);
		expect([loads.n, failures]).toEqual([pages, pages]);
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

// feybon.studio, 2027-01-02: for some seconds one server answered with the old page and the new one in turn. The old page started
// from files the browser kept, its editor was a 404, and the Studio stayed on its error card until a press on Reload.
// Here the server answers old, new, old, new, old and new to the first `LOOKS` questions for a fresh page, which takes about
// 20 s, and has only the new one after that.
const LOOKS = 6;
const OLD = MAIN.replace('.', '.OLD');
function oldThenNew() {
	const state = { looks: 0, isNew: () => state.looks > LOOKS };
	const page = (_html: string, url: URL) => {
		if (url.searchParams.has('__fresh')) state.looks++;
		return state.isNew() || (state.looks > 0 && state.looks % 2 === 0) ? PAGE : PAGE.replaceAll(MAIN, OLD);
	};
	return { state, page };
}
inEveryBrowser('an old page whose editor is gone goes to the new one by itself, once the server has it', async ({ page }) => {
	test.setTimeout(120_000);
	const { state, page: answer } = oldThenNew();
	const editors = /\/_astro\/(?:Editor|ComposeView)\.[\w-]+\.js$/;
	// The old build: this one's code under its own name, so it starts, and its editor is gone.
	const site = await publishedSite({ page: answer, alias: (path) => (path === OLD ? MAIN : path), missing: (url) => !state.isNew() && editors.test(url.pathname) });
	const loads = loadsOf(page);
	try {
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		const line = page.getByRole('status').filter({ hasText: 'getting a complete copy' });
		await expect(line).toBeVisible({ timeout: 15_000 });
		// The picture of the start goes, or it lies over that line. It takes no press, so a press on the button cannot tell.
		await expect(page.locator('#studio-ssr-shell')).toBeHidden();
		await waitForStudioPaint(page);
		expect(state.isNew(), 'it waited for the new build').toBe(true);
		expect(loads.n).toBe(2);
		await expect(line).toHaveCount(0);
	} finally {
		stop(site.server);
	}
});

inEveryBrowser('an old page that cannot start goes to the new one, once the server has it', async ({ page }) => {
	test.setTimeout(120_000);
	const site = await publishedSite({ page: oldThenNew().page });
	const loads = loadsOf(page);
	try {
		await page.goto(site.url, { waitUntil: 'domcontentloaded' });
		await waitIs(page, 'waiting');
		await waitForStudioPaint(page);
		expect(loads.n).toBe(2);
	} finally {
		stop(site.server);
	}
});

inEveryBrowser('a normal start asks for nothing twice', async ({ page }) => {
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
	const workerOnlySite = (browserName: string, { editWorker = failModules, cut = (html: string) => html, redirect = (_url: URL): string | undefined => undefined } = {}) =>
		publishedSite({ editWorker, redirect, keeps: false, page: (html) => cut(browserName === 'webkit' ? withoutPreloads(html) : PAGE) });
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
			await tenMinutes(page);
			expect(loads.n).toBe(0);
		} finally {
			stop(site.server);
		}
	});

	/** 1 for the page load after a check, 0 for all else. A page load asks for HTML; the check before it is a fetch, which does not. */
	const opensFresh = (req: IncomingMessage) => (req.url?.includes('__fresh=') && req.headers.accept?.includes('text/html') ? 1 : 0);

	// A page that breaks off halfway never starts: its scripts are named at its end. So the page the last check brought is the one that opens.
	// The address goes on after a `#`, as a live session's does: only the page load carries that part, the check does not.
	inEveryBrowser('the reload opens the page its check brought, though the server would send only half of the next one', async ({ page, browserName }) => {
		test.setTimeout(180_000);
		let opened = 0;
		const site = await workerOnlySite(browserName, { cut: (html) => (opened ? html.slice(0, html.length / 4) : html) });
		site.server.prependListener('request', (req) => void (opened += opensFresh(req)));
		try {
			await storedButFailing(page, `${site.url}#s2`);
			const loads = loadsOf(page);
			await page.reload({ waitUntil: 'domcontentloaded' });
			await expect.poll(() => loads.n, { message: 'the reload, and the page it brings by itself', timeout: 30_000 }).toBe(2);
			await waitForStudioPaint(page);
			expect(opened, 'the server was not asked for the page again').toBe(0);
			expect(page.url()).not.toContain('__fresh');
		} finally {
			stop(site.server);
		}
	});

	// A network's sign-in page answers in the site's place for a while. Two checks, because the first is not the one the start waits for: a
	// script that fails to load asks too. Firefox never settles a redirected answer that comes through a worker.
	inEveryBrowser('a check that is sent elsewhere is tried again', async ({ page, browserName }) => {
		test.setTimeout(180_000);
		let sent = 0;
		const site = await workerOnlySite(browserName, { redirect: (url) => (url.searchParams.has('__fresh') && sent++ < 2 ? '/offline/' : undefined) });
		try {
			await storedButFailing(page, site.url);
			await page.reload({ waitUntil: 'domcontentloaded' });
			await waitForStudioPaint(page);
			expect(sent, 'two checks were sent elsewhere, a later one was not').toBeGreaterThan(2);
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
		const site = await workerOnlySite(browserName, { editWorker: forgetful });
		let armed = false;
		let dropped = 0;
		site.server.prependListener('request', (req) => {
			if (armed && (dropped || opensFresh(req))) {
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
