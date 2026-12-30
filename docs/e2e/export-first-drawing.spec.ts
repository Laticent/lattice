import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { downloadShareExport, expect, livePreview, test, writeDeck } from './studio-fixture';

// THE FIRST EXPORT OF A PAGE CARRIES EVERY DRAWING. Firefox answers `img.decode()` on a slide before an SVG inside it can be drawn, and
// Chromium does so for a logo whose SVG holds a PNG, as many design tools save them. Both keep a drawing once it has been seen. So only
// a page's first export lost them: a logo wall shipped with no logos, and a second export of the same deck was whole
// (docs/src/components/studio/export/settled-canvas.js). The oracle is the downloaded image set: two logo walls no export has seen, one
// plain and one with a PNG in each logo, in the full picture and in the thumbnail.
// `@gecko` runs on Chromium desktop and Firefox, `@webkit-tablet` on real WebKit (export-images-policy.spec.ts).
const LOGOS = ['acme', 'globex', 'vantage', 'umbra'];
const wall = (title: string, src: (n: string) => string) => `<!-- @meta{layout=logo-wall} -->\n\n## ${title}\n\n${LOGOS.map((n) => `- ![${n}](${src(n)})\n  - ${n}`).join('\n')}\n`;
const DECK = `---\npalette: indaco\n---\n\n## First\n\nWords.\n\n---\n\n${wall('Plain logos', (n) => `sample:logo-${n}.svg`)}\n---\n\n${wall('PNG logos', (n) => `/png-logos/${n}.svg`)}`;

for (const tag of [' @gecko', ' @webkit-tablet'])
	test(`the first image export of a page has a slide's drawings, full size and in the thumbnail${tag}`, async ({ page }) => {
		test.setTimeout(180_000);
		// A logo as many tools save it: an SVG around a PNG. The PNG fills the middle half, so the logo's box holds both ink and paper.
		const pngs = await page.evaluate((names) => {
			const c = Object.assign(document.createElement('canvas'), { width: 120, height: 80 });
			const g = c.getContext('2d') as CanvasRenderingContext2D;
			return names.map((_n, i) => {
				g.fillStyle = `rgb(${40 * i},0,90)`;
				g.fillRect(0, 0, 120, 80);
				return c.toDataURL('image/png');
			});
		}, LOGOS);
		await page.route('**/png-logos/*.svg', (route) => {
			const n = LOGOS.findIndex((l) => route.request().url().endsWith(`/${l}.svg`));
			return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 80"><image x="60" width="120" height="80" href="${pngs[n]}"/></svg>` });
		});
		await writeDeck(page, DECK, 3);
		// Where the preview draws the logos (each a mask over a flat color), as shares of the slide: the export draws the same layout, and
		// both walls have it, since every logo is 240 by 80.
		const slide = livePreview(page).locator('section').filter({ hasText: 'PNG logos' });
		await expect(slide.locator('.logo-mark')).toHaveCount(LOGOS.length);
		const boxes = await slide.evaluate((s) => {
			const o = s.getBoundingClientRect();
			return [...s.querySelectorAll('.logo-mark')].map((el) => el.getBoundingClientRect()).map((r) => ({ x: (r.x - o.x) / o.width, y: (r.y - o.y) / o.height, w: r.width / o.width, h: r.height / o.height }));
		});
		const zip = await JSZip.loadAsync(readFileSync(await downloadShareExport(page, 'images', 'zip')));
		const names = Object.keys(zip.files).filter((n) => /-0[23]\.png$/.test(n));
		expect(names, 'two logo walls, each once full size and once as a thumbnail').toHaveLength(4);
		const drawn: Record<string, boolean[]> = {};
		for (const name of names) {
			const png = await zip.files[name].async('base64');
			// A logo is there when its box holds more than paper.
			drawn[`${/-02\.png$/.test(name) ? 'plain' : 'PNG'} logos, ${/thumb/.test(name) ? 'thumbnail' : 'full size'}`] = await page.evaluate(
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
		expect(drawn).toEqual({ 'plain logos, full size': all, 'plain logos, thumbnail': all, 'PNG logos, full size': all, 'PNG logos, thumbnail': all });
	});
