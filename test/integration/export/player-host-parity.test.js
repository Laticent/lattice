/**
 * Integration: HOST PARITY for the self-contained player's packer
 * (engineering/decisions/2026-10-16-player-as-library-audit.md §10, §11).
 *
 * The CLI (`--player`) and the Studio (Webpage export) used to pack one document two ways: the
 * prune orchestration was written twice by hand, the Studio never subset its fonts, and the
 * Studio's bundle re-printed the transport kernels the player inlines with `.toString()`, so its
 * player script and CSP hash differed from the CLI's. This file pins the opposite:
 *
 *   1. A GOLDEN that fires every packer stage — glyph subsetting, the font prune, the identical-file
 *      font merge, the picture hoist, the CSS prune and its computed-style gate — on the fixture in
 *      test/fixtures/player-stages. The SHA was blessed on the code BEFORE the orchestration moved
 *      (2026-10-16, a8a5707+c0231d5), with the CLI's own prune extracted verbatim from feybon.js,
 *      so the move is proven byte-neutral. The frozen-artifact golden in
 *      test/unit/export/html-player.test.js reaches none of these stages.
 *   2. The SAME bytes from the Studio host: the Studio's real modules (player-caps-browser.ts,
 *      player-prune-browser.ts, the bundled player core and prune kernel) run in Chromium on the
 *      same input and must produce the golden SHA.
 *
 * What it does not cover, stated so a green run is not over-read: the two hosts' FRONT ENDS. The
 * CLI renders a deck to `docHtml` in its own Chromium page and the Studio renders it in the
 * author's browser, and those documents differ; the packer is at parity, the renderers are not.
 * Determinism holds within one engine (the prune keeps what THAT engine matches), so this asserts
 * Chromium only.
 *
 * Re-bless ONLY with a deliberate packer change, in the same commit, saying why.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const { buildPlayerHtml } = require(path.join(ROOT, 'lib', 'export', 'html-player.js'));
const { prunePlayerHtml } = require(path.join(ROOT, 'lib', 'export', 'player-prune.js'));
const { playerStagesFixture } = require(path.join(ROOT, 'test', 'fixtures', 'player-stages', 'fixture.js'));

// Blessed 2026-10-16 on the pre-move code. Every stage fired: 2 pictures hoisted (13,017 bytes),
// fonts subset (34,016 bytes), 5/433 rules kept (60,018 bytes), 3/4 faces kept, 1 merged.
// Re-blessed 2026-10-17 for canonical attribute order (player-core.mjs `sortAttributes`, §11.9):
// diffed against the old SHA's output, the five <section> tags carry the same attributes in name
// order and nothing else moved; the length is unchanged. Both hosts give the new SHA.
// Re-blessed 2026-10-26 for #1501: the player runtime finds its slide and frame lists under its own
// #lp-stage (two declarations and their comment), so the inlined script grows 421 bytes and the CSP
// `script-src` hash moves with it. Both hosts produce the new SHA, so parity holds.
// Re-blessed again 2026-10-26 on the merge of that change with the fonts policy (#2904): the Read view's
// font stacks end in 'Noto Color Emoji' (101,890 -> +421 bytes of #1501 = 102,311). Both hosts agree.
// Re-blessed 2026-11-09 for the step cursor (engineering/decisions/2026-11-09-steps-as-a-behavior.md): the player
// inlines stepMove, stepEnter, applyStepAt and stepsOfSection and paints the step in render(), so the script grows
// 3,882 bytes (102,311 -> 106,193) and the CSP `script-src` hash moves with it. The fixture has no stepping slide,
// so the CSS prune keeps no step rules and no markup moved. Both hosts produce the new SHA, so parity holds.
// Then +522 more (106,715) the same day for the red team's fixes: print rests every stepping slide, and the live
// region names the step. Script only; both hosts agree.
// Then +199 (106,914) for the owner's D2: a jump onto a build starts it at step 0 (`createTransport` gains `jumpStep`,
// `stepEnter` gains its 'jump' arm) and narration moves with `go(i, true)`. Script only; both hosts agree.
// Then +262 (107,176) for the adversarial pass on D1/D2 (2026-11-10): Play rests the shown slide first, so a build at
// step 0 is never read aloud hidden, and `stepEnter` refuses an unknown direction. Script only; both hosts agree.
// Re-blessed 2026-11-10 for the `typography:` sets (#3095): the player CSS gains one Read-view rule per type
// set (`articleTypographyCss`) and the Read view's four font stacks read var(--font-display / --font-body)
// with the old stacks as fallbacks — CSS only, +863 bytes (102,311 -> 103,174). Both hosts give the new SHA.
// Rebased on the step cursor above: the same +863 bytes of CSS on its 107,176, so 108,039. Both hosts agree.
// Re-blessed 2026-11-11 (the slide-metadata record, step 2, rebased on both above): the notes-hide rule also hides the
// reader-note channel, `aside.feybon-notes,aside.feybon-reader{display:none!important}` (the rule as it read then; 108,039 -> +21 bytes = 108,060). Both hosts agree.
// Re-blessed 2026-11-17 (#3259): the present stage measures a swipe from the press to the LAST pointermove, not to
// the pointerup's own point, which Mobile Safari reported as (0, 0) on every touch (iOS 26.5 simulator, platform suite
// run 44013499171), so a tap could turn the slide. Script only: one pointermove listener and two variables
// (108,060 -> +483 bytes = 108,543). Both hosts agree.
// Re-blessed 2026-11-20 for the light cover (`cover-layout: light` → `cover-light`, lib/core/resolve-cover-layout.js): the
// player script's `pinsOpposite` also leaves a `cover-light` slide alone on a toggle, so a light cover is not
// restamped with the deck's dark class. Script only, `||el.classList.contains('cover-light')`
// (108,543 -> +38 bytes = 108,581); the fixture has no cover-light slide, so its rendering is unchanged. Both hosts agree.
// Re-blessed 2026-11-20 (four notes, engineering/decisions/2026-11-20-four-notes.md): the reader note became the
// handout, so the notes-hide rule reads `aside.feybon-notes,aside.feybon-handout{…}`, and the Read article gains its
// `.lp-handout` rule set, where each slide's handout now prints. CSS only (+223 bytes). Both
// hosts give the new SHA.
// Re-blessed 2026-11-20 (#3304, the screen canvas): the player's JS-path frame and slide rules read the canvas from
// --lp-cw/--lp-ch/--lp-cwn with the export's canvas as the fallback, and fit()/fitRead() pick it with lpCanvas, which
// carries lib/core/screen-canvas.mjs `screenCanvas` as text and stamps --_sec-1cqi on a switch (108,543 -> +2,184 bytes
// = 110,727; the CSP `script-src` hash moves with the script). The fixture is not 4K, so its canvas is unchanged at run
// time. Both hosts produce the new SHA, so parity holds.
// other's bytes), measured on the merged tree. Both hosts produce it.
// Merged again 2026-11-21 with the four notes (main): 108,804 + 2,184 (#3304) = 110,988 bytes, measured on the merged
// tree. Both hosts produce it.
// Re-blessed 2026-11-30 (#3670, the symbols fallback): the player chrome's and Read article's font stacks name
// 'Feybon Symbols', 'Feybon Symbols Mono' and 'Noto Color Emoji' before the system fonts (110,988 -> +675 = 111,663
// bytes; CSS text only). Measured on #3670 merged with main 9615a0e3. Both hosts produce it.
// Re-blessed 2026-12-02 (#3756, the value-word renames): the inlined engine CSS names the new classes (`full-bleed`,
// `lead`, `thick`, …), 111,663 -> +6 = 111,669 bytes; selector text only, no declaration changed. Both hosts produce it.
// Re-blessed 2026-12-05 (#3562, the THEME 1.0 names): a comment in the inlined player script names the renamed ink,
// `--on-dark-secondary` -> `--on-bg-inverse-secondary`, 111,669 -> +6 = 111,675 bytes; comment text only, no code or CSS
// moved (diffed against main's output). Both hosts produce it.
// Re-blessed 2026-12-15 (#4137, the fullscreen guard): the player hides its fullscreen button where the document may not
// go fullscreen (`document.fullscreenEnabled === false`, WebKit in the --lenses frame). 111,675 -> +221 = 111,896 bytes:
// the script's CSP hash, a 4-line comment and the one `canFullscreen` expression, nothing else (diffed against main's
// output). Both hosts produce it.
// Re-blessed 2026-12-15 (#4238, the shared control layer, lib/ui/README.md; the owner signed off the renders): the player
// chrome takes the Studio's look from the layer's button and bar chunks (tokens inlined) and drops its own look rules and hex
// fallbacks; its bar, buttons and nav arrows gain `class="lx-ctl"` hooks. 111,896 -> +2,645 = 114,541 bytes, measured on
// #4238 merged with main c8468f7 (with #4137). Both hosts produce it.
// Re-blessed 2026-12-15 (#4063, the View picker in the player's bar), on top of #4238: 114,541 -> +11,327 = 125,868 bytes,
// both hosts, the same +11,327 the frozen golden in test/unit/export/html-player.test.js moved, diffed against main's
// output. The bar reorders and gains the progress line, the chrome CSS gains the layer's menu chunk and the View and
// progress rules, and the script gains the progress fill and tap, the View menu and the focused-button key guard, and the bar icons and the View pill take the Studio's lucide shapes. No packer stage changed.
// Re-blessed 2026-12-22, two changes merged (#4403 with main): the motion cleanup (#4441, engineering/motion.md rule 7;
// the owner signed off the live players), where `.lx-ctl` names its transition properties instead of `transition: all`
// (+107 bytes), and the vocabulary rename (#4403), where the stages fixture's deck names its colors with `palette:
// indaco` and the player embeds the deck's source as base64 (+4 bytes). 125,868 -> 125,979 bytes, both hosts. No
// packer stage changed.
// Re-blessed 2026-12-23 (the player takes the house curves, engineering/motion.md §3): --ctl-ease is --ease-out's
// value, and the progress line moves on a new --ctl-ease-move, --ease-in-out's (rule 1). 125,979 -> 125,984 bytes,
// both hosts. No packer stage changed.
// Re-blessed 2026-12-24 (#4352, safe deck links): the player opens a slide's link by the one rule every surface uses
// (lib/core/link-open.mjs, with content-policy.js `linkHrefKind` carried as its source text) instead of its own
// https-only handler: a web link in a new tab with no opener or referrer for every click and modifier, mail and phone
// links to the browser, a slide link moving the deck. 125,984 -> 129,457 (+3,473): the script +3,293 (the rule, its
// comment and the slide lookup, diffed against main's output) and the two subset fonts +180 (subset to the page's
// characters, player-fonts.js: the script brings one character main's page never had, `$`, one glyph in each). The first run of this test on #4352 caught the hosts apart (CLI
// 129,457, Studio 129,241): the bundle reprinted `linkHrefKind`, so tools/build-player-core.js now carries such a rule
// as the text Node returns, as it already did for the inlined kernels. Both hosts, the same bytes.
// Re-blessed 2026-12-25 (#4223, the Feybon rename): 129,457 -> 129,392 (-65), both hosts, diffed against main's output.
// Every change is the product's name: the slide, pagination, notes and trimmed data attributes, the symbol fonts'
// family names, the embedded-fonts and document ids, the lens events, the document's MIME type, the link helpers'
// prefix, and the embedded source's format and engine fields (-4 in base64). Each new name is one byte shorter. The
// subset fonts are byte-identical, the script-src hash moves with the script's text, and no packer stage changed.
// Re-blessed 2026-12-28 for Safari's text enlarging on an iPhone (#4699): 129,392 -> 129,449 (+57), both hosts. The page gains
// one CSS rule, `html{-webkit-text-size-adjust:100%;text-size-adjust:100%}`; without it the output is main's, byte for byte.
const GOLDEN_SHA = '21b77e603318d43b38e1a8516fd132c4b465fc27d6f7de4c31f0ec49b114adb1';
const GOLDEN_BYTES = 129449;

const sha = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

let puppeteer;
let browser;
before(async () => {
	puppeteer = require('puppeteer');
	const opts = { headless: 'new', args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] };
	if (process.env.CHROME_PATH) opts.executablePath = process.env.CHROME_PATH;
	browser = await puppeteer.launch(opts);
});
after(async () => {
	await browser?.close();
});

/** The CLI host's page capability, as feybon.js builds it, on the shared browser. */
const cliPage = async (html) => {
	const page = await browser.newPage();
	await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 60000 });
	return { run: (probe, arg) => page.evaluate(probe, arg), close: () => page.close() };
};

