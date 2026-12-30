import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import pictures from './fixtures/export-pictures.json' with { type: 'json' };

// HOW LARGE AN SVG IS DRAWN, EVERY WAY A SLIDE CAN SAY IT. The camera makes an SVG that holds a picture a bitmap (lib/core/whole-draw.mjs), so it has to know
// the size the browser would draw it at (slide-camera.mjs › `drawnSize`). Three reviews each found another case it had wrong, so this is the whole table:
// every kind of root an SVG has, by every CSS input that sizes one. The judge is the browser: each SVG has a twin with a red square in place of its red
// picture, and the export of the first must look like the live page showing the second.
//
// Left out: an `<img srcset="x.svg 2x">` with no size, because a plain SVG exports at its 1x size too.

const ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../lib/core/slide-camera.mjs');
const ROOTS: Record<string, string> = {
	'both sides and a viewBox': 'width="96" height="48" viewBox="0 0 240 120"',
	'both sides, no viewBox': 'width="240" height="120"',
	'a viewBox only': 'viewBox="0 0 240 120"',
	nothing: '',
	'sides in %, a viewBox': 'width="50%" height="25%" viewBox="0 0 240 120"',
	'sides in %, no viewBox': 'width="100%" height="100%"',
	'a width and a viewBox': 'width="70" viewBox="0 0 240 120"',
	'a height and a viewBox': 'height="30" viewBox="0 0 240 120"',
	'a width only': 'width="200"',
	'a height only': 'height="70"',
	'a width, a height in %, a viewBox': 'width="70" height="50%" viewBox="0 0 240 120"',
	'a viewBox that stretches': 'viewBox="0 0 240 120" preserveAspectRatio="none"',
	'a viewBox that slices': 'viewBox="0 0 240 120" preserveAspectRatio="xMinYMin slice"',
	'sides of another shape': 'width="80" height="80" viewBox="0 0 240 120"',
	'sides of another shape, stretched': 'width="80" height="80" viewBox="0 0 240 120" preserveAspectRatio="none"',
	'sides of another shape, sliced': 'width="80" height="50" viewBox="0 0 240 120" preserveAspectRatio="xMaxYMax slice"',
	millimeters: 'width="25mm" height="12mm" viewBox="0 0 240 120"',
	em: 'width="5em" height="3em" viewBox="0 0 240 120"',
	'sides in its style': 'style="width:90px;height:45px" viewBox="0 0 240 120"',
	'sides in its style over others': 'width="200" height="100" style="width:60px;height:60px" viewBox="0 0 240 120"',
	'an empty viewBox': 'width="100" height="60" viewBox="0 0 0 0"',
	'a viewBox with ink outside it': 'viewBox="60 30 120 60"',
};

type Use = (url: string) => string;
const div = (css: string): Use => (u) => `<div style="width:130px;height:74px;background-color:#ddd;${css.replaceAll('URL', `url(${u})`)}"></div>`;
const img = (css: string): Use => (u) => `<img src="${u}" style="${css}">`;
const boxes = { wide: 'width:130px;height:44px', tall: 'width:50px;height:74px', 'its own size': '', 'a width': 'width:88px', 'a height': 'height:66px', padded: 'width:120px;height:70px;padding:6px 14px 3px 2px;border:3px solid #000;box-sizing:border-box' };

function elements(all: Record<string, Use>) {
	for (const fit of ['fill', 'contain', 'cover', 'none', 'scale-down']) {
		for (const [name, css] of Object.entries(boxes)) all[`img, ${fit}, ${name}`] = img(`${css};object-fit:${fit}`);
		for (const at of ['10% 90%', 'right 4px top 5px']) for (const box of ['wide', 'tall'] as const) all[`img, ${fit}, ${box}, at ${at}`] = img(`${boxes[box]};object-fit:${fit};object-position:${at}`);
	}
	all['img, a largest size'] = img('max-height:50px;max-width:90px');
	all['img, an aspect-ratio'] = img('width:60px;aspect-ratio:1;object-fit:none');
	all['img, in a flex row'] = (u) => `<div style="display:flex;width:130px;height:74px">${img('flex:1;min-width:0;object-fit:contain')(u)}</div>`;
}

