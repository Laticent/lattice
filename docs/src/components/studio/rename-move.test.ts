// @vitest-environment node
// Node, not jsdom: jsdom's Blob has no `arrayBuffer()` and cannot round-trip through IndexedDB (as in
// workspace-restore-photos.test.ts). fake-indexeddb stands in for the browser's IndexedDB.
// The Studio's half of the one-time move (rename-move.ts): the deck version key, the Library's old-format project
// files, and the record swap. The old name comes from storage-move.js, the one file allowed to spell it.
import 'fake-indexeddb/auto';
import JSZip from 'jszip';
import { afterEach, describe, expect, it } from 'vitest';
import { OLD_NAME } from '@/lib/storage-move.js';
import { openMemoryVault } from '@/lib/vault';
import { readFeybonFile } from './feybon-file';
import { putAsset } from './library/asset-store.js';
import { pinStudioVault } from './media-vault';
import { BACKUP_PATH } from './media-vault-move';
import { listRefDocs, type RefDocRecord } from './reference-doc-store';
import { convertedName, convertLibraryDecks, convertProjectFile, fixVersionKey, retagBackup } from './rename-move';
import { WORKSPACE_FORMAT } from './workspace-backup';

const DECK = '---\nlfm: 1.0\ntitle: Q3\n---\n# Q3 board update\n\n- revenue up 12%\n';

/**
 * A project file exactly as the last build before the rename wrote it: lib/core/reopenable.js (its zip builder) on
 * main, run on this deck, gave `deck.md` and this `manifest.json` (two-space JSON and a newline), nothing else.
 */