test('the CLI host packs the stages fixture to the golden bytes, every stage firing', async () => {
	const { html, report } = await buildPlayerHtml(playerStagesFixture());
	assert.equal(report.subsetApplied, true, 'glyph subsetting fired');
	assert.equal(report.assetsHoisted, 2, 'both repeated pictures were stored once');
	const pr = await prunePlayerHtml(html, cliPage);
	assert.equal(pr.applied, true);
	assert.equal(pr.gateFailed, false, 'the computed-style gate passed');
	assert.equal(pr.keptRules, 5, 'the CSS prune kept only the used rules');
	assert.equal(pr.fontApplied, true, 'the font prune fired');
	assert.equal(pr.fontsMerged, 1, 'the identical-file merge fired');
	assert.equal(pr.html.length, GOLDEN_BYTES);
	assert.equal(sha(pr.html), GOLDEN_SHA, 'the packer moved a byte: re-bless only with a deliberate change');
});

test('the Studio host packs the same input to the same bytes, in Chromium', async (t) => {
	const esbuild = require('esbuild');
	const generated = ['player-core.generated.js', 'player-prune.generated.js', 'player-fonts.generated.js'].map((f) => path.join(ROOT, 'docs', 'src', 'playground', f));
	if (generated.some((f) => !fs.existsSync(f))) {
		// Built by `npm run build`, which CI's integration job runs first. Say so rather than pass.
		assert.fail(`missing ${generated.filter((f) => !fs.existsSync(f)).join(', ')}: run \`npm run build\``);
	}
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-host-parity-'));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	// The entry wires the Studio's own modules exactly as share-export.ts does.
	const entry = path.join(dir, 'entry.ts');
	fs.writeFileSync(
		entry,
		`import * as core from '@/playground/player-core.generated.js';
import { sanitizeSlideHtml } from '@/lib/sanitize-slide-html.js';
import { browserPlayerCaps } from '@/components/studio/player-caps-browser';
import { prunePlayerInBrowser } from '@/components/studio/player-prune-browser';
// The Studio runs this job in its font-subset worker (a page with the site's policy refuses its woff2 codec); this page
// has no policy, so the same job runs here, and the worker's message plumbing is the e2e's to drive.
import { subsetPlayer } from '@/components/studio/export/font-subset-jobs.js';
export async function pack(data) {
	const caps = browserPlayerCaps({ sanitize: sanitizeSlideHtml, subsetFonts: subsetPlayer });
	const { html, report } = await core.assemblePlayer(data, caps);
	const pr = await prunePlayerInBrowser(html);
	return { html: pr.applied ? pr.html : html, report, pr: { ...pr, html: undefined } };
}
`,
	);
	const WASM_PATH = '/harfbuzz-subset.wasm';
	const bundle = await esbuild.build({
		entryPoints: [entry],
		bundle: true,
		format: 'iife',
		globalName: 'Studio',
		platform: 'browser',
		write: false,
		logLevel: 'error',
		alias: { '@': path.join(ROOT, 'docs', 'src') },
		nodePaths: [path.join(ROOT, 'node_modules')],
		tsconfigRaw: '{}',
		// Vite's `?url` import: the page fetches the wasm from this test's server instead.
		plugins: [
			{
				name: 'vite-url',
				setup(b) {
					b.onResolve({ filter: /\?url$/ }, (a) => ({ path: a.path, namespace: 'vite-url' }));
					b.onLoad({ filter: /.*/, namespace: 'vite-url' }, () => ({ contents: `export default ${JSON.stringify(WASM_PATH)};`, loader: 'js' }));
				},
			},
		],
	});
	const wasm = fs.readFileSync(require.resolve('harfbuzzjs/dist/harfbuzz-subset.wasm'));
	// A real http origin: `crypto.subtle` (the sha256 cap) exists only in a secure context.
	const server = http.createServer((req, res) => {
		if (req.url === WASM_PATH) {
			res.setHeader('content-type', 'application/wasm');
			return res.end(wasm);
		}
		res.setHeader('content-type', 'text/html');
		res.end('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>');
	});
	await new Promise((r) => server.listen(0, '127.0.0.1', r));
	t.after(() => server.close());
	const page = await browser.newPage();
	t.after(() => page.close());
	await page.goto(`http://127.0.0.1:${server.address().port}/`);
	await page.addScriptTag({ content: bundle.outputFiles[0].text });
	const out = await page.evaluate((data) => Studio.pack(data), playerStagesFixture());
	assert.equal(out.report.subsetApplied, true, 'the Studio subsets its fonts now, as the CLI does');
	assert.equal(out.pr.applied, true);
	assert.equal(out.pr.gateFailed, false);
	assert.equal(out.html.length, GOLDEN_BYTES);
	assert.equal(sha(out.html), GOLDEN_SHA, 'the Studio host packed the same input to different bytes than the CLI');
});
