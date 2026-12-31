import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { askWorker as ask, cutNetwork, DIST, type Host, serveDist, workerInControl, workerStoreSettled } from './serve-dist';
import { enterPresent, FIRST_PAINT_TIMEOUT, railButtons, setEditorContent, waitForStudioPaint } from './studio-fixture';

// THE ENGINE'S SECOND FOLDER (#4786). The engine imports some 50 files, and a browser can lose one of them. It remembers that failure
// until the page goes (Safari always does), so the Studio asks once more in a second folder that only the service worker knows
// (src/lib/engine-module.ts, public/sw.js `SECOND_FOLDER`). Here the worker loses one file, at its plain address, for good: harsher than a browser that
// forgets. The file is one that the engine, the lint core (Present waits for it) and Compose's editors all import.
test.use({ serviceWorkers: 'allow' });

/** `from`: files lost from the first request on. A browser may hold a file it once had in memory and ask no worker for it (WebKit does, also across a reload). */
const loseOneFile = (from = '', everywhere = '') => (source: string) => {
	const at = "self.addEventListener('fetch', (event) => {";
	if (source.split(at).length !== 2) throw new Error('sw.js no longer has one fetch listener written this way: update this edit');
	return source.replace(
		at,
		`const did = { lose: '${from}', everywhere: '${everywhere}', lost: 0, second: 0, back: '' };
self.addEventListener('message', (event) => { Object.assign(did, event.data); event.ports[0].postMessage(did); });
${at}
	const path = new URL(event.request.url).pathname;
	if (did.back && event.request.mode === 'navigate') did.lose = '';
	if (/^\\/playground\\/r[\\de]+\\/v\\//.test(path)) did.second++;
	if (did.lose.split(' ').includes(did.everywhere ? path.replace(/\\/r[\\de]+\\//, '/') : path)) { did.lost++; return event.respondWith(Response.error()); }`,
	);
};
/** A file only charts import, also the callout layer. */
const { base: ESM, entries } = (() => {
	const version = readdirSync(`${DIST}/playground/v`)[0];
	const base = `/playground/v/${version}/esm/`;
	return { base, entries: JSON.parse(readFileSync(`${DIST}${base}chunks.json`, 'utf8')).entries as Record<string, string[]> };
})();
const CHART_FILE = `${ESM}${entries['chart-bar.js'].find((f) => !entries['engine.js'].includes(f) && entries['callout-place.js'].includes(f))}`;
/** Until the worker is in charge the page asks the server itself, and must not get the file there either. A worker's own fetch is no script. */
const lostToPages: Host = { gone: (url, req) => url.pathname === CHART_FILE && req.headers['sec-fetch-dest'] === 'script', keeps: false };
const askWorker = (page: Page, message: Record<string, string>) => ask<{ lost: number; second: number }>(page, message);

const card = (page: Page) => page.locator('.nacre-failed');
const slide = (page: Page) => page.locator('[aria-label="Live deck preview"] iframe.live').first();
const engineUp = (page: Page) => page.evaluate(() => 'FeybonPlayground' in window).catch(() => false);

