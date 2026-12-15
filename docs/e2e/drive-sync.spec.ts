import { rm } from 'node:fs/promises';
import { type BrowserContext, test as base, expect, type Page } from '@playwright/test';
import { fakeDrive } from '../src/lib/vault/fake-drive.test-helper';
import { stubGoogle } from './drive-fixture';
import { addPhoto, closeLibrary as closeLibraryImages, openLibraryImages } from './library-fixture';
import { appendToEditor, CHROME, deckEditorText as editorText, gotoStudio, studioUndo, waitForStudioPaint } from './studio-fixture';

// DRIVE SYNC ON THE REAL STUDIO (slice 6 of engineering/decisions/2026-11-22-local-first-drive-storage.md, §10's proof):
// two persistent browser contexts are two devices on one Google account, each routed to the fake Drive server
// (src/lib/vault/fake-drive.test-helper.ts) as its own device, so the TOKEN WORKER's own requests reach it. A deck made on
// one device reaches the other; an edit on each reaches the other; a device offline keeps its edit and sends it when back.
//
// Waits are on signals (#32): the chip's `data-sync-phase`, files in the fake Drive, the editor's text. An edit reaches
// Drive once its update file is made, at most a minute after the save (§6.4), and the other device's next poll (60 s
// while used) brings it in, so the generous timeouts are the design's cadence, not a guess. A persistent profile per
// device because WebKit refuses OPFS in an ephemeral context (vault.spec.ts). `webkit-phone` is Linux WebKit, NOT iOS.
// A real Drive is UNVERIFIED (HARD RULE #23).

