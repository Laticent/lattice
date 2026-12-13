import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { expect, gotoStudio, openInspector, openSection, persistedSource, setEditorContent, shareExport, test } from './studio-fixture';

// Settings ▸ General ▸ Author writes the deck's `author:` line, the export metadata the CLI and the Studio both carry
// (PDF Author, the HTML author meta). Signed in, an empty field offers the Google name: Enter keeps it, and leaving the
// field untouched writes nothing. Asserted on the persisted source, the line the engine reads; `persistedSource`
// returns the JSON-encoded record, so a line reads as `\nkey: value\n` there, escaped. The Studio's writer
// quotes a value with a space in it (`quoteIfNeeded`), and the engine reads `"Ada Lovelace"` and `Ada Lovelace` the same.

const DECK = '---\ntitle: Authored\n---\n\n# Authored\n\n## One\n\nBody.\n';

async function open(page: import('@playwright/test').Page, signedIn: boolean) {
	if (signedIn) {
		await page.context().addInitScript(() => {
			localStorage.setItem('lattice:drive', 'on');
			const now = Date.now();
			localStorage.setItem('lattice:drive-account', JSON.stringify({ v: 1, name: 'Ada Lovelace', photo: null, permissionId: 'p1', hint: null, connectedAt: now, usedAt: now }));
		});
	}
	// Seeding needs the editor and the Deck-scope button, which exist only at desktop width.
	await page.setViewportSize({ width: 1440, height: 900 });
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await openInspector(page);
	await openSection(page, 'General');
	return page.getByRole('textbox', { name: 'Author', exact: true });
}

test('General: Author writes author: and a blank field removes it', async ({ page }) => {
	const field = await open(page, false);
	await expect(field).toHaveValue('');
	await field.fill('Grace  Hopper');
	await field.press('Enter');
	await expect.poll(() => persistedSource(page)).toContain('\\nauthor: \\"Grace Hopper\\"\\n');
	await field.fill('');
	await field.press('Enter');
	await expect.poll(() => persistedSource(page)).not.toContain('author:');
});

test('General: signed in, Author offers the Google name and writes it only on Enter', async ({ page }) => {
	const field = await open(page, true);
	// The signal that the Google name has loaded (the Studio reads it after first paint): the placeholder shows it.
	await expect(field).toHaveAttribute('placeholder', 'Ada Lovelace');
	await field.focus();
	await expect(field).toHaveValue('Ada Lovelace');
	// Leaving without accepting writes nothing and empties the field again.
	await field.blur();
	await expect(field).toHaveValue('');
	expect(await persistedSource(page)).not.toContain('author:');
	await field.focus();
	await expect(field).toHaveValue('Ada Lovelace');
	await field.press('Enter');
	await expect.poll(() => persistedSource(page)).toContain('\\nauthor: \\"Ada Lovelace\\"\\n');
});

// Share → PowerPoint and LibreOffice name the deck's `author:` as the file's creator (deck-export.js `exportPptx` and
// `exportOffice`, fed `meta.author` by share-export.ts), as the command line's office files do; a deck with none names
// no creator in the .pptx. The oracle is the file's own metadata part, unzipped.
async function exportPart(page: import('@playwright/test').Page, format: 'pptx' | 'odp', part: string) {
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const download = page.waitForEvent('download', { timeout: 180_000 });
	await shareExport(page, format);
	const file = await (await download).path();
	await page.keyboard.press('Escape');
	return (await JSZip.loadAsync(readFileSync(file as string))).file(part)?.async('string') ?? '';
}
test.describe('office files', () => {
	test.describe.configure({ timeout: 300_000 });
	test('Share → PowerPoint and LibreOffice carry the deck’s author: as the creator', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await gotoStudio(page);
		await setEditorContent(page, '---\ntitle: Authored\nauthor: "Ada  Lovelace"\n---\n\n# Authored\n\n## One\n\nBody.\n');
		expect(await exportPart(page, 'pptx', 'docProps/core.xml')).toContain('<dc:creator>Ada Lovelace</dc:creator>');
		expect(await exportPart(page, 'odp', 'meta.xml')).toContain('<meta:initial-creator>Ada Lovelace</meta:initial-creator>');
		await setEditorContent(page, DECK);
		expect(await exportPart(page, 'pptx', 'docProps/core.xml'), 'a deck with no author: names no creator').not.toContain('<dc:creator>');
	});
});
