import { expect, type Page, test } from '@playwright/test';
import { expectNotice, forgetKeptNotices, keepNotices } from './notices';
import { cutNetwork, serveDist, workerInControl, workerStoreSettled } from './serve-dist';
import { CHROME, railButtons, setCodeEditorContent, waitForStudioPaint } from './studio-fixture';

// THE SLIDE MAP, FIND, THE DELETED LIST AND COMPOSE FAIL ALONE (#4724). Each loads its code on the click, so with no network the
// first press fails. That used to replace the whole Studio with the Reload card, and the open map was remembered, so
// every reload showed the card again: the author was locked out of the deck until the connection came back.
// A real network cut with the service worker on, not context.setOffline(): see serve-dist.ts.
test.use({ serviceWorkers: 'allow' });

const TYPED = 'A line typed with no network.';
const MAP_KEY = 'feybon-studio-map';

/** Press a button from inside the page: on a worker-controlled page Playwright's Firefox click can hang (gotchas/browser-engine.md). */
async function press(page: Page, name: string, buttons = page.getByRole('button', { name, exact: true })): Promise<void> {
	const button = buttons.filter({ visible: true }).first();
	await expect(button).toBeEnabled();
	await button.evaluate((el: HTMLElement) => {
		setTimeout(() => el.click(), 0);
	});
}

/** The editor the author's settings hold: the one the next load opens. */
function savedEditor(page: Page): Promise<string | undefined> {
	return page.evaluate(() => JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}').editMode);
}

/** The Studio is up: the slide pills and the editor show, the typed text is in it, and no Reload card covers them. */
async function expectStudioUp(page: Page): Promise<void> {
	await expect(railButtons(page).first()).toBeVisible({ timeout: 30_000 });
	await expect(page.locator('.cm-content').first()).toContainText(TYPED);
	await expect(page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Reload' }) })).toHaveCount(0);
}

/** Visit the Studio online at `posture`, in a session whose files the service worker keeps. */
async function openOnline(page: Page, origin: string, posture: 'read' | 'craft'): Promise<void> {
	await page.addInitScript((p) => {
		// Only the first load: a reload must open at the stop the author moved to.
		if (!localStorage.getItem('feybon-studio-settings')) localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: p, editMode: 'source' }));
	}, posture);
	await page.goto(`${origin}/studio/`, { waitUntil: 'domcontentloaded' });
	await workerInControl(page);
	// The controlled load is the one whose files are kept.
	await page.reload({ waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
}

const failsAlone = async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin } = await serveDist();
	try {
		await keepNotices(page);
		await openOnline(page, origin, 'craft');
		await expect(page.locator('.cm-content').first()).toBeVisible({ timeout: 30_000 });
		await workerStoreSettled(page);
		await cutNetwork(server);

		await page.locator('.cm-content').first().focus();
		await setCodeEditorContent(page, 'Deck source', `# Offline\n\n${TYPED}\n`); // not a bare select-all and insert (gotchas/browser-engine.md)

		await press(page, 'Slide map');
		await expectNotice(page, "The slide map couldn't open.");
		await expectStudioUp(page);
		expect(await page.evaluate((k) => localStorage.getItem(k), MAP_KEY), 'a map that failed is not remembered as open').toBe('0');

		await press(page, 'Find and replace');
		await expectNotice(page, "Find and replace couldn't open.");
		await expect(page.getByRole('search', { name: 'Find and replace' })).toHaveCount(0);
		await expectStudioUp(page);

		// A browser locked out before this fix still holds the open map. Its next load has to recover by itself.
		await page.evaluate((k) => localStorage.setItem(k, '1'), MAP_KEY);
		await page.reload({ waitUntil: 'domcontentloaded' });
		await expectStudioUp(page);
		await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), MAP_KEY)).toBe('0');

		// The Deleted list says so inside its own sheet, as the other panels do, and closing the sheet leaves the Studio.
		await press(page, CHROME.versionHistory);
		const sheet = page.getByRole('dialog');
		await sheet.getByRole('tab', { name: 'Deleted' }).focus();
		await page.keyboard.press('Enter');
		await expect(sheet.getByRole('button', { name: 'Reload' })).toBeVisible({ timeout: 30_000 });
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expectStudioUp(page);
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('offline, the slide map, Find and the Deleted list fail alone and the deck stays open @gecko', failsAlone);
test('offline, the slide map, Find and the Deleted list fail alone and the deck stays open (WebKit) @webkit-tablet', failsAlone);

