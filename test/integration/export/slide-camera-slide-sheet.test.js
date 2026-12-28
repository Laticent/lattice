/**
 * Integration: the slide camera's own-rules sheet (lib/core/slide-camera.mjs `slideCss`), the default every export and the
 * Studio's slide map take, draws the same picture as the page's whole sheet, on every slide of every layout.
 *
 * Why this exists. The page's sheet is the whole engine, about 1.5 MB and 6,300 rules, and a shot that carries it puts every
 * byte into the slide's SVG: 123 MB over a 40-slide Studio export, 38 MB with the slides' own rules. The rules are chosen by
 * matching selectors on the picture, and a rule wrongly left out changes the picture. This holds the choice to the whole
 * sheet as the oracle: the layout gallery (every layout, its 120 slides) and the data-viz gallery (every chart kind), each in
 * light and dark, in the screen face and the export face, at scale 1; and a page of its own CSS no gallery carries (HOSTILE). The bar is no pixel different at all, because the two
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
// never leave it). Answers how many pixels differ at all, and how long each shot took.
const TAKE = `window.compareSheets = async (el, face) => {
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
const HOSTILE = `<!doctype html><html class="mode-dark"><head><style>
@layer deck, over;
section{width:600px;height:300px;background:#eee;position:relative;font:20px sans-serif}
.texr{fill:#f00}
svg{color:#070} svg:has(> foreignObject){letter-spacing:3px}
section:first-of-type h1{color:#c00} section:last-child h1{text-decoration:underline} section:nth-of-type(2) h1{font-size:60px}
section:not(:only-child) h1{background:#ff0} section + section h1{border:4px solid blue} .feybon:has(.other) h1{margin-left:40px}
img.swap{outline:6px solid #090} canvas.swap{outline:6px solid #900} video.swap{border:5px dotted #00f}
section.feybon-exporting p{color:#909} html.mode-dark p{background:#cfc} body p{padding:4px} :root{--k:#036}
img[src^="data:"]{border:3px solid #06f} [style*="color"]{font-style:italic}
a:not(:link){border-bottom:5px solid #f0f} a:any-link{color:#0a0}
@layer over{h2{color:var(--k)}} @layer deck{h2{color:#fff}}
ul{& li:nth-child(odd){color:#a50} &:has(li + li)::before{content:"list"}}
@media (min-width:10px){@supports (display:grid){p::after{content:" after"}}}
.dot{fill:#06c} .tile > rect{stroke:#0a0;stroke-width:3}
.feybon{--from-deck:#808} body{--from-body:7px} .uses{color:var(--from-deck);letter-spacing:var(--from-body)}
.box{container:box / inline-size;width:300px} @container box (max-width:400px){.inbox{background:#fc0}} @container (min-width:900px){.inbox{color:#f00}}
ol:has(> li:nth-child(3)) > li:nth-last-child(2){background:#0cf} .feybon > :nth-child(3) .uses{border-left:9px solid #333}
.typo{color:red}} .after-typo{color:#0a0}
.nope{section:not(&) h2{background:#fcf}} .nope{@layer late{color:red}} @layer early{ol{color:#00c}} @layer late{ol{color:#c60}}
.x\\:after{border-right:8px solid #c0c} .note\\:before b{color:#c00} :ROOT{--upper:#0cc} .uses{background:var(--upper)} [x="0"]{opacity:.8} svg[width="600"]{filter:hue-rotate(40deg)}
p:not(:is(b, ul::before)){text-decoration:overline}
</style></head><body><svg width="0" height="0"><defs><pattern id="px" width="10" height="10" patternUnits="userSpaceOnUse"><rect class="texr" width="6" height="6"/></pattern><pattern id="outer" class="tile" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="30" height="30" fill="url(#inner)"/></pattern><pattern id="inner" width="8" height="8" patternUnits="userSpaceOnUse"><circle class="dot" cx="4" cy="4" r="3"/></pattern></defs></svg><div class="feybon">
<section data-feybon-slide><h1>One</h1><svg width="200" height="100"><rect width="200" height="100" fill="url(#px)"/></svg></section>
<section data-feybon-slide class="other"><h1>Two</h1><canvas class="swap" width="80" height="40"></canvas><video class="swap" width="80" height="40" poster="${PIXEL}"></video></section>
<section data-feybon-slide><h1>Three</h1><h2>Sub</h2><p style="color:#333">Text <a href="https://example.com/">link</a></p><picture><source srcset="${PIXEL}"><img src="${PIXEL}" width="30" height="30"></picture><ul><li>a<li>b<li>c</ul></section>
<section data-feybon-slide><svg width="200" height="100"><rect width="200" height="100" fill="url(#outer)"/></svg><p class="uses">Deck colors</p><p class="after-typo">After a stray brace</p><p class="x:after">Escaped</p><p class="note:before"><b>Escaped</b></p><div class="box"><p class="inbox">In a box</p></div><ol><li>a<li>b<li>c</ol></section>
</div></body></html>`;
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
]).concat({ deck: 'HOSTILE', mode: 'light', linked: false });

for (const { deck, mode, linked } of ARMS) {
	{
		test(`the slide's own sheet draws what the page's sheet draws: ${deck}, ${mode}${linked ? ', linked sheet' : ''}`, { timeout: 600_000 }, async () => {
			assert.ok(fs.existsSync(BUNDLE), 'run `npm run build` first (dist/feybon-pdf-compose-min.js)');
			const puppeteer = require('puppeteer');
			const html = deck === 'HOSTILE' ? path.join(tmp, 'hostile.html') : render(deck, mode);
			if (deck === 'HOSTILE') fs.writeFileSync(html, HOSTILE);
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
				assert.ok(handles.length > (deck === 'HOSTILE' ? 2 : 20), `the deck rendered its slides (${handles.length})`);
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
						if (!(got.less.slide < got.less.page)) fellBack.push(`slide ${i + 1}, ${face} face: ${got.less.slide} bytes, page ${got.less.page}`);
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

// One author's CSS a page: awkward but legal selectors, and typos the browser recovers from in its own way. Each is shot alone,
// so none hides another. A pair is [css, the slide's class]. Found by review of PR #4597, where 18 of them drew another picture.
const AWKWARD = {
	plain: 'h1{color:red}',
	nestedNot: '.nope{section:not(&) h1{color:red}}',
	nestedNot2: '.dark{:not(&) > h1{color:red}}',
	nestedLayer: '.nope{@layer late{color:red}} @layer early{h1{color:red}} @layer late{h1{color:blue}}',
	rootUpper: ':ROOT{--k:#f0f;color:#0a0} p{background:var(--k)}',
	svgAttr: 'svg[width]{opacity:.5;}',
	svgAttr2: 'svg[xmlns]{opacity:.5}',
	foAttr: '[x="0"]{opacity:.5}',
	escAfter: ['.x\\:after{color:red}', 'x:after'],
	escBefore: ['.note\\:before h1{color:red}', 'note:before'],
	parenBodyUnmatched: '.nope{width:calc(1px } h1{color:red} p{color:blue}',
	parenSel: '.nope:not(.title {color:red} h1{color:red}',
	parenSel2: 'section:not(.title {color:red} h1{color:red} p:not(.z){color:blue} b{color:lime}',
	bracketSel: '.nope[data-x {color:red} h1{color:red}',
	stray: '.nope{color:red}} h1{color:red}',
	strayTwo: '.nope{}}} h1{color:red} p{color:blue}',
	strayMedia: '@media all{.nope{color:red}}} h1{color:red}',
	openMedia: '@media print{.nope{color:red} h1{color:red}',
	openMediaAll: '@media all{.nope{color:red} h1{color:red}',
	openStyle: '.nope{color:red; h1{color:red}',
	semi: '.nope{color:red}; h1{color:red}',
	semi2: 'h1{color:red}; p{color:blue}',
	cdo: '<!-- h1{color:red} --> p{color:blue}',
	comment: '/* } */ h1/* { */{color:red} /* unclosed p{color:blue}',
	string: 'p::before{content:"}"} h1{color:red}',
	badstring: '.nope::before{content:"abc\n} h1{color:red}\n p{color:blue}',
	badurl: '.nope{background:url(a b"} h1{color:red}) p{color:blue}',
	scope: '@scope (section) to (p){h1{color:red}}',
	scope2: '@scope (.nope){:scope h1{color:red}} @scope{h1{color:blue}}',
	has: 'section:has(b) h1{color:red}',
	counters: 'section{counter-reset:a} h1::before{counter-increment:a;content:counter(a)}',
	property: '@property --q{syntax:"<color>";inherits:true;initial-value:red} h1{color:var(--q)}',
	kf: '@keyframes k{from{color:red}to{color:red}} h1{animation:k 1s infinite}',
	startLayer: '@layer a,b; @layer b{h1{color:red}} @layer a{h1{color:blue}}',
	layerInMedia: '@media all{@layer late{.nope{color:red}}} @layer early{h1{color:red}} @layer late{h1{color:blue}}',
	layerInFalseMedia: '@media print{@layer late{.nope{color:red}}} @layer early{h1{color:red}} @layer late{h1{color:blue}}',
	supportsSemi: '@supports (--x:;){h1{color:red}} p{color:blue}',
	container: 'section{container-type:inline-size} @container (min-width:100px){h1{color:red}}',
	importAfter: '.nope{} @import url("data:text/css,h1{color:red}"); p{color:blue}',
	nsAfter: '.nope{} @namespace url("http://www.w3.org/2000/svg"); h1{color:red}',
	ns: '@namespace url("http://www.w3.org/2000/svg"); h1{color:red} rect{fill:red}',
	nsPrefix: '@namespace s url("http://www.w3.org/2000/svg"); s|rect{fill:red} h1{color:red}',
	upperTag: 'H1{color:red}',
	commaPseudo: 'h1::first-letter, .nope{color:red}',
	mixedInvalid: 'h1, p::bogus-thing{color:red}',
	mixedInvalid2: 'h1:hover:bogus, p{color:red}',
	langs: ':lang(en) h1{color:red} h1:dir(ltr){text-decoration:underline}',
	nthOf: 'h1:nth-child(1 of .t){color:red}',
	fontInPattern: 'h1::before{content:"@font-face{"} p{color:red}',
	varBlock: '.nope{--x:{a:b}} h1{color:red}',
	varParen: '.nope{--x:(} h1{color:red} p{--y:)} b{color:lime}',
	quotedAttr: '[class="t"]{color:red}',
	attrI: '[class="T" i]{color:red}',
	emptyRule: '{color:red} h1{color:red}',
	atUnknown: '@foo{.nope{} } h1{color:red}',
	atUnk2: '@foo h1{color:red} p{color:blue}',
	atSemi: '@media; h1{color:red}',
	nul: 'h1{color:red}\\',
	idKey: '.t:is(h1,.nope){color:red}',
	quirkEsc: '.\\74{color:red}',
	commentClass: '.t/**/.t{color:red} .t /*x*/ + p{color:blue}',
	commentDesc: 'section/**/ h1{color:red} section /**/h1{text-decoration:underline}',
	htmlSel: 'html section h1{color:red} html>body p{color:blue}',
	bodyIs: ':is(html,body) p{color:blue}',
	bodyHas: 'body:has(b) h1{color:red}',
	notRoot: ':not(:root) > h1{color:red}',
	defaultFirst: 'svg > :first-child{fill:red} div:first-child h1{color:red}',
	fontLive: '@font-face{font-family:Z;src:local("DejaVu Serif")} section:first-child h1{font-family:Z}',
	selDefined: ':defined h1{color:red}',
	slotpart: 'h1::part(foo){color:red} h1{color:blue}',
	pseudoInNot: 'p:not(:is(b, h1::before)){color:red}',
	parenImportant: '.nope{--x:[} h1{color:red}',
	semiParen: '.nope{width:calc(1px; } h1{color:red}',
	closedTwice: '.nope{width:calc(1px))} h1{color:red}',
	svgSize: 'svg[width="400"]{opacity:.5}',
	foWidth: '[width="100%"]{opacity:.5}',
	wrongCloser: '.nope{--x:(]} h1{color:red}',
	escKeep: '.\\31 a h1{color:blue} h1{color:red}',
	nestedMedia: '.nope{@media all{section:not(&) h1{color:red}}}',
	nestedHas: '.nope{h1:not(:has(&)){color:red}}',
	nestedScope: '.nope{@scope (section){h1{color:red}}}',
	twoStylesOpen: '.nope{width:calc(1px </style><style>h1{color:red}',
};
// An unclosed bracket swallows the rules after it, so the camera takes the page's whole sheet.
const WHOLE_SHEET = new Set(['parenBodyUnmatched', 'parenSel', 'bracketSel', 'varParen']);

