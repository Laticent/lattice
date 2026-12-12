import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { expect, expectNotice, forgetKeptNotices, gotoStudio, keepNotices, keptNotices, settingsSection, test } from './studio-fixture';

// A WORKSPACE BACKUP'S READS ARE SIZE-CAPPED, ON THE REAL SURFACE (HARD RULE #23;
// followups.d/2336-p3-packages-trio-followups.md item 15). The vitest arms prove the budget on
// Node's JSZip; this drives the same restore through the real Workspace sheet in Chromium.
//
//   1. A bomb: a ~200 KB backup whose workspace.json declares 10 bytes and inflates to 192 MiB.
//      It must be refused with the size message, import nothing, and leave the tab working.
//   2. The control: a real-shaped backup whose refdocs.json is 67 MiB — past the 64 MB package
//      cap, which is why reference docs got their own — must restore in full.
//
// Built in Node, passed by PATH: Playwright refuses an in-memory buffer over 50 MB.

const MIB = 1024 * 1024;
const manifest = JSON.stringify({ format: 'lattice-workspace/1', exportedAt: new Date(0).toISOString(), counts: { decks: 1 } });
const state = (id: string, title: string) =>
	JSON.stringify({ index: [{ id, title, builtin: false }], sources: { [id]: `# ${title}\n\nThe deck came back.\n` }, checkpoints: {}, chats: {}, settings: {}, instructions: '', onDeviceInstructions: '' });

/** Rewrite the uncompressed size `name` declares, in its central-directory AND local header. */
function declareSize(buf: Buffer, name: string, size: number): void {
	for (let at = 0; at < buf.length - 46; at++) {
		if (buf.readUInt32LE(at) !== 0x02014b50) continue;
		const len = buf.readUInt16LE(at + 28);
		if (buf.toString('utf8', at + 46, at + 46 + len) !== name) continue;
		buf.writeUInt32LE(size, at + 24);
		buf.writeUInt32LE(size, buf.readUInt32LE(at + 42) + 22);
		return;
	}
	throw new Error(`no entry ${name}`);
}

async function writeZip(files: Record<string, string>, lie?: string): Promise<string> {
	const zip = new JSZip();
	for (const [name, body] of Object.entries(files)) zip.file(name, body);
	const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
	if (lie) declareSize(buf, lie, 10);
	const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-backup-')), 'lattice-workspace.zip');
	fs.writeFileSync(file, buf);
	return file;
}

async function restore(page: import('@playwright/test').Page, file: string): Promise<void> {
	await page.getByRole('button', { name: 'Workspace settings', exact: true }).first().click();
	await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
	await settingsSection(page, 'Storage and backup');
	await page.getByLabel('Restore a workspace backup').setInputFiles(file);
}

// A successful restore logs its notice and reloads the page 1.1 s later (BackupRestore.tsx), and a reload starts a new
// notice log, so the specs keep their notices across it (`keepNotices`). The reload is awaited as a new document's
// DOMContentLoaded, armed before the restore starts.

/** Restore `file`, wait for the reload a successful restore ends with, and return every notice raised on the way. */
async function restoreAndReload(page: import('@playwright/test').Page, file: string, timeout: number): Promise<string[]> {
	await forgetKeptNotices(page);
	// `domcontentloaded`, not `framenavigated`: the latter also fires for a same-document history change, and at phone
	// width opening the Workspace sheet pushes one (the back gesture), which ended the wait before the restore ran. The
	// page's own first DOMContentLoaded fired inside `gotoStudio`, so the only one left to arrive is the reload's.
	const reloaded = page.waitForEvent('domcontentloaded', { timeout });
	// A restore that throws does not reload: it logs "Restore failed". Fail on that at once, with its text, rather than
	// wait out the navigation's deadline.
	const failed = page
		.waitForFunction(() => (window as unknown as { __latticeNotices?: { message: string }[] }).__latticeNotices?.find((n) => n.message.startsWith('Restore failed'))?.message, null, { timeout })
		.then(async (said) => {
			throw new Error(`the restore failed: ${await said.jsonValue()}`);
		});
	failed.catch(() => {}); // settled by the race below; never an unhandled rejection after the reload wins
	await restore(page, file);
	await Promise.race([reloaded, failed]);
	return keptNotices(page);
}

