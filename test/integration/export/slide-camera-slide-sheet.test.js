/**
 * Integration: the slide camera's own-rules sheet (lib/core/slide-camera.mjs `slideCss`), the default every export and the
 * Studio's slide map take, draws the same picture as the page's whole sheet, on every slide of every layout.
 *
 * Why this exists. The page's sheet is the whole engine, about 1.5 MB and 6,300 rules, and a shot that carries it puts every
 * byte into the slide's SVG: 123 MB over a 40-slide Studio export, 38 MB with the slides' own rules. The rules are chosen by
 * matching selectors on the live slide, and a rule wrongly left out changes the picture. This holds the choice to the whole
 * sheet as the oracle: the layout gallery (every layout, its 120 slides) and the data-viz gallery (every chart kind), each in
 * light and dark, in the screen face and the export face, at scale 1. The bar is no pixel different at all, because the two
 * pictures come from the same camera, the same browser and the same layout: any difference is a rule that went missing. It
 * also counts the SVG's bytes, so a default that went back to the whole sheet fails here.
 *
 * Needs Chromium and the camera bundle (`npm run build`).
 */
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { trackPageWork } = require('../../helpers/page-settle');

const ROOT = path.join(__dirname, '..', '..', '..');
const BUNDLE = path.join(ROOT, 'dist', 'feybon-pdf-compose-min.js');
const DECKS = ['test/integration/baseline-decks/gallery.md', 'examples/data-viz-gallery.md'];

// Runs in the page: one shot with each sheet, compared in the page (a 4K slide is 33 MB of pixels a shot, so the pictures
// never leave it). Answers how many pixels are more than 8 levels apart, and how long each shot took.
const TAKE = `window.compareSheets = async (el, face) => {
  // Both hosts' PDF paths put the export face's class on the live slide before they photograph it, so this does too.
  el.classList.toggle('feybon-exporting', face === 'export');
  const read = async (u) => { const b = await (await fetch(u)).blob(); return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); };
  // The SVG's bytes, read off the blob the camera encodes: the slide sheet must carry less than the page sheet, or the shot
  // fell back to the page sheet and this compared it with itself.
  const shot = async (sheet) => {
    let bytes = 0;
    const encode = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function (blob) { if (blob.type === 'image/svg+xml') bytes += blob.size; return encode.call(this, blob); };
    const t0 = performance.now();
    try {
      const c = await globalThis.FeybonPdfCompose.captureSlideCanvas(el, { scale: 1, face, ...(sheet ? { sheet } : {}), toDataUri: read });
      const ms = performance.now() - t0;
      const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      c.width = 0;
      return { px, ms, bytes };
    } finally {
      FileReader.prototype.readAsDataURL = encode;
    }
  };
  const page = await shot('page');
  const slide = await shot(); // the default every export takes
  const swapped = !!el.querySelector('canvas, video'); // the camera takes the page sheet for these, by design
  const less = { page: page.bytes, slide: slide.bytes, swapped };
  if (page.px.length !== slide.px.length) return { off: -1, page: page.ms, slide: slide.ms, less };
  let off = 0;
  for (let i = 0; i < page.px.length; i += 4) {
    if (page.px[i] !== slide.px[i] || page.px[i + 1] !== slide.px[i + 1] || page.px[i + 2] !== slide.px[i + 2] || page.px[i + 3] !== slide.px[i + 3]) off++;
  }
  return { off, page: page.ms, slide: slide.ms, less };
};
// The page sheet's SVG text for one shot, for the linked arm's cache check.
window.pageSvgText = async (el) => {
  let text = null;
  const encode = FileReader.prototype.readAsDataURL;
  FileReader.prototype.readAsDataURL = function (blob) { if (blob.type === 'image/svg+xml') text = blob.text(); return encode.call(this, blob); };
  try {
    await globalThis.FeybonPdfCompose.captureSlideCanvas(el, { scale: 1, sheet: 'page' });
  } finally {
    FileReader.prototype.readAsDataURL = encode;
  }
  return text;
};
// THE LINKED ARM: the page's head <style> text moved into one blob: <link>, the way a Studio frame links the engine sheet,
// so the camera reads it through the CSSOM (linkedSheetText) and cuts the slide sheet from that text.
window.linkTheSheet = async () => {
  const styles = [...document.head.querySelectorAll('style')];
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = URL.createObjectURL(new Blob([styles.map((st) => st.textContent).join('\\n')], { type: 'text/css' }));
  await new Promise((resolve, reject) => { link.onload = resolve; link.onerror = () => reject(new Error('the linked sheet did not load')); document.head.append(link); });
  for (const st of styles) st.parentNode.removeChild(st);
  await document.fonts.ready;
};`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fey-slide-sheet-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The deck as HTML, in `mode`: dark is the deck with `color-mode: dark` added to its front matter (or given one). The copy is
// written to this test's own temporary folder, never beside the deck, where the deck walkers would race it (#32,
// engineering/testing.md). Neither gallery names a picture by a relative path, and both shots read the same page either way.
function render(deck, mode) {
	const src = fs.readFileSync(path.join(ROOT, deck), 'utf8');
	const text = mode === 'light' ? src : src.startsWith('---\n') ? src.replace('---\n', '---\ncolor-mode: dark\n') : `---\ncolor-mode: dark\n---\n\n${src}`;
	const md = path.join(tmp, `${path.basename(deck, '.md')}-${mode}.md`);
	fs.writeFileSync(md, text);
	const out = path.join(tmp, `${path.basename(deck, '.md')}-${mode}.html`);
	const r = spawnSync(process.execPath, [path.join(ROOT, 'feybon.js'), md, out, '--quiet'], { cwd: ROOT, encoding: 'utf8' });
	assert.equal(r.status, 0, r.stderr);
	return out;
}