async function oldProject(source = DECK): Promise<Blob> {
	const zip = new JSZip();
	zip.file('deck.md', source);
	const manifest = { format: OLD_NAME, version: 1, title: 'Q3 board update', engine: OLD_NAME, generatedAt: 1767225600000, comments: [{ slide: 1, text: 'tighten' }] };
	zip.file('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);
	return new Blob([(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })) as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
}

describe('fixVersionKey: the deck version line moves to the new key', () => {
	it.each([
		['the default is deleted', '---\nlfm: 1.0\ntitle: Q3\n---\n# A\n', '---\ntitle: Q3\n---\n# A\n'],
		['so is a bare 1', '---\ntitle: Q3\nlfm: 1\n---\n# A\n', '---\ntitle: Q3\n---\n# A\n'],
		['and a quoted default', "---\nlfm: '1.0'\n---\n# A\n", '---\n---\n# A\n'],
		['any other value is renamed', '---\nlfm: 2.0\ntitle: Q3\n---\n# A\n', '---\nffm: 2.0\ntitle: Q3\n---\n# A\n'],
		['line endings and a BOM are kept', '\uFEFF---\r\ntitle: Q3\r\nlfm: 1.1\r\n---\r\n# A\r\n', '\uFEFF---\r\ntitle: Q3\r\nffm: 1.1\r\n---\r\n# A\r\n'],
	])('%s', (_name, text, want) => {
		expect(fixVersionKey(text)).toBe(want);
	});

	it('reads only the front matter: a body line, a deck with none, and a deck without the key stay as they are', () => {
		const body = '---\ntitle: Q3\n---\n# A\n\nlfm: 1.0\n';
		expect(fixVersionKey(body)).toBe(body);
		expect(fixVersionKey('# A\nlfm: 1.0\n')).toBe('# A\nlfm: 1.0\n');
		expect(fixVersionKey('---\nlfmx: 1\n---\n')).toBe('---\nlfmx: 1\n---\n');
	});

	it('is idempotent', () => {
		expect(fixVersionKey(fixVersionKey(DECK))).toBe(fixVersionKey(DECK));
	});
});

describe('convertProjectFile: an old-format project file opens again', () => {
	it('the fixture is the old format: the reader refuses it as it is', async () => {
		await expect(readFeybonFile(await oldProject())).rejects.toThrow();
	});

	it('rewrites the format tag and the deck version line, and keeps the title, comments and deck text', async () => {
		const out = await convertProjectFile(await oldProject());
		expect(out).not.toBeNull();
		const back = await readFeybonFile(out as Blob);
		expect(back.title).toBe('Q3 board update');
		expect(back.comments).toEqual([{ slide: 1, text: 'tighten' }]);
		expect(back.source).toBe(fixVersionKey(DECK));
		expect(back.source).not.toMatch(/^lfm:/m);
	});

	it('leaves any other file alone: a current project, a zip with no manifest, bytes that are no zip', async () => {
		const current = await convertProjectFile((await oldProject()) as Blob).then((b) => b as Blob);
		expect(await convertProjectFile(current)).toBeNull();
		const bare = new JSZip();
		bare.file('a.txt', 'x');
		expect(await convertProjectFile(new Blob([(await bare.generateAsync({ type: 'uint8array' })) as Uint8Array<ArrayBuffer>]))).toBeNull();
		expect(await convertProjectFile(new Blob(['not a zip']))).toBeNull();
	});

	it('names the converted file with the new extension, in any case', () => {
		expect(convertedName(`Q3 board update.${OLD_NAME}`)).toBe('Q3 board update.feybon');
		expect(convertedName(`Q3.${OLD_NAME.toUpperCase()}`)).toBe('Q3.feybon');
		expect(convertedName('Q3.pptx')).toBe('Q3.pptx');
	});
});

describe('convertLibraryDecks: the Library keeps converted files', () => {
	const rec = async (name: string, deck: Blob, extra: Partial<RefDocRecord> = {}) =>
		(await putAsset({ kind: 'refdoc', name, docKind: 'text', text: 'Slide 1', bytes: deck.size, addedAt: 5, deck, ...extra })) as RefDocRecord;

	it('converts each old project file in place, once, and leaves every other record alone', async () => {
		const old = await rec(`q3.${OLD_NAME}`, await oldProject());
		const other = await rec('notes.pptx', new Blob(['PK not a project']));
		expect(await convertLibraryDecks()).toBe(1);
		const all = await listRefDocs();
		const got = all.find((r) => r.id === old.id) as RefDocRecord;
		expect(got.name).toBe('q3.feybon');
		expect(got.bytes).toBe(got.deck?.size);
		expect((await readFeybonFile(got.deck as Blob)).source).toBe(fixVersionKey(DECK));
		expect(all.find((r) => r.id === other.id)?.name).toBe('notes.pptx');
		// Idempotent: nothing is left to convert.
		expect(await convertLibraryDecks()).toBe(0);
	});

	it('keeps the bytes in the shape the row stored them, an ArrayBuffer where an engine refused a Blob', async () => {
		const blob = await oldProject();
		const r = await rec(`d.${OLD_NAME}`, blob, { deck: undefined, deckData: await blob.arrayBuffer() });
		await convertLibraryDecks();
		const { openDB, ASSET_STORE } = await import('./library/asset-db.js');
		const db = await openDB();
		const row = await new Promise<RefDocRecord>((res) => {
			const g = db.transaction(ASSET_STORE).objectStore(ASSET_STORE).get(r.id);
			g.onsuccess = () => res(g.result);
		});
		expect(row.deck).toBeUndefined();
		expect(row.deckData).toBeInstanceOf(ArrayBuffer);
		expect((await readFeybonFile(new Blob([row.deckData as ArrayBuffer]))).title).toBe('Q3 board update');
	});
});

describe('retagBackup: the undo backup keeps restoring', () => {
	afterEach(() => pinStudioVault(undefined));
	const backup = async (format: string) => {
		const zip = new JSZip();
		zip.file('manifest.json', JSON.stringify({ format, exportedAt: '2026-12-01T00:00:00.000Z', counts: { decks: 1 } }, null, 2));
		zip.file('workspace.json', '{"index":[]}');
		return zip.generateAsync({ type: 'blob' });
	};
	const manifest = async (vault: Awaited<ReturnType<typeof openMemoryVault>>) =>
		JSON.parse(await (await JSZip.loadAsync(await (await vault.read(BACKUP_PATH)).arrayBuffer())).file('manifest.json')!.async('string'));

	it('re-tags a backup written under the old format tag, and keeps the rest of it', async () => {
		const vault = await openMemoryVault();
		pinStudioVault(vault as never);
		await vault.write(BACKUP_PATH, await backup(WORKSPACE_FORMAT.replace('feybon', OLD_NAME)));
		expect(await retagBackup()).toBe(true);
		expect(await manifest(vault)).toMatchObject({ format: WORKSPACE_FORMAT, counts: { decks: 1 } });
		expect(await retagBackup()).toBe(false);
	});

	it('leaves a current backup, and a vault with none, alone', async () => {
		const vault = await openMemoryVault();
		pinStudioVault(vault as never);
		expect(await retagBackup()).toBe(false);
		await vault.write(BACKUP_PATH, await backup(WORKSPACE_FORMAT));
		expect(await retagBackup()).toBe(false);
		expect((await manifest(vault)).format).toBe(WORKSPACE_FORMAT);
	});
});