test.describe('with no service worker', () => {
	// The Library's backup dialog is fetched ahead, so a cut network no longer stops it. Its file fails every time here instead.
	test.use({ serviceWorkers: 'block' });
	const backupFailsAlone = async ({ page }: { page: Page }) => {
		let refused = 0;
		await page.route(/\/_astro\/BackupRestoreDialog\.[^/]+\.js/, (route) => {
			refused++;
			return route.abort();
		});
		await keepNotices(page);
		await page.addInitScript(() => localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'craft', editMode: 'source' })));
		await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		await press(page, CHROME.library);
		// The panel's placeholder draws the same button, and it does nothing.
		await expect(page.getByRole('button', { name: 'Backup and restore', exact: true })).toBeVisible();
		await expect(page.locator('[data-panel-shell]')).toHaveCount(0, { timeout: 30_000 });
		// Twice: a dialog that failed once must be able to say so again.
		for (let n = 0; n < 2; n++) {
			await forgetKeptNotices(page);
			await press(page, 'Backup and restore');
			await expectNotice(page, "Backup and restore couldn't open.");
			await expect(page.getByRole('button', { name: 'Import files', exact: true })).toBeVisible();
			await expect(page.getByRole('dialog', { name: 'Backup and restore' })).toHaveCount(0);
			await expect(page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Reload' }) })).toHaveCount(0);
		}
		expect(refused).toBeGreaterThan(0);
	};
	test('a backup dialog that cannot load leaves the Library and the deck open @gecko', backupFailsAlone);
	test('a backup dialog that cannot load leaves the Library and the deck open (WebKit) @webkit-tablet', backupFailsAlone);
});