type Devices = { a: BrowserContext; b: BrowserContext };
const test = base.extend<{ devices: Devices }>({
	devices: async ({ playwright, browserName, baseURL }, use, testInfo) => {
		const u = testInfo.project.use;
		const open = async (name: string) => {
			const dir = testInfo.outputPath(`profile-${name}`);
			// SYNC_VIEWPORT=<w>x<h> and SYNC_SCHEME=dark: for the card's screenshots only, at a width or in a mode no project
			// that runs this spec has (the tablet project runs only @visual and @a11y).
			const vp = /^(\d+)x(\d+)$/.exec(process.env.SYNC_VIEWPORT ?? '');
			const viewport = vp ? { width: Number(vp[1]), height: Number(vp[2]) } : u.viewport;
			const colorScheme = process.env.SYNC_SCHEME === 'dark' ? 'dark' : u.colorScheme;
			const ctx = await playwright[browserName].launchPersistentContext(dir, { baseURL, viewport, colorScheme, userAgent: u.userAgent, deviceScaleFactor: u.deviceScaleFactor, isMobile: u.isMobile, hasTouch: u.hasTouch });
			await ctx.addInitScript(() => {
				try {
					localStorage.setItem('lattice-notices', 'record');
					if (localStorage.getItem('lattice-deck-storage') === null) localStorage.setItem('lattice-deck-storage', 'vault');
					localStorage.setItem('lattice:drive', 'on');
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
test.describe.configure({ timeout: 480_000 });

const ID = 'e2e-sync';
const DECK = '# Synced deck\n\n- first line\n';
const CADENCE = { timeout: 180_000 };

/** On a phone the editor sits behind the Edit tab and may open in Compose. Waits for one of them to show first, so a
 *  slow paint is never read as "no tab" (the checker's finding 3). */
async function showEditor(page: Page): Promise<void> {
	const editor = page.getByLabel('Deck source');
	await expect(editor.or(page.getByRole('tab', { name: 'Edit', exact: true })).or(page.getByRole('button', { name: 'Markdown source', exact: true })).first()).toBeVisible({ timeout: 30_000 });
	if (await editor.isVisible()) return;
	const tab = page.getByRole('tab', { name: 'Edit', exact: true });
	if (await tab.count()) await tab.first().click();
	const source = page.getByRole('button', { name: 'Markdown source', exact: true });
	if (!(await page.getByLabel('Deck source').isVisible()) && (await source.count())) await source.first().click();
	await expect(page.getByLabel('Deck source')).toBeVisible();
}
async function deckText(page: Page): Promise<string | null> {
	await showEditor(page);
	return editorText(page);
}
async function type(page: Page, text: string): Promise<void> {
	await showEditor(page);
	await appendToEditor(page, text);
}

async function openLibrary(page: Page) {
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
async function closeLibrary(page: Page) {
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

const chip = (page: Page) => page.locator('[data-drive-chip]:visible');

/** A reloaded tab starts with sync paused (the quiet pause, ruling 9): the chip's tap renews, and sync resumes. */
async function resume(page: Page) {
	await openLibrary(page);
	await expect(chip(page)).toHaveAttribute('data-drive-phase', 'paused');
	await chip(page).click();
	await expect(chip(page)).toHaveAttribute('data-sync-phase', 'synced', CADENCE);
	await page.keyboard.press('Escape'); // the chip's menu
	await expect(page.getByRole('menu')).toHaveCount(0);
	await closeLibrary(page);
}

/** Connect Drive in the Library; sync starts in this tab. */
async function connect(page: Page, shot = false) {
	await openLibrary(page);
	await page.locator('[data-drive-connect]:visible').click();
	await page.locator('[data-drive-continue]').click();
	await expect(chip(page)).toHaveAttribute('data-drive-phase', 'connected');
	await expect(chip(page)).toHaveAttribute('data-sync-phase', 'synced', CADENCE);
	if (shot && process.env.SYNC_SHOTS) {
		// The chip's sync line, for the card's screenshots at each project's width (SYNC_SHOTS=<dir>).
		await chip(page).click();
		await expect(page.locator('[data-drive-status]')).toHaveText('Synced to Google Drive');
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
async function seedDeck(page: Page) {
	await gotoStudio(page);
	await page.evaluate(
		({ id, deck }) => {
			const idx = JSON.parse(localStorage.getItem('lattice-studio-deck-index') || '[]');
			localStorage.setItem('lattice-studio-deck-index', JSON.stringify([{ id, title: 'Synced deck', builtin: false }, ...idx.filter((e: { id: string }) => e.id !== id)]));
			localStorage.setItem(`lattice-studio-src-${id}`, JSON.stringify(deck));
			localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: id, slideIndex: 0 }));
		},
		{ id: ID, deck: DECK },
	);
	await page.reload();
	await waitForStudioPaint(page);
	await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), `lattice-studio-src-${ID}`), { timeout: 60_000 }).toBeNull();
}

const indexHas = (page: Page) => page.evaluate((id) => JSON.parse(localStorage.getItem('lattice-studio-deck-index') || '[]').some((e: { id: string; vault?: boolean }) => e.id === id && e.vault), ID);

test.describe('Google Drive sync, two devices @crosswidth @webkit-phone @gecko', () => {
	test('a deck and its edits travel both ways, and an edit made offline goes up when back', async ({ devices }) => {
		const drive = fakeDrive();
		await stubGoogle(devices.a, drive, undefined, 'a');
		await stubGoogle(devices.b, drive, undefined, 'b');
		const md = () => drive.files().find((f) => f.path === `Lattice/Decks/${ID}.md` && !f.trashed);
		const mdText = () => new TextDecoder().decode(md()?.bytes ?? new Uint8Array());

		// Device A makes the deck and connects: it goes up.
		const a = await devices.a.newPage();
		await seedDeck(a);
		await connect(a, true);
		await closeLibrary(a);
		await expect.poll(mdText, CADENCE).toContain('- first line');
		expect(md()?.appProperties.ls, 'deck.md carries the stamp Lattice wrote').toBeTruthy();

		// Device B connects: the deck comes down and joins B's shelf.
		const b = await devices.b.newPage();
		await gotoStudio(b);
		await connect(b);
		await closeLibrary(b);
		await expect.poll(() => indexHas(b), CADENCE).toBe(true);
		await b.evaluate((id) => localStorage.setItem('lattice-studio-active', JSON.stringify({ deckId: id, slideIndex: 0 })), ID);
		await b.reload();
		await waitForStudioPaint(b);
		await expect.poll(() => deckText(b), { timeout: 30_000 }).toContain('- first line');
		await resume(b);

		// B edits; A sees it.
		await type(b, '\n- from device B');
		await expect.poll(mdText, CADENCE).toContain('- from device B');
		await expect.poll(() => deckText(a), CADENCE).toContain('- from device B');

		// A goes offline and edits; B edits meanwhile; A comes back. Both edits on both devices.
		drive.device('a').offline = true;
		await type(a, '\n- offline on A');
		await type(b, '\n- online on B');
		await expect.poll(mdText, CADENCE).toContain('- online on B');
		drive.device('a').offline = false;
		await a.evaluate(() => window.dispatchEvent(new Event('focus')));
		await expect.poll(mdText, CADENCE).toContain('- offline on A');
		await expect.poll(() => deckText(a), CADENCE).toContain('- online on B');
		await expect.poll(() => deckText(b), CADENCE).toContain('- offline on A');
		// Drive's deck.md follows each device's doc a push later: wait until it holds every edit, each on one line, once.
		// By token, not the whole line: Enter at the end of a list item continues the list, so the editor may write
		// `- - offline on A` for the typed `- offline on A`.
		const once = () => ['first line', 'from device B', 'offline on A', 'online on B'].map((tok) => mdText().split('\n').filter((l) => l.includes(tok)).length);
		try {
			await expect.poll(once, CADENCE).toEqual([1, 1, 1, 1]);
		} finally {
			await test.info().attach('drive deck.md', { body: mdText(), contentType: 'text/plain' });
			console.log(`drive deck.md at the end:\n${mdText()}`);
		}
		expect(drive.transportErrors).toEqual([]);
	});

	test('a photo added on one device is listed on the other, with its picture', async ({ devices }) => {
		const drive = fakeDrive();
		await stubGoogle(devices.a, drive, undefined, 'a');
		await stubGoogle(devices.b, drive, undefined, 'b');
		const a = await devices.a.newPage();
		await gotoStudio(a);
		await connect(a);
		// A photo, added in A's Library (the format dialog's default: library-image-metadata.spec.ts).
		await a.evaluate(async () => {
			const c = document.createElement('canvas');
			c.width = 600;
			c.height = 400;
			const g = c.getContext('2d') as CanvasRenderingContext2D;
			g.fillStyle = '#d02828';
			g.fillRect(0, 0, 300, 400);
			g.fillStyle = '#2840d0';
			g.fillRect(300, 0, 300, 400);
			const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b as Blob), 'image/png'));
			const dt = new DataTransfer();
			dt.items.add(new File([blob], 'site-plan.png', { type: 'image/png' }));
			const input = document.querySelector('[data-testid="library-import-input"]') as HTMLInputElement;
			input.files = dt.files;
			input.dispatchEvent(new Event('change', { bubbles: true }));
		});
		await a.getByRole('dialog').getByRole('button', { name: /^Add photo/ }).click();
		await expect(a.locator('[data-media-card="site-plan"]')).toBeVisible();
		// Its record and its bytes reach Drive.
		const record = () => drive.files().find((f) => /^Lattice\/\.lattice\/media\/[^/]+\.json$/.test(f.path) && !f.trashed);
		await expect.poll(() => (record() ? new TextDecoder().decode(record()?.bytes ?? new Uint8Array()) : ''), CADENCE).toContain('"name":"site-plan"');
		await expect.poll(() => drive.files().some((f) => /^Lattice\/Library\/Images\/[^/]+\.(png|jpg|webp)$/.test(f.path) && !f.trashed), CADENCE).toBe(true);

		// B connects: the card appears in B's Library, and its picture draws.
		const b = await devices.b.newPage();
		await gotoStudio(b);
		await connect(b);
		const card = b.locator('[data-media-card="site-plan"]');
		await expect(card).toBeVisible(CADENCE);
		await expect.poll(() => card.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth), CADENCE).toBeGreaterThan(0);
		expect(drive.transportErrors).toEqual([]);
	});

	test('a photo deleted with sync on comes back from the Deleted tab, and Drive holds its record live again', async ({ devices }) => {
		const drive = fakeDrive();
		await stubGoogle(devices.a, drive, undefined, 'a');
		const a = await devices.a.newPage();
		await gotoStudio(a);
		await connect(a);
		await openLibraryImages(a);
		await addPhoto(a, 'synced-trash-photo');
		const card = a.locator('[data-media-card="synced-trash-photo"]');
		await expect(card).toHaveCount(1);
		// Live records on Drive that name this photo: sync's own publish, then the delete, then the restore.
		const liveRecords = () => drive.files().filter((f) => /^Lattice\/\.lattice\/media\/[^/]+\.json$/.test(f.path) && !f.trashed && new TextDecoder().decode(f.bytes ?? new Uint8Array()).includes('"name":"synced-trash-photo"'));
		await expect.poll(() => liveRecords().length, CADENCE).toBe(1);
		const liveImages = () => drive.files().filter((f) => /^Lattice\/Library\/Images\/[^/]+\.(png|jpg|webp)$/.test(f.path) && !f.trashed).length;
		await expect.poll(liveImages, CADENCE).toBe(1);

		// Delete: the record leaves Drive (sync sends the vault's delete up), and the photo waits in the Trash.
		await card.getByRole('button', { name: 'Delete synced-trash-photo' }).click();
		await expect(card).toHaveCount(0);
		await expect.poll(() => liveRecords().length, CADENCE).toBe(0);
		await expect.poll(liveImages, CADENCE).toBe(0);

		// Restore from the Deleted tab, reached from the Library.
		await a.getByRole('button', { name: 'Deleted', exact: true }).filter({ visible: true }).first().click();
		const row = a.getByRole('list', { name: 'Deleted items' }).getByRole('listitem').filter({ hasText: 'synced-trash-photo' });
		await row.getByRole('button', { name: 'Restore “synced-trash-photo”' }).click();
		await expect(row).toHaveCount(0);
		await expect(a.getByText('Nothing deleted')).toBeVisible();
		// Drive holds the record and the picture live again (sync's next pass sends the restored files up), and the Library
		// shows the photo. Restoring the record and putting the row back each lead sync to the other, so either alone heals.
		await expect.poll(() => liveRecords().length, CADENCE).toBe(1);
		await expect.poll(liveImages, CADENCE).toBe(1);
		await a.keyboard.press('Escape');
		await expect(a.getByRole('tab', { name: 'Deleted' })).toHaveCount(0);
		await closeLibraryImages(a);
		await openLibraryImages(a);
		await expect(a.locator('[data-media-card="synced-trash-photo"]')).toHaveCount(1);
		expect(drive.transportErrors).toEqual([]);
	});

	test('an edit made in Drive is reviewed slide by slide; Apply keeps Lattice\'s side and Undo takes it back', async ({ devices }) => {
		const drive = fakeDrive();
		await stubGoogle(devices.a, drive, undefined, 'a');
		const md = () => drive.files().find((f) => f.path === `Lattice/Decks/${ID}.md` && !f.trashed);
		const mdText = () => new TextDecoder().decode(md()?.bytes ?? new Uint8Array());
		const a = await devices.a.newPage();
		await seedDeck(a);
		await connect(a);
		await closeLibrary(a);
		await expect.poll(mdText, CADENCE).toContain('- first line');
		// Someone edits the deck's Markdown in Drive (Drive for desktop, another app): a changed line and a new slide.
		drive.web().update(md()?.id as string, mdText().replace('- first line', '- first line, changed in Drive') + '\n---\n\n# Added in Drive\n');
		await a.evaluate(() => window.dispatchEvent(new Event('focus')));
		const dialog = a.locator('[data-outside-review]');
		await expect(dialog).toBeVisible(CADENCE);
		await expect(a.locator('[data-review-row]')).toHaveCount(2);
		// The editor sits under the dialog (a full sheet on a phone): its text is read after the answer, and after Undo.
		if (process.env.SYNC_SHOTS) {
			await expect.poll(() => dialog.evaluate((el) => el.getAnimations({ subtree: true }).filter((x) => x.playState === 'running').length)).toBe(0);
			await a.screenshot({ path: `${process.env.SYNC_SHOTS}/review-${test.info().project.name}-${process.env.SYNC_VIEWPORT ?? 'default'}-${process.env.SYNC_SCHEME ?? 'light'}.png` });
		}
		// Lattice's side is picked on every row: Apply puts the deck back as Lattice had it, as one undo step.
		await a.locator('[data-review-apply]').click();
		await expect(dialog).toHaveCount(0);
		await expect.poll(() => deckText(a)).not.toContain('changed in Drive');
		expect(await deckText(a)).not.toContain('Added in Drive');
		await studioUndo(a).click();
		await expect.poll(() => deckText(a)).toContain('changed in Drive');
		expect(await deckText(a)).toContain('Added in Drive');
		// The deck as it was before the edit is a pinned version.
		const pinned = await a.evaluate(async () => {
			const db: IDBDatabase = await new Promise((res, rej) => {
				const r = indexedDB.open('lattice-studio-versions');
				r.onsuccess = () => res(r.result);
				r.onerror = () => rej(r.error);
			});
			const all: { deckId?: string; label: string; pinned?: boolean }[] = await new Promise((res, rej) => {
				const store = db.transaction(db.objectStoreNames[0]).objectStore(db.objectStoreNames[0]);
				const q = store.getAll();
				q.onsuccess = () => res(q.result);
				q.onerror = () => rej(q.error);
			});
			return all.filter((c) => c.pinned).map((c) => c.label);
		});
		expect(pinned).toContain('Before the Drive edit');
		// The question is closed: its record leaves Drive too.
		await expect.poll(() => drive.files().filter((f) => f.path.startsWith('Lattice/.lattice/reviews/') && !f.trashed).length, CADENCE).toBe(0);
		expect(drive.transportErrors).toEqual([]);
	});
});
