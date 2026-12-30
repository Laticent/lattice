import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { downloadShareExport, expect, livePreview, test, writeDeck } from './studio-fixture';

// THE FIRST EXPORT OF A PAGE CARRIES EVERY DRAWING. Firefox answers `img.decode()` on a slide before an SVG inside it can be drawn, and
// keeps a drawing once it has been seen. So only a page's first export lost them: the layout gallery's logo wall shipped with no logos,
// and a second export of the same deck was whole (docs/src/components/studio/export/settled-canvas.js). The oracle is the downloaded
// image set: a logo wall no export has seen, in its full picture and in its thumbnail.
// `@gecko` runs on Chromium desktop and Firefox, `@webkit-tablet` on real WebKit (export-images-policy.spec.ts).
const LOGOS = ['acme', 'globex', 'vantage', 'umbra'];
const DECK = `---\npalette: indaco\n---\n\n## First\n\nWords.\n\n---\n\n<!-- @meta{layout=logo-wall} -->\n\n## Logos\n\n${LOGOS.map((n) => `- ![${n}](sample:logo-${n}.svg)\n  - ${n}`).join('\n')}\n`;

for (const tag of [' @gecko', ' @webkit-tablet'])
	test(`the first image export of a page has a slide's drawings, full size and in the thumbnail${tag}`, async ({ page }) => {
		test.setTimeout(180_000);
		await writeDeck(page, DECK, 2);
		// Where the preview draws the logos (each a mask over a flat color), as shares of the slide: the export draws the same layout.
		const slide = livePreview(page).locator('section').filter({ hasText: 'Logos' });
		await expect(slide.locator('.logo-mark')).toHaveCount(LOGOS.length);
		const boxes = await slide.evaluate((s) => {
			const o = s.getBoundingClientRect();
			return [...s.querySelectorAll('.logo-mark')].map((el) => el.getBoundingClientRect()).map((r) => ({ x: (r.x - o.x) / o.width, y: (r.y - o.y) / o.height, w: r.width / o.width, h: r.height / o.height }));
		});
		const zip = await JSZip.loadAsync(readFileSync(await downloadShareExport(page, 'images', 'zip')));
		const names = Object.keys(zip.files).filter((n) => n.endsWith('-02.png'));
		expect(names, 'the second slide, once full size and once as a thumbnail').toHaveLength(2);
		const drawn: Record<string, boolean[]> = {};
		for (const name of names) {
			const png = await zip.files[name].async('base64');
			// A logo is there when its box holds more than paper.
			drawn[/thumb/.test(name) ? 'thumbnail' : 'full size'] = await page.evaluate(
				async ({ png, boxes }) => {
					const img = new Image();
					img.src = `data:image/png;base64,${png}`;
					await img.decode();
					const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
					const g = c.getContext('2d') as CanvasRenderingContext2D;
					g.drawImage(img, 0, 0);
					return boxes.map((b) => {
						const { data } = g.getImageData(b.x * c.width, b.y * c.height, Math.max(1, b.w * c.width), Math.max(1, b.h * c.height));
						let low = 255;
						let high = 0;
						for (let i = 0; i < data.length; i += 4) {
							low = Math.min(low, data[i + 1]);
							high = Math.max(high, data[i + 1]);
						}
						return high - low > 60;
					});
				},
				{ png, boxes },
			);
		}
		const all = LOGOS.map(() => true);
		expect(drawn).toEqual({ 'full size': all, thumbnail: all });
	});
