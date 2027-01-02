// @critical: Google Drive sync
import type { BrowserContext, Page, TestInfo } from '@playwright/test';
import { GOOGLE_CLIENT_ID } from '../src/lib/drive-auth/config';
import { type FakeDrive, fakeDrive } from '../src/lib/vault/fake-drive.test-helper';
import { DRIVE_FILE, type Google, PHOTO_LINK, stubGoogle } from './drive-fixture';
import { CHROME, expect, gotoStudio, test } from './studio-fixture';

// SIGN-IN TO GOOGLE DRIVE, ON THE REAL STUDIO (slice 5 of engineering/decisions/2026-11-22-local-first-drive-storage.md:
// §4.2, §9.2 and rulings 9, 10 and 14, with 9 and 14 as amended 2026-12-11). Google is never reached: Google Identity Services is a stub this spec serves at
// its real URL, Drive is the fake Drive server (src/lib/vault/fake-drive.test-helper.ts) routed to the browser context,
// so the TOKEN WORKER's own requests reach it, and the revoke endpoint and the photo host are stubbed beside it.
//
// What it proves, on desktop Chromium, `webkit-phone` and `gecko`: Connect asks with consent through the stub; the
// token worker (not the page) calls about.get with the token; the name and photo show and are kept without the token;
// a reload starts paused and opening the Library opens no window (the quiet pause); the chip's tap renews with the kept
// email as Google's login hint; 7 days unused forgets the sign-in; a different account asks first; Disconnect revokes
// at Google and deletes what was kept. A real Google sign-in is UNVERIFIED (HARD RULE #23) until the owner runs one.
// `webkit-phone` is Linux WebKit at a phone's size, NOT iOS. Every wait is on a signal, never a duration (#32).

const CLIENT = GOOGLE_CLIENT_ID;

async function setup(page: Page, { flag = true }: { flag?: boolean } = {}) {
	const drive = fakeDrive();
	drive.setProfile('me', { displayName: 'Ada Lovelace', photoLink: PHOTO_LINK });
	drive.setProfile('other', { displayName: 'Grace Hopper' });
	const google = await stubGoogle(page.context(), drive);
	// On the context, so the page keeps the flag across reloads.
	if (flag) await page.context().addInitScript(() => localStorage.setItem('feybon:drive', 'on'));
	await gotoStudio(page);
	return { drive, google };
}

/**
 * The Studio loaded again with this browser's storage: what a reload or a fresh tab is to the account store.
 * A new context carrying the same storage, not `page.reload()`: on WebKit under load, a reload that landed while
 * the idle warm-up was still fetching chunks left the new document's Library imports pending for good (2 of 120
 * runs, 2026-12-11: the trace showed the Library chunk at 200 and its warm-up deps never answered). A second page
 * in the same context broke the phone's Menu path (10 of 120), and waiting for `networkidle` never ended on Gecko,
 * whose Studio keeps a request open. A separate context shares no in-flight fetch with the old document.
 */
const opened: BrowserContext[] = [];
test.afterEach(async () => {
	for (const c of opened.splice(0)) await c.close();
});

async function reopen(page: Page, drive: FakeDrive, google: Google, testInfo: TestInfo): Promise<Page> {
	const state = await page.context().storageState();
	const browser = page.context().browser();
	if (!browser) throw new Error('reopen: no browser');
	// The project's device (viewport, touch, user agent, base URL), as the fixture's context has it.
	const u = testInfo.project.use;
	const ctx = await browser.newContext({ baseURL: u.baseURL, viewport: u.viewport, userAgent: u.userAgent, deviceScaleFactor: u.deviceScaleFactor, isMobile: u.isMobile, hasTouch: u.hasTouch, serviceWorkers: u.serviceWorkers, locale: u.locale, colorScheme: u.colorScheme, storageState: state });
	opened.push(ctx);
	await stubGoogle(ctx, drive, google);
	await page.close();
	const next = await ctx.newPage();
	await gotoStudio(next);
	return next;
}

async function openLibrary(page: Page) {
	const width = page.viewportSize()?.width ?? 1440;
	if (width >= 1100) await page.getByRole('button', { name: CHROME.library }).click();
	else {
		await page.getByRole('button', { name: CHROME.moreControls, exact: true }).click();
		await page.getByRole('button', { name: /^Library/ }).click();
	}
	// The REAL Library has mounted (its file input exists only there), not its loading shell.
	await expect(page.getByTestId('library-import-input')).toBeAttached();
}

const chip = (page: Page) => page.locator('[data-drive-chip]:visible');
const kept = (page: Page) => page.evaluate(() => localStorage.getItem('feybon:drive-account'));