test("the slide's own sheet draws what the page's sheet draws: one awkward author sheet at a time", { timeout: 300_000 }, async () => {
	assert.ok(fs.existsSync(BUNDLE), 'run `npm run build` first (dist/feybon-pdf-compose-min.js)');
	const puppeteer = require('puppeteer');
	const launch = { headless: 'new', protocolTimeout: 120_000, args: ['--no-sandbox'] };
	if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH;
	const browser = await puppeteer.launch(launch);
	try {
		const page = await browser.newPage();
		const bundle = fs.readFileSync(BUNDLE, 'utf8');
		const wrong = [];
		for (const [name, entry] of Object.entries(AWKWARD)) {
			const [css, cls] = Array.isArray(entry) ? entry : [entry, 's1'];
			await page.setContent(`<!doctype html><html lang="en"><head><style>section{width:400px;height:200px;background:#eee;font:20px sans-serif}
@layer z0;.unused{color:red}</style><style>${css}</style></head><body><div class="feybon"><section></section><section class="${cls}"><h1 class="t">One</h1><p>text <b>bold</b></p><svg width="60" height="30"><rect width="50" height="20" fill="#06c"/></svg></section></div></body></html>`);
			await page.addScriptTag({ content: bundle });
			await page.addScriptTag({ content: TAKE });
			const got = await page.evaluate(() => compareSheets(document.querySelectorAll('section')[1], 'screen'));
			if (got.off !== 0) wrong.push(`${name}: ${got.off} pixels`);
			if (WHOLE_SHEET.has(name) ? got.less.slide !== got.less.page : name === 'plain' && !(got.less.slide < got.less.page)) wrong.push(`${name}: ${got.less.slide} bytes, page sheet ${got.less.page}`);
		}
		assert.deepEqual(wrong, [], 'author CSS whose picture changed, or that took the wrong sheet');
	} finally {
		await browser.close();
	}
});
