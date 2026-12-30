import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import JSZip from 'jszip';
import pictures from './fixtures/export-pictures.json' with { type: 'json' };
import { downloadShareExport, expect, expectNotice, livePreview, railButtons, shareExport, test, writeDeck } from './studio-fixture';

// THE FIRST EXPORT OF A PAGE CARRIES EVERY PICTURE (lib/core/whole-draw.mjs). Browsers differ in when a picture inside a slide's SVG can be drawn,
// and most keep one once it has been seen, so only a page's first export lost them. Before whole-draw.mjs, a logo wall lost every logo in Firefox,
// every logo whose SVG holds a picture in Chromium, and every large PNG or WebP in WebKit. The oracle is the downloaded image set: each kind of
// picture as a logo (a CSS mask), a picture, a background and a portrait, at full size and in the thumbnail.
// `@gecko` runs on Chromium desktop and Firefox, `@webkit-tablet` on real WebKit (export-images-policy.spec.ts).

// Every picture is 480 x 240, a quarter blue and the rest red; `red*` is only the red part, for a drawing that draws the blue itself. Small files, and
// `big*` is 1920 x 960: WebKit decodes a bitmap late from about 100,000 pixels up. Made with Pillow; `boxFont`'s one glyph, U+E000, is a full box.
const P: Record<string, string> = pictures;
const data = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
const drawing = (inside: string, size = 'width="480" height="240" ') => `<svg xmlns="http://www.w3.org/2000/svg" ${size}viewBox="0 0 240 120">${inside}</svg>`;
const BLUE = '<rect width="60" height="120" fill="#1010d0"/>';
const around = (href: string, size?: string) => drawing(`${BLUE}<image x="60" width="180" height="120" preserveAspectRatio="none" href="${href}"/>`, size);
const RED = '<rect width="240" height="120" fill="#d01010"/>';
const KINDS: Record<string, string> = {
	png: P.png,
	jpeg: P.jpeg,
	webp: P.webp,
	gif: P.gif,
	avif: P.avif,
	'large png': P.bigPng,
	'large webp': P.bigWebp,
	svg: drawing(`${BLUE}<rect x="60" width="180" height="120" fill="#d01010"/>`),
	'svg holding a png': around(P.redPng),
	'svg holding a jpeg': around(P.redJpeg),
	'svg holding a webp': around(P.redWebp),
	'svg holding a large png': around(P.redBigPng),
	'svg holding an svg': around(data(drawing(RED))),
	'svg holding an svg holding a png': around(data(drawing(`<image width="240" height="120" preserveAspectRatio="none" href="${P.redPng}"/>`))),
	'svg with no size, holding a png': around(P.redPng, ''),
	'svg with its own font': drawing(`<style>@font-face{font-family:Box;src:url(${P.boxFont})}</style>${BLUE}<text x="60" y="120" font-family="Box" font-size="120" fill="#d01010">&#xe000;</text>`),
};
const NAMES = Object.keys(KINDS);
// Each use has an address and bytes of its own, so no use is drawn from a picture another one has already loaded.
const address = (use: string, i: number) => `/pictures/${use}-${i}.${KINDS[NAMES[i]].startsWith('<svg') ? 'svg' : KINDS[NAMES[i]].slice(11, 15).replace(';', '')}`;
const fours = Array.from({ length: NAMES.length / 4 }, (_v, i) => [0, 1, 2, 3].map((j) => i * 4 + j));
const DECK = [
	'---\npalette: indaco\ncolor-mode: light\n---\n\n## First\n\nWords.\n',
	...fours.map((four) => `<!-- @meta{layout=logo-wall} -->\n\n## Logos\n\n${four.map((i) => `- ![k${i}](${address('logo', i)})\n  - p${String.fromCharCode(97 + i)}`).join('\n')}\n`),
	...NAMES.map((_n, i) => `## Picture\n\n![k${i}](${address('picture', i)})\n`),
	...NAMES.map((_n, i) => `<!-- @meta{layout=content, class=bleed} -->\n\n![k${i}](${address('background', i)})\n\n## Picture\n`),
	...fours.map((four) => `<!-- @meta{layout=team-profile} -->\n\n## Portraits\n\n${four.map((i) => `- p${String.fromCharCode(97 + i)}\n  - Role\n  - ![](${address('portrait', i)})`).join('\n')}\n`),
].join('\n---\n\n');

async function servePictures(page: Page) {
	await page.route('**/pictures/*', (route) => {
		const [, use, i] = route.request().url().match(/\/pictures\/([a-z]+)-(\d+)\./) as RegExpMatchArray;
		const kind = KINDS[NAMES[Number(i)]];
		if (kind.startsWith('<svg')) return route.fulfill({ contentType: 'image/svg+xml', body: kind.replace('<svg ', `<svg id="${use}" `) });
		return route.fulfill({ contentType: kind.slice(5, kind.indexOf(';')), body: Buffer.from(kind.slice(kind.indexOf(',') + 1), 'base64') });
	});
}

