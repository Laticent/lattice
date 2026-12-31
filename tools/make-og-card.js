#!/usr/bin/env node
/**
 * Rasterize the site's social card (og:image) into docs/public/og/feybon.png.
 *
 * It is the image a link preview shows when someone shares a feybon.com URL (#3207).
 *
 * WHY A RASTER. Link unfurlers (Slack, LinkedIn, X, iMessage, Discord) mostly refuse SVG and
 * some refuse WebP, so the card is a PNG at the 1200×630 size every one of them accepts.
 *
 * WHAT IS ON IT. Nothing invented: the brand lockup (design/logo/svg/feybon-lockup-on-light.svg), the
 * landing page's own promise, and three slides the real engine renders here, in cuoio, the
 * palette the home page opens in, so the card is on brand with the page it previews. In front,
 * the hero's waterfall (HeroWalkthrough.tsx: the same figures and the applied headline); behind
 * it, two of the close's room slides, read from their exemplar decks with their header and footer
 * kept (close-slides.ts). The light variant throughout: a link preview sits on a chat or feed
 * surface we do not control, and the cream card reads on both a light and a dark one.
 *
 * Committed, like the PWA icons, with a hash inside (sourceHash). A unit test fails when the lockup, a
 * font, an exemplar slide it uses or the text and layout in this file changes and the card does not. The
 * hash can't see the home page, the engine or the palette: re-run by hand after a change to the promise,
 * the hero's figures or how cuoio renders. It renders through the built CLI, so build first:
 *
 *   npm run build && node tools/make-og-card.js
 *
 * Chromium resolution mirrors tools/lib/resolve-chrome.js: CHROME_PATH env wins, then the puppeteer
 * cache. --no-sandbox because the sandbox container runs as root.
 */

const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const puppeteer = require('puppeteer');
const { resolveChrome } = require('./lib/resolve-chrome');
const { writtenSlides } = require('./lib/lente-views.mjs');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'public', 'og', 'feybon.png');
const LOCKUP = path.join(ROOT, 'design', 'logo', 'svg', 'feybon-lockup-on-light.svg');
const FONTS = path.join(ROOT, 'docs', 'src', 'playground', 'fonts');
const CLI = path.join(ROOT, 'dist', 'feybon.js');

// The brand surfaces the mark's halos are cut from (tools/make-pwa-icons.js), and the site's
// light-mode ink: fixed, not themeable, because this is one image for every palette.
const CREAM = '#FAF7F2';
const INK = '#1F1A14';
const MUTED = '#5C5247';
const RULE = '#E6DED2';
const ACCENT = '#7A5A10'; // cuoio's --brand-accent, the close's glow

// The three slides: left, right, then the center one, which paints last. Laid out as the home
// page's close lays out its screens (landing.css .cl-stage, its phone spacing so the fan fits beside
// the copy): the center whole and in front, the two sides turned in and smaller, over the accent
// glow. Not dimmed: the close's scrim reads as depth on its dark stage and as gray on this cream. The hero's waterfall is the center; a lecture and a donor report are the rooms
// beside it. An exemplar pick is a deck and a slide number, as in close-slides.ts.
const SLIDES = [
	{ deck: 'academic/lecture', n: 6 },
	{ deck: 'nonprofit/impact-annual-report', n: 3 },
	{
		front: 'header: "Board update"',
		body: [
			'<!-- @meta{layout=waterfall} -->',
			'',
			'## Revenue grew 22%, led by new customers.',
			'',
			'- Last year `$12.0M`',
			'- New customers `+$3.1M`',
			'- Price `+$0.8M`',
			'- Churn `-$1.2M`',
			'- Currency `-$0.1M`',
			'- This year `$14.6M`',
		].join('\n'),
	},
];

/** One slide's deck in cuoio, light: an exemplar slide keeps its deck's header and footer. */
function slideDeck(s) {
	let front = s.front;
	let body = s.body;
	if (s.deck) {
		// Repo-committed text (LF by .gitattributes); the fold is belt and braces, as in skill-index.js.
		const text = fs.readFileSync(path.join(ROOT, 'exemplars', `${s.deck}.md`), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
		const m = text.match(/^---\n([\s\S]*?)\n---\n/);
		if (!m) throw new Error(`og card: ${s.deck}.md has no front matter`);
		body = writtenSlides(text)[s.n - 1];
		if (!body?.includes('@meta{layout=')) throw new Error(`og card: ${s.deck}.md has no slide ${s.n}`);
		front = m[1].split('\n').filter((l) => /^(header|footer):/.test(l)).join('\n');
	}
	return `---\nmarp: true\npalette: cuoio\ncolor-mode: light\n${front}\n---\n\n${body.trim()}\n`;
}

/** Render each slide to a PNG with the real engine; returns the files, back to front. */
function renderSlides() {
	if (!fs.existsSync(CLI)) throw new Error('og card: dist/feybon.js is missing; run npm run build first');
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'og-card-'));
	return SLIDES.map((s, i) => {
		const md = path.join(dir, `s${i}.md`);
		fs.writeFileSync(md, slideDeck(s));
		execFileSync(process.execPath, [CLI, md, path.join(dir, `s${i}.png`)], { stdio: 'pipe' });
		return path.join(dir, `s${i}.001.png`);
	});
}

