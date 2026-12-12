/**
 * Integration: the slide camera carries a linked stylesheet's own text, not Chrome's read-back of its rules.
 *
 * Why this exists. A Studio frame links the engine sheet as a `blob:`, and the camera used to read it back rule by rule
 * (`cssText`). Chrome serializes a shorthand that holds a `var()` and is followed by one of its own longhands as empty
 * longhands: `border-top: 24px solid var(--c); border-top-width: 40px` reads back as `border-top-style: ; border-top-color: ;
 * border-top-width: 40px`, so a picture drawn from that text has no border at all. The engine sheet serializes 314 such
 * empty declarations (engineering/gotchas/export.md). The camera now reads a `blob:` sheet's source (`readLinkedSources`).
 *
 * The page links one such rule as a `blob:` sheet and the camera photographs it. The red bar must be in the picture, as it
 * is in Chrome's own screenshot (the oracle). Needs Chromium and the camera bundle (`npm run build`).
 */
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..', '..', '..');
const BUNDLE = path.join(ROOT, 'dist', 'lattice-pdf-compose-min.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-linked-source-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The rule Chrome reads back without its shorthand: the bar's red border exists only in the source text.
const SHEET = ':root{--c:rgb(220,20,20)}.bar{position:absolute;left:100px;top:100px;width:400px;height:0;border-top:24px solid var(--c);border-top-width:40px}';

test("the slide camera draws a linked sheet's var() shorthand that Chrome's read-back drops", { timeout: 120_000 }, async () => {
	assert.ok(fs.existsSync(BUNDLE), 'run `npm run build` first (dist/lattice-pdf-compose-min.js)');
	const puppeteer = require('puppeteer');
	const { PNG } = require('pngjs');
	const file = path.join(tmp, 'page.html');
	fs.writeFileSync(file, '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#fff} section{width:1280px;height:720px;position:relative;background:#f4f1ea}</style></head><body><main><section data-lattice-slide="1"><div class="bar"></div></section></main></body></html>');
	const launch = { headless: 'new', args: ['--no-sandbox', '--allow-file-access-from-files'] };
	if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH;
	const browser = await puppeteer.launch(launch);
	try {
		const page = await browser.newPage();
		await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
		await page.goto(pathToFileURL(file).href);
		const readBack = await page.evaluate(async (css) => {
			const link = document.createElement('link');
			link.rel = 'stylesheet';
			link.href = URL.createObjectURL(new Blob([css], { type: 'text/css' }));
			await new Promise((resolve, reject) => {
				link.onload = resolve;
				link.onerror = () => reject(new Error('the linked sheet did not load'));
				document.head.append(link);
			});
			return [...link.sheet.cssRules].map((r) => r.cssText).join('\n');
		}, SHEET);
		// The premise: Chrome's read-back has lost the shorthand, so a camera reading the rules could not draw the bar.
		assert.match(readBack, /border-top-color: ;/, `Chrome reads the rule back without its color (got: ${readBack})`);
		await page.addScriptTag({ content: fs.readFileSync(BUNDLE, 'utf8') });
		const h = await page.$('section[data-lattice-slide]');
		const native = PNG.sync.read(Buffer.from(await h.screenshot({ type: 'png', captureBeyondViewport: false })));
		const b64 = await h.evaluate(async (el) => {
			const { bytes } = await globalThis.LatticePdfCompose.captureSlide(el, { scale: 1 });
			let s = '';
			for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
			return btoa(s);
		});
		const camera = PNG.sync.read(Buffer.from(b64, 'base64'));
		const px = (img, x, y) => {
			const i = (y * img.width + x) * 4;
			return [img.data[i], img.data[i + 1], img.data[i + 2]];
		};
		const red = (c) => c[0] > 180 && c[1] < 70 && c[2] < 70;
		// Inside the 40px border, halfway along the bar.
		assert.ok(red(px(native, 300, 120)), `Chrome's own screenshot draws the bar (got ${px(native, 300, 120)})`);
		assert.ok(red(px(camera, 300, 120)), `the camera's picture draws the bar from the sheet's own text (got ${px(camera, 300, 120)})`);
	} finally {
		await browser.close();
	}
});