/**
 * A point in the red part of each picture, as shares of its slide, read from the preview, which draws one slide at a time. All slides of a form are laid
 * out alike (every picture is 2:1 and every name two letters; a larger one, or one with no size, still covers the point), so the first one of each form stands for the rest.
 */
async function redPoints(page: Page, slide: number, count: number) {
	await railButtons(page).nth(slide - 1).click();
	const read = () =>
		livePreview(page).locator('.feybon > section').first().evaluate((el) => {
			const o = el.getBoundingClientRect();
			return [...el.querySelectorAll<HTMLElement>('*')].flatMap((e) => {
				const cs = getComputedStyle(e);
				const use = [(e as HTMLImageElement).currentSrc, cs.backgroundImage, cs.maskImage].map((v) => v?.match(/\/pictures\/([a-z]+)-(\d+)\./)).find(Boolean);
				const r = e.getBoundingClientRect();
				return use && r.width && r.height ? [{ use: use[1], kind: Number(use[2]), x: (r.x + r.width * 0.55 - o.x) / o.width, y: (r.y + r.height * 0.75 - o.y) / o.height }] : [];
			});
		});
	await expect.poll(async () => (await read()).map((p) => p.kind), { timeout: 60_000 }).toHaveLength(count);
	return (await read()).sort((a, b) => a.kind - b.kind);
}

for (const tag of [' @gecko', ' @webkit-tablet']) {
	test(`the first image export of a page has every kind of picture in every use, full size and in the thumbnail${tag}`, async ({ page }) => {
		test.setTimeout(300_000);
		await servePictures(page);
		await writeDeck(page, DECK, 1 + fours.length * 2 + NAMES.length * 2);
		// Slides 2-5 are logos, 6-21 a picture each, 22-37 a background each, 38-41 portraits.
		const logos = await redPoints(page, 2, 4);
		const picture = await redPoints(page, 6, 1);
		const background = await redPoints(page, 22, 1);
		const portraits = await redPoints(page, 38, 4);
		const pointsOn = (n: number) => {
			if (n < 2) return [];
			if (n < 6) return logos.map((p) => ({ ...p, kind: p.kind + (n - 2) * 4 }));
			if (n < 38) return (n < 22 ? picture : background).map((p) => ({ ...p, kind: (n - 6) % NAMES.length }));
			return portraits.map((p) => ({ ...p, kind: p.kind + (n - 38) * 4 }));
		};
		const zip = await JSZip.loadAsync(readFileSync(await downloadShareExport(page, 'images', 'zip')));
		const lost: string[] = [];
		let looked = 0;
		for (const name of Object.keys(zip.files).filter((n) => /-\d+\.png$/.test(n))) {
			const here = pointsOn(Number((name.match(/-(\d+)\.png$/) as RegExpMatchArray)[1]));
			if (!here.length) continue;
			const drawn = await page.evaluate(
				async ({ png, here }) => {
					const img = new Image();
					img.src = `data:image/png;base64,${png}`;
					await img.decode();
					const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
					const g = c.getContext('2d') as CanvasRenderingContext2D;
					g.drawImage(img, 0, 0);
					const at = (x: number, y: number) => [...g.getImageData(Math.floor(x * c.width), Math.floor(y * c.height), 1, 1).data];
					const paper = at(0.5, 0.985);
					return here.map(({ use, x, y }) => {
						const [r, gr, b] = at(x, y);
						// A logo is its shape in the palette's ink; everything else is red.
						return use === 'logo' ? Math.abs(r - paper[0]) + Math.abs(gr - paper[1]) + Math.abs(b - paper[2]) > 90 : r > 150 && gr < 90 && b < 90;
					});
				},
				{ png: await zip.files[name].async('base64'), here },
			);
			looked += drawn.length;
			drawn.forEach((ok, i) => {
				if (!ok) lost.push(`${NAMES[here[i].kind]}, as a ${here[i].use}${/thumb/.test(name) ? ', in the thumbnail' : ''}`);
			});
		}
		expect(lost).toEqual([]);
		expect(looked, 'every kind in every use, at two sizes').toBe(NAMES.length * 4 * 2);
	});

	test(`an export names a logo whose own picture is broken${tag}`, async ({ page }) => {
		test.setTimeout(120_000);
		await page.route('**/pictures/broken.svg', (route) => route.fulfill({ contentType: 'image/svg+xml', body: around('data:image/png;base64,iVBORw0KGgoAAAA') }));
		await writeDeck(page, '---\npalette: indaco\n---\n\n## First\n\nWords.\n\n---\n\n## Second\n\n![A logo](/pictures/broken.svg)\n', 2);
		await page.getByRole('button', { name: 'Share', exact: true }).click();
		const file = page.waitForEvent('download', { timeout: 60_000 });
		await shareExport(page, 'pdf');
		await file;
		await expectNotice(page, /could not load every image, so the file ships without: \/pictures\/broken\.svg/);
	});
}