const WIDTH = 1200;
const HEIGHT = 630;

const dataUrl = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;

function html(pngs) {
	const font = (name, file, weight, style = 'normal') =>
		`@font-face{font-family:'${name}';src:url(${dataUrl(path.join(FONTS, file), 'font/woff2')}) format('woff2');font-weight:${weight};font-style:${style}}`;
	const slides = pngs.map((f, i) => `<div class="s s${i}"><img src="${dataUrl(f, 'image/png')}" alt=""></div>`).join('');
	const lockup = fs.readFileSync(LOCKUP, 'utf8').replace('<svg ', '<svg class="lockup" ');
	return `<!doctype html><html><head><meta charset="utf-8"><style>
${font('Playfair Display', 'playfair-display-700.woff2', 700)}
${font('Outfit', 'outfit-400.woff2', 400)}
${font('Outfit', 'outfit-500.woff2', 500)}
*{box-sizing:border-box}
html,body{margin:0;width:${WIDTH}px;height:${HEIGHT}px;background:${CREAM};overflow:hidden}
.card{position:relative;width:100%;height:100%;display:grid;grid-template-columns:560px 1fr}
.copy{position:relative;z-index:1;padding:52px 0 48px 64px;display:flex;flex-direction:column;gap:22px}
/* The lockup's own clear space hangs outside the text, so the symbol lines up with the text's left edge. */
.lockup{height:69px;width:auto;display:block;align-self:flex-start;margin:-6px 0 0 -8.3px}
h1{font:700 60px/1.05 'Playfair Display',serif;color:${INK};letter-spacing:-0.015em;margin:auto 0 0}
p{font:400 28px/1.35 'Outfit',sans-serif;color:${MUTED};margin:0;max-width:26ch}
.url{font:500 22px/1 'Outfit',sans-serif;color:${INK};letter-spacing:0.02em;padding-top:18px;border-top:1px solid ${RULE};margin-top:8px}
.stack{position:relative;perspective:1400px}
.glow{position:absolute;left:-40px;right:-120px;top:40px;bottom:40px;background:radial-gradient(closest-side,color-mix(in srgb,${ACCENT} 55%,transparent),transparent 80%)}
.s{position:absolute;left:146px;top:186px;width:450px;border-radius:8px;overflow:hidden;box-shadow:0 1px 0 rgba(31,26,20,.08),0 22px 48px -12px rgba(31,26,20,.45)}
.s img{display:block;width:100%;height:auto}
.s0{transform:translateX(-42%) rotateY(24deg) scale(.74)}
.s1{transform:translateX(42%) rotateY(-24deg) scale(.74)}
</style></head><body><div class="card">
<div class="copy">${lockup}<h1>You tell the story.<br>The room gets it.</h1><p>Write what you mean, like a memo. Feybon designs each slide as you go.</p><div class="url">feybon.com</div></div>
<div class="stack"><div class="glow"></div>${slides}</div>
</div></body></html>`;
}

/** The card's own inputs as one hash: this page with its fonts and lockup, and each slide's deck. Not the
 *  engine or the palette that render those decks. */
const sourceHash = () => crypto.createHash('sha256').update([html([]), ...SLIDES.map(slideDeck)].join('\0')).digest('hex');

const KEY = 'feybon-sources';
/** The PNG with `sourceHash()` written into it, so a test can tell a stale card without rendering one. */
function stamp(png) {
	const body = Buffer.from(`tEXt${KEY}\0${sourceHash()}`, 'latin1');
	const chunk = Buffer.alloc(body.length + 8);
	chunk.writeUInt32BE(body.length - 4, 0);
	body.copy(chunk, 4);
	chunk.writeUInt32BE(zlib.crc32(body), body.length + 4);
	const end = png.length - 12; // the closing IEND chunk is always 12 bytes
	return Buffer.concat([png.subarray(0, end), chunk, png.subarray(end)]);
}
/** The hash a card carries, or null. */
function stampOf(png) {
	const at = png.indexOf(`tEXt${KEY}\0`, 0, 'latin1');
	return at < 0 ? null : png.toString('latin1', at + 5 + KEY.length, at + 69 + KEY.length);
}

async function main() {
	fs.mkdirSync(path.dirname(OUT), { recursive: true });
	const pngs = renderSlides();
	const browser = await puppeteer.launch({
		executablePath: resolveChrome(),
		headless: true,
		args: ['--no-sandbox', '--disable-setuid-sandbox'],
	});
	try {
		const page = await browser.newPage();
		await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
		await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 });
		await page.setContent(html(pngs), { waitUntil: 'load' });
		await page.evaluate(() => document.fonts.ready);
		fs.writeFileSync(OUT, stamp(Buffer.from(await page.screenshot({ clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } }))));
	} finally {
		await browser.close();
	}
	console.log(`og card → ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
}

module.exports = { OUT, sourceHash, stampOf };

if (require.main === module)
	main().catch((err) => {
		console.error(err);
		process.exit(1);
	});