// Each deck in light and dark as the CLI page inlines its sheet, and in light once more with the sheet linked, as a Studio
// frame links it: there the camera reads the sheet through the CSSOM, once per sheet (`linkedSheetText`), and the linked arm
// also checks that the cached read gives the same SVG, byte for byte, as the first, uncached one.
const ARMS = DECKS.flatMap((deck) => [
	{ deck, mode: 'light', linked: false },
	{ deck, mode: 'dark', linked: false },
	{ deck, mode: 'light', linked: true },
]);

for (const { deck, mode, linked } of ARMS) {
	{
		test(`the slide's own sheet draws what the page's sheet draws: ${deck}, ${mode}${linked ? ', linked sheet' : ''}`, { timeout: 600_000 }, async () => {
			assert.ok(fs.existsSync(BUNDLE), 'run `npm run build` first (dist/feybon-pdf-compose-min.js)');
			const puppeteer = require('puppeteer');
			const html = render(deck, mode);
			const launch = { headless: 'new', protocolTimeout: 120_000, args: ['--no-sandbox', '--allow-file-access-from-files'] };
			if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH;
			const browser = await puppeteer.launch(launch);
			try {
				const page = await browser.newPage();
				// The CLI page's own CSP refuses a blob: stylesheet; a Studio frame's allows one. Bypassed for the linked arm only.
				if (linked) await page.setBypassCSP(true);
				await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
				const settled = await trackPageWork(page);
				await page.goto(pathToFileURL(html).href);
				await settled({ frames: 3, images: true });
				await page.addScriptTag({ content: fs.readFileSync(BUNDLE, 'utf8') });
				await page.addScriptTag({ content: TAKE });
				if (linked) await page.evaluate(() => linkTheSheet());
				const handles = await page.$$('section[data-feybon-slide]');
				assert.ok(handles.length > 20, `the deck rendered its slides (${handles.length})`);
				// The first shot reads the linked sheet; every later one is served from the read-once cache.
				const first = linked ? await handles[0].evaluate((el) => pageSvgText(el)) : null;
				const wrong = [];
				const fellBack = [];
				const ms = { page: 0, slide: 0 };
				for (const [i, h] of handles.entries()) {
					await h.evaluate((el) => el.scrollIntoView());
					for (const face of ['export', 'screen']) {
						const got = await h.evaluate((el, f) => compareSheets(el, f), face);
						ms.page += got.page / 2;
						ms.slide += got.slide / 2;
						if (got.off !== 0) wrong.push(`slide ${i + 1}, ${face} face: ${got.off < 0 ? 'a different size' : `${got.off} pixels`}`);
						if (!got.less.swapped && !(got.less.slide < got.less.page)) fellBack.push(`slide ${i + 1}, ${face} face: ${got.less.slide} bytes, page ${got.less.page}`);
					}
				}
				if (linked) {
					const again = await handles[0].evaluate((el) => pageSvgText(el));
					assert.ok(first && first.length > 1000, 'the first shot of the linked page was read');
					assert.equal(again, first, "the cached read of the linked sheet gives the first, uncached read's SVG, byte for byte");
				}
				console.log(`# ${deck} ${mode}${linked ? ' linked' : ''}: ${handles.length} slides; ms per shot, page sheet ${(ms.page / handles.length).toFixed(1)}, slide sheet ${(ms.slide / handles.length).toFixed(1)}`);
				assert.deepEqual(wrong, [], `${deck} (${mode}): slides whose picture changed with the slide's own sheet`);
				assert.deepEqual(fellBack, [], `${deck} (${mode}): slides whose shot carried no less than the page sheet (the slide sheet was not used)`);
			} finally {
				await browser.close();
			}
		});
	}
}
