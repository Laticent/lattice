import { rm } from 'node:fs/promises';
import { type BrowserContext, test as base, expect, type Page } from '@playwright/test';
import { type FakeDrive, fakeDrive } from '../src/lib/vault/fake-drive.test-helper';
import { appendToEditor, CHROME, deckEditorText as editorText, gotoStudio, reloadAsNewTab } from './studio-fixture';
import { showEditor as showVaultEditor } from './vault-profile';

// Google, stubbed for the Drive specs (drive-auth.spec.ts, drive-sync.spec.ts): Google Identity Services at its real URL,
// the revoke endpoint, the photo host, and the fake Drive server routed to the browser context, so the TOKEN WORKER's own
// requests reach it. Nothing reaches Google.

export const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';
export const PHOTO_LINK = 'https://lh3.googleusercontent.com/a/e2e-photo=s64';
// A valid 2x2 PNG (checked CRCs: WebKit paints a corrupt one transparent), so the chip's <img> shows a photo.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAE0lEQVR4nGPYEsypJS/CAMRAFgAVhgLbF/d9zQAAAABJRU5ErkJggg==', 'base64');

// The stub Google Identity Services: the token client asks this spec for a fake Drive token through a Playwright binding.
// Not a fetch: the Studio's CSP keeps connect-src strict (#4042), and the real GIS hands its token back from its popup
// window, never from a request the page makes, so a page fetch here would test something the product never does.
const GIS_STUB = `window.google = { accounts: { oauth2: { initTokenClient(cfg) { return { requestAccessToken(o) {
	window.__e2eGisToken({ prompt: (o && o.prompt) || '', hint: (o && o.login_hint) || '', client: cfg.client_id, scope: cfg.scope })
		.then((j) => j.error_type ? cfg.error_callback && cfg.error_callback({ type: j.error_type }) : cfg.callback(j));
} }; } } } };`;

export type Google = { account: string; asks: Array<{ prompt: string; hint: string; client: string; scope: string }>; issued: string[]; revoked: string[]; gisLoads: number; refuse?: boolean };

/** Stubs Google for `ctx`. `device` names the fake Drive device this context is (two contexts are two devices). */
export async function stubGoogle(ctx: BrowserContext, drive: FakeDrive, g: Google = { account: 'me', asks: [], issued: [], revoked: [], gisLoads: 0 }, device = 'a'): Promise<Google> {
	await ctx.route('https://accounts.google.com/gsi/client', (r) => {
		g.gisLoads++;
		return r.fulfill({ status: 200, contentType: 'text/javascript', body: GIS_STUB });
	});
	await ctx.exposeBinding('__e2eGisToken', (_source, ask: Google['asks'][number]) => {
		g.asks.push({ prompt: ask.prompt, hint: ask.hint, client: ask.client, scope: ask.scope });
		// `refuse`: Google's window closed with no answer, so a paused sign-in stays paused (a screenshot of that state).
		if (g.refuse) return { error_type: 'popup_closed' };
		const token = drive.token(g.account);
		g.issued.push(token);
		return { access_token: token, expires_in: 3599, scope: DRIVE_FILE, token_type: 'Bearer' };
	});
	await ctx.route('https://oauth2.googleapis.com/revoke', (r) => {
		const token = new URLSearchParams(r.request().postData() ?? '').get('token') ?? '';
		g.revoked.push(token);
		drive.revoke(token);
		return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: '' });
	});
	await ctx.route('https://lh3.googleusercontent.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG }));
	await drive.device(device).route(ctx);
	return g;
}

// ── Two devices on the real Studio (drive-sync.spec.ts, drive-sync-live.spec.ts) ──────────────────────────────────────

export type Devices = { a: BrowserContext; b: BrowserContext };
export const test = base.extend<{ devices: Devices; helperDesktop: boolean }>({
	/** Device A at desktop size whatever the project (drive-sync-live.spec.ts): it only makes the changes; device B, the
	 *  Studio under test, keeps the project's width and engine. */
	helperDesktop: [false, { option: true }],
	devices: async ({ playwright, browserName, baseURL, helperDesktop }, use, testInfo) => {
		const u = testInfo.project.use;
		const open = async (name: string) => {
			const desk = helperDesktop && name === 'a';
			const dir = testInfo.outputPath(`profile-${name}`);
			// SYNC_VIEWPORT=<w>x<h> and SYNC_SCHEME=dark: for the card's screenshots only, at a width or in a mode no project
			// that runs this spec has (the tablet project runs only @visual and @a11y).
			const vp = /^(\d+)x(\d+)$/.exec(process.env.SYNC_VIEWPORT ?? '');
			const viewport = vp ? { width: Number(vp[1]), height: Number(vp[2]) } : u.viewport;
			const colorScheme = process.env.SYNC_SCHEME === 'dark' ? 'dark' : u.colorScheme;
			const ctx = await playwright[browserName].launchPersistentContext(
				dir,
				desk ? { baseURL, viewport: { width: 1440, height: 900 }, colorScheme } : { baseURL, viewport, colorScheme, userAgent: u.userAgent, deviceScaleFactor: u.deviceScaleFactor, isMobile: u.isMobile, hasTouch: u.hasTouch },
			);
			await ctx.addInitScript(() => {
				try {
					localStorage.setItem('feybon-notices', 'record');
					if (localStorage.getItem('feybon-deck-storage') === null) localStorage.setItem('feybon-deck-storage', 'vault');
					localStorage.setItem('feybon:drive', 'on');
				} catch {
					// about:blank has no localStorage.
				}
			});
			return { ctx, dir };
		};
		const [a, b] = await Promise.all([open('a'), open('b')]);
		await use({ a: a.ctx, b: b.ctx });
		await Promise.all([a.ctx.close(), b.ctx.close()]);
		await Promise.all([rm(a.dir, { recursive: true, force: true }), rm(b.dir, { recursive: true, force: true })]);
	},
});

