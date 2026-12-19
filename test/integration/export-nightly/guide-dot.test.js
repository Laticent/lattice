/**
 * The Guide's ring on a bullet goes around the dot the engine paints, in Chromium, WebKit and Firefox.
 *
 * WHY. A `::marker` is not a node, so the Guide derives an outside bullet's box (`markerBox`,
 * docs/src/components/studio/present-guide.ts). It used to put it flush against the item's words,
 * 10 to 13 px right of the real dot, and the owner saw the ring miss it (#4324, "Ripple, fix the
 * dot"). Each engine draws the dot at its own place (0.82, 0.80 and 0.70 em left of the item), so
 * only the painted pixels can say where it is.
 *
 * THE ORACLE. For every outside bullet on test/fixtures/guide-dot.md, in a light and a dark theme:
 * shoot the gutter, make that one marker transparent, shoot again, and the pixels that changed are
 * the dot. `markerBox`, bundled from its source with the player's own esbuild options, must center
 * within MAX_PX of the dot's center. The old rule fails it by 10 px or more in every engine.
 *
 * ENGINES. Chromium through puppeteer, always. WebKit and Firefox through the docs copy of
 * Playwright (LATTICE_PLAYWRIGHT on CI); off CI the e2e installer adds them when missing, and an engine
 * that cannot start FAILS its test, never passes (HARD RULE #33).
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const esbuild = require('esbuild');
const { PNG } = require('pngjs');
const { BUILD_OPTIONS } = require('../../../tools/build-guide-player.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const FIXTURE = path.join(ROOT, 'test', 'fixtures', 'guide-dot.md');
const DOCS_PLAYWRIGHT = path.join(ROOT, 'docs', 'node_modules', 'playwright');
/** How far the ring's center may sit from the dot's, in CSS px at 21.4 px type: the measured worst
 *  case is 2.5 (Firefox, vertical); the rule it replaced missed by 10 to 13. */
const MAX_PX = 3.5;
/** The slide scales each pass draws at. Present always shows a slide scaled (`slideScale`): below 1 in a
 *  window narrower than the slide, above 1 on a large screen. MAX_PX is the measured worst miss (2.5 px,
 *  Firefox, at 21.4 px type) plus one pixel of rounding in finding a dot's center from its pixels. The
 *  miss is a fraction of an em, so it scales with the slide; the rounding does not. */
const SCALES = [1, 0.55, 1.25];
const boundAt = (scale) => (MAX_PX - 1) * scale + 1;

const playwrightPath = () => process.env.LATTICE_PLAYWRIGHT || (fs.existsSync(DOCS_PLAYWRIGHT) ? DOCS_PLAYWRIGHT : null);

