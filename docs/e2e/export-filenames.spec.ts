import type { Browser, BrowserContextOptions, Page } from '@playwright/test';
import { CHROME, expect, expectNotice, gotoStudio, noNotice, notices, pressNotice, test } from './studio-fixture';

// EXPORTS KEEP THE DECK'S NAME — on every engine, and natively on iOS.
//
// The bug (#2555): every export saved as `<uuid>.<ext>` on the owner's iPhone in Firefox. Firefox
// for iOS saves a page's blob: download with its own script, which names the file after the URL's
// UUID and ignores the `download` attribute. So on iOS EVERY browser — Safari, Firefox, Chrome —
// now saves through the share sheet with a named File, behind one "<file> is ready · Save" notice;
// the desktop keeps a one-tap download named on the URL itself (download.js).
//
// Where each half runs:
//   desktop (Chromium) + gecko (Firefox) — the one-tap download: the saved name is the deck's.
//   mobile (Chromium at phone width) + webkit-phone (real WebKit at iPhone 15 Pro) — the iOS
//     save, once per iOS browser user agent. All three are WebKit on a real iPhone; the user
//     agent is what download.js keys on, and what the Share sheet keys its notice on.
//
// WHAT THIS CANNOT REACH: the iOS share sheet itself, and Firefox for iOS's own download script.
// Neither exists in a Linux browser, so `navigator.share` is stubbed to record what it was handed.
// The test pins everything up to that hand-off — that no link download fires, that one notice
// is open, that its Save action shares ONE named file and no title, and that the notice closes
// when the author moves on. What iOS then does with
// the file is verified on a device (the owner's iPhone 15 Pro, PR #2555).

const IOS_AGENTS = {
	safari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1',
	firefox: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/157.0 Mobile/15E148 Safari/604.1',
	chrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/141.0.7390.41 Mobile/15E148 Safari/604.1',
};

/** The open "<file> is ready" notices: one at most, as one Save pill at most is on screen. */
const openSaves = async (page: Page) => (await notices(page)).filter((n) => n.open && /is ready/.test(n.message));

async function openExport(page: Page, row: RegExp) {
	await page.getByRole('button', { name: 'Share', exact: true }).first().click();
	await page.getByRole('dialog').getByRole('button', { name: row }).first().click();
}

test('@gecko a desktop export downloads under the deck name, with no Save notice', async ({ page }) => {
	test.setTimeout(180_000);
	await gotoStudio(page);
	await openExport(page, /^PDF/);
	const download = page.waitForEvent('download', { timeout: 150_000 });
	await page.getByRole('dialog').getByRole('button', { name: /^Download PDF/ }).click();
	expect((await download).suggestedFilename()).toMatch(/^[a-z0-9-]+\.pdf$/);
	expect((await download).suggestedFilename()).not.toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
	// The desktop says "PDF ready" once the file is out; by then a Save notice would have been raised.
	await expectNotice(page, /^PDF ready/);
	expect(await noNotice(page, /is ready/)).toBe(true);
});

// `tapCounts` pins `navigator.userActivation.isActive`, which download-ios.js reads to open the share
// sheet straight from the Export tap. Left to the engine, it would depend on whether the export
// finished inside the tap's window: a race, not a test. Off is the Save-notice path (a slow export,
// or Safari before 16.4); on is the direct path.
async function iosPage(browser: Browser, userAgent: string, tapCounts = false): Promise<Page> {
	// A fresh context per user agent, on the project's own device settings (iPhone 15 Pro on
	// webkit-phone, a phone viewport on mobile). `defaultBrowserType` is a device field, not a
	// context option.
	const { defaultBrowserType: _engine, ...use } = test.info().project.use as BrowserContextOptions & { defaultBrowserType?: string };
	const context = await browser.newContext({ ...use, userAgent, hasTouch: true, isMobile: browser.browserType().name() !== 'firefox' });
	const page = await context.newPage();
	await page.addInitScript((active: boolean) => {
		Object.defineProperty(navigator, 'userActivation', { configurable: true, get: () => ({ isActive: active, hasBeenActive: true }) });
		const w = window as unknown as { __shared: { names: string[]; keys: string[] }[]; __saveNotices: number };
		w.__shared = [];
		// Each iOS save raises its notice through this event (download-ios.js), so the count is
		// the signal that a save has reached the notice — no guessed sleep.
		w.__saveNotices = 0;
		window.addEventListener('lattice:notify-action', () => { w.__saveNotices += 1; });
		Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
		Object.defineProperty(navigator, 'share', {
			configurable: true,
			value: async (d: ShareData) => {
				w.__shared.push({ names: (d.files ?? []).map((f) => f.name), keys: Object.keys(d) });
			},
		});
	}, tapCounts);
	return page;
}

