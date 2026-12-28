import * as fs from 'node:fs';
import type { Page } from '@playwright/test';
import JSZip from 'jszip';
import { downloadShareExport, expect, gotoStudio, persistedSource, test, typeDeck } from './studio-fixture';

// THE WAIT BEFORE A SLIDE IS DRAWN (docs/src/components/studio/export/settled-canvas.js), at its two ends.
//
// Too short: WebKit loads a font the slide falls back to only after it says the slide's picture is ready, so the first
// slide with a symbol came out in a system font, and a second export of the same deck in the right one. The oracle is
// that second export: the first must hold the same pictures.
//
// Too long: the wait asked for an animation frame, which a background tab never gives, so switching tabs during an export
// stopped it until you came back. The test takes the page's frames away once the export has begun, as a hidden tab does.
test.describe.configure({ timeout: 300_000 });

const slide = (n: number, body: string) => `<!-- @meta{layout=content} -->\n\n## Plain slide ${n}\n\n${body}\n`;
const PLAIN = [1, 2, 3].map((n) => slide(n, 'The main fonts are cached by the time the last slide is drawn.'));
const DECK = `---\npalette: indaco\ncolor-mode: light\n---\n\n${[...PLAIN, slide(4, 'Alerts past the 2σ threshold → routed.')].join('\n---\n\n')}`;

async function slidePictures(page: Page): Promise<Buffer[]> {
	const zip = await JSZip.loadAsync(fs.readFileSync(await downloadShareExport(page, 'images', 'zip')));
	const names = Object.keys(zip.files).filter((n) => /slides\/.*-\d+\.png$/.test(n)).sort();
	return Promise.all(names.map((n) => zip.files[n].async('nodebuffer')));
}

test('the first export of a deck draws a symbol in the same font as the second @webkit-tablet', async ({ page }) => {
	await gotoStudio(page);
	await typeDeck(page, DECK);
	await expect.poll(() => persistedSource(page)).toContain('threshold');
	const first = await slidePictures(page);
	const second = await slidePictures(page);
	expect(first).toHaveLength(4);
	expect(first.map((png, i) => png.equals(second[i]))).toEqual([true, true, true, true]);
});

test('an export finishes in a tab that stops getting animation frames', async ({ page }) => {
	await page.addInitScript(() => {
		const w = window as unknown as { __hidden?: boolean };
		const frame = window.requestAnimationFrame.bind(window);
		window.requestAnimationFrame = (f) => (w.__hidden ? 0 : frame(f));
		// The export's first picture: from here on the page is a background tab.
		const read = FileReader.prototype.readAsDataURL;
		FileReader.prototype.readAsDataURL = function (blob) {
			if (blob.type === 'image/svg+xml') w.__hidden = true;
			return read.call(this, blob);
		};
	});
	await gotoStudio(page);
	await typeDeck(page, DECK);
	await expect.poll(() => persistedSource(page)).toContain('threshold');
	expect(await slidePictures(page)).toHaveLength(4);
	expect(await page.evaluate(() => (window as unknown as { __hidden?: boolean }).__hidden)).toBe(true);
});
