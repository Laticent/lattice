/**
 * Integration: `captureSlideCanvases` (lib/core/slide-camera.mjs) draws one shot at several scales, and each canvas holds exactly
 * the pixels a shot at that scale alone holds. An image set takes its thumbnails this way instead of photographing every slide twice.
 *
 * The work is counted, not timed: a slide's picture is built once for both scales. A slide whose photo is shrunk to the size it
 * is drawn at needs a picture per scale, and must not share one: its thumbnail would be drawn from the wrong pixels.
 *
 * Needs Chromium and the camera bundle (`npm run build`).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const BUNDLE = path.join(__dirname, '..', '..', '..', 'dist', 'feybon-pdf-compose-min.js');
const PAGE = `<!doctype html><style>section{width:640px;height:360px;background:linear-gradient(120deg,#fde,#8bf);font:24px sans-serif}
.card{margin:40px;padding:20px;border-radius:14px;background:#fff;box-shadow:0 8px 20px -4px #0006}</style>
<section id="plain"><div class="card">Words, a shadow and a curve <svg width="90" height="60"><circle cx="30" cy="30" r="25" fill="#06c"/></svg></div></section>
<section id="photo"><div class="card">A large photo, drawn small <img id="big" width="200" height="120"></div></section>`;

// One slide through both routes: how many pictures were built for the shared shot, and how many pixels differ at each scale.
const COMPARE = async (id) => {
	const { captureSlideCanvas, captureSlideCanvases } = globalThis.FeybonPdfCompose;
	const el = document.getElementById(id);
	const scales = [1, 0.25];
	const pixels = (c) => new Uint32Array(c.getContext('2d').getImageData(0, 0, c.width, c.height).data.buffer);
	const alone = [];
	for (const scale of scales) alone.push(pixels(await captureSlideCanvas(el, { scale })));
	let built = 0;
	const real = XMLSerializer.prototype.serializeToString;
	XMLSerializer.prototype.serializeToString = function (node) {
		built++;
		return real.call(this, node);
	};
	const together = (await captureSlideCanvases(el, scales)).map(pixels);
	XMLSerializer.prototype.serializeToString = real;
	return { built, sizes: together.map((p) => p.length), off: together.map((p, i) => (p.length === alone[i].length ? p.reduce((n, v, k) => n + (v !== alone[i][k]), 0) : -1)) };
};

test('one shot at two scales has the pixels of two shots, and builds one picture unless a photo is sized for its scale', { timeout: 60_000 }, async () => {
	assert.ok(fs.existsSync(BUNDLE), 'run `npm run build` first (dist/feybon-pdf-compose-min.js)');
	const launch = { headless: 'new', args: ['--no-sandbox'] };
	if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH;
	const browser = await require('puppeteer').launch(launch);
	try {
		const page = await browser.newPage();
		await page.setContent(PAGE);
		await page.evaluate(async () => {
			// Fine stripes, so a photo shrunk for one scale and drawn at another shows.
			const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 960 });
			const g = c.getContext('2d');
			for (let x = 0; x < 1600; x += 7) {
				g.fillStyle = `hsl(${x % 360} 80% 50%)`;
				g.fillRect(x, 0, 4, 960);
			}
			const img = document.getElementById('big');
			img.src = c.toDataURL('image/png');
			await img.decode();
		});
		await page.addScriptTag({ content: fs.readFileSync(BUNDLE, 'utf8') });
		const sizes = [640 * 360, 160 * 90];
		assert.deepEqual(await page.evaluate(COMPARE, 'plain'), { built: 1, sizes, off: [0, 0] });
		assert.deepEqual(await page.evaluate(COMPARE, 'photo'), { built: 2, sizes, off: [0, 0] });
	} finally {
		await browser.close();
	}
});

// A copy of the page's sheet without its inline faces is megabytes of text a shot in WebKit's exports, so a shot that carries that sheet
// reads it in place. The copy is made face by face, so the work counted is how often a face is searched for an address.
const FACE_READS = async (sheet) => {
	const real = RegExp.prototype.test;
	let reads = 0;
	RegExp.prototype.test = function (text) {
		if (String(text).startsWith('@font-face')) reads++;
		return real.call(this, text);
	};
	try {
		await globalThis.FeybonPdfCompose.captureSlideCanvas(document.querySelector('section'), { sheet });
	} finally {
		RegExp.prototype.test = real;
	}
	return reads;
};

test("a shot that carries the page's sheet searches each inline face once, and makes no copy of the sheet without them", { timeout: 60_000 }, async () => {
	assert.ok(fs.existsSync(BUNDLE), 'run `npm run build` first (dist/feybon-pdf-compose-min.js)');
	const launch = { headless: 'new', args: ['--no-sandbox'] };
	if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH;
	const browser = await require('puppeteer').launch(launch);
	try {
		const page = await browser.newPage();
		const faces = [300, 400, 700].map((w) => `@font-face{font-family:Inline;font-weight:${w};src:url(data:font/woff2;base64,d09GMgAB)}`).join('\n');
		await page.setContent(`<!doctype html><style>section{width:320px;height:180px;font-family:Inline,sans-serif}\n${faces}</style><section>Words</section>`);
		await page.addScriptTag({ content: fs.readFileSync(BUNDLE, 'utf8') });
		assert.equal(await page.evaluate(FACE_READS, 'page'), 3, "the page's sheet is read in place");
		assert.equal(await page.evaluate(FACE_READS, 'slide'), 6, "a slide's own sheet is read without its inline faces, so the count sees the copy");
	} finally {
		await browser.close();
	}
});
