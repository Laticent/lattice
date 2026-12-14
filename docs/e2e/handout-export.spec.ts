import { execFileSync } from 'node:child_process';
import { expect, gotoStudio, SHARE_EXPORTS, setEditorContent, test } from './studio-fixture';

// The PDF export's handout (docs/src/components/studio/export/handout-pdf.mjs), driven through the real Share
// sheet: on by default when the deck has an `@handout`, absent when it has none, never a speaker note, and every
// page's running head is the deck's `title:`. The Studio passed no title, so the head fell back to the FIRST
// SLIDE's title on every page; a deck whose opening slide is not named after the deck printed the wrong head.
test.describe.configure({ timeout: 240_000 });

const DECK = `---\ntitle: Quarterly plan\n---\n\n## Opening slide\n\nBody one.\n\n<!-- @handout{Read this later: the plan saves ten hours a week.} -->\n<!-- @note{SPEAKER-ONLY never printed.} -->\n\n---\n\n## No handout note\n\nBody two.\n`;
const NOTE_ONLY = `---\ntitle: Note only\n---\n\n## Slide A\n\nBody A.\n\n<!-- @note{SPEAKER-ONLY A} -->\n`;

async function openPdfExport(page: Parameters<typeof gotoStudio>[0], deck: string) {
	await gotoStudio(page);
	await setEditorContent(page, deck);
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: /^PDF/ }).click();
	await expect(dialog.getByRole('button', { name: /^Download PDF/ })).toBeVisible();
	return dialog;
}

test('a deck with a handout note exports it by default, headed by the deck title, with no speaker note', async ({ page }) => {
	const dialog = await openPdfExport(page, DECK);
	await expect(dialog.getByRole('switch', { name: 'Include handout notes' })).toHaveAttribute('aria-checked', 'true');
	const download = page.waitForEvent('download', { timeout: 180_000 });
	await dialog.getByRole('button', { name: /^Download PDF/ }).click();
	const file = (await (await download).path()) as string;
	const text = (p: number) => execFileSync('pdftotext', ['-f', String(p), '-l', String(p), file, '-'], { encoding: 'utf8' }).replace(/\s+/g, ' ');
	for (const p of [1, 2]) {
		expect(text(p).trimStart().startsWith('Quarterly plan'), `page ${p} running head`).toBe(true);
		expect(text(p)).not.toContain('SPEAKER-ONLY');
	}
	expect(text(1)).toContain('Read this later: the plan saves ten hours a week.');
});

test('a deck with only speaker notes offers no handout', async ({ page }) => {
	const dialog = await openPdfExport(page, NOTE_ONLY);
	await expect(dialog.getByRole('switch', { name: 'Include handout notes' })).toHaveCount(0);
});

test('the Print drawer\'s Handout preview is headed by the deck title', async ({ page }) => {
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: SHARE_EXPORTS.print.row }).click();
	await dialog.getByRole('radio', { name: 'Handout', exact: true }).click();
	await expect(dialog.getByText('Quarterly plan', { exact: true }).first()).toBeVisible({ timeout: 60_000 });
	await expect(dialog.getByText('Opening slide', { exact: true })).toHaveCount(1);
});
