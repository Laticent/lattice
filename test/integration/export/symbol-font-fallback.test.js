/**
 * Integration: a symbol no text face carries draws from Lattice Symbols, never from the machine's fonts.
 *
 * Before the fallback, Chrome took `→ ≥ ① ⌘` from whatever the build machine had installed, so the same deck
 * exported a different PDF on each host (examples/speech-symbols drifted 2.10% from its golden). The oracle is
 * Chrome's own report: CDP `CSS.getPlatformFontsForNode` on each symbol's element must list only fonts the page
 * itself supplies (`isCustomFont`). CJK is left to the system font by the owner's call, so no bundled symbol source may
 * draw its element. Which font does draw it depends on the machine (a system CJK face, or a page face's missing-glyph
 * box on a runner with none), so the test asserts only what the bundle controls (#32). A deck with no symbol must
 * embed none of the font.
 * FALSIFIABLE: drop `'Lattice Symbols'` from the font stacks (lib/base/base.tokens.css) and the arrow's element
 * reports a system font.
 * Slow tier: two CLI renders, one Chromium launch.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const puppeteer = require('puppeteer');
const { launchOrExplain } = require('../../helpers/chrome.js');
const { SYMBOL_SLICES } = require('../../../lib/fonts/glyph-coverage.generated.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const CLI = path.join(ROOT, 'lattice.js');

const SYMBOLS = ['→', '≥', '①', '⌘', 'Δ', '✓', '∈', '◎'];
const DECK = ['---', 'palette: indaco', '---', '', '## Symbols', '',
	...SYMBOLS.map((s, i) => `<p id="s${i}">Step ${s} next</p>`), '',
	'<p id="mono"><code>a → b └─ c</code></p>', '',
	'<p id="cjk">状態</p>', ''].join('\n');
const CHIP = ['---', 'palette: a11y-deuteranopia', '---', '', '## Status', '', '<span class="chart-status" data-s="live">Live</span>', ''].join('\n');
const PLAIN = ['---', 'palette: indaco', '---', '', '## Plain', '', 'A café in Zürich, 12 €.', ''].join('\n');

function render(dir, name, src) {
	fs.writeFileSync(path.join(dir, `${name}.md`), src);
	const out = path.join(dir, `${name}.html`);
	const r = spawnSync(process.execPath, [CLI, path.join(dir, `${name}.md`), out], { cwd: ROOT, encoding: 'utf8', timeout: 180000 });
	assert.equal(r.status, 0, `CLI failed: ${r.stderr}`);
	return out;
}

describe('symbol-font-fallback', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-symbols-'));
	let browser;
	let page;
	let cdp;
	let html;
	let plain;
	let chip;
	before(async () => {
		html = render(dir, 'deck', DECK);
		plain = render(dir, 'plain', PLAIN);
		chip = render(dir, 'chip', CHIP);
		browser = await launchOrExplain(puppeteer, { headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
		page = await browser.newPage();
		await page.goto(`file://${html}`, { waitUntil: 'load' });
		await page.evaluate(() => document.fonts.ready);
		cdp = await page.createCDPSession();
		await cdp.send('DOM.enable');
		await cdp.send('CSS.enable');
	});
	after(async () => {
		await browser?.close();
		fs.rmSync(dir, { recursive: true, force: true });
	});

	/** Chrome's own list of the fonts that drew an element's text: `[{ familyName, isCustomFont, glyphCount }]`. */
	async function fontsOf(selector) {
		const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
		const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
		assert.ok(nodeId, `no element ${selector}`);
		return (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts;
	}

	test('every symbol, in prose and in code, draws from a font the page supplies', async () => {
		for (const sel of [...SYMBOLS.map((_, i) => `#s${i}`), '#mono code']) {
			const fonts = await fontsOf(sel);
			const system = fonts.filter((f) => !f.isCustomFont).map((f) => f.familyName);
			assert.deepEqual(system, [], `${sel} drew from system fonts: ${system.join(', ')}`);
		}
	});

	test('CJK draws from no bundled symbol source, as decided', async () => {
		// CDP names the font file's own family, so a slice reports its source (Inter, Noto Sans Math, …).
		const sources = new Set(SYMBOL_SLICES.map((s) => s.source));
		const fonts = await fontsOf('#cjk');
		assert.ok(fonts.length > 0, 'Chrome reported no font for the CJK element');
		const bundled = fonts.filter((f) => sources.has(f.familyName)).map((f) => f.familyName);
		assert.deepEqual(bundled, [], `CJK drew from a bundled symbol source: ${JSON.stringify(fonts)}`);
	});

	test('the export embeds only the slices the deck draws, and a plain deck none', () => {
		const faces = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/@font-face\{font-family:'Lattice Symbols( Mono)?'[^}]*unicode-range:([^;]+);/g)].map((m) => m[2]);
		assert.equal(faces(html).length, 3, 'the symbol deck draws from the Inter, math and mono slices');
		assert.deepEqual(faces(plain), [], 'a deck with no symbol embeds no slice');
		// The a11y theme's status chip draws ✓ from the shipped sheet (`content: "\2713"`): its slice must ride along.
		assert.ok(faces(chip).some((r) => r.split(', ').includes('U+2713')), `the chip deck lacks the ✓ slice: ${faces(chip).join(' | ')}`);
	});
});