export const ID = 'e2e-sync';
export const DECK = '# Synced deck\n\n- first line\n';
export const CADENCE = { timeout: 180_000 };

/** The editor shown (vault-profile.ts `showEditor`), with room for a page still painting after a sync. */
export const showEditor = (page: Page) => showVaultEditor(page, { timeout: 30_000 });
export async function deckText(page: Page): Promise<string | null> {
	await showEditor(page);
	return editorText(page);
}
export async function type(page: Page, text: string): Promise<void> {
	await showEditor(page);
	await appendToEditor(page, text);
}

export async function openLibrary(page: Page) {
	const width = page.viewportSize()?.width ?? 1440;
	// The Library button sits in the top bar from tablet width up (820 px shows it too); a phone reaches it from the Menu.
	const direct = page.getByRole('button', { name: CHROME.library }).filter({ visible: true });
	if (width >= 1100 || (await direct.count())) await direct.first().click();
	else {
		// A phone's Menu, or the 820 px top bar's More controls (studio-fixture `CHROME.deckSettingsAt.tabletMenu`).
		await page.getByRole('button', { name: CHROME.moreControls, exact: true }).or(page.getByRole('button', { name: CHROME.deckSettingsAt.tabletMenu, exact: true })).filter({ visible: true }).first().click();
		await page.getByRole('button', { name: /^Library/ }).or(page.getByRole('menuitem', { name: /^Library/ })).filter({ visible: true }).first().click();
	}
	await expect(page.getByTestId('library-import-input')).toBeAttached();
}
/** Close the Library. On a phone it is a sheet opened from the Menu, which reopens as the Library closes: Escape one,
 *  wait for the Menu, Escape it (library-deck-import.spec.ts). Wider, the Library is docked and stays. */
export async function closeLibrary(page: Page) {
	// A phone opens the Library from its Menu, which comes back as the Library closes; 820 px opens it as a sheet with no
	// Menu behind it. By width: with the sheet open, the phone's Menu button sits under it and does not count as visible.
	const phone = (page.viewportSize()?.width ?? 1440) < 700;
	if (!phone && (await page.getByRole('dialog', { name: 'Library' }).count())) await page.keyboard.press('Escape');
	if (phone) {
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog', { name: 'Library' })).toHaveCount(0);
		const menu = page.getByRole('dialog', { name: 'Menu' });
		await expect(menu).toBeVisible();
		// The Menu sheet slides back in as the Library closes; an Escape pressed while it still animates is lost (seen
		// under load on webkit-phone, 4 workers). Wait for its animations to finish, a signal, then close it (#32).
		await expect.poll(() => menu.evaluate((el) => el.getAnimations({ subtree: true }).filter((x) => x.playState === 'running').length)).toBe(0);
		await page.keyboard.press('Escape');
	}
	await expect(page.getByRole('dialog')).toHaveCount(0);
}

export const chip = (page: Page) => page.locator('[data-drive-chip]:visible');

/** A reloaded tab starts with sync paused (the quiet pause, ruling 9): the chip's tap renews, and sync resumes. */
export async function resume(page: Page) {
	// Wide, the Library stays docked, and its button would close it.
	if (!(await page.getByTestId('library-import-input').count())) await openLibrary(page);
	await expect(chip(page)).toHaveAttribute('data-drive-phase', 'paused');
	await chip(page).click();
	await expect(chip(page)).toHaveAttribute('data-sync-phase', 'synced', CADENCE);
	await page.keyboard.press('Escape'); // the chip's menu
	await expect(page.getByRole('menu')).toHaveCount(0);
	await closeLibrary(page);
}

