import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

// A PHOTO INSIDE A LOGO IS IN THE FIRST PICTURE OF A SLIDE, IN EVERY USE CSS HAS FOR IT. Browsers show such a photo late and never say when, so the camera
// draws until a proof of its own passes (lib/core/whole-draw.mjs). Two things could break that: a use that is later than the proof, and a photo the proof
// does not see. The first test asks every use, with photos that barely show; the second takes the photo away from the browser's draw, for a while and for good.

const ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../lib/core/slide-camera.mjs');

async function camera(page: Page) {
	const esbuild = await import('esbuild');
	const built = await esbuild.build({ stdin: { contents: `import * as engine from ${JSON.stringify(ENGINE)}; Object.assign(window, { captureSlideCanvas: engine.captureSlideCanvas, startPictureChecks: engine.startPictureChecks });`, resolveDir: path.dirname(ENGINE) }, bundle: true, format: 'iife', platform: 'browser', write: false });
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
	/** A PNG of one color, `n` written in its last pixels. */
	solid: (ink: string, width: number, height: number, n: number) => string;
	/** A drawing's text as a `data:` address, and one as a file's address. */
	svg: (inside: string, size?: string) => string;
	file: (data: string) => string;
	/** While `held` says so, the slide is drawn as a browser draws it before `photo` has arrived: from a copy where it is empty. `only`: just in this part of the slide's text. */
	withhold: (photo: string, held: () => boolean, run: () => Promise<void>, only?: RegExp) => Promise<void>;
	/** `again`: the same slide is drawn next. */
	shoot: (cells: string[], again?: boolean) => Promise<{ pixels: Uint8ClampedArray; named: string[]; cell: (i: number) => string }>;
};
declare global {
	interface Window {
		logos: Helpers;
	}
}