let dir;
let decks;
let guideJs;
let pwError = null;
before(async () => {
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-dot-'));
	decks = [];
	for (const palette of ['indaco', 'cuoio-dark']) {
		const out = path.join(dir, `${palette}.html`);
		execFileSync(process.execPath, [path.join(ROOT, 'lattice.js'), FIXTURE, out, '-p', palette, '-q'], { cwd: ROOT, stdio: 'pipe' });
		decks.push({ palette, file: out });
	}
	const bundle = await esbuild.build({
		...BUILD_OPTIONS,
		entryPoints: undefined,
		stdin: {
			contents: "export { markerBox } from './components/studio/present-guide';",
			resolveDir: path.join(ROOT, 'docs', 'src'),
			loader: 'ts',
		},
		globalName: '__guideDot',
		minify: false,
		write: false,
	});
	guideJs = bundle.outputFiles[0].text;
	if (path.resolve(playwrightPath() || '') !== DOCS_PLAYWRIGHT) return; // another copy: its owner installs its browsers
	try {
		const { ensureEngines } = await import(pathToFileURL(path.join(ROOT, 'docs', 'scripts', 'e2e-ensure-browsers.mjs')).href);
		await ensureEngines(['webkit', 'firefox'], '[guide-dot]');
	} catch (e) {
		pwError = e.message;
	}
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Each outside bullet's `markerBox` center, and a probe id to hide that one marker. */
function bulletsInPage() {
	const out = [];
	document.querySelectorAll('section li').forEach((li, k) => {
		const cs = getComputedStyle(li);
		if (cs.display !== 'list-item' || cs.listStyleType === 'none' || cs.listStylePosition !== 'outside') return;
		const mk = getComputedStyle(li, '::marker');
		if (mk.content === '""' || mk.content === 'none') return;
		const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
		let t = walker.nextNode();
		while (t && !t.data.trim()) t = walker.nextNode();
		if (!t) return;
		const range = document.createRange();
		range.selectNodeContents(t);
		const fl = range.getClientRects()[0];
		const m = window.__guideDot.markerBox(li, { left: fl.left, top: fl.top, width: fl.width, height: fl.height });
		if (!m) return;
		li.setAttribute('data-dot', String(k));
		out.push({ id: String(k), text: t.data.trim().slice(0, 30), cx: m.left + m.width / 2, cy: m.top + m.height / 2, left: li.getBoundingClientRect().left, top: fl.top, height: fl.height });
	});
	return out;
}

/** The center of the pixels that differ between two shots of the same clip. */
function inkCenter(a, b, clip) {
	const pa = PNG.sync.read(a);
	const pb = PNG.sync.read(b);
	const sx = pa.width / clip.width;
	let x0 = Infinity;
	let x1 = -1;
	let y0 = Infinity;
	let y1 = -1;
	for (let y = 0; y < pa.height; y++) {
		for (let x = 0; x < pa.width; x++) {
			const o = (y * pa.width + x) * 4;
			const d = Math.abs(pa.data[o] - pb.data[o]) + Math.abs(pa.data[o + 1] - pb.data[o + 1]) + Math.abs(pa.data[o + 2] - pb.data[o + 2]);
			if (d <= 30) continue;
			x0 = Math.min(x0, x);
			x1 = Math.max(x1, x);
			y0 = Math.min(y0, y);
			y1 = Math.max(y1, y);
		}
	}
	return x1 < 0 ? null : { x: clip.x + (x0 + x1 + 1) / 2 / sx, y: clip.y + (y0 + y1 + 1) / 2 / sx };
}

/** `documentClip`: puppeteer measures a screenshot's clip from the document's top, Playwright from
 *  the viewport's, so after a scroll the two need different numbers for the same strip. */
async function misses(page, documentClip, scale = 1) {
	await page.addScriptTag({ content: guideJs });
	// Scale every slide the way Present's fit does: a transform, so layout stays and paint scales.
	if (scale !== 1) await page.addStyleTag({ content: `section { transform: scale(${scale}); transform-origin: 0 0; }` });
	const bullets = await page.evaluate(bulletsInPage);
	assert.ok(bullets.length >= 7, `the fixture should show at least 7 outside bullets, found ${bullets.length}`);
	const out = [];
	for (const b of bullets) {
		// Every section is laid out in a column in the export, so each bullet is scrolled into view.
		await page.evaluate((id) => document.querySelector(`[data-dot="${id}"]`).scrollIntoView({ block: 'center' }), b.id);
		const at = await page.evaluate((id) => {
			const li = document.querySelector(`[data-dot="${id}"]`);
			const t = [...li.childNodes].find((n) => n.nodeType === 3 && n.data.trim()) ?? li.firstChild;
			const r = document.createRange();
			r.selectNodeContents(t);
			const fl = r.getClientRects()[0];
			const m = window.__guideDot.markerBox(li, { left: fl.left, top: fl.top, width: fl.width, height: fl.height });
			return { cx: m.left + m.width / 2, cy: m.top + m.height / 2, left: li.getBoundingClientRect().left, top: fl.top, height: fl.height, sx: window.scrollX, sy: window.scrollY };
		}, b.id);
		const clip = { x: Math.max(0, Math.floor(at.left - 80)), y: Math.max(0, Math.floor(at.top - 4)), width: 80, height: Math.ceil(at.height + 8) };
		const shot = documentClip ? { ...clip, x: clip.x + at.sx, y: clip.y + at.sy } : clip;
		const shown = await page.screenshot({ clip: shot });
		await page.addStyleTag({ content: `[data-dot="${b.id}"]::marker { color: transparent !important; }` });
		const hidden = await page.screenshot({ clip: shot });
		await page.evaluate(() => document.head.lastElementChild.remove());
		const dot = inkCenter(shown, hidden, clip);
		if (!dot) {
			out.push(`"${b.text}": no dot painted`);
			continue;
		}
		const miss = Math.hypot(at.cx - dot.x, at.cy - dot.y);
		if (miss > boundAt(scale)) out.push(`at scale ${scale}, "${b.text}": ring center ${miss.toFixed(1)} px from the dot (dx ${(at.cx - dot.x).toFixed(1)}, dy ${(at.cy - dot.y).toFixed(1)})`);
	}
	return out;
}

const ENGINES = [
	{ name: 'chromium', launch: () => require('puppeteer').launch({ headless: 'new', executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] }), puppeteer: true },
	{ name: 'webkit', launch: () => require(playwrightPath()).webkit.launch() },
	{ name: 'firefox', launch: () => require(playwrightPath()).firefox.launch() },
];

for (const engine of ENGINES) {
	test(`${engine.name}: the Guide's bullet ring is centered on the dot the engine paints`, { timeout: 180_000 }, async () => {
		if (engine.name !== 'chromium') {
			assert.ok(playwrightPath(), `${engine.name} needs Playwright: set LATTICE_PLAYWRIGHT=$PWD/docs/node_modules/playwright`);
			assert.equal(pwError, null, `${engine.name} could not be installed: ${pwError}`);
		}
		const browser = await engine.launch();
		try {
			for (const deck of decks) {
				const page = await browser.newPage();
				if (engine.puppeteer) await page.setViewport({ width: 1440, height: 900 });
				else await page.setViewportSize({ width: 1440, height: 900 });
				for (const scale of SCALES) {
					await page.goto(pathToFileURL(deck.file).href);
					await page.evaluate(() => document.fonts.ready);
					const found = await misses(page, !!engine.puppeteer, scale);
					assert.deepEqual(found, [], `${engine.name}, ${deck.palette}: ${found.length} rings off their dot:\n  ${found.join('\n  ')}`);
				}
				await page.close();
			}
		} finally {
			await browser.close();
		}
	});
}