/** The paths this browser has written down as synced (`feybon-sync`, drive-sync/store.ts). Read only: it never makes the database. */
export const syncedFiles = (page: Page) =>
	page.evaluate(async () => {
		const db: IDBDatabase | null = await new Promise((res, rej) => {
			const r = indexedDB.open('feybon-sync');
			r.onupgradeneeded = () => r.transaction?.abort();
			r.onsuccess = () => res(r.result);
			r.onerror = () => (r.error?.name === 'AbortError' ? res(null) : rej(r.error));
		});
		if (!db) return [];
		const states = await new Promise<{ files: Record<string, unknown> }[]>((res, rej) => {
			const q = db.transaction('state').objectStore('state').getAll();
			q.onsuccess = () => res(q.result);
			q.onerror = () => rej(q.error);
		});
		db.close();
		return states.flatMap((s) => Object.keys(s.files));
	});

/** Connect Drive in the Library; sync starts in this tab. */
export async function connect(page: Page, shot = false) {
	await openLibrary(page);
	await page.locator('[data-drive-connect]:visible').click();
	await page.locator('[data-drive-continue]').click();
	await expect(chip(page)).toHaveAttribute('data-drive-phase', 'connected');
	await expect(chip(page)).toHaveAttribute('data-sync-phase', 'synced', CADENCE);
	if (shot && process.env.SYNC_SHOTS) {
		// The chip's sync line, for the card's screenshots at each project's width (SYNC_SHOTS=<dir>).
		await chip(page).click();
		await expect(page.locator('[data-drive-status]')).toHaveText('Synced to Google Drive');
		await expect(page.locator('[data-drive-saved]')).toHaveText(/^Saved to Drive at /);
		// The menu fades in: shoot once ITS animations are done (the page has others that never end), or the shot catches
		// it half transparent.
		const menu = page.getByRole('menu');
		await expect.poll(() => menu.evaluate((el) => el.getAnimations({ subtree: true }).filter((x) => x.playState === 'running').length)).toBe(0);
		await page.screenshot({ path: `${process.env.SYNC_SHOTS}/chip-${test.info().project.name}-${process.env.SYNC_VIEWPORT ?? 'default'}-${process.env.SYNC_SCHEME ?? 'light'}.png` });
		await page.keyboard.press('Escape');
		await expect(page.getByRole('menu')).toHaveCount(0);
	}
}

/** A deck this device made, as the active deck: the move takes it into the vault on this load. */
export async function seedDeck(page: Page) {
	await gotoStudio(page);
	await page.evaluate(
		({ id, deck }) => {
			const idx = JSON.parse(localStorage.getItem('feybon-studio-deck-index') || '[]');
			localStorage.setItem('feybon-studio-deck-index', JSON.stringify([{ id, title: 'Synced deck', builtin: false }, ...idx.filter((e: { id: string }) => e.id !== id)]));
			localStorage.setItem(`feybon-studio-src-${id}`, JSON.stringify(deck));
		},
		{ id: ID, deck: DECK },
	);
	await reloadAsNewTab(page, ID);
	await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), `feybon-studio-src-${ID}`), { timeout: 60_000 }).toBeNull();
}

export const indexHas = (page: Page) => page.evaluate((id) => JSON.parse(localStorage.getItem('feybon-studio-deck-index') || '[]').some((e: { id: string; vault?: boolean }) => e.id === id && e.vault), ID);

/** Device B, opened, signed in to the same Drive and holding the synced deck (the second device of a two-device spec). */
export async function secondDevice(devices: Devices): Promise<Page> {
	const b = await devices.b.newPage();
	await gotoStudio(b);
	await connect(b);
	await closeLibrary(b);
	await expect.poll(() => indexHas(b), CADENCE).toBe(true);
	return b;
}

/** The deck's text as Drive holds it now ('' before it is there). */
export const mdText = (drive: FakeDrive, id = ID) => new TextDecoder().decode(drive.files().find((f) => f.path === `Feybon/Decks/${id}.md` && !f.trashed)?.bytes ?? new Uint8Array());

/** Two devices, the deck synced to both and open on B, B's sync resumed after the reload that opened it. `setup` runs on
 *  each device's context first (a mocked model, say). */
export async function livePair(devices: Devices, setup: (ctx: BrowserContext, device: 'a' | 'b') => Promise<void> = async () => {}) {
	const drive = fakeDrive();
	for (const d of ['a', 'b'] as const) {
		await stubGoogle(devices[d], drive, undefined, d);
		await setup(devices[d], d);
	}
	const a = await devices.a.newPage();
	await seedDeck(a);
	await connect(a);
	await closeLibrary(a);
	await expect.poll(() => mdText(drive), CADENCE).toContain('- first line');
	const b = await secondDevice(devices);
	await reloadAsNewTab(b, ID);
	await expect.poll(() => deckText(b), { timeout: 30_000 }).toContain('- first line');
	await resume(b);
	return { drive, a, b };
}
