import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

// A PHOTO INSIDE A LOGO IS IN THE FIRST PICTURE OF A SLIDE, IN EVERY USE CSS HAS FOR IT. Browsers show such a photo late and never say when, so the camera
// draws until a proof of its own passes (lib/core/whole-draw.mjs). Two things could break that: a use that is later than the proof, and a photo the proof
// does not see. The first test asks every use, with photos that barely show; the second takes the photo away from the browser's draw, for a while and for good.

const ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../lib/core/slide-camera.mjs');

async function camera(page: Page) {
	const esbuild = await import('esbuild');
	const built = await esbuild.build({ stdin: { contents: `import { captureSlideCanvas } from ${JSON.stringify(ENGINE)}; window.captureSlideCanvas = captureSlideCanvas;`, resolveDir: path.dirname(ENGINE) }, bundle: true, format: 'iife', platform: 'browser', write: false });
	await page.route('http://logo.test/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0">' }));
	await page.setViewportSize({ width: 1280, height: 720 });
	await page.goto('http://logo.test/');
	await page.addScriptTag({ content: built.outputFiles[0].text });
	await page.addScriptTag({ content: `(${helpers})()` });
}

type Helpers = {
	PHOTOS: Record<string, [paper: string, ink: string, width: number]>;
	USES: Record<string, (url: string, i: number) => string>;
	logo: (name: string, n: number) => { url: string; photo: string; empty: string };
	shoot: (cells: string[]) => Promise<{ pixels: Uint8ClampedArray; named: string[]; cell: (i: number) => string }>;
};
declare global {
	interface Window {
		logos: Helpers;
	}
}

/** Runs in the page. */
function helpers() {
	const svg = (inside: string) => `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120" viewBox="0 0 240 120">${inside}</svg>`)}`;
	const mask = (url: string, how: string) => `background:#207020;-webkit-mask:url(${url}) ${how};mask:url(${url}) ${how}`;
	// By an address, as a deck names a file. Named by its bytes, a logo the page itself has shown is not late in the slide's picture.
	const BYTES = new Map<string, string>();
	const file = (data: string) => {
		const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(data.split(',')[1]), (c) => c.charCodeAt(0))], { type: 'image/svg+xml' }));
		BYTES.set(url, data);
		return url;
	};
	// The paper under the photo in the logo, the photo's color, and its width in pixels.
	const PHOTOS: Helpers['PHOTOS'] = {
		'a red photo': ['none', '#d00000', 300],
		'a large photo': ['none', '#d00000', 2000],
		'a white photo with no paper': ['none', '#ffffff', 900],
		'a photo one level off white, on white': ['#fff', 'rgb(254,255,255)', 900],
		'a photo that is 98% clear': ['none', 'rgba(0,0,0,.02)', 900],
	};
	// Each has bytes of its own, so none is shown from a photo another one brought: `n` is written in the photo's last pixels.
	const logo: Helpers['logo'] = (name, n) => {
		const [paper, ink, width] = PHOTOS[name];
		const c = Object.assign(document.createElement('canvas'), { width, height: width / 2 });
		const g = c.getContext('2d') as CanvasRenderingContext2D;
		g.fillStyle = ink;
		g.fillRect(0, 0, width, width / 2);
		g.clearRect(0, width / 2 - 1, n + 1, 1);
		const photo = c.toDataURL('image/png');
		const around = (href: string) => svg(`<rect width="240" height="120" fill="${paper}"/><circle cx="20" cy="20" r="12" fill="#1010d0"/>${href && `<image x="60" y="20" width="160" height="80" href="${href}"/>`}`);
		return { url: file(around(photo)), photo, empty: file(around('')) };
	};
	const USES: Helpers['USES'] = {
		'an <img>': (u) => `<img src="${u}" style="width:240px;height:120px">`,
		'a background': (u) => `<div style="width:240px;height:120px;background:url(${u}) center/contain no-repeat"></div>`,
		'round tiles': (u) => `<div style="width:240px;height:120px;background:url(${u}) 0 0/70px round"></div>`,
		'a mask': (u) => `<div style="width:240px;height:120px;${mask(u, 'center/contain no-repeat')}"></div>`,
		'a border': (u) => `<div style="width:200px;height:80px;border:20px solid;border-image:url(${u}) 40 fill"></div>`,
		'a list marker': (u) => `<ul style="margin:0;padding:0;list-style:inside url(${u})"><li>x</li></ul>`,
		'the content of a ::before': (u, i) => `<style>.c${i}::before{content:url(${u})}</style><div class="c${i}"></div>`,
		'the mask of an ::after': (u, i) => `<style>.m${i}::after{content:"";display:block;width:240px;height:120px;${mask(u, '0 0/100% 100%')}}</style><div class="m${i}"></div>`,
		'an SVG <image>': (u) => `<svg width="240" height="120"><image width="240" height="120" href="${u}"/></svg>`,
		'an SVG pattern': (u, i) => `<svg width="240" height="120"><pattern id="p${i}" width="240" height="120" patternUnits="userSpaceOnUse"><image width="240" height="120" href="${u}"/></pattern><rect width="240" height="120" fill="url(#p${i})"/></svg>`,
	};
	const shoot: Helpers['shoot'] = async (cells) => {
		document.body.innerHTML = `<section style="position:relative;width:1280px;height:720px;background:#80a080">${cells.map((c, i) => `<div style="position:absolute;left:${(i % 5) * 250}px;top:${Math.floor(i / 5) * 125}px;width:245px;height:122px;overflow:hidden">${c}</div>`).join('')}</section>`;
		const named: string[] = [];
		const capture = (window as unknown as { captureSlideCanvas: (s: Element, o: object) => Promise<HTMLCanvasElement> }).captureSlideCanvas;
		const canvas = await capture(document.querySelector('section') as Element, { onImageError: (url: string) => named.push(url), toDataUri: async (url: string) => BYTES.get(url) });
		const g = canvas.getContext('2d') as CanvasRenderingContext2D;
		return { pixels: g.getImageData(0, 0, 1280, 720).data, named, cell: (i) => g.getImageData((i % 5) * 250, Math.floor(i / 5) * 125, 245, 122).data.join() };
	};
	window.logos = { PHOTOS, USES, logo, shoot };
}