for (const [name, ua] of Object.entries(IOS_AGENTS)) {
	test(`@mobile @webkit-phone iOS ${name}: an export ends in one Save notice that shares the named file`, async ({ browser }) => {
		test.setTimeout(240_000);
		const page = await iosPage(browser, ua);
		const downloads: string[] = [];
		page.on('download', (d) => downloads.push(d.suggestedFilename()));
		await gotoStudio(page);

		// 1 · Export: one notice, naming the file, with a Save action — and no link download.
		await openExport(page, /^PDF/);
		await page.getByRole('dialog').getByRole('button', { name: /^Download PDF/ }).click();
		await expect.poll(async () => (await openSaves(page)).length, { timeout: 150_000 }).toBe(1);
		const [save] = await openSaves(page);
		expect(save.message).toMatch(/\.pdf is ready/);
		expect(save.actions).toEqual(['Save']);
		expect(await noNotice(page, /^PDF ready( \([^)]+\))?\.?$/), 'the Share sheet\'s own "ready." doubles the Save notice').toBe(true);
		expect(downloads, 'an iOS export must not fall back to a link download (Firefox names it after the UUID)').toEqual([]);

		// 1b · The sheet answers to a keyboard only while one of its text fields has focus. A
		// visual viewport that reports a keyboard with nothing focused (the owner's iPhone, after
		// a Webpage export) must not lift or shorten it: the Share sheet stays full height.
		const full = await page.getByRole('dialog').boundingBox();
		await page.evaluate(() => {
			document.documentElement.style.setProperty('--kb', '300px');
			document.documentElement.style.setProperty('--vvh', '360px');
		});
		const fake = await page.getByRole('dialog').boundingBox();
		expect(fake?.y, 'the sheet moved with a keyboard nobody raised').toBeCloseTo(full?.y ?? -1, 0);
		expect(fake?.height, 'the sheet shrank for a keyboard nobody raised').toBeCloseTo(full?.height ?? -1, 0);
		await page.evaluate(() => {
			document.documentElement.style.removeProperty('--kb');
			document.documentElement.style.removeProperty('--vvh');
		});

		// 1c · Exporting the same file again before tapping Save keeps ONE open notice. The second
		// export used to retire its own notice (notify reuses a live slot's id), leaving nothing.
		await page.getByRole('dialog').getByRole('button', { name: /^Download PDF/ }).click();
		await expect
			.poll(() => page.evaluate(() => (window as unknown as { __saveNotices: number }).__saveNotices), { timeout: 150_000 })
			.toBe(2);
		const again = await openSaves(page);
		expect(again, 'a second export in a row left no Save notice').toHaveLength(1);
		expect(again[0].message).toMatch(/\.pdf is ready/);

		// 2 · Save shares one named file, no title.
		await pressNotice(page, /is ready/, 'Save');
		const shared = await page.evaluate(() => (window as unknown as { __shared: { names: string[]; keys: string[] }[] }).__shared);
		expect(shared).toHaveLength(1);
		expect(shared[0].names).toHaveLength(1);
		expect(shared[0].names[0]).toMatch(/^[a-z0-9-]+\.pdf$/);
		expect(shared[0].keys, 'a title rides along as a second item, which Save to Files writes out as a text file').toEqual(['files']);

		// 3 · A waiting Save notice closes when the author moves on to another format.
		await page.getByRole('button', { name: /All formats/ }).click();
		await page.getByRole('dialog').getByRole('button', { name: /^PowerPoint/ }).first().click();
		await page.getByRole('dialog').getByRole('button', { name: /^Download PowerPoint/ }).click();
		await expectNotice(page, /\.pptx is ready/, { timeout: 150_000 });
		await page.getByRole('button', { name: /All formats/ }).click();
		await expect.poll(async () => (await openSaves(page)).length).toBe(0);
		await page.context().close();
	});
}

// The direct path (the owner's call, 2026-12-11: three taps to save was friction). While the Export
// tap still counts, the share sheet opens at once with the named file: no Save notice, no link.
test('@mobile @webkit-phone iOS, the tap still counts: an export opens the share sheet straight away', async ({ browser }) => {
	test.setTimeout(240_000);
	const page = await iosPage(browser, IOS_AGENTS.firefox, true);
	const downloads: string[] = [];
	page.on('download', (d) => downloads.push(d.suggestedFilename()));
	await gotoStudio(page);
	await openExport(page, /^PDF/);
	await page.getByRole('dialog').getByRole('button', { name: /^Download PDF/ }).click();
	await expect
		.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length), { timeout: 150_000 })
		.toBe(1);
	const shared = await page.evaluate(() => (window as unknown as { __shared: { names: string[]; keys: string[] }[] }).__shared);
	expect(shared[0].names).toHaveLength(1);
	expect(shared[0].names[0]).toMatch(/^[a-z0-9-]+\.pdf$/);
	expect(shared[0].keys).toEqual(['files']);
	expect(await openSaves(page), 'a Save notice waited although the sheet opened directly').toHaveLength(0);
	expect(downloads, 'an iOS export must not fall back to a link download').toEqual([]);
	await page.context().close();
});

// The direct path with several files: Foundry's component Export saves three in one loop, and the
// owner's friction case was exactly this one. Every file of the tap opens in ONE sheet.
test('@mobile @webkit-phone iOS, the tap still counts: a Foundry component export opens its three files in one share sheet', async ({ browser }) => {
	test.setTimeout(240_000);
	const page = await iosPage(browser, IOS_AGENTS.firefox, true);
	const downloads: string[] = [];
	page.on('download', (d) => downloads.push(d.suggestedFilename()));
	await gotoStudio(page);
	await page.getByRole('button', { name: CHROME.workspaceLauncher }).click();
	await page.getByRole('menuitem', { name: /Foundry/ }).click();
	await page.getByRole('button', { name: 'Component', exact: true }).click();
	// Icon-only at phone width: its name comes from aria-label (it had none before this test).
	await page.getByRole('button', { name: 'Export', exact: true }).click();
	await expect
		.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length), { timeout: 60_000 })
		.toBe(1);
	const shared = await page.evaluate(() => (window as unknown as { __shared: { names: string[]; keys: string[] }[] }).__shared);
	expect(shared[0].names, 'the three files did not land in one sheet').toHaveLength(3);
	expect(shared[0].names.map((n) => n.split('.').slice(1).join('.')).sort()).toEqual(['manifest.json', 'skeleton.md', 'styles.css']);
	expect(shared[0].keys).toEqual(['files']);
	expect(await openSaves(page), 'a Save notice waited although the sheet opened directly').toHaveLength(0);
	expect(downloads, 'an iOS export must not fall back to a link download').toEqual([]);
	await page.context().close();
});
