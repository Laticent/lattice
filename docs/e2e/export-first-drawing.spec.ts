import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import JSZip from 'jszip';
import pictures from './fixtures/export-pictures.json' with { type: 'json' };
import { downloadShareExport, expect, expectNotice, livePreview, noNotice, railButtons, shareExport, test, writeDeck } from './studio-fixture';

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

// PICTURES A SHORT CUT GETS WRONG. Each was drawn wrong, or named as missing, by an earlier version of whole-draw.mjs. `points` are shares of the box the
// picture is in, with the color the live slide shows there.
const BOX = 'width:300px;height:300px;background-color:#e0e0e0';
const RED_HALF = '<rect width="480" height="240" fill="#d01010"/>';
const pair = (color: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240" viewBox="0 0 480 240"><rect width="480" height="240" fill="${color}"/><image width="60" height="60" href="${P.redPng}"/></svg>`;
const soft = (page: Page) =>
	page.evaluate(() => {
		const c = Object.assign(document.createElement('canvas'), { width: 500, height: 300 });
		const g = c.getContext('2d') as CanvasRenderingContext2D;
		const glow = g.createRadialGradient(250, 150, 0, 250, 150, 140);
		glow.addColorStop(0, 'rgba(0,0,0,0.35)');
		glow.addColorStop(1, 'rgba(0,0,0,0)');
		g.fillStyle = glow;
		g.fillRect(0, 0, 500, 300);
		return c.toDataURL('image/png').split(',')[1];
	});
type Case = { name: string; html: (url: string) => string; type?: string; body: string | Buffer; points: Array<[number, number, 'red' | 'blue' | 'gray' | 'dim' | 'paper']> };
const background = (css: string) => (url: string) => `<div style="${BOX};background-image:url(${url});background-repeat:no-repeat;${css}"></div>`;
const cases = (glow: string): Case[] => [
	{ name: 'one of two drawings that differ in a color', html: background(''), body: pair('#d01010'), points: [[0.5, 0.5, 'red']] },
	{ name: 'the other of the two', html: background(''), body: pair('#1010d0'), points: [[0.5, 0.5, 'blue']] },
	{ name: 'a drawing in a box of another shape', html: background('background-size:100% 100%'), body: pair('#1010d0'), points: [[0.5, 0.5, 'blue'], [0.5, 0.1, 'gray'], [0.5, 0.9, 'gray']] },
	{ name: 'a drawing sized by a calc()', html: background('background-size:calc(100% - 20px) calc(100% - 20px)'), body: pair('#1010d0'), points: [[0.5, 0.45, 'blue'], [0.5, 0.08, 'gray'], [0.5, 0.9, 'gray']] },
	{ name: 'a drawing named by a variable in an image-set()', html: (url) => `<div style="${BOX};--x:url(${url});background-image:image-set(var(--x) 1x);background-size:100% 100%"></div>`, body: pair('#1010d0'), points: [[0.5, 0.5, 'blue'], [0.5, 0.1, 'gray']] },
	{ name: 'a drawing as a background and as the mask over it', html: (url) => background(`background-size:100% 100%;-webkit-mask:url(${url}) 0 0/100% 40% no-repeat;mask:url(${url}) 0 0/100% 40% no-repeat`)(url), body: pair('#1010d0'), points: [[0.5, 0.3, 'blue'], [0.5, 0.6, 'paper'], [0.05, 0.2, 'paper']] },
	{ name: 'a drawing in two layers of one background', html: (url) => `<div style="${BOX};background-image:url(${url}),url(${url});background-size:100px 250px,200px 100px;background-position:0 0,100px 0;background-repeat:no-repeat"></div>`, body: pair('#1010d0'), points: [[0.16, 0.42, 'blue'], [0.16, 0.1, 'gray'], [0.66, 0.3, 'blue'], [0.66, 0.5, 'gray']] },
	{ name: 'a drawing sized in millimeters', html: background(''), body: pair('#1010d0').replace('width="480" height="240" viewBox', 'width="50mm" height="25mm" viewBox'), points: [[0.4, 0.2, 'blue'], [0.8, 0.2, 'gray'], [0.4, 0.5, 'gray']] },
	{ name: 'a large PNG served with no picture type', html: background('background-size:cover'), type: 'application/octet-stream', body: Buffer.from(P.bigPng.split(',')[1], 'base64'), points: [[0.7, 0.5, 'red']] },
	{ name: 'a drawing whose picture is written on many lines', html: background('background-size:cover'), body: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="480" height="240">${RED_HALF.replace('#d01010', '#1010d0')}<image width="480" height="240" preserveAspectRatio="none" xlink:href="${P.redPng.replace(/(.{76})/g, '$1&#10;')}"/></svg>`, points: [[0.5, 0.5, 'red']] },
	{ name: 'a soft shadow with no solid pixel', html: background('background-size:300px 180px'), type: 'image/png', body: Buffer.from(glow, 'base64'), points: [[0.5, 0.3, 'dim'], [0.5, 0.9, 'gray']] },
];

for (const tag of [' @gecko', ' @webkit-tablet']) {
	test(`an export draws a picture as the slide shows it, and names none that is there${tag}`, async ({ page }) => {
		test.setTimeout(240_000);
		const list = cases(await soft(page));
		await page.route('**/pictures/case-*', (route) => {
			const c = list[Number(route.request().url().match(/case-(\d+)/)?.[1])];
			return route.fulfill({ contentType: c.type ?? 'image/svg+xml', body: c.body });
		});
		const words = '```\n<img src="data:image/png;base64,iVBORw0KGgo" alt="x">\n```\n';
		await writeDeck(page, ['---\npalette: indaco\ncolor-mode: light\n---\n\n## First\n\nWords.\n', ...list.map((c, i) => `## Case\n\n${c.html(`/pictures/case-${i}`)}\n`), `## Words\n\n${words}`].join('\n---\n\n'), list.length + 2);
		await railButtons(page).nth(1).click();
		const box = () =>
			livePreview(page).locator('.feybon > section').first().evaluate((el) => {
				const o = el.getBoundingClientRect();
				const e = el.querySelector('[style*="/pictures/case-"]')?.getBoundingClientRect();
				return e ? { x: (e.x - o.x) / o.width, y: (e.y - o.y) / o.height, w: e.width / o.width, h: e.height / o.height } : null;
			});
		await expect.poll(box, { timeout: 60_000 }).not.toBeNull();
		const at = (await box()) as { x: number; y: number; w: number; h: number };
		const zip = await JSZip.loadAsync(readFileSync(await downloadShareExport(page, 'images', 'zip')));
		const wrong: string[] = [];
		for (const [i, c] of list.entries()) {
			const name = Object.keys(zip.files).find((n) => new RegExp(`-0*${i + 2}\\.png$`).test(n) && !/thumb/.test(n)) as string;
			const seen = await page.evaluate(
				async ({ png, points }) => {
					const img = new Image();
					img.src = `data:image/png;base64,${png}`;
					await img.decode();
					const canvas = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
					const g = canvas.getContext('2d') as CanvasRenderingContext2D;
					g.drawImage(img, 0, 0);
					return points.map(([x, y]) => {
						const [r, gr, b] = g.getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1).data;
						if (r > 150 && gr < 90 && b < 90) return 'red';
						if (b > 150 && gr < 90 && r < 90) return 'blue';
						if (Math.max(r, gr, b) - Math.min(r, gr, b) > 12) return `rgb(${r},${gr},${b})`;
						return r > 245 ? 'paper' : r < 200 ? 'dim' : 'gray';
					});
				},
				{ png: await zip.files[name].async('base64'), points: c.points.map(([x, y]) => [at.x + at.w * x, at.y + at.h * y] as const) },
			);
			c.points.forEach(([x, y, want], k) => {
				if (seen[k] !== want) wrong.push(`${c.name}: ${seen[k]} at ${x}, ${y}, not ${want}`);
			});
		}
		expect(wrong).toEqual([]);
		await expectNotice(page, / ready\b/);
		expect(await noNotice(page, /could not load every image/), 'nothing that is there is named as missing').toBe(true);
	});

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