/** Runs in the page. */
function helpers() {
	const svg = (inside: string, size = 'width="240" height="120" viewBox="0 0 240 120"') => `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" ${size}>${inside}</svg>`)}`;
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
	const solid: Helpers['solid'] = (ink, width, height, n) => {
		const c = Object.assign(document.createElement('canvas'), { width, height });
		const g = c.getContext('2d') as CanvasRenderingContext2D;
		g.fillStyle = ink;
		g.fillRect(0, 0, width, height);
		g.clearRect(0, height - 1, n + 1, 1);
		return c.toDataURL('image/png');
	};
	const logo: Helpers['logo'] = (name, n) => {
		const [paper, ink, width] = PHOTOS[name];
		const photo = solid(ink, width, width / 2, n);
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
	const shoot: Helpers['shoot'] = async (cells, again = false) => {
		document.body.innerHTML = `<section style="position:relative;width:1280px;height:720px;background:#80a080">${cells.map((c, i) => `<div style="position:absolute;left:${(i % 5) * 250}px;top:${Math.floor(i / 5) * 125}px;width:245px;height:122px;overflow:hidden">${c}</div>`).join('')}</section>`;
		const named: string[] = [];
		const capture = (window as unknown as { captureSlideCanvas: (s: Element, o: object) => Promise<HTMLCanvasElement> }).captureSlideCanvas;
		const canvas = await capture(document.querySelector('section') as Element, { onImageError: (url: string) => named.push(url), toDataUri: async (url: string) => BYTES.get(url), again });
		const g = canvas.getContext('2d') as CanvasRenderingContext2D;
		return { pixels: g.getImageData(0, 0, 1280, 720).data, named, cell: (i) => g.getImageData((i % 5) * 250, Math.floor(i / 5) * 125, 245, 122).data.join() };
	};
	const draw = CanvasRenderingContext2D.prototype.drawImage;
	const clear = Object.assign(document.createElement('canvas'), { width: 9, height: 9 }).toDataURL('image/png').split(',')[1];
	const words = (base64: string) => new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
	const withhold: Helpers['withhold'] = async (photo, held, run, only = /[\s\S]+/g) => {
		const bytes = photo.slice(photo.indexOf(',') + 1);
		const without = (text: string): string => text.replace(/data:image\/svg\+xml;base64,((?:[\w+/=]|\n|&#(?:10|xA);)+)/g, (_m, inner) => `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(without(words(inner.replace(/&#\w+;/g, ''))))))}`).split(bytes).join(clear);
		const bare = new WeakMap<object, HTMLImageElement>();
		// Asked of the slide only: the check draws the logo by itself many times, and those are not tries.
		const shown = <T,>(what: T) => ((bare.has(what as object) && held() && bare.get(what as object)) || what) as T;
		const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src') as PropertyDescriptor;
		Object.defineProperty(HTMLImageElement.prototype, 'src', {
			...source,
			set(this: HTMLImageElement, url: string) {
				const text = url.startsWith('data:image/svg+xml;base64,') ? words(url.split(',')[1].split('#')[0]) : '';
				// Only the slide: a logo by itself, or read by itself, holds its photo one level down and is not late.
				if (!text.includes('<section')) return void source.set?.call(this, url);
				const twin = new Image();
				source.set?.call(twin, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text.replace(only, without))}`);
				bare.set(this, twin);
				twin.onload = twin.onerror = () => source.set?.call(this, url);
			},
		});
		const bitmap = window.createImageBitmap;
		CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, what: CanvasImageSource, ...at: number[]) {
			return (draw as (...a: unknown[]) => void).call(this, shown(what), ...at);
		} as typeof draw;
		window.createImageBitmap = ((what: ImageBitmapSource, ...rest: []) => bitmap(shown(what), ...rest)) as typeof bitmap;
		try {
			await run();
		} finally {
			Object.defineProperty(HTMLImageElement.prototype, 'src', source);
			CanvasRenderingContext2D.prototype.drawImage = draw;
			window.createImageBitmap = bitmap;
		}
	};
	window.logos = { PHOTOS, USES, logo, shoot, withhold, solid, file, svg };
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
			const { PHOTOS, USES, logo, shoot, withhold } = window.logos;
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

	test(`the check for a photo inside a logo is advice: one it cannot read stops nothing, delays nothing for long and names nothing${tag}`, async ({ page }) => {
		test.setTimeout(180_000);
		await camera(page);
		const wrong = await page.evaluate(async () => {
			const { shoot, solid, svg, file, withhold } = window.logos;
			let n = 200;
			const red = () => solid('#d00000', 300, 150, n++);
			const photo = (more = '') => `<image x="60" y="20" width="160" height="80" ${more} href="${red()}"/>`;
			const blue = '<rect width="240" height="120" fill="#1010d0"/>';
			const shown = (data: string) => `<img src="${file(data)}" style="width:240px;height:120px">`;
			const behind = (address: string) => `<div style="width:240px;height:120px;background:url('${address}') 0 0/100% 100%"></div>`;
			const ODD: Record<string, () => string> = {
				'a style for the root of the file': () => shown(svg(`<style>image{opacity:.1}:root>image{opacity:1}</style>${photo()}`)),
				'a photo shown only when the logo is wide': () => shown(svg(`<style>image{display:none}@media(min-width:300px){image{display:inline}}</style>${photo()}`)),
				'a logo 20,000 pixels long and 10 high': () => shown(svg(`<image width="20000" height="10" preserveAspectRatio="none" href="${red()}"/>`, 'width="20000" height="10"')),
				'a logo a million pixels wide': () => shown(svg(`<image width="1000000" height="500000" href="${red()}"/>`, 'width="1000000" height="500000"')),
				'a logo of no size': () => shown(svg(`<image width="100" height="50" href="${red()}"/>`, 'width="0" height="0"')),
				'a broken picture the logo never uses': () => shown(svg(`<defs><image id="u" width="9" height="9" href="data:image/png;base64,AAAA"/></defs>${blue}`)),
				'an empty picture': () => shown(svg(`${blue}<image width="9" height="9" href="data:,"/>`)),
				'a view named after the bytes': () => behind(`${svg(blue)}#v`),
				'a photo, and a view named after the bytes': () => behind(`${svg(photo())}#v`),
				'bytes that are not base64': () => behind(`${svg(blue).slice(0, -9)}*`),
				'a control character in the address': () => behind(`data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22240%22 height=%22120%22%3E%3C!--\\1 --%3E%3Cimage width=%22240%22 height=%22120%22 href=%22${red()}%22/%3E%3C/svg%3E`),
			};
			const out: string[] = [];
			for (const [what, cell] of Object.entries(ODD)) {
				const start = performance.now();
				try {
					const { named } = await shoot([cell()]);
					if (named.length) out.push(`${what}: named`);
				} catch (err) {
					out.push(`${what}: no slide at all, ${err}`);
				}
				if (performance.now() - start > 6000) out.push(`${what}: took ${Math.round(performance.now() - start)} ms`);
			}
			// What it can tell of, it does name: a picture that cannot be read and that the logo shows.
			const broken = await shoot([shown(svg(`${blue}<image width="90" height="90" href="data:image/png;base64,AAAA"/>`))]);
			if (broken.named.length !== 1) out.push(`a broken picture the logo shows: ${broken.named.length} named`);
			// And a slide with a logo it cannot tell of is drawn twice, so a photo that is late for the first draw only is on it.
			const late = solid('#d00000', 300, 150, n++);
			let asked = 0;
			await withhold(late, () => ++asked < 2, async () => {
				const { pixels } = await shoot([behind(`${svg(`<image x="60" y="20" width="160" height="80" href="${late}"/>`)}#v`)]);
				if (!pixels.some((v, i) => i % 4 === 0 && v > 200 && pixels[i + 1] < 9)) out.push('a logo it cannot tell of, late for one draw: not on the slide');
			});
			// And a slide whose check fails altogether is drawn all the same.
			const settled = Promise.allSettled;
			let failed = 0;
			Promise.allSettled = (() => {
				failed++;
				throw new Error('the check fails');
			}) as typeof settled;
			const unchecked = await shoot([shown(svg(photo()))]).then(({ named }) => named.length, (err) => String(err)).finally(() => {
				Promise.allSettled = settled;
			});
			if (!failed || unchecked) out.push(`the check fails: ${failed} times, ${unchecked}`);
			// And a slide whose image does not load with the check in it (it is a little taller) is drawn without.
			const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src') as PropertyDescriptor;
			let refused = 0;
			Object.defineProperty(HTMLImageElement.prototype, 'src', {
				...source,
				set(this: HTMLImageElement, url: string) {
					const text = url.startsWith('data:image/svg+xml;base64,') ? atob(url.split(',')[1]) : '';
					const checked = text.includes('<section') && !/^<svg[^>]*height="720"/.test(text);
					refused += Number(checked);
					source.set?.call(this, checked ? 'data:image/png,no' : url);
				},
			});
			const { named, pixels } = await shoot([shown(svg(photo()))]).finally(() => Object.defineProperty(HTMLImageElement.prototype, 'src', source));
			if (!refused || named.length || !pixels.some((v, i) => i % 4 === 0 && v > 200 && pixels[i + 1] < 9)) out.push(`the check does not load: refused ${refused}, named ${named.length}`);
			return out;
		});
		expect(wrong).toEqual([]);
	});

	test(`a logo the check cannot tell of is opened once for its slide, which stays open for the next one only, and one too large for the browser never is${tag}`, async ({ page }) => {
		await camera(page);
		const wrong = await page.evaluate(async () => {
			const { shoot, solid, svg } = window.logos;
			const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src') as PropertyDescriptor;
			const all = new Set<HTMLImageElement>();
			Object.defineProperty(HTMLImageElement.prototype, 'src', {
				...source,
				set(this: HTMLImageElement, url: string) {
					all.add(this);
					source.set?.call(this, url);
				},
			});
			const open = () => [...all].filter((img) => img.hasAttribute('src')).length;
			const decode = HTMLImageElement.prototype.decode;
			let decoded = 0;
			HTMLImageElement.prototype.decode = function () {
				decoded += Number(this.src.startsWith('data:image/svg'));
				return decode.call(this);
			};
			let n = 300;
			const behind = (address: string) => `<div style="width:240px;height:120px;background:url('${address}') 0 0/100% 100%"></div>`;
			const small = () => behind(`${svg(`<image width="240" height="120" href="${solid('#d00000', 300, 150, n++)}"/>`)}#v`);
			const large = (view: string) => behind(svg(`<image width="20000" height="10000" href="${solid('#d00000', 300, 150, n++)}"/>`, 'width="20000" height="10000"') + view);
			const out: string[] = [];
			const now = async (what: string, cell: string, again: boolean, wantDecoded: number, wantOpen: number) => {
				decoded = 0;
				await shoot([cell], again);
				if (decoded !== wantDecoded || open() !== wantOpen) out.push(`${what}: opened ${decoded}, not ${wantDecoded}; ${open()} still open, not ${wantOpen}`);
			};
			const one = small();
			await now('a slide drawn at two sizes, the first', one, true, 1, 1);
			await now('the second', one, false, 0, 1);
			await now('the next slide', small(), false, 1, 1);
			await now('a logo too large', large(''), false, 0, 1);
			await now('a view of one', large('#v'), false, 0, 1);
			const inches = `<!-- <svg width="9"> --><svg xmlns="http://www.w3.org/2000/svg" width="300in" height="10000"><image width="20000" height="10000" href="${solid('#d00000', 300, 150, n++)}"/></svg>`;
			await now('one in inches, after a comment', behind(`data:image/svg+xml;base64,${btoa(inches)}`), false, 0, 1);
			const prefixed = `<s:svg xmlns:s="http://www.w3.org/2000/svg" width="20000" height="10000">${'<s:g id="é"/>'.repeat(9000)}<s:image width="20000" height="10000" href="${solid('#d00000', 300, 150, n++)}"/></s:svg>`;
			for (const before of ['', ' ', '  ']) await now('one with a prefix, percent-encoded', behind(`data:image/svg+xml,${before}${encodeURIComponent(prefixed)}`), false, 0, 1);
			await now('a slide after it', small(), false, 1, 1);
			// And it is let go by itself: the test ends when that happens.
			const remove = HTMLImageElement.prototype.removeAttribute;
			await new Promise<void>((done) => {
				HTMLImageElement.prototype.removeAttribute = function (name) {
					remove.call(this, name);
					if (!open()) done();
				};
				if (!open()) done();
			});
			return out;
		});
		expect(wrong).toEqual([]);
	});

	test(`a slide waits for a slow photo wherever it stands: in a mask alone, in a logo in a logo, after a long list of gradients${tag}`, async ({ page }) => {
		test.setTimeout(180_000);
		await camera(page);
		const wrong = await page.evaluate(async () => {
			const { shoot, solid, svg, file, withhold } = window.logos;
			let n = 300;
			const at = (href: string, box = 'x="60" y="20" width="160" height="80"') => `<image ${box} href="${href}"/>`;
			const img = (u: string) => `<img src="${u}" style="width:240px;height:120px">`;
			const masked = (value: string) => `<div style="width:240px;height:120px;background:#207020;-webkit-mask:${value};mask:${value}"></div>`;
			const glows = Array.from({ length: 9 }, (_v, i) => `radial-gradient(circle at ${10 + i * 9}% 20%, rgba(255,200,0,0) 0%, rgba(255,200,0,0) 60%)`).join(', ');
			const MASK = /mask:\s*url\([^)]*\)/g;
			// Each: the slide, and where in its text the photo is late (everywhere, when not said).
			const PLACES: Record<string, (photo: string) => [cells: string[], only?: RegExp]> = {
				'a logo as a mask, there as a picture': (p) => {
					const u = file(svg(at(p)));
					return [[img(u), masked(`url(${u}) 0 0/100% 100%`)], MASK];
				},
				'a photo as a mask, there as a picture': (p) => [[img(p), masked(`url(${p}) 0 0/100% 100%`)], MASK],
				'a logo inside a logo': (p) => [[img(file(svg(at(svg(at(p))))))]],
				'a logo inside a logo, with a shape beside the photo': (p) => [[img(file(svg(at(svg(`<rect width="50" height="120" fill="#1010d0"/>${at(p)}`)))))]],
				'a logo inside a logo, beside a photo that is there': (p) => [[img(file(svg(at(solid('#10a010', 90, 45, n++), 'width="50" height="25"') + at(svg(at(p))))))]],
				'a logo written out, with quotes in its address': (p) => [[`<div style="width:240px;height:120px;background:url(&quot;data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='120'><image x='60' y='20' width='160' height='80' href='${p}'/></svg>&quot;)"></div>`]],
				'a logo sized in letters': (p) => [[img(file(svg(at(p), 'width="2em" height="1em" viewBox="0 0 240 120"')))]],
				'a long logo written in lines': (p) => {
					const [kind, body] = svg(at(p) + '<g/>'.repeat(20_000)).split(',');
					return [[img(file(`${kind},${body.replace(/.{76}/g, '$&\n')}`))]];
				},
				'a photo a few pixels wide in a large logo': () => {
					const p = solid('#ebebeb', 40, 40, 0);
					return [[img(file(svg(`<rect width="2400" height="1200" fill="#fff"/>${at(p, 'x="600" y="600" width="2" height="2"')}`, 'width="2400" height="1200"')))]];
				},
				'after a long list of gradients': (p) => [[`<div style="width:240px;height:120px;background:${glows}, url(${p}) 0 0/100% 100%"></div>`]],
				'a mask after a long list of gradients': (p) => [[img(p), masked(`${glows}, url(${p}) 0 0/100% 100%`)], /url\([^)]*\)/g],
				'after a comment': (p) => [[`<div style="width:240px;height:120px;background /*q*/ :url(${p}) 0 0/100% 100%"></div>`]],
				'a mask after a comment with a semicolon': (p) => [[img(p), masked(`/*;*/url(${p}) 0 0/100% 100%`)], /url\([^)]*\)/g],
			};
			const out: string[] = [];
			for (const [where, place] of Object.entries(PLACES)) {
				let photo = solid('#d00000', 240, 120, n++); // drawn at its own size, so the camera makes no smaller copy of it
				const [cells, only] = place(photo);
				if (where.startsWith('a photo a few')) photo = solid('#ebebeb', 40, 40, 0);
				let asked = 0;
				let slow: Awaited<ReturnType<typeof shoot>> | undefined;
				await withhold(photo, () => ++asked < 12, async () => {
					slow = await shoot(cells);
				}, only);
				if (asked < 12) out.push(`${where}: the slide did not wait for it`);
				if (slow?.named.length) out.push(`${where}: named, though it came`);
				// Firefox smooths the edge of a photo two logos down a little differently from draw to draw (13 levels of 255 at most, photo there).
				const slack = where.includes('inside a logo') ? 24 : 0;
				const { pixels } = await shoot(cells);
				if (!slow || slow.pixels.some((v, i) => Math.abs(v - pixels[i]) > slack)) out.push(`${where}: not on the slide`);
			}
			return out;
		});
		expect(wrong).toEqual([]);
	});

	test(`a logo of many photos costs a slide no more than a few megabytes of checking, and its first picture has them all${tag}`, async ({ page }) => {
		test.setTimeout(180_000);
		await camera(page);
		const { logo, slide, named, whole, kept } = await page.evaluate(async () => {
			const { shoot, svg, file } = window.logos;
			const noise = () => {
				const c = Object.assign(document.createElement('canvas'), { width: 256, height: 512 });
				const g = c.getContext('2d') as CanvasRenderingContext2D;
				const all = g.createImageData(256, 512);
				for (let i = 0; i < all.data.length; i += 65536) crypto.getRandomValues(all.data.subarray(i, i + 65536));
				for (let i = 3; i < all.data.length; i += 4) all.data[i] = 255;
				g.putImageData(all, 0, 0);
				return c.toDataURL('image/png');
			};
			const sheet = svg(Array.from({ length: 12 }, (_v, i) => `<image x="${i * 20}" width="19" height="120" preserveAspectRatio="none" href="${noise()}"/>`).join(''));
			const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src') as PropertyDescriptor;
			let slide = 0;
			// Firefox has the photos ready for the slide only while the logo itself is open in the page.
			const logos: HTMLImageElement[] = [];
			let kept = false;
			const paint = { drawImage: CanvasRenderingContext2D.prototype.drawImage, createImageBitmap: window.createImageBitmap };
			const watched = <F extends (...a: never[]) => unknown>(run: F) =>
				function (this: unknown, ...a: never[]) {
					if ((a[0] as HTMLImageElement).src?.length > sheet.length) kept ||= logos.some((img) => img.src === sheet);
					return run.apply(this, a);
				} as unknown as F;
			CanvasRenderingContext2D.prototype.drawImage = watched(paint.drawImage as never);
			window.createImageBitmap = watched(paint.createImageBitmap as never);
			Object.defineProperty(HTMLImageElement.prototype, 'src', {
				...source,
				set(this: HTMLImageElement, url: string) {
					slide = Math.max(slide, url.length);
					if (url === sheet) logos.push(this);
					source.set?.call(this, url);
				},
			});
			const address = file(sheet);
			const [shown, masked] = [`<img src="${address}" style="width:240px;height:120px">`, `<div style="width:240px;height:120px;background:#207020;-webkit-mask:url(${address}) 0 0/100% 100%;mask:url(${address}) 0 0/100% 100%"></div>`];
			// The mask alone first: beside a picture of the same logo it is not late.
			const first = await shoot([masked]);
			slide = 0;
			const { named } = await shoot([shown]);
			Object.defineProperty(HTMLImageElement.prototype, 'src', source);
			const again = await shoot([masked]);
			return { logo: sheet.length, slide, named: [...first.named, ...named], whole: first.pixels.join() === again.pixels.join(), kept };
		});
		expect(named).toEqual([]);
		expect({ whole, kept }).toEqual({ whole: true, kept: true });
		expect(logo).toBeGreaterThan(5e6);
		// The slide holds the logo once, and is base64 once more.
		expect(slide).toBeLessThan(logo * 1.4 + 12e6);
	});

	test(`a photo that never comes costs one long wait in an export, and the next export waits for it again${tag}`, async ({ page }) => {
		test.setTimeout(180_000);
		await camera(page);
		const waits = await page.evaluate(async () => {
			const { logo, shoot, withhold } = window.logos;
			const never = logo('a red photo', 400);
			const cell = [`<img src="${never.url}" style="width:240px;height:120px">`];
			const out: Array<[number, number]> = [];
			await withhold(never.photo, () => true, async () => {
				for (let i = 0; i < 3; i++) {
					if (i === 2) (window as unknown as { startPictureChecks: () => void }).startPictureChecks();
					const start = performance.now();
					const { named } = await shoot(cell);
					out.push([Math.round(performance.now() - start), named.length]);
				}
			});
			return out;
		});
		expect(waits.map(([, named]) => named)).toEqual([1, 1, 1]);
		expect(waits[0][0]).toBeGreaterThan(7500);
		expect(waits[1][0]).toBeLessThan(5000);
		expect(waits[2][0]).toBeGreaterThan(7500);
	});
}
