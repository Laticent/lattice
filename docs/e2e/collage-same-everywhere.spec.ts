/**
 * The same deck gives the same collage in every browser and from the command line (#4887). Two pictures used to break that:
 * an SVG that states no size, which Firefox sized 300 x 188 where its file says 800 x 500, and a photo that came after the
 * 4-second cap, which left the even grid for good. The wanted slide is the command line's own plan for the exact shapes.
 */
import { createRequire } from 'node:module';
import { expect, gotoStudio, livePreview, setEditorContent, test } from './studio-fixture';

const collage = createRequire(import.meta.url)('../../lib/layouts/imagery/collage/collage.transform.js');

const svg = (size: string) => `<!-- <svg width="1" height="9"> --><svg xmlns="http://www.w3.org/2000/svg" ${size}><rect width="100%" height="100%" fill="teal"/></svg>`;
const SIZED = svg('width="800" height="500"');
const UNSIZED = svg('viewBox="0 0 800 500"');

const deck = (files: string[]) => `---\nmarp: true\n---\n\n<!-- @meta{layout=collage} -->\n\n## Four of one shape.\n\n${files.map((f) => `- ![Photo](/e2e-collage/${f})`).join('\n')}\n`;

/** Where the command line puts each photo. */
const places = (shapes: number[]): string[] =>
	collage
		.planStamp(shapes, shapes.map(() => null), shapes.map(() => false), collage.optionsFromClass('collage'), 'landscape', 16 / 9)
		.tileStyles.map((s: string) => (/grid-area:([^;]*)/.exec(s) as RegExpExecArray)[1]);

test('an SVG with no size of its own, and a photo past the cap, land where the command line puts them @webkit-tablet @gecko', async ({ page }) => {
	let release: () => void = () => {};
	const late = new Promise<void>((r) => {
		release = r;
	});
	await page.route('**/e2e-collage/**', async (route) => {
		const name = new URL(route.request().url()).pathname;
		if (name.endsWith('late.svg')) await late;
		await route.fulfill({ contentType: 'image/svg+xml', body: name.endsWith('unsized.svg') ? UNSIZED : SIZED });
	});
	await gotoStudio(page);
	const list = livePreview(page).locator('section.collage ul.collage-list').first();
	const drawn = () => list.evaluate((ul) => [...ul.children].map((li) => (li as HTMLElement).style.gridArea.replace(/ /g, '')));
	const want = places([1.6, 1.6, 1.6, 1.6]);

	await setEditorContent(page, deck(['a.svg', 'unsized.svg', 'b.svg', 'c.svg']));
	await expect(list).toHaveAttribute('data-collage', 'packed', { timeout: 20_000 });
	await expect.poll(drawn).toEqual(want);

	// The cap passes with one photo missing: the even grid, so the slide is not blank. Then the photo comes.
	await setEditorContent(page, deck(['late.svg', 'd.svg', 'e.svg', 'f.svg']));
	await expect(list).toHaveAttribute('data-collage', 'fallback', { timeout: 20_000 });
	release();
	await expect(list).toHaveAttribute('data-collage', 'packed', { timeout: 20_000 });
	await expect.poll(drawn).toEqual(want);
});