// The ⋯ beside the current slide loads its menu when the strip first shows it, which the Read stop never does. Going from
// Read to editing with no network therefore meets a file nobody fetched; the strip has to stay a plain navigator.
const menuFailsAlone = async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin, hits } = await serveDist();
	try {
		await openOnline(page, origin, 'read');
		await expect(page.getByRole('button', { name: CHROME.editThisSlide })).toBeVisible({ timeout: 30_000 });
		// Mounted but hidden at Read. Its code has to be in before the cut, or the editor is what fails.
		await expect(page.locator('.cm-content').first()).toBeAttached({ timeout: 30_000 });
		await workerStoreSettled(page);
		expect(hits.filter((p) => /\/_astro\/menu\./.test(p)), 'the menu was fetched online, so nothing here can fail').toEqual([]);
		await cutNetwork(server);

		// The boundary that caught the failed load logs it. Checked any sooner, the strip is up on a broken build as well.
		const caught = () => page.waitForEvent('console', { predicate: (m) => /\[ErrorBoundary\] caught (The slide menu|Feybon Studio)/.test(m.text()), timeout: 60_000 });
		const up = async () => {
			await expect(railButtons(page).first()).toBeVisible({ timeout: 30_000 });
			await expect(page.locator('.cm-content, .ProseMirror').first()).toBeVisible({ timeout: 30_000 });
			// The menu's place holder is there and its button is not: the menu's file did fail.
			await expect(page.locator('[data-strip-menu=""]').first()).toBeAttached();
			await expect(page.getByRole('button', { name: 'Slide actions' })).toHaveCount(0);
			await expect(page.getByRole('button', { name: 'Reload' })).toHaveCount(0);
		};
		for (const act of [() => press(page, CHROME.editThisSlide), () => page.reload({ waitUntil: 'domcontentloaded' })]) {
			const failure = caught();
			await act();
			await failure;
			await up();
		}
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('offline, editing from the Read stop works though the slide menu never loaded @gecko', menuFailsAlone);
test('offline, editing from the Read stop works though the slide menu never loaded (WebKit) @webkit-tablet', menuFailsAlone);

// A browser set to save data does not fetch Compose ahead. Picking it with no network has to leave the author in Source,
// also after a reload, which opens the editor they last picked.
const composeFailsAlone = async ({ page }: { page: Page }) => {
	test.setTimeout(180_000);
	const { server, origin, hits } = await serveDist();
	try {
		await keepNotices(page);
		await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true, addEventListener() {}, removeEventListener() {} } }));
		await openOnline(page, origin, 'craft');
		const source = page.locator('.cm-content').first();
		await expect(source).toBeVisible({ timeout: 30_000 });
		await workerStoreSettled(page);
		expect(hits.filter((p) => /\/_astro\/ComposeView\./.test(p)), 'Compose was fetched online, so nothing here can fail').toEqual([]);
		await cutNetwork(server);
		await source.focus();
		await setCodeEditorContent(page, 'Deck source', `# Offline\n\n${TYPED}\n`); // not a bare select-all and insert (gotchas/browser-engine.md)

		await press(page, 'Compose', page.locator('button', { hasText: /^Compose$/ }));
		await expectNotice(page, "Compose couldn't open.");
		await expectStudioUp(page);

		await forgetKeptNotices(page);
		await page.reload({ waitUntil: 'domcontentloaded' });
		await expectNotice(page, "Compose couldn't open.");
		await expectStudioUp(page);
		// Compose is still the saved choice. Picking Source, already on screen, has to be kept as one. By its group: just
		// after a load the page still holds the pre-paint copy of this toggle, which does nothing.
		expect(await savedEditor(page)).toBe('compose');
		await press(page, 'Source', page.getByRole('group', { name: 'Writing mode' }).locator('[data-edit-seg="source"]'));
		await expect.poll(() => savedEditor(page)).toBe('source');
	} finally {
		server.closeAllConnections();
		server.close();
	}
};
test('offline, Compose that never loaded leaves the author in Source @gecko', composeFailsAlone);
test('offline, Compose that never loaded leaves the author in Source (WebKit) @webkit-tablet', composeFailsAlone);

// A phone hides its bars while the author types in Compose, and Compose is what brings them back. If it fails at that
// moment (here: a panel inside it cannot load), the bars have to return with Source, or Share and Present are out of reach.
// Chromium only: Firefox has no phone mode, and the keyboard is set by hand in any engine.
test('on a phone, the bars come back when Compose fails while they are hidden', async ({ browser }) => {
	test.setTimeout(120_000);
	const { server, origin } = await serveDist();
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
	try {
		const page = await context.newPage();
		await keepNotices(page);
		await page.route(/\/_astro\/LinkPanel\./, (route) => route.abort());
		await page.addInitScript(() => localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'craft', editMode: 'compose' })));
		await page.goto(`${origin}/studio/`, { waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		await page.getByRole('button', { name: /^Compose/ }).first().click();
		await page.locator('.cs-host .ProseMirror p').first().tap();
		const bars = page.getByRole('group', { name: 'Deck actions', includeHidden: true });
		await expect(bars).toHaveCSS('opacity', '1');
		await page.evaluate(() => {
			const vv = window.visualViewport as VisualViewport;
			Object.defineProperty(vv, 'height', { configurable: true, get: () => 508 });
			vv.dispatchEvent(new Event('resize'));
		});
		await expect(bars).toHaveCSS('opacity', '0');

		await page.getByRole('button', { name: 'Insert', exact: true }).filter({ visible: true }).first().tap();
		await page.getByRole('menuitem', { name: /^Link/ }).or(page.getByRole('option', { name: /^Link/ })).or(page.getByRole('dialog').getByRole('button', { name: /^Link/ })).first().click();
		await expectNotice(page, "Compose couldn't open.");
		await expect(page.locator('.cm-content').first()).toBeVisible();
		await expect(bars).toHaveCSS('opacity', '1');
	} finally {
		await context.close();
		server.closeAllConnections();
		server.close();
	}
});