/** Every string this page's storage holds, to show the token is in none of them. */
const storages = (page: Page) =>
	page.evaluate(() => {
		const out: string[] = [];
		for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) out.push(`${s.key(i)}=${s.getItem(s.key(i) ?? '')}`);
		return out.join('\n');
	});

async function connect(page: Page) {
	await openLibrary(page);
	await page.locator('[data-drive-connect]:visible').click();
	const dialog = page.locator('[data-drive-consent]');
	await expect(dialog).toBeVisible();
	await expect(dialog).toContainText('Feybon sees only the files it creates in your Drive');
	await expect(dialog).toContainText('Your name and photo come from your Google account');
	await expect(dialog.locator('[data-drive-privacy-link]')).toHaveAttribute('href', /privacy\/#google-drive-what-feybon-keeps$/);
	await page.locator('[data-drive-continue]').click();
	await expect(chip(page)).toHaveAttribute('data-drive-phase', 'connected');
}

test.describe('Google Drive sign-in @crosswidth @webkit-phone @gecko', () => {
	test('Connect: consent, the token worker reads the name and photo, and only those are kept', async ({ page }, testInfo) => {
		const { drive, google } = await setup(page);
		expect(google.gisLoads, 'Google’s script loads only once a storage surface opens').toBe(0);
		// The Studio's CSP (#4042) names Google's sign-in host in script-src only: connect-src stays strict (P2, slice 5).
		const csp = (await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')) ?? '';
		expect(csp.match(/script-src[^;]*/)?.[0]).toContain('https://accounts.google.com');
		expect(csp.match(/connect-src[^;]*/)?.[0] ?? '').not.toContain('accounts.google.com');
		await connect(page);
		// A first connect has no account to hint: Google's chooser.
		expect(google.asks).toEqual([{ prompt: 'consent', hint: '', client: CLIENT, scope: DRIVE_FILE }]);
		// The worker made the Drive call, with the token, asking for exactly the profile fields.
		const about = drive.calls.filter((c) => c.kind === 'about');
		expect(about).toHaveLength(1);
		expect(page.workers().some((w) => w.url().includes('token.worker'))).toBe(true);
		// The photo shows, from the copy kept here.
		await expect(chip(page).locator('img[data-account-photo]')).toHaveAttribute('src', /^data:image\/png;base64,/);
		await expect.poll(() => chip(page).locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
		const account = JSON.parse((await kept(page)) ?? '{}');
		expect(account.name).toBe('Ada Lovelace');
		expect(account.permissionId).toBe(drive.permissionId('me'));
		expect(Object.keys(account).sort()).toEqual(['connectedAt', 'hint', 'name', 'permissionId', 'usedAt', 'v']);
		// The email is kept only as Google's login hint: never on the page.
		expect(account.hint).toBe('me@example.test');
		// The photo is kept apart from the identity record.
		expect(await page.evaluate(() => localStorage.getItem('feybon:drive-photo'))).toMatch(/^data:image\/png;base64,/);
		// The token is in no storage.
		const stored = await storages(page);
		for (const t of google.issued) expect(stored).not.toContain(t);
		await chip(page).click();
		await expect(page.locator('[data-drive-name]')).toHaveText('Ada Lovelace');
		// Connected, sync (slice 6) runs against the fake Drive, and the line says what it found (drive-sync.spec.ts).
		await expect(page.locator('[data-drive-status]')).toHaveText('Synced to Google Drive');
		expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain('@example.test');
		await page.screenshot({ path: testInfo.outputPath('drive-chip-menu.png') });
	});

	test('the quiet pause: a reload starts paused, and the chip’s tap renews with the login hint', async ({ page: first }, testInfo) => {
		const { drive, google } = await setup(first);
		await connect(first);
		const page = await reopen(first, drive, google, testInfo);
		await openLibrary(page);
		// Opening the Library loads Google's script for the tap, and opens no window.
		await expect(chip(page)).toHaveAttribute('data-drive-phase', 'paused');
		await expect(chip(page)).toHaveAttribute('aria-label', 'Ada Lovelace: Sync paused · tap to resume');
		await expect(chip(page).locator('[data-drive-dot]')).toBeVisible();
		await expect.poll(() => google.gisLoads).toBe(2);
		expect(google.asks).toHaveLength(1);
		await expect.poll(() => chip(page).locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
		// Two frames, so WebKit has painted the decoded photo before the picture is taken.
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		await page.screenshot({ path: testInfo.outputPath('drive-chip-paused.png') });
		// The chip is a storage action: it renews, without the consent screen, naming the kept account.
		await chip(page).click();
		await expect(chip(page)).toHaveAttribute('data-drive-phase', 'connected');
		expect(google.asks.at(-1)).toMatchObject({ prompt: '', hint: 'me@example.test' });
	});

	// Its own test, not the tail of the quiet pause: that one booted the Studio three times in one 60 s budget, which Linux
	// WebKit missed every time with six workers on a 4-core runner (2026-12-13; main 116ac37 failed 6 of 6). Two boots,
	// like every other test here.
	test('a different account asks first: nothing is replaced until the person picks (ruling 10)', async ({ page: first }, testInfo) => {
		const { drive, google } = await setup(first);
		await connect(first);
		// Google signs in someone else on the next renewal: nothing is replaced until the person picks.
		const page = await reopen(first, drive, google, testInfo);
		await openLibrary(page);
		await expect(chip(page)).toHaveAttribute('data-drive-phase', 'paused');
		google.account = 'other';
		await chip(page).click();
		const ask = page.locator('[data-drive-mismatch]');
		await expect(ask).toContainText('Grace Hopper');
		await page.locator('[data-drive-keep]').click();
		await expect(chip(page)).toHaveAttribute('data-drive-phase', 'paused');
		expect(JSON.parse((await kept(page)) ?? '{}').name).toBe('Ada Lovelace');
		// The other account's token is forgotten, not revoked: a revoke would end its sign-in on other devices.
		expect(google.revoked).not.toContain(google.issued.at(-1));
		// Nothing but about.get ever ran with it: no Drive work for an account the person had not picked.
		expect(drive.calls.filter((c) => c.account === 'other').every((c) => c.kind === 'about')).toBe(true);
	});

	test('a sign-in unused for 7 days is forgotten: the next visit offers Connect, and Google is asked nothing', async ({ page: first }, testInfo) => {
		const { drive, google } = await setup(first);
		await connect(first);
		// Seven days and a minute since the last use, as the next visit's clock reads it.
		await first.evaluate(() => {
			const a = JSON.parse(localStorage.getItem('feybon:drive-account') ?? '{}');
			a.usedAt = Date.now() - 7 * 24 * 3600_000 - 60_000;
			localStorage.setItem('feybon:drive-account', JSON.stringify(a));
		});
		const page = await reopen(first, drive, google, testInfo);
		await openLibrary(page);
		await expect(page.locator('[data-drive-connect]:visible')).toBeVisible();
		expect(await kept(page)).toBeNull();
		expect(await page.evaluate(() => localStorage.getItem('feybon:drive-photo'))).toBeNull();
		expect(google.asks).toHaveLength(1);
	});

	test('Disconnect revokes at Google and deletes the name and photo; local work stays', async ({ page }) => {
		const { google } = await setup(page);
		await connect(page);
		const local = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'feybon:drive-account' && k !== 'feybon:drive-photo').sort());
		const before = await local();
		await chip(page).click();
		await page.locator('[data-drive-disconnect]').click();
		await expect(page.locator('[data-drive-connect]:visible')).toBeVisible();
		expect(await kept(page)).toBeNull();
		expect(await page.evaluate(() => localStorage.getItem('feybon:drive-photo'))).toBeNull();
		await expect.poll(() => google.revoked).toEqual([google.issued[0]]);
		// Disconnect removes nothing else kept here: the decks, the settings and the rest stay (the Studio may add its own).
		expect(await local()).toEqual(expect.arrayContaining(before));
	});

	test('with the Drive flag off there is no chip and Google is never asked for anything', async ({ page }) => {
		const { google } = await setup(page, { flag: false });
		await openLibrary(page);
		await expect(page.getByRole('button', { name: 'Search library', exact: true }).or(page.getByRole('button', { name: 'Import files', exact: true })).first()).toBeVisible();
		await expect(page.locator('[data-drive-connect], [data-drive-chip]')).toHaveCount(0);
		expect(google.gisLoads).toBe(0);
	});
});

test('@crosswidth the Live start card fills in the connected account’s name, and it stays editable', async ({ page }, testInfo) => {
	test.skip((page.viewportSize()?.width ?? 0) < 1100, 'the Live toggle is in the activity bar at desktop width');
	await setup(page);
	await connect(page);
	await page.getByRole('button', { name: CHROME.live }).click();
	const field = page.getByRole('textbox', { name: 'Your name' });
	await expect(field).toHaveValue('Ada Lovelace');
	await field.fill('Ada');
	await expect(field).toHaveValue('Ada');
	await page.screenshot({ path: testInfo.outputPath('live-start-name.png') });
});