/** One evidence file per test AND project: desktop and mobile both run Chromium. */
function record(name: string, data: unknown): void {
	const dir = process.env.LATTICE_EVIDENCE_DIR;
	if (dir) fs.writeFileSync(`${dir}/workspace-backup-size.${name}.${test.info().project.name}.json`, JSON.stringify(data, null, 2));
}

test('a deflate-bomb backup is refused before it inflates, and the tab keeps working @crosswidth @webkit-tablet @gecko', async ({ page, browserName }) => {
	test.slow();
	const file = await writeZip({ 'workspace.json': JSON.stringify({ ...JSON.parse(state('deck-bomb', 'Bomb probe')), pad: ' '.repeat(192 * MIB) }), 'manifest.json': manifest }, 'workspace.json');
	await gotoStudio(page);
	// The heap reading is Chromium's (CDP); the other engines assert the refusal alone.
	const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
	await cdp?.send('Performance.enable');
	const heap = async () => (cdp ? ((await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0) / MIB : 0);
	const before = await heap();

	const t0 = Date.now();
	await restore(page, file);
	const refused = await expectNotice(page, "That workspace backup's workspace.json is too large to restore.", { timeout: 30_000 });
	expect(refused.message).toMatch(/^Restore failed/);
	const ms = Date.now() - t0;

	// Nothing imported, no reload, and the page still answers.
	expect(await page.evaluate(() => Object.keys(localStorage).some((k) => localStorage.getItem(k)?.includes('Bomb probe')))).toBe(false);
	expect(await page.evaluate(() => 6 * 7)).toBe(42);
	const after = await heap();
	record('bomb', { backupBytes: fs.statSync(file).size, inflatesTo: `${192} MiB + state`, notice: refused.message, msToRefusal: ms, jsHeapUsedMiB: { before: Math.round(before), after: Math.round(after) } });
});

// Desktop Chromium only, like the warning test below: the nightly already overruns its 45-minute
// step, and this 67 MiB fixture is the heaviest test in the file. The engine-sensitive behavior
// (the bomb, the flood, IndexedDB keying) runs on WebKit and Firefox in the tests tagged for them.
test('a real-shaped backup with 67 MiB of reference docs still restores', async ({ page }) => {
	test.slow();
	// Ten maximum-size PDFs: 5 MiB each (MAX_DOC_BYTES), 6.7 MiB as a data URL — 67 MiB of refdocs.json.
	// Encoded WHOLE, so the data URL is real base64 a restore can decode. Repeating the base64 of a
	// 64 KiB block put its `==` padding mid-string 80 times and ran the URL 177 characters past the
	// cap, and the restore rightly refuses such a row (workspace-backup.ts, the reference-doc lane).
	const pdf = Buffer.alloc(5 * MIB);
	for (let i = 0; i < pdf.length; i++) pdf[i] = (i * 2654435761) >>> 24;
	pdf.write('%PDF-1.7\n', 0, 'latin1');
	const dataUrl = `data:application/pdf;base64,${pdf.toString('base64')}`;
	const records = Array.from({ length: 10 }, (_, i) => ({ id: `r${i}`, kind: 'refdoc', name: `brand-${i}.pdf`, docKind: 'pdf', dataUrl, bytes: pdf.length, addedAt: i }));
	const refdocs = JSON.stringify(records, null, 2);
	expect(refdocs.length).toBeGreaterThan(64 * MIB);
	const file = await writeZip({ 'manifest.json': manifest, 'workspace.json': state('deck-big', 'Big restore probe'), 'refdocs.json': refdocs });

	await keepNotices(page);
	await gotoStudio(page);
	const t0 = Date.now();
	// One wait for the restore and its reload, with the two deadlines it replaces added together (60 s + 30 s).
	const said = await restoreAndReload(page, file, 90_000);
	const ms = Date.now() - t0;
	const restored = said.find((t) => t.includes('Workspace restored')) ?? `(no "Workspace restored" notice; saw: ${said.join(' | ') || 'none'})`;
	expect(restored, 'the restore said it restored the deck').toMatch(/Workspace restored — 1 deck/);
	// A restore that skipped a row still says "Workspace restored", and names the row: say which one here.
	expect(restored, 'no reference doc was skipped').not.toContain('Not restored');

	const refdocNames = await page.evaluate(async () => {
		const open = indexedDB.open('lattice-workbench');
		const db: IDBDatabase = await new Promise((res, rej) => {
			open.onsuccess = () => res(open.result);
			open.onerror = () => rej(open.error);
		});
		const names: string[] = [];
		// A cursor, one record at a time: `getAll()` held all ten 5 MB documents in one result. And a refused read
		// REJECTS, so it fails as a read error rather than looking exactly like a restore that stored nothing.
		for (const store of Array.from(db.objectStoreNames)) {
			await new Promise<void>((res, rej) => {
				const cursor = db.transaction(store).objectStore(store).openCursor();
				cursor.onsuccess = () => {
					const c = cursor.result;
					if (!c) return res();
					const a = c.value as { name?: string; kind?: string } | undefined;
					if (a?.kind === 'refdoc' && a.name) names.push(a.name);
					c.continue();
				};
				cursor.onerror = () => rej(cursor.error);
			});
		}
		db.close();
		return names.sort();
	});
	expect(refdocNames).toHaveLength(10);
	record('control', { backupBytes: fs.statSync(file).size, refdocsJsonMiB: +(refdocs.length / MIB).toFixed(1), notice: restored, msToRestored: ms, refdocsStored: refdocNames.length });
});

// Item 17a: a file under every byte cap can still ask JSON.parse to build millions of values. The
// reference docs are a SIDE LANE: a flood there is skipped and named, and the deck still comes back.
// One row, so the 2,000-row cap cannot be what catches it: only the value cap can.
test('a refdocs.json flood is skipped and named, and the deck still restores @crosswidth @webkit-tablet @gecko', async ({ page }) => {
	await keepNotices(page);
	await gotoStudio(page);
	const results: Record<string, unknown> = {};
	for (const [kind, pad] of [
		['objects', `[${'{},'.repeat(1_000_000)}{}]`],
		['scalars', `[${'1,'.repeat(1_000_000)}1]`],
	] as const) {
		const title = `Flood probe ${kind}`;
		const file = await writeZip({ 'manifest.json': manifest, 'workspace.json': state(`deck-flood-${kind}`, title), 'refdocs.json': `[{"name":"x","pad":${pad}}]` });
		const t0 = Date.now();
		const said = await restoreAndReload(page, file, 45_000);
		const restored = said.find((t) => t.includes('Workspace restored')) ?? `(no "Workspace restored" notice; saw: ${said.join(' | ') || 'none'})`;
		expect(restored).toContain('Not restored');
		expect(restored).toContain('Reference docs (more values than a Library holds)');
		results[kind] = { backupBytes: fs.statSync(file).size, values: 1_000_001, msToRestored: Date.now() - t0, notice: restored };
		// The restore reloads at once, then names the skipped list again on the restored Studio, as a sticky
		// notice that stays until dismissed (it used to vanish with the reload).
		const after = await expectNotice(page, 'Some items were not restored', { timeout: 15_000 });
		expect(after.description).toContain('Reference docs (more values than a Library holds)');
		expect(after).toMatchObject({ kind: 'sticky', open: true, actions: ['Close'] });
		expect(await page.evaluate((t) => Object.keys(localStorage).some((k) => localStorage.getItem(k)?.includes(t)), title)).toBe(true);
	}
	record('flood', results);
});

// Trio follow-up 16, on the real surface: an unreadable-scene row that carries the id of a saved
// THEME must not replace that theme. The theme is seeded straight into the Studio's IndexedDB
// store (the claim under test is the restore, not the Library's save path).
test("an unreadable scene carrying a saved theme's id cannot replace that theme @crosswidth @webkit-tablet @gecko", async ({ page }) => {
	await keepNotices(page);
	const badSpec = { source: 'built', duration: -1, hero: 5, elements: [] };
	const file = await writeZip({
		'manifest.json': manifest,
		'workspace.json': state('deck-scene', 'Scene key probe'),
		'library-unreadable-scenes.json': JSON.stringify([{ name: 'old-scene', reason: 'probe', record: { id: 'theme-victim', kind: 'scene', name: 'old-scene', spec: badSpec } }]),
	});
	await gotoStudio(page);
	const idb = (op: 'seed' | 'read') =>
		page.evaluate(async (op) => {
			const open = indexedDB.open('lattice-workbench');
			const db: IDBDatabase = await new Promise((res, rej) => {
				open.onsuccess = () => res(open.result);
				open.onerror = () => rej(open.error);
			});
			const tx = db.transaction('assets', op === 'seed' ? 'readwrite' : 'readonly');
			const store = tx.objectStore('assets');
			if (op === 'seed') {
				store.put({ id: 'theme-victim', kind: 'theme', name: 'victim', label: 'Victim', essentials: {}, css: "/* @theme victim */\n@import 'lattice';", addedAt: 1 });
				await new Promise((res) => {
					tx.oncomplete = res;
				});
				db.close();
				return [];
			}
			const all: { id: string; kind: string; name: string }[] = await new Promise((res) => {
				const r = store.getAll();
				r.onsuccess = () => res(r.result);
			});
			db.close();
			return all.filter((a) => a.kind === 'theme' || a.kind === 'scene').map((a) => ({ id: a.id, kind: a.kind, name: a.name }));
		}, op);
	await idb('seed');

	// 30 s for the restore plus 15 s for its reload, the two deadlines this wait replaces.
	const said = await restoreAndReload(page, file, 45_000);
	expect(said.find((t) => t.includes('Workspace restored'))).toMatch(/1 deck/);

	const shelf = await idb('read');
	expect(shelf).toContainEqual({ id: 'theme-victim', kind: 'theme', name: 'victim' });
	const scene = shelf.find((a) => a.kind === 'scene' && a.name === 'old-scene');
	expect(scene?.id).toBeTruthy();
	expect(scene?.id).not.toBe('theme-victim');
	record('scene-key', { shelf });
});

// Item 17b, the owner's call: a backup whose reference docs are past the restore cap is still
// downloaded, and the sheet says it will not restore. Seeded as 40 docs of 6.5 MiB (a 5 MB PDF is
// 6.7 MiB stored), 260 MiB in all. Not one big record: Chromium kills the tab on a single
// IndexedDB value of 256 MiB or more, which no real reference doc (capped at 5 MB) can reach.
// Chromium only: the check under test is arithmetic, and 260 MB is a Chromium-sized fixture.
test('a backup whose reference docs are past the restore cap still downloads, with a warning', async ({ page }) => {
	test.slow();
	await gotoStudio(page);
	await page.evaluate(async (each) => {
		const open = indexedDB.open('lattice-workbench');
		const db: IDBDatabase = await new Promise((res, rej) => {
			open.onsuccess = () => res(open.result);
			open.onerror = () => rej(open.error);
		});
		const tx = db.transaction('assets', 'readwrite');
		const body = `data:application/pdf;base64,${'A'.repeat(each)}`;
		for (let i = 0; i < 40; i++) tx.objectStore('assets').put({ id: `refdoc-${i}`, kind: 'refdoc', name: `doc-${i}.pdf`, docKind: 'pdf', dataUrl: body, bytes: 5 * 1024 * 1024, addedAt: i });
		await new Promise((res) => {
			tx.oncomplete = res;
		});
		db.close();
	}, Math.floor(6.5 * MIB));

	await page.getByRole('button', { name: 'Workspace settings', exact: true }).first().click();
	await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
	await settingsSection(page, 'Storage and backup');
	const download = page.waitForEvent('download', { timeout: 120_000 });
	await page.getByRole('button', { name: 'Download backup' }).click();
	const file = await download;
	const warned = await expectNotice(page, 'will not come back', { timeout: 30_000 });
	expect(warned.message).toMatch(/^Backup downloaded/);
	const saved = await file.path();
	record('warning', { notice: warned.message, backupBytes: saved ? fs.statSync(saved).size : null });
});

