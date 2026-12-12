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
 * is in Chrome's own screenshot (the oracle). A second test edits a linked sheet with `insertRule` and `deleteRule`, before
 * the first shot and between shots: each picture must show the sheet as it stands, not the cached source. Needs Chromium and
 * the camera bundle (`npm run build`). A third test builds the Studio's own shape: the camera runs in the page, the slide in
 * a `srcdoc` frame whose CSP says `connect-src 'self'` (which never matches `blob:`), and the frame links a `blob:` the page made. The frame
 * may not fetch that blob; the camera must read it from the page.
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

// The `.box` has no fill in the source; a green fill exists only once `insertRule` adds it.
const BOX = '.box{position:absolute;left:100px;top:100px;width:200px;height:200px}';
const GREEN = '.box{background:rgb(0,200,0)}';

test("the slide camera draws a linked sheet as it stands after insertRule and deleteRule", { timeout: 120_000 }, async () => {
	assert.ok(fs.existsSync(BUNDLE), 'run `npm run build` first (dist/lattice-pdf-compose-min.js)');
	const puppeteer = require('puppeteer');
	const { PNG } = require('pngjs');
	const file = path.join(tmp, 'edit.html');
	fs.writeFileSync(file, '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#fff} section{width:1280px;height:720px;position:relative;background:#f4f1ea}</style></head><body><main><section data-lattice-slide="1"><div class="box"></div></section></main></body></html>');
	const launch = { headless: 'new', args: ['--no-sandbox', '--allow-file-access-from-files'] };
	if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH;
	const browser = await puppeteer.launch(launch);
	try {
		const bundle = fs.readFileSync(BUNDLE, 'utf8');
		// One page per order of events, so the camera's per-address cache starts empty in each.
		const open = async () => {
			const page = await browser.newPage();
			await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
			await page.goto(pathToFileURL(file).href);
			await page.evaluate(async (css) => {
				const link = document.createElement('link');
				link.rel = 'stylesheet';
				link.id = 'linked';
				link.href = URL.createObjectURL(new Blob([css], { type: 'text/css' }));
				await new Promise((resolve, reject) => {
					link.onload = resolve;
					link.onerror = () => reject(new Error('the linked sheet did not load'));
					document.head.append(link);
				});
			}, BOX);
			await page.addScriptTag({ content: bundle });
			return page;
		};
		const insert = (page) => page.evaluate((rule) => document.getElementById('linked').sheet.insertRule(rule, 1), GREEN);
		const remove = (page) => page.evaluate(() => document.getElementById('linked').sheet.deleteRule(1));
		const shot = async (page) => {
			const b64 = await page.$eval('section[data-lattice-slide]', async (el) => {
				const { bytes } = await globalThis.LatticePdfCompose.captureSlide(el, { scale: 1 });
				let s = '';
				for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
				return btoa(s);
			});
			const img = PNG.sync.read(Buffer.from(b64, 'base64'));
			const i = (200 * img.width + 200) * 4;
			return [img.data[i], img.data[i + 1], img.data[i + 2]];
		};
		const green = (c) => c[0] < 60 && c[1] > 160 && c[2] < 60;

		// An edit before the first shot: the source no longer stands for the sheet.
		const before = await open();
		await insert(before);
		for (const n of [1, 2]) {
			const c = await shot(before);
			assert.ok(green(c), `edited before the first shot, shot ${n} draws the inserted fill (got ${c})`);
		}

		// An edit after the source was read: the next shots follow the rules, and a delete brings the source back.
		const between = await open();
		const first = await shot(between);
		assert.ok(!green(first), `before the edit the box has no fill (got ${first})`);
		await insert(between);
		for (const n of [1, 2]) {
			const c = await shot(between);
			assert.ok(green(c), `edited between shots, shot ${n} draws the inserted fill (got ${c})`);
		}
		await remove(between);
		const last = await shot(between);
		assert.ok(!green(last), `after deleteRule the fill is gone (got ${last})`);
	} finally {
		await browser.close();
	}
});

test("the slide camera reads a Studio-shaped frame's blob: sheet from the page, where the frame may not fetch it", { timeout: 120_000 }, async () => {
	assert.ok(fs.existsSync(BUNDLE), 'run `npm run build` first (dist/lattice-pdf-compose-min.js)');
	const puppeteer = require('puppeteer');
	const { PNG } = require('pngjs');
	const file = path.join(tmp, 'host.html');
	fs.writeFileSync(file, '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}iframe{border:0;width:1280px;height:720px}</style></head><body></body></html>');
	const launch = { headless: 'new', args: ['--no-sandbox', '--allow-file-access-from-files'] };
	if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH;
	const browser = await puppeteer.launch(launch);
	try {
		const page = await browser.newPage();
		await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
		await page.goto(pathToFileURL(file).href);
		await page.addScriptTag({ content: fs.readFileSync(BUNDLE, 'utf8') });
		const frameFetch = await page.evaluate(async (css) => {
			const ifr = document.createElement('iframe');
			// The Studio frame's shape: a same-origin srcdoc, as there, whose CSP `connect-src 'self'` does not match a `blob:`.
			ifr.setAttribute('sandbox', 'allow-same-origin allow-scripts');
			ifr.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="connect-src 'self'"><style>body{margin:0} section{width:1280px;height:720px;position:relative;background:#f4f1ea}</style></head><body><main><section data-lattice-slide="1"><div class="bar"></div></section></main></body></html>`;
			await new Promise((resolve) => { ifr.onload = resolve; document.body.append(ifr); });
			const doc = ifr.contentDocument;
			const link = doc.createElement('link');
			link.rel = 'stylesheet';
			link.href = URL.createObjectURL(new Blob([css], { type: 'text/css' }));
			await new Promise((resolve, reject) => {
				link.onload = resolve;
				link.onerror = () => reject(new Error('the linked sheet did not load'));
				doc.head.append(link);
			});
			try {
				await ifr.contentWindow.fetch(link.href);
				return 'fetched';
			} catch (e) {
				return String(e);
			}
		}, SHEET);
		// The premise: the frame itself is refused, as the Studio frame is.
		assert.match(frameFetch, /Failed to fetch/, `the frame may not fetch the blob it links (got: ${frameFetch})`);
		const b64 = await page.evaluate(async () => {
			const el = document.querySelector('iframe').contentDocument.querySelector('section[data-lattice-slide]');
			const { bytes } = await globalThis.LatticePdfCompose.captureSlide(el, { scale: 1 });
			let s = '';
			for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
			return btoa(s);
		});
		const img = PNG.sync.read(Buffer.from(b64, 'base64'));
		const i = (120 * img.width + 300) * 4;
		const c = [img.data[i], img.data[i + 1], img.data[i + 2]];
		assert.ok(c[0] > 180 && c[1] < 70 && c[2] < 70, `the camera's picture draws the bar from the blob's own text (got ${c})`);
	} finally {
		await browser.close();
	}
});