function layers(all: Record<string, Use>) {
	for (const size of ['auto', 'cover', 'contain', '100% 100%', '50px', 'auto 40px', '50% auto', '25px 60px', 'calc(100% - 20px) calc(50% + 5px)', 'min(100%, 60px) auto', '300px', '120% 30px', '130% 90px', '2500%']) {
		for (const repeat of ['no-repeat', 'repeat', 'round']) all[`background, ${size}, ${repeat}`] = div(`background-image:URL;background-size:${size};background-repeat:${repeat}`);
		for (const at of ['80% 20%', 'right 5px bottom 3px']) all[`background, ${size}, at ${at}`] = div(`background:URL ${at}/${size} no-repeat #ddd`);
		all[`mask, ${size}`] = div(`background:#603;-webkit-mask:URL 0 0/${size} no-repeat;mask:URL 0 0/${size} no-repeat`);
		// At 25 times its box, half a pixel of a browser's own rounding is a dozen.
		if (size !== '2500%') all[`image-set 2x, ${size}`] = div(`background-image:image-set(URL 2x);background-size:${size};background-repeat:no-repeat`);
	}
	for (const origin of ['border-box', 'content-box']) for (const size of ['auto', 'cover', '100% 100%', '50%']) all[`background, ${size}, from the ${origin}`] = div(`width:90px;height:40px;padding:4px 20px 9px 6px;border:5px solid #0008;background:URL 0 0/${size} no-repeat #ddd;background-origin:${origin};background-clip:${origin}`);
	all['two layers'] = div('background-image:URL,URL;background-size:40px 60px,auto;background-position:0 0,50px 5px;background-repeat:no-repeat');
	all['a layer over a gradient'] = div('background:URL center/contain no-repeat,linear-gradient(#ccc,#aaa)');
}

function turned(all: Record<string, Use>) {
	const turns = { 'zoom 1.5': 'zoom:1.5', 'zoom .6': 'zoom:.6', 'scale 1.6': 'transform:scale(1.6);transform-origin:0 0', 'scale .5': 'transform:scale(.5)', rotated: 'transform:rotate(20deg)', stretched: 'transform:scale(1.4,.7);transform-origin:0 0', 'the scale property': 'scale:1.5;transform-origin:0 0' };
	for (const [name, turn] of Object.entries(turns)) {
		for (const fit of ['none', 'contain']) all[`img, ${fit}, ${name}`] = img(`width:80px;height:46px;object-fit:${fit};${turn}`);
		all[`img, its own size, ${name}`] = (u) => `<div style="width:60px;${turn}">${img('max-width:100%')(u)}</div>`;
		for (const size of ['auto', 'contain']) all[`background, ${size}, ${name}`] = (u) => `<div style="${turn}">${div(`width:80px;height:46px;background:URL 0 0/${size} no-repeat #ddd`)(u)}</div>`;
	}
}

function svgImages(all: Record<string, Use>) {
	for (const par of ['', 'none', 'xMinYMin meet', 'xMidYMid slice']) {
		for (const [name, sides] of Object.entries({ 'both sides': 'width="60" height="50"', 'no side': '', 'a width': 'width="50"' })) {
			all[`svg image, ${name}, ${par || 'plain'}`] = (u) => `<svg width="130" height="74" viewBox="0 0 100 57"><image x="4" y="3" ${sides} ${par && `preserveAspectRatio="${par}"`} href="${u}"/></svg>`;
		}
	}
}

function uses(): Record<string, Use> {
	const all: Record<string, Use> = {};
	for (const add of [elements, layers, turned, svgImages]) add(all);
	return all;
}