for (const tag of [' @gecko', ' @webkit-tablet']) {
	test(`the first picture of a slide has the photo inside a logo, in every use of it, however faint${tag}`, async ({ page }) => {
		test.setTimeout(120_000);
		await camera(page);
		const wrong = await page.evaluate(async () => {
			const { PHOTOS, USES, logo, shoot } = window.logos;
			const out: string[] = [];
			let n = 0;
			for (const photo of Object.keys(PHOTOS)) {
				const all = Object.entries(USES).map(([use, html]) => ({ use, html, logo: logo(photo, n++) }));
				const first = await shoot(all.map(({ html, logo }, i) => html(logo.url, i)));
				const again = await shoot(all.map(({ html, logo }, i) => html(logo.url, i)));
				const without = await shoot(all.map(({ html, logo }, i) => html(logo.empty, i)));
				all.forEach(({ use }, i) => {
					if (first.cell(i) !== again.cell(i)) out.push(`${photo}, as ${use}: not in the first picture`);
					// A mask of a photo that is 98% clear, or one off white in a pale tile, may round to no change on the slide itself.
					if (first.cell(i) === without.cell(i) && PHOTOS[photo][1] === '#d00000') out.push(`${photo}, as ${use}: in neither`);
				});
				for (const url of first.named) out.push(`${photo}: named as missing, ${url.length} letters`);
			}
			return out;
		});
		expect(wrong).toEqual([]);
	});

	test(`a slide waits for a photo inside a logo that is slow, and names one that never comes${tag}`, async ({ page }) => {
		test.setTimeout(120_000);
		await camera(page);
		const said = await page.evaluate(async () => {
			const { PHOTOS, USES, logo, shoot } = window.logos;
			const draw = CanvasRenderingContext2D.prototype.drawImage;
			/** While `held` says so, the slide is drawn as a browser draws it before its photos have arrived: from a copy whose photos are empty. */
			const withhold = async (photo: string, held: () => boolean, run: () => Promise<void>) => {
				const bytes = photo.slice(photo.indexOf(',') + 1);
				const clear = Object.assign(document.createElement('canvas'), { width: 9, height: 9 }).toDataURL('image/png').split(',')[1];
				const bare = new WeakMap<object, HTMLImageElement>();
				const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src') as PropertyDescriptor;
				Object.defineProperty(HTMLImageElement.prototype, 'src', {
					...source,
					set(this: HTMLImageElement, url: string) {
						const text = url.startsWith('data:image/svg+xml;base64,') ? new TextDecoder().decode(Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0))) : '';
						// Only the slide: a logo by itself, or read by itself, holds its photo one level down and is not late.
						if (!text.includes('<section')) return void source.set?.call(this, url);
						const less = text.replace(/data:image\/svg\+xml;base64,([\w+/=]+)/g, (_m, logo) => `data:image/svg+xml;base64,${btoa(atob(logo).split(bytes).join(clear))}`);
						const twin = new Image();
						source.set?.call(twin, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(less)}`);
						bare.set(this, twin);
						twin.onload = twin.onerror = () => source.set?.call(this, url);
					},
				});
				const bitmap = window.createImageBitmap;
				CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, what: CanvasImageSource, ...at: number[]) {
					return (draw as (...a: unknown[]) => void).call(this, (held() && bare.get(what)) || what, ...at);
				} as typeof draw;
				window.createImageBitmap = ((what: ImageBitmapSource, ...rest: []) => bitmap((held() && bare.get(what as object)) || what, ...rest)) as typeof bitmap;
				try {
					await run();
				} finally {
					Object.defineProperty(HTMLImageElement.prototype, 'src', source);
					CanvasRenderingContext2D.prototype.drawImage = draw;
					window.createImageBitmap = bitmap;
				}
			};
			const out: string[] = [];
			let n = 100;
			for (const photo of Object.keys(PHOTOS)) {
				for (const use of ['an <img>', 'a mask']) {
					const one = logo(photo, n++);
					const cells = [USES[use](one.url, 0)];
					const start = performance.now();
					let asked = 0;
					await withhold(one.photo, () => ++asked < 12, async () => {
						const slow = await shoot(cells);
						if (slow.named.length) out.push(`${photo}, as ${use}: named, though it came`);
						if (asked < 12) out.push(`${photo}, as ${use}: the slide did not wait for it`);
						if (performance.now() - start > 6000) out.push(`${photo}, as ${use}: took ${performance.now() - start} ms`);
						const whole = slow.cell(0);
						if (whole !== (await shoot(cells)).cell(0)) out.push(`${photo}, as ${use}: not on the slide`);
					});
				}
			}
			const never = logo('a photo that is 98% clear', n++);
			let took = 0;
			await withhold(never.photo, () => true, async () => {
				const start = performance.now();
				const { named } = await shoot([USES['a border'](never.url, 0)]);
				took = performance.now() - start;
				if (named.length !== 1 || named[0] !== never.url) out.push(`a photo that never comes: ${named.length} named`);
			});
			if (took < 7500 || took > 14_000) out.push(`gave up after ${took} ms`);
			return out;
		});
		expect(said).toEqual([]);
	});
}
