/**
 * Integration: the slide camera's own-rules sheet (lib/core/slide-camera.mjs `slideCss`), the default every export and the
 * Studio's slide map take, draws the same picture as the page's whole sheet, on every slide of every layout.
 *
 * Why this exists. The page's sheet is the whole engine, about 1.5 MB and 6,300 rules, and a shot that carries it puts every
 * byte into the slide's SVG: 123 MB over a 40-slide Studio export, 38 MB with the slides' own rules. The rules are chosen by
 * matching selectors on the picture, and a rule wrongly left out changes the picture. This holds the choice to the whole
 * sheet as the oracle: the layout gallery (every layout, its 120 slides) and the data-viz gallery (every chart kind), each in
 * light and dark, in the screen face and the export face, at scale 1; and three pages of their own CSS no gallery carries (HOSTILE, AT_RULES, AROUND). The bar is no pixel different at
 * all, because the two pictures come from the same camera, the same browser and the same layout: any difference is a rule that went missing. It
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
// never leave it). Answers how many pixels differ, and how long each shot took.
const TAKE = `window.compareSheets = async (el, face) => {
  const read = async (u) => { const b = await (await fetch(u)).blob(); return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); };
  // The SVG's characters, read off the blob the camera encodes, but for its font faces (a slide's own sheet may keep more of them):
  // the slide sheet must carry less than the page sheet, or the shot fell back to the page sheet and this compared it with itself.
  const shot = async (sheet) => {
    let svg = null;
    const encode = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function (blob) { if (blob.type === 'image/svg+xml') svg = blob.text(); return encode.call(this, blob); };
    const t0 = performance.now();
    try {
      const c = await globalThis.FeybonPdfCompose.captureSlideCanvas(el, { scale: 1, face, ...(sheet ? { sheet } : {}), toDataUri: read });
      const ms = performance.now() - t0;
      const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      c.width = 0;
      const bytes = (await svg).replace(/@font-face\\s*\\{[^}]*\\}/g, '').length;
      return { px, ms, bytes };
    } finally {
      FileReader.prototype.readAsDataURL = encode;
    }
  };
  const page = await shot('page');
  const slide = await shot(); // the default every export takes
  const less = { page: page.bytes, slide: slide.bytes };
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

// A deck's own CSS, of the kinds that ask about more than the slide's own elements: a class inside a page-level pattern, the
// slide's place among its siblings (the picture's slide is an only child), an element the camera swaps for another, the class
// it adds, an attribute it rewrites, links, an open layer, nesting. Each must draw as the whole sheet draws it.
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAPAAAP8AAAAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';
// A family whose every weight and style is a DIFFERENT typeface, so a shot carrying the wrong one, or none, shows. The slide's sheet
// carries only the faces the slide draws, and the last slides ask for one in each way a computed style on the page does not show:
// a pseudo-element's own weight (typed, by a custom property set on its element, by a list marker), a rule that answers differently in
// the picture (there the slide is an only child, in a window its own size), and characters only a rule or an attribute names.
const fontData = (file) => `data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, 'assets', 'fonts', `${file}.woff2`), 'base64')}`;
const CAVEAT = fontData('caveat-400');
const MIXED = [
	['300', 'normal', 'caveat-400'],
	['400', 'normal', 'outfit-400'],
	['500', 'normal', 'jetbrains-500'],
	['700', 'normal', 'playfair-700'],
	['900', 'normal', 'caveat-700'],
	['400', 'italic', 'jetbrains-400'],
]
	.map(([weight, style, file]) => `@font-face{font-family:Mixed;font-weight:${weight};font-style:${style};src:url(${fontData(file)}) format('woff2')}`)
	.join('\n');
const HOSTILE = `<!doctype html><html class="mode-dark"><head><style>
@layer deck, over;
section{width:600px;height:300px;background:#eee;position:relative;font:20px sans-serif}
.texr{fill:#f00}
svg{color:#070} svg:has(> foreignObject){letter-spacing:3px}
section:first-of-type h1{color:#c00} section:last-child h1{text-decoration:underline} section:nth-of-type(2) h1{font-size:60px}
section:not(:only-child) h1{background:#ff0} section + section h1{border:4px solid blue} .feybon:has(.other) h1{margin-left:40px}
img.swap{outline:6px solid #090} canvas.swap{outline:6px solid #900} video.swap{border:5px dotted #00f}
section.feybon-exporting p{color:#909} html.mode-dark p{background:#cfc} body p{padding:4px} :root{--k:#036}
img[src^="data:"]{border:3px solid #06f} [style*="color"]{text-transform:uppercase}
a:not(:link){border-bottom:5px solid #f0f} a:any-link{color:#0a0}
@layer over{h2{color:var(--k)}} @layer deck{h2{color:#fff}}
ul{& li:nth-child(odd){color:#a50} &:has(li + li)::before{content:"list"}}
@media (min-width:10px){@supports (display:grid){p::after{content:" after"}}}
.dot{fill:#06c} .tile > rect{stroke:#0a0;stroke-width:3}
.feybon{--from-deck:#808} body{--from-body:7px} .uses{color:var(--from-deck);letter-spacing:var(--from-body)}
.box{container:box / inline-size;width:300px} @container box (max-width:400px){.inbox{background:#fc0}} @container (min-width:900px){.inbox{color:#f00}}
ol:has(> li:nth-child(3)) > li:nth-last-child(2){background:#0cf} .feybon > :nth-child(3) .uses{border-left:9px solid #333}
${MIXED}
.mixed{font-family:Mixed,serif} .typed::before{content:"typed ";font-weight:500} .by-var{--w:900} .by-var::before{content:"by var ";font-weight:var(--w)}
.marks li::marker{font-weight:300} .slant::after{content:" slanted";font-style:italic} .up::before{content:"bolder ";font-weight:bolder}
section:only-child .alone{font-weight:700}
.under{font-weight:500} section:not(:only-child) .under{font-weight:300} .wide{font-weight:700} @media (max-width:700px){.wide{font-weight:900}}
.back{font-weight:500} section:only-child .back{font-weight:revert}
@font-face{font-family:Zed;font-weight:400;unicode-range:U+005A;src:url(${CAVEAT}) format('woff2')}
.zed{font-family:Zed,serif;font-weight:400} .quoted{quotes:"Z" "Z"} .quoted::before{content:open-quote} .dotted{text-emphasis:"Z"} .printed::before{content:attr(data-z)}
.typo{color:red}} .after-typo{color:#0a0}
</style></head><body><svg width="0" height="0"><defs><pattern id="px" width="10" height="10" patternUnits="userSpaceOnUse"><rect class="texr" width="6" height="6"/></pattern><pattern id="outer" class="tile" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="30" height="30" fill="url(#inner)"/></pattern><pattern id="inner" width="8" height="8" patternUnits="userSpaceOnUse"><circle class="dot" cx="4" cy="4" r="3"/></pattern></defs></svg><div class="feybon">
<section data-feybon-slide><h1>One</h1><svg width="200" height="100"><rect width="200" height="100" fill="url(#px)"/></svg></section>
<section data-feybon-slide class="other"><h1>Two</h1><canvas class="swap" width="80" height="40"></canvas><video class="swap" width="80" height="40" poster="${PIXEL}"></video></section>
<section data-feybon-slide><h1>Three</h1><h2>Sub</h2><p style="color:#333">Text <a href="https://example.com/">link</a></p><picture><source srcset="${PIXEL}"><img src="${PIXEL}" width="30" height="30"></picture><ul><li>a<li>b<li>c</ul></section>
<section data-feybon-slide><svg width="200" height="100"><rect width="200" height="100" fill="url(#outer)"/></svg><p class="uses">Deck colors</p><div class="box"><p class="inbox">In a box</p></div><ol><li>a<li>b<li>c</ol></section>
<section data-feybon-slide class="mixed"><p class="typed">word</p><p class="by-var">word</p><p class="up">word</p></section>
<section data-feybon-slide class="mixed"><ol class="marks"><li>one<li>two</ol><p class="slant">word</p><b>bold</b></section>
<section data-feybon-slide class="mixed"><p class="alone">Drawn at 700 in the picture alone</p></section>
<section data-feybon-slide class="mixed"><p class="under">Drawn at 500 in the picture alone</p></section>
<section data-feybon-slide class="mixed"><p class="wide">Drawn at 900 in the picture alone</p></section>
<section data-feybon-slide class="mixed"><h1 class="back">Drawn at 700 in the picture alone</h1></section>
<section data-feybon-slide class="zed"><p class="quoted">a rule's quote</p><p class="dotted">a rule's mark</p></section>
<section data-feybon-slide class="zed"><p class="printed" data-z="Z">an attribute</p></section>
<section data-feybon-slide><p class="after-typo">After a stray brace</p></section>
</div></body></html>`;
// At-rules the camera carries whole and does not read. One is enough to make every slide of its page carry every face, so they have their own.
const AT_RULES = `<!doctype html><html><head><style>
section{width:600px;height:300px;background:#eee;font:20px Mixed,serif}
${MIXED}
@font-face{font-family:Zed;unicode-range:U+005A;src:url(${CAVEAT}) format('woff2')}
.scoped{font-weight:500} @scope (section:nth-of-type(2)){.scoped{font-weight:300}}
@counter-style zed{system:cyclic;symbols:"Z";suffix:" "} li{font-family:Zed,serif;list-style:zed}
</style></head><body><div class="feybon"><section data-feybon-slide><ul><li>one<li>two</ul></section><section data-feybon-slide><p class="scoped">Drawn at 500 in the picture alone</p></section></div></body></html>`;
// A container around the slide, wide on the page and the slide's own width in the picture.
const AROUND = `<!doctype html><html><head><style>
section{width:600px;height:300px;background:#eee;font:20px Mixed,serif}
${MIXED}
.feybon{container:deck / inline-size} .held{font-weight:500} @container deck (min-width:900px){.held{font-weight:900}} .unused{color:red}
</style></head><body><div class="feybon"><section data-feybon-slide><p>Its own weight</p></section><section data-feybon-slide><p class="held">Drawn at 500 in the picture alone</p></section></div></body></html>`;
const PAGES = { HOSTILE, AT_RULES, AROUND };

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
]).concat(Object.keys(PAGES).map((deck) => ({ deck, mode: 'light', linked: false })));

for (const { deck, mode, linked } of ARMS) {
	{
		test(`the slide's own sheet draws what the page's sheet draws: ${deck}, ${mode}${linked ? ', linked sheet' : ''}`, { timeout: 600_000 }, async () => {
			assert.ok(fs.existsSync(BUNDLE), 'run `npm run build` first (dist/feybon-pdf-compose-min.js)');
			const puppeteer = require('puppeteer');
			const html = PAGES[deck] ? path.join(tmp, `${deck}.html`) : render(deck, mode);
			if (PAGES[deck]) fs.writeFileSync(html, PAGES[deck]);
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
				assert.ok(handles.length > (PAGES[deck] ? 1 : 20), `the deck rendered its slides (${handles.length})`);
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
						if (!(got.less.slide < got.less.page)) fellBack.push(`slide ${i + 1}, ${face} face: ${got.less.slide} characters, page ${got.less.page}`);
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