/** A Studio whose worker has every file of the engine, and one that they all share. */
async function ready(page: Page, origin: string): Promise<string> {
	await page.addInitScript(() => performance.setResourceTimingBufferSize(5000)); // it holds 250, and a start asks for more
	await page.goto(`${origin}/studio/`, { waitUntil: 'domcontentloaded' });
	await workerInControl(page);
	await page.reload({ waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
	await expect.poll(() => engineUp(page)).toBe(true);
	const file = await page.evaluate(async () => {
		const base = new URL('esm/', new URL(JSON.parse(document.querySelector('script[data-studio-boot]')?.textContent ?? '{}').engineUrl.replace(/esm\/.*/, ''), location.href));
		const { entries } = (await (await fetch(new URL('chunks.json', base))).json()) as { entries: Record<string, string[]> };
		for (const name of ['engine.js', 'lint.js', 'inline-editors.js', 'deck-facts.js']) for (const f of [name, ...entries[name]]) await fetch(new URL(f, base));
		const all = entries['engine.js'].filter((f) => entries['lint.js'].includes(f) && entries['inline-editors.js'].includes(f) && entries['chart-bar.js'].includes(f));
		return new URL(all[0], base).pathname;
	});
	expect(file).toMatch(/^\/playground\/v\/\w+\/esm\/chunk-.+\.js$/);
	return file;
}

/** From here on a failure card that shows, even for a moment, is kept. */
const watchForCards = (page: Page) =>
	page.addInitScript(() => {
		const seen: string[] = [];
		(window as unknown as { __cards: string[] }).__cards = seen;
		new MutationObserver(() => {
			const text = document.querySelector('.nacre-failed')?.textContent;
			if (text && seen.at(-1) !== text) seen.push(text);
		}).observe(document, { childList: true, subtree: true });
	});
const cards = (page: Page) => page.evaluate(() => (window as unknown as { __cards: string[] }).__cards);

const drawsOffline = async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist(DIST, loseOneFile());
	try {
		const file = await ready(page, origin);
		// The start asks for some 80 files on demand; `ClipNotice` is the warm-up's first, so the start is over by then.
		await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource').some((e) => e.name.includes('/ClipNotice.'))), { timeout: 60_000 }).toBe(true);
		await workerStoreSettled(page);
		await cutNetwork(server);
		await askWorker(page, { lose: file });
		await watchForCards(page);
		await page.reload({ waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		await expect.poll(() => engineUp(page), { timeout: FIRST_PAINT_TIMEOUT }).toBe(true);
		const did = await askWorker(page, {});
		expect(did.lost, 'the file was lost').toBeGreaterThan(0);
		expect(did.second, 'the second folder was used').toBeGreaterThan(1);
		expect(await cards(page), 'no failure was shown on the way').toEqual([]);
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('offline, the slide is drawn though a file the engine imports is lost for good @gecko', drawsOffline);
test('offline, the slide is drawn though a file the engine imports is lost for good (WebKit) @webkit-tablet', drawsOffline);

const DECK = `<!-- @meta{bar} -->

## Sales grew in the north.

- North \`$42M\`
- South \`$28M\`
- West \`$13M\`
`;

/** Both ways a chart's own file can be lost: the engine is whole, or it came from the second folder itself. */
const chartFile = (engineToo: boolean) => async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist(DIST, loseOneFile(CHART_FILE), lostToPages);
	try {
		const file = await ready(page, origin);
		if (engineToo) await askWorker(page, { lose: `${file} ${CHART_FILE}` });
		await watchForCards(page);
		await page.reload({ waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		await expect.poll(() => engineUp(page), { timeout: FIRST_PAINT_TIMEOUT }).toBe(true);
		await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
		await setEditorContent(page, DECK);
		const chart = slide(page).contentFrame().locator('section svg').first();
		await expect(chart).toBeVisible();
		// A note on it loads the callout layer, and it has to join the chart that is already there.
		await setEditorContent(page, `${DECK}\n\`@callout{[{Won back in May, for=South}]}\`\n`);
		await expect(slide(page).contentFrame().locator('svg text', { hasText: 'Won back in May' }).first()).toBeVisible();
		// Another kind of chart, after the loss.
		await setEditorContent(page, DECK.replace('@meta{bar}', '@meta{piechart}'));
		await expect(slide(page).contentFrame().locator('section.piechart svg').first()).toBeVisible();
		expect((await askWorker(page, {})).lost, 'the file was lost').toBeGreaterThan(0);
		expect(await cards(page), 'no failure was shown on the way').toEqual([]);
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('a chart is drawn though a file only charts import is lost @gecko', chartFile(false));
test('a chart is drawn though a file only charts import is lost (WebKit) @webkit-tablet', chartFile(false));
test('a chart is drawn when the engine lost a file too @gecko', chartFile(true));
test('a chart is drawn when the engine lost a file too (WebKit) @webkit-tablet', chartFile(true));

const chartGone = async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const host = { ...lostToPages };
	const { server, origin } = await serveDist(DIST, loseOneFile(CHART_FILE, 'yes'), host);
	try {
		await ready(page, origin);
		await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
		await setEditorContent(page, DECK);
		await expect(card(page).first()).toContainText('Reload to continue');
		expect((await askWorker(page, {})).lost, 'the file was lost').toBeGreaterThan(0);
		// Pressed right after an edit, the reload waits until that edit is saved.
		const again = page.waitForEvent('load');
		await setEditorContent(page, DECK.replace('West', 'Far west'));
		await card(page).first().getByRole('button', { name: 'Reload', exact: true }).click();
		await again;
		await expect(page.getByLabel('Deck source')).toContainText('Far west');
		await expect(card(page).first()).toContainText('Reload to continue', { timeout: FIRST_PAINT_TIMEOUT });
		const dialog = await enterPresent(page);
		await expect(dialog.locator('.nacre-failed')).toContainText('Reload to continue');
		// The file can be had again from the next page on: the button brings the deck back, with its chart.
		host.gone = () => false;
		await askWorker(page, { back: 'yes' });
		const loaded = page.waitForEvent('load');
		await dialog.getByRole('button', { name: 'Reload', exact: true }).click();
		await loaded;
		await expect(slide(page).contentFrame().locator('section svg').first()).toBeVisible({ timeout: FIRST_PAINT_TIMEOUT });
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('a chart that cannot be had says so, also in Present, and Reload brings it back @gecko', chartGone);
test('a chart that cannot be had says so, also in Present, and Reload brings it back (WebKit) @webkit-tablet', chartGone);

const worksOn = async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist(DIST, loseOneFile());
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	try {
		const file = await ready(page, origin);
		await askWorker(page, { lose: file });
		await watchForCards(page);
		await page.reload({ waitUntil: 'domcontentloaded' });
		errors.length = 0; // a reload ends what the page before it was still loading, and a browser may report that
		await waitForStudioPaint(page);
		await expect.poll(() => engineUp(page), { timeout: FIRST_PAINT_TIMEOUT }).toBe(true);
		// A chart loads its own file now, and registers with the engine that draws.
		// This origin has no stored settings, so the Studio opens in Compose.
		await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
		await setEditorContent(page, DECK);
		await expect.poll(() => railButtons(page).count(), { timeout: 30_000 }).toBe(1);
		await expect(slide(page).contentFrame().locator('section svg').first()).toBeVisible();
		await expect(slide(page).contentFrame().getByText('North').first()).toBeVisible();
		// Compose: its editors are modules of the same build.
		const compose = page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first();
		await compose.click();
		const words = page.locator('.ProseMirror').getByText('Sales grew in the north.');
		await words.click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Again');
		await expect(slide(page).contentFrame().getByText('Sales grew in the north. Again').first()).toBeVisible();
		// Present waits for the lint core, which imports the lost file as well.
		const dialog = await enterPresent(page);
		await expect(dialog.locator('iframe').first().contentFrame().getByText('Sales grew in the north. Again').first()).toBeVisible({ timeout: 30_000 });
		expect((await askWorker(page, {})).lost, 'the file was lost').toBeGreaterThan(0);
		expect(await cards(page), 'no failure was shown on the way').toEqual([]);
		// WebKit reports the loss itself in these words.
		expect(errors.filter((e) => !/^(Response served by service worker is an error|Cannot load )/.test(e))).toEqual([]);
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('a chart, Compose and Present work after a start that lost a file they share @gecko', worksOn);
test('a chart, Compose and Present work after a start that lost a file they share (WebKit) @webkit-tablet', worksOn);

const saysSo = async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist(DIST, loseOneFile());
	try {
		const file = await ready(page, origin);
		await askWorker(page, { lose: file, everywhere: 'yes' });
		await page.reload({ waitUntil: 'domcontentloaded' });
		const failed = card(page).filter({ visible: true }).first();
		await expect(failed.locator('.nacre-failed__text')).toContainText(/slide engine did not load/i, { timeout: FIRST_PAINT_TIMEOUT });
		await failed.getByRole('button', { name: 'Retry' }).click();
		await expect(failed.getByRole('button', { name: 'Reload' })).toBeVisible();
		// From the next page on, since anything here that asks for the engine again would bring the slide back before the press.
		await askWorker(page, { back: 'yes' });
		await failed.getByRole('button', { name: 'Reload' }).click();
		await expect.poll(() => engineUp(page), { timeout: FIRST_PAINT_TIMEOUT }).toBe(true);
		await expect(card(page)).toHaveCount(0);
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('when the second folder fails too, the preview says so and offers Retry, then Reload @gecko', saysSo);
test('when the second folder fails too, the preview says so and offers Retry, then Reload (WebKit) @webkit-tablet', saysSo);
