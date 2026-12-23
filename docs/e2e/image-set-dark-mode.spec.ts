import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// A FORCED DARK IMAGE SET MATCHES A DARK DECK (#1895 follow-up). The CLI's `--image-mode dark` and the Studio's
// Images → Color mode → Dark both write `color-mode: dark` into the deck, so the slides carry the `dark` class a
// deck that declares it carries. Before, the Studio swapped only the palette, and a content slide differed from the
// declared-dark one (its top rule and edge). This drives the real Share sheet on both decks and compares bytes.

const BODY = '\n<!-- @meta{layout=title} -->\n\n# Dark\n\n---\n\n<!-- @meta{layout=content} -->\n\n## A content slide\n\nIts canvas follows the mode.\n';

async function slideTwo(page: Page, deck: string, mode: 'Auto' | 'Light' | 'Dark'): Promise<Buffer> {
	await setEditorContent(page, deck);
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: /^Images \(\.zip\)/ }).click();
	// The first segmented group is the slides' Color mode; the second is the SVG look.
	await dialog.getByRole('button', { name: mode, exact: true }).first().click();
	// The render is the wait: bounded by the test's timeout, not a fixed 15 s that a loaded machine outruns.
	const [file] = await Promise.all([page.waitForEvent('download', { timeout: 0 }), dialog.getByRole('button', { name: /^Download images/ }).click()]);
	const { default: JSZip } = await import('jszip');
	const zip = await JSZip.loadAsync(fs.readFileSync(await file.path()));
	const name = Object.keys(zip.files).find((n) => /slides\/[^/]+-02\.png$/.test(n));
	expect(name, `slide 2 in the set (had: ${Object.keys(zip.files).join(', ')})`).toBeTruthy();
	await page.keyboard.press('Escape');
	return zip.file(name ?? '')!.async('nodebuffer');
}

test('a Studio image set forced dark matches a deck that declares color-mode: dark', async ({ page }) => {
	test.slow();
	await gotoStudio(page);
	const forced = await slideTwo(page, `---\npalette: cuoio\n---\n${BODY}`, 'Dark');
	const declared = await slideTwo(page, `---\npalette: cuoio\ncolor-mode: dark\n---\n${BODY}`, 'Auto');
	expect(forced.equals(declared), 'slide 2 forced dark differs from the declared-dark deck').toBe(true);
});

test('a Studio image set forced light on a dark deck matches a deck that declares color-mode: light', async ({ page }) => {
	test.slow();
	await gotoStudio(page);
	const forced = await slideTwo(page, `---\npalette: cuoio\ncolor-mode: dark\n---\n${BODY}`, 'Light');
	const declared = await slideTwo(page, `---\npalette: cuoio\ncolor-mode: light\n---\n${BODY}`, 'Auto');
	expect(forced.equals(declared), 'slide 2 forced light differs from the declared-light deck').toBe(true);
});
