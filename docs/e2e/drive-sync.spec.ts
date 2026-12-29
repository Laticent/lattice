import { createHash } from 'node:crypto';
import { expect } from '@playwright/test';
import { fakeDrive } from '../src/lib/vault/fake-drive.test-helper';
import { CADENCE, chip, closeLibrary, connect, deckText, mdText as driveText, ID, livePair, openLibrary, resume, secondDevice, seedDeck, stubGoogle, syncedFiles, test, type } from './drive-fixture';
import { addPhoto, closeLibrary as closeLibraryImages, openLibraryImages } from './library-fixture';
import { gotoStudio, reloadAsNewTab, studioUndo } from './studio-fixture';
import { liveVaultRecord } from './vault-index';
import { heldOpen, release, reopenWithoutCopy } from './vault-profile';

// DRIVE SYNC ON THE REAL STUDIO (slice 6 of engineering/decisions/2026-11-22-local-first-drive-storage.md, §10's proof):
// two persistent browser contexts are two devices on one Google account, each routed to the fake Drive server
// (src/lib/vault/fake-drive.test-helper.ts) as its own device, so the TOKEN WORKER's own requests reach it. A deck made on
// one device reaches the other; an edit on each reaches the other; a device offline keeps its edit and sends it when back.
//
// Waits are on signals (#32): the chip's `data-sync-phase`, files in the fake Drive, the editor's text. An edit reaches
// Drive within about 5 s of its save (S6c), and the other device's next poll (10 s while used) brings it in; the generous
// timeouts cover a slow runner, not the cadence. The helpers live in drive-fixture.ts, shared with drive-sync-live.spec.ts. A persistent profile per
// device because WebKit refuses OPFS in an ephemeral context (vault.spec.ts). `webkit-phone` is Linux WebKit, NOT iOS.
// A real Drive is UNVERIFIED (HARD RULE #23).

test.describe.configure({ timeout: 480_000 });