const drawing = (root: string, red: string) =>
	`data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" ${root}><rect width="240" height="120" fill="#e8e020"/><rect width="60" height="60" fill="#1010d0"/><rect x="180" y="60" width="60" height="60" fill="#108030"/>${red}</svg>`).toString('base64')}`;
const HOLDS = `<image x="90" y="30" width="60" height="60" preserveAspectRatio="none" href="${pictures.redPng}"/>`;

/** Pixels of a cell that may be out of place: a seam between tiles, which WebKit shows and a bitmap does not, is 360. A wrong size is thousands, or most of a small picture. */
const LIMIT = 450;
/** 40 cells of 160 x 90 a slide, eight across. */
const SLIDE = 40;
const slideOf = (cells: Array<[string, string, string, Use]>, red: string) => cells.map(([, , root, use], i) => `<div style="position:absolute;left:${(i % 8) * 160}px;top:${Math.floor(i / 8) * 90}px;width:150px;height:84px;overflow:hidden">${use(drawing(root, red))}</div>`).join('');

async function show(page: Page, html: string) {
	await page.evaluate(async (inside) => {
		document.body.innerHTML = `<section style="position:relative;width:1280px;height:450px;background:#fff">${inside}</section>`;
		await Promise.all([...document.images].map((i) => i.decode()));
	}, html);
}

for (const tag of [' @gecko', ' @webkit-tablet']) {
	test(`an SVG that holds a picture is exported at the size the browser draws it, for every way to size one${tag}`, async ({ page }) => {
		test.setTimeout(400_000);
		const esbuild = await import('esbuild');
		const camera = await esbuild.build({ stdin: { contents: `import { captureSlideCanvas } from ${JSON.stringify(ENGINE)}; window.captureSlideCanvas = captureSlideCanvas;`, resolveDir: path.dirname(ENGINE) }, bundle: true, format: 'iife', platform: 'browser', write: false });
		await page.route('http://table.test/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0">' }));
		await page.setViewportSize({ width: 1280, height: 450 });
		await page.goto('http://table.test/');
		await page.addScriptTag({ content: camera.outputFiles[0].text });
		// The red of the picture as this browser shows it, so the twin's square is the same.
		const red = await page.evaluate(async (src) => {
			const img = Object.assign(new Image(), { src });
			await img.decode();
			const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d') as CanvasRenderingContext2D;
			g.drawImage(img, 0, 0);
			return `rgb(${[...g.getImageData(0, 0, 1, 1).data.slice(0, 3)]})`;
		}, pictures.redPng);
		const twin = `<rect x="90" y="30" width="60" height="60" fill="${red}"/>`;
		const cells = Object.entries(ROOTS).flatMap(([rootName, root]) =>
			Object.entries(uses()).map(([name, use]): [string, string, string, Use] => [rootName, name, root, use]),
		);
		const wrong: string[] = [];
		for (let from = 0; from < cells.length; from += SLIDE) {
			const slide = cells.slice(from, from + SLIDE);
			await show(page, slideOf(slide, twin));
			const live = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
			await show(page, slideOf(slide, HOLDS));
			const look = () =>
				page.evaluate(
					async ({ live, count }) => {
						const pixels = (what: CanvasImageSource) => {
							const g = Object.assign(document.createElement('canvas'), { width: 1280, height: 450 }).getContext('2d') as CanvasRenderingContext2D;
							g.drawImage(what, 0, 0, 1280, 450);
							return g.getImageData(0, 0, 1280, 450).data;
						};
						const img = Object.assign(new Image(), { src: live });
						await img.decode();
						const capture = (window as unknown as { captureSlideCanvas: (s: Element, o: object) => Promise<HTMLCanvasElement> }).captureSlideCanvas;
						const [a, b] = [pixels(img), pixels(await capture(document.querySelector('section') as Element, { scale: devicePixelRatio }))];
						// A pixel is out of place when nothing within two pixels of it on the other side has its color or lies on both sides of it.
						const lost = (p: Uint8ClampedArray, q: Uint8ClampedArray, x: number, y: number) =>
							[0, 1, 2].some((c) => {
								const v = p[(y * 1280 + x) * 4 + c];
								let [least, most] = [255, 0];
								for (let j = -2; j < 3; j++) {
									for (let i = -2; i < 3; i++) {
										const w = q[((y + j) * 1280 + x + i) * 4 + c];
										least = Math.min(least, w);
										most = Math.max(most, w);
									}
								}
								return v < least - 24 || v > most + 24;
							});
						return Array.from({ length: count }, (_v, n) => {
							let out = 0;
							for (let y = Math.floor(n / 8) * 90 + 2; y < Math.floor(n / 8) * 90 + 82; y++) for (let x = (n % 8) * 160 + 2; x < (n % 8) * 160 + 148; x++) out += Number(lost(a, b, x, y)) + Number(lost(b, a, x, y));
							return out;
						});
					},
					{ live, count: slide.length },
				);
			// A drawing that stays one has its picture two levels down, which can be late on a first draw: look again. A wrong size stays wrong.
			let off: Array<[number, number]> = [];
			for (let tries = 0; tries < 10; tries++) {
				off = [...(await look()).entries()].filter(([, out]) => out > LIMIT);
				if (!off.length) break;
			}
			wrong.push(...off.map(([i, out]) => `${slide[i][1]} · an SVG with ${slide[i][0]}: ${out} pixels`));
		}
		expect(wrong).toEqual([]);
	});
}