test.describe('Google Drive sync, two devices @crosswidth @webkit-phone @gecko', () => {
	test('a deck and its edits travel both ways, and an edit made offline goes up when back', async ({ devices }) => {
		const drive = fakeDrive();
		await stubGoogle(devices.a, drive, undefined, 'a');
		await stubGoogle(devices.b, drive, undefined, 'b');
		const md = () => drive.files().find((f) => f.path === `Feybon/Decks/${ID}.md` && !f.trashed);
		const mdText = () => new TextDecoder().decode(md()?.bytes ?? new Uint8Array());

		// Device A makes the deck and connects: it goes up.
		const a = await devices.a.newPage();
		await seedDeck(a);
		await connect(a, true);
		await closeLibrary(a);
		await expect.poll(mdText, CADENCE).toContain('- first line');
		expect(md()?.appProperties.ls, 'deck.md carries the stamp Feybon wrote').toBeTruthy();

		// Device B connects: the deck comes down and joins B's shelf.
		const b = await secondDevice(devices);
		await reloadAsNewTab(b, ID);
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

	test('a line typed while a push is in flight reaches the other device once', async ({ devices }) => {
		const { drive, a, b } = await livePair(devices);
		const mdText = () => driveText(drive);
		const md = () => drive.files().find((f) => f.path === `Feybon/Decks/${ID}.md` && !f.trashed);

		// The race, forced (#32): A's push of deck.md checks Drive's copy (a GET of its id) before it sends. Hold that GET,
		// type a line on A, and let go only once the save has written deck.md to A's vault. Sent with the stamp of the text
		// before the save, Drive's copy read as an outside edit on B, which doubled the line (PR #4490).
		const id = md()?.id as string;
		let release: () => void = () => {};
		const gate = new Promise<void>((r) => {
			release = r;
		});
		let held = false;
		const hold = new RegExp(`^https://www\\.googleapis\\.com/drive/v3/files/${id}\\?`);
		await devices.a.route(hold, async (route) => {
			if (route.request().method() === 'GET' && !held) {
				held = true;
				await gate;
			}
			await route.fallback();
		});
		await type(a, '\n- before the hold');
		await expect.poll(() => held, CADENCE).toBe(true);
		await type(a, '\n- during the push');
		// A blob in A's vault (OPFS, named by its content) is deck.md with the new line: the save landed.
		const saved = () =>
			a.evaluate(async () => {
				type Dir = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };
				const walk = async (d: Dir): Promise<boolean> => {
					for await (const h of d.values()) {
						if (h.kind === 'directory') {
							if (await walk(h as Dir)) return true;
							continue;
						}
						const t = await (await (h as FileSystemFileHandle).getFile()).text().catch(() => '');
						if (t.startsWith('# Synced deck') && t.includes('during the push')) return true;
					}
					return false;
				};
				return walk((await navigator.storage.getDirectory()) as Dir);
			});
		await expect.poll(saved, CADENCE).toBe(true);
		release();
		await devices.a.unroute(hold);
		// The first copy of deck.md that holds the new line: A goes offline at once, so it stays Drive's copy while B pulls
		// (A would otherwise send a corrected copy a cycle later, before B's next poll). Its stamp names its own bytes.
		await expect.poll(() => mdText().includes('during the push'), CADENCE).toBe(true);
		drive.device('a').offline = true;
		const sent = md();
		expect(sent?.appProperties.ls, 'the stamp names the bytes that went up').toBe(createHash('sha256').update(sent?.bytes ?? new Uint8Array()).digest('hex'));
		await b.evaluate(() => window.dispatchEvent(new Event('focus')));
		await expect.poll(async () => (await deckText(b))?.includes('during the push'), CADENCE).toBe(true);
		drive.device('a').offline = false;
		await a.evaluate(() => window.dispatchEvent(new Event('focus')));
		// Settled: A's chip says Synced only with no edit waiting, so its update file for the line is up; B pulls after it.
		// The chip lives in the Library: docked from desktop width, a sheet on a phone, opened only to read it.
		const synced = async (page: typeof a) => {
			const open = (await chip(page).count()) === 0;
			if (open) await openLibrary(page);
			await expect(chip(page)).toHaveAttribute('data-sync-phase', 'synced', CADENCE);
			if (open) await closeLibrary(page);
		};
		await synced(a);
		await b.evaluate(() => window.dispatchEvent(new Event('focus')));
		await synced(b);

		// Both lines reach B, each once, and Drive's copy agrees.
		const toks = ['first line', 'before the hold', 'during the push'];
		const count = (text: string | null) => toks.map((tok) => (text ?? '').split('\n').filter((l) => l.includes(tok)).length);
		try {
			await expect.poll(async () => count(await deckText(b)), CADENCE).toEqual([1, 1, 1]);
			await expect.poll(() => count(mdText()), CADENCE).toEqual([1, 1, 1]);
			expect(count(await deckText(a))).toEqual([1, 1, 1]);
		} finally {
			await test.info().attach('drive deck.md', { body: mdText(), contentType: 'text/plain' });
			await test.info().attach('device B text', { body: (await deckText(b)) ?? '', contentType: 'text/plain' });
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
		const record = () => drive.files().find((f) => /^Feybon\/\.feybon\/media\/[^/]+\.json$/.test(f.path) && !f.trashed);
		await expect.poll(() => (record() ? new TextDecoder().decode(record()?.bytes ?? new Uint8Array()) : ''), CADENCE).toContain('"name":"site-plan"');
		await expect.poll(() => drive.files().some((f) => /^Feybon\/Library\/Images\/[^/]+\.(png|jpg|webp)$/.test(f.path) && !f.trashed), CADENCE).toBe(true);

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
		const liveRecords = () => drive.files().filter((f) => /^Feybon\/\.feybon\/media\/[^/]+\.json$/.test(f.path) && !f.trashed && new TextDecoder().decode(f.bytes ?? new Uint8Array()).includes('"name":"synced-trash-photo"'));
		await expect.poll(() => liveRecords().length, CADENCE).toBe(1);
		const liveImages = () => drive.files().filter((f) => /^Feybon\/Library\/Images\/[^/]+\.(png|jpg|webp)$/.test(f.path) && !f.trashed).length;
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

	test('a Drive review still open at a reload waits for the deck\'s text, and its answer is kept', async ({ devices }) => {
		const drive = fakeDrive();
		await stubGoogle(devices.a, drive, undefined, 'a');
		const md = () => drive.files().find((f) => f.path === `Feybon/Decks/${ID}.md` && !f.trashed);
		const mdText = () => new TextDecoder().decode(md()?.bytes ?? new Uint8Array());
		const a = await devices.a.newPage();
		await seedDeck(a);
		await connect(a);
		await closeLibrary(a);
		await expect.poll(mdText, CADENCE).toContain('- first line');
		drive.web().update(md()?.id as string, mdText().replace('- first line', '- first line, changed in Drive'));
		await a.evaluate(() => window.dispatchEvent(new Event('focus')));
		const dialog = a.locator('[data-outside-review]');
		await expect(dialog).toBeVisible(CADENCE);
		// This browser has noted the question as its own upload. A reload before that brings an answered question back: a sync
		// bug of its own (followups.d/4779-p1-answered-drive-review-returns.md), not what this test is about.
		await expect.poll(() => syncedFiles(a), CADENCE).toContain(`.feybon/reviews/${ID}.json`);
		// Whether the question was ever on screen while the deck had no text to apply its answer to.
		await a.addInitScript(() => {
			new MutationObserver(() => {
				if (document.querySelector('[data-deck-wait]') && document.querySelector('[data-outside-review]')) (window as unknown as { __askedTooSoon?: boolean }).__askedTooSoon = true;
			}).observe(document, { childList: true, subtree: true });
		});
		await reopenWithoutCopy(a, 'held');
		await heldOpen(a);
		await expect(a.locator('[data-deck-wait="loading"]')).toHaveCount(1);
		await release(a);
		await expect(dialog).toBeVisible(CADENCE);
		expect(await a.evaluate(() => (window as unknown as { __askedTooSoon?: boolean }).__askedTooSoon ?? false)).toBe(false);
		await a.locator('[data-review-apply]').click();
		await expect(dialog).toHaveCount(0);
		await expect.poll(() => deckText(a)).not.toContain('changed in Drive');
		expect(await deckText(a)).toContain('- first line');
		// Kept: the answer goes up to Drive, once sync is resumed after the reload, and the next visit opens on it without asking again.
		await resume(a);
		await expect.poll(mdText, CADENCE).not.toContain('changed in Drive');
		await expect.poll(() => drive.files().filter((f) => f.path.startsWith('Feybon/.feybon/reviews/') && !f.trashed).length, CADENCE).toBe(0);
		expect(mdText()).toContain('- first line');
		expect(await liveVaultRecord(a, `.feybon/reviews/${ID}.json`)).toBeUndefined();
		await reloadAsNewTab(a, ID);
		await expect.poll(() => deckText(a), { timeout: 30_000 }).toContain('- first line');
		expect(await deckText(a)).not.toContain('changed in Drive');
		await expect(dialog).toHaveCount(0);
		expect(drive.transportErrors).toEqual([]);
	});

	test('an edit made in Drive is reviewed slide by slide; Apply keeps Feybon\'s side and Undo takes it back', async ({ devices }) => {
		const drive = fakeDrive();
		await stubGoogle(devices.a, drive, undefined, 'a');
		const md = () => drive.files().find((f) => f.path === `Feybon/Decks/${ID}.md` && !f.trashed);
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
		// Feybon's side is picked on every row: Apply puts the deck back as Feybon had it, as one undo step.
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
				const r = indexedDB.open('feybon-studio-versions');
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
		await expect.poll(() => drive.files().filter((f) => f.path.startsWith('Feybon/.feybon/reviews/') && !f.trashed).length, CADENCE).toBe(0);
		expect(drive.transportErrors).toEqual([]);
	});
});
