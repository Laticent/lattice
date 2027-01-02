/**
 * Run studio-probe.js, photo-probe.js and panes-probe.js on Playwright's WebKit (an iPad-sized and an iPhone-sized page), against a docs build
 * already served at STUDIO_URL (default http://localhost:4321, `npm run build:e2e && npm run preview:e2e`).
 * It proves the probe itself before CI spends a macOS job on it: the iOS suite (run.sh) runs the same file
 * in Mobile Safari, where Playwright cannot go.
 *
 *   node scripts/ios-safari/probe.selftest.mjs
 *   PROBE=undo node scripts/ios-safari/probe.selftest.mjs   # the undo probe: edit, WebKit undo command, reload
 *   PROBE=journeys [FAIL_ARM=lost-text] node scripts/ios-safari/probe.selftest.mjs   # the core journeys at iPhone size: decks, import, PDF, full storage, two tabs, reload
 *   PROBE=media-vault node scripts/ios-safari/probe.selftest.mjs    # the Studio's photo move and move-back across two reloads
 *   PROBE=import-quality node scripts/ios-safari/probe.selftest.mjs   # two JPEGs through the Library's JPEG choice, quality read back
 *   PROBE=chat-storage node scripts/ios-safari/probe.selftest.mjs   # chats move to IndexedDB across a reload; the allowance
 *   PROBE=narrated-export node scripts/ios-safari/probe.selftest.mjs   # three narrated Webpage exports under load, fake voice
 *   PROBE=font-cache node scripts/ios-safari/probe.selftest.mjs   # the font cache probe, against font-cache-server.mjs
 *   PROBE=codec-support node scripts/ios-safari/probe.selftest.mjs   # the narration codec probe, in Chromium, WebKit and Firefox
 *   PROBE=present-memory [BASELINE_URL=http://localhost:4341] node scripts/ios-safari/probe.selftest.mjs   # Present on a photo deck
 *   PROBE=present-keepalive node scripts/ios-safari/probe.selftest.mjs   # Present stays awake, immersive tap, captions, Next keeps playing
 *   PROBE=present-fill-stage node scripts/ios-safari/probe.selftest.mjs   # Present's Fill Stage fills the Stage, in one press or by the hint and a tap
 *   PROBE=present-landscape [SHAPES=<label,…>] [NO_TURN=1] node scripts/ios-safari/probe.selftest.mjs   # the 4K photo deck presented sideways: canvas, captions
 *   PROBE=empty-deck [SHOTS=<dir>] node scripts/ios-safari/probe.selftest.mjs   # empty the deck, tap the start grid's canvas, read the caret
 *   PROBE=icon-grid [SHOTS=<dir>] node scripts/ios-safari/probe.selftest.mjs   # the icon grid on a phone: insert from Source, copy from Preview
 *   PROBE=email-form node scripts/ios-safari/probe.selftest.mjs      # the home page's email form, sent to a stand-in under both policies
 *   PROBE=player-charts node scripts/ios-safari/probe.selftest.mjs   # chart cards in an exported player, opened and closed by taps
 *   PROBE=logo-wall node scripts/ios-safari/probe.selftest.mjs   # a logo wall's first paint: never the unpacked grid
 *   PROBE=menu-open node scripts/ios-safari/probe.selftest.mjs   # the ☰ menu opened at first render shows Library and stays open
 *   PROBE=new-deck-keyboard node scripts/ios-safari/probe.selftest.mjs   # its pages and proxy: New deck focuses Compose in the tap (no keyboard here)
 *   PROBE=gallery-memory [BASELINE_URL=http://localhost:4341] node scripts/ios-safari/probe.selftest.mjs   # Add slide reopens rewrite no kept frame
 *   PROBE=playground-scroll [ENGINE=chromium] [TRIALS=10] node scripts/ios-safari/probe.selftest.mjs   # the preview keeps a scroll across a window move
 *   ONLY=compose-probe.js FAIL_ARM=keep-decks node scripts/ios-safari/probe.selftest.mjs   # a reset that leaves decks behind: the probe must FAIL on the wrong deck
 *   HOLD=<regex> [ONLY=panes-probe.js] [SHAPES=iPad-Safari-width] node scripts/ios-safari/probe.selftest.mjs   # never answer matching requests: a stall report's failing arm
 *   PROBE=compose-place node scripts/ios-safari/probe.selftest.mjs   # Compose opens on the last slide after a phone is turned and turned back
 *   PROBE=reload-tap node scripts/ios-safari/probe.selftest.mjs   # engine-retry's Reload press: a long hold reads as a long press, a tap as a click
 *   PROBE=boot-report node scripts/ios-safari/probe.selftest.mjs   # feybonBootReport names a held Studio island as unhydrated
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { devices, webkit } from '@playwright/test';
import { WIPE_STORAGE } from './wipe-storage.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// The shared editor helper (show-editor.js, `feybonShowDeckEditor`, #2911), sent ahead of every Studio probe as run.mjs sends it.
const SHOW_EDITOR = fs.readFileSync(path.join(here, 'show-editor.js'), 'utf8');
const withEditorHelper = (source) => `${SHOW_EDITOR}\n${source}`;
// The Studio suite's page-side probes, as run.mjs runs them in Mobile Safari: each on a fresh page.
const PROBES = [
	{ file: 'studio-probe.js', fn: 'feybonStudioProbe' },
	{ file: 'photo-probe.js', fn: 'feybonPhotoProbe' },
	{ file: 'panes-probe.js', fn: 'feybonPanesProbe' },
	{ file: 'sheet-focus-probe.js', fn: 'feybonSheetFocusProbe' },
	{ file: 'library-probe.js', fn: 'feybonLibraryProbe' },
	// A first visit: nothing stored, so the Studio opens in Compose (run.mjs passes `seed: false` for it too).
	// It asks its runner for a real tap at the stop that focuses the editor (#3291): `tapRunner` below answers.
	{ file: 'compose-probe.js', fn: 'feybonComposeProbe', fresh: true, taps: true },
].map((p) => ({ ...p, source: withEditorHelper(fs.readFileSync(path.join(here, p.file), 'utf8')) }));
const BASE = process.env.STUDIO_URL || 'http://localhost:4321';
const SEED = fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8');

const shapes = [
	{ label: 'iPad-sized', options: { viewport: { width: 1180, height: 820 } } },
	// iPad Safari asks for the desktop site and reports about 1030 px: the bar folds Coach into "More controls" there.
	{ label: 'iPad-Safari-width', options: { viewport: { width: 1032, height: 1300 } } },
	{ label: 'iPhone-sized', options: { ...devices['iPhone 15 Pro'] } },
];
let failed = 0;
// The email form probe runs in Chromium instead (its block says why).
const browser = process.env.PROBE === 'email-form' ? null : await webkit.launch();
// A probe reaches the page the way run.mjs sends it to Mobile Safari: as WebDriver execute-script does, through the
// automation channel, which the page's CSP does not govern. An inline `addScriptTag` is a page script, and the e2e build's
// strict CSP (scripts/csp.mjs --self-origin, since #4140) refused every one, so every arm threw before its probe ran. The
// CSP itself stays on: studio-probe.js checks that the preview frame refuses inline script.
const inject = (page, source) => page.evaluate(`${source}\n;void 0`);
const UNDO = withEditorHelper(fs.readFileSync(path.join(here, 'undo-probe.js'), 'utf8'));
const report = (label, file, result) => {
	console.log(`${label} ${file}: ${result.ok ? 'PASS' : `FAIL (${result.error})`} at ${result.width}px`);
	for (const s of result.steps) console.log(`  ${s.pass ? 'ok  ' : 'FAIL'} ${s.name}${s.detail ? ` (${s.detail})` : ''}`);
	if (!result.ok) failed++;
};
if (process.env.PROBE === 'font-cache') {
	// The font cache probe, as run.mjs runs it: the control arm on one origin, the warm arm on the other, both served by
	// font-cache-server.mjs (start it first). A PERSISTENT profile: in Playwright's default ephemeral context WebKit keeps
	// no disk cache across preview documents, which would fail the warm arm for a reason Safari does not have.
	const FONT = withEditorHelper(fs.readFileSync(path.join(here, 'font-cache-probe.js'), 'utf8'));
	const origins = { control: process.env.CONTROL_URL || 'http://localhost:4321', warm: process.env.WARM_URL || 'http://localhost:4322' };
	await browser.close();
	for (const { label, options } of shapes) {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'font-cache-'));
		const context = await webkit.launchPersistentContext(dir, options);
		for (const arm of ['control', 'warm']) {
			const page = await context.newPage();
			// The same pages in the same order as run.mjs: the server's blank page first, where the settings are seeded, and
			// `since` stamped before it, so the probe's check that nothing fetched a face before the Studio runs here too.
			const since = Date.now();
			await page.goto(`${origins[arm]}/__probe/blank`, { waitUntil: 'load' });
			await inject(page, SEED);
			await page.goto(`${origins[arm]}/studio/`, { waitUntil: 'domcontentloaded' });
			await inject(page, FONT);
			report(label, `font-cache-probe.js ${arm}`, await page.evaluate(([a, s]) => globalThis.feybonFontCacheProbe(a, s), [arm, since]));
			await page.close();
		}
		await context.close();
		fs.rmSync(dir, { recursive: true, force: true });
	}
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'import-quality') {
	// Two JPEGs through the Library's JPEG choice, read back and judged as run.mjs judges them (import-quality.mjs).
	const { inputs, bigInput, judge } = await import('./import-quality.mjs');
	const big = bigInput();
	const IQ = fs.readFileSync(path.join(here, 'import-quality-probe.js'), 'utf8');
	for (const { label, options } of shapes) {
		const context = await browser.newContext(options);
		const page = await context.newPage();
		await page.addInitScript(SEED);
		await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
		const ins = inputs();
		// Evaluated, not a script tag: the Studio's strict policy refuses an injected <script> (#4042).
		const result = await page.evaluate(`${IQ}\nfeybonImportQualityProbe(${JSON.stringify(ins.map(({ name, b64 }) => ({ name, b64 })))}, ${JSON.stringify({ name: big.name, b64: big.b64 })})`);
		report(label, 'import-quality-probe.js', judge(result, ins, big));
		await context.close();
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'media-vault') {
	// The Studio's photo move and move-back, as run.mjs runs them: plant, reload, check the move, reload, check the move-back.
	const MV = fs.readFileSync(path.join(here, 'media-vault-probe.js'), 'utf8');
	for (const { label, options } of shapes) {
		const context = await browser.newContext(options);
		const page = await context.newPage();
		await page.addInitScript(SEED);
		const load = async (reload) => {
			if (reload) await page.reload({ waitUntil: 'domcontentloaded' });
			else await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
			await inject(page, MV);
		};
		await load(false);
		const first = await page.evaluate(() => globalThis.feybonMediaVaultProbe());
		report(label, 'media-vault-probe.js', first);
		if (first.ok) {
			await load(true);
			const second = await page.evaluate((seed) => globalThis.feybonMediaVaultAfterMove(seed), first.seed);
			report(label, 'media-vault-probe.js after the move', second);
			if (second.ok) {
				await load(true);
				report(label, 'media-vault-probe.js after the move-back', await page.evaluate((seed) => globalThis.feybonMediaVaultAfterMoveBack(seed), first.seed));
			}
		}
		await context.close();
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'narrated-export') {
	// The narrated export probe, as run.mjs runs it: store the fake key and cloud voice, a real reload, then the setup,
	// three exports and the totals, each its own call. iPhone-sized only, as the harness runs it.
	const NE = withEditorHelper(fs.readFileSync(path.join(here, 'narrated-export-probe.js'), 'utf8'));
	for (const { label, options } of shapes.filter((s) => s.label === 'iPhone-sized')) {
		const context = await browser.newContext(options);
		const page = await context.newPage();
		await page.addInitScript(SEED);
		await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
		await inject(page, NE);
		const first = await page.evaluate(() => globalThis.feybonNarratedExportSeed());
		report(label, 'narrated-export seed', first);
		if (first.ok) {
			await page.reload({ waitUntil: 'domcontentloaded' });
			await inject(page, NE);
			const setup = await page.evaluate(() => globalThis.feybonNarratedExportSetup());
			report(label, 'narrated-export setup', setup);
			if (setup.ok) for (let n = 1; n <= 3; n++) {
				const started = await page.evaluate((k) => globalThis.feybonNarratedExportRound(k), n);
				report(label, `narrated-export round ${n}`, started);
				if (!started.ok) break;
				const done = await page.evaluate(() => globalThis.feybonNarratedExportAwait());
				report(label, `narrated-export round ${n} file`, done);
				if (!done.ok) break;
			}
			report(label, 'narrated-export finish', await page.evaluate(() => globalThis.feybonNarratedExportFinish()));
		}
		await context.close();
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'chat-storage') {
	// The chat storage probe, as run.mjs runs it: plant the legacy threads, a real reload, then the after-reload half.
	const CHAT = fs.readFileSync(path.join(here, 'chat-storage-probe.js'), 'utf8');
	for (const { label, options } of shapes) {
		const context = await browser.newContext(options);
		const page = await context.newPage();
		await page.addInitScript(SEED);
		await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
		await inject(page, CHAT);
		const first = await page.evaluate(() => globalThis.feybonChatStorageProbe());
		report(label, 'chat-storage-probe.js', first);
		if (first.ok) {
			await page.reload({ waitUntil: 'domcontentloaded' });
			await inject(page, CHAT);
			report(label, 'chat-storage-probe.js after reload', await page.evaluate((seed) => globalThis.feybonChatStorageAfterReload(seed), first.seed));
		}
		await context.close();
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'email-form') {
	// The email form probe (email-form.mjs), the sequence run.mjs runs in Mobile Safari, in CHROMIUM: only it can point a name
	// at this machine with a flag. No proxy, so nothing can leave for the real site. Needs a built docs/dist.
	const { chromium } = await import('@playwright/test');
	const { PAGE, makeCertificate, runEmailForm } = await import('./email-form.mjs');
	const certDir = fs.mkdtempSync(path.join(os.tmpdir(), 'email-form-'));
	makeCertificate(certDir);
	// A free port, so two self-tests can run side by side. Chromium has to know it before the stand-in listens.
	const port = await new Promise((ok) => {
		const probe = net.createServer().listen(0, '127.0.0.1', () => {
			const free = probe.address().port;
			probe.close(() => ok(free));
		});
	});
	const chrome = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-proxy-server', `--host-resolver-rules=MAP buttondown.com:443 127.0.0.1:${port}`] });
	// A session for each way, as run.sh does. EMAIL_FORM_WAY runs one of them.
	for (const way of process.env.EMAIL_FORM_WAY ? [process.env.EMAIL_FORM_WAY] : ['upright', 'sideways']) {
		const context = await chrome.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, ignoreHTTPSErrors: true });
		const first = await context.newPage();
		let page = first;
		let loads = 0;
		const result = await runEmailForm({
			way,
			dist: path.resolve(here, '..', '..', 'dist'),
			certDir,
			port,
			// What safaridriver did after a turn, replayed. EMAIL_FORM_STALE_AT=n leaves the browser on its old page at the nth load;
			// EMAIL_FORM_STUCK_FROM=n leaves the first tab on it from then on, so only a fresh tab gets the page;
			// EMAIL_FORM_STALE_FROM=n leaves every tab: the probe must then stop without pressing anything more.
			go: (url) => {
				const from = (name) => loads >= Number(process.env[name] || Infinity);
				loads++;
				if (loads === Number(process.env.EMAIL_FORM_STALE_AT) || from('EMAIL_FORM_STALE_FROM') || (page === first && from('EMAIL_FORM_STUCK_FROM'))) return undefined;
				return page.goto(url);
			},
			call: (expr) => page.evaluate(`(() => {\n${PAGE}\nreturn ${expr};\n})()`),
			// EMAIL_FORM_LOSE_FIRST=1 drops the first press, as safaridriver does, so the second way is exercised too.
			presses: [
				{ by: 'a touch', press: (at) => (process.env.EMAIL_FORM_LOSE_FIRST === '1' ? undefined : page.touchscreen.tap(at.x, at.y)) },
				{ by: 'a touch', top: true, press: (at) => page.touchscreen.tap(at.x, at.y) },
			],
			here: () => page,
			tabs: () => context.pages(),
			use: (tab) => { page = tab; },
			// The size belongs to a tab here, not to the device. EMAIL_FORM_UPRIGHT_TAB=1 leaves it upright: the probe must say so.
			open: async () => {
				const tab = await context.newPage();
				if (process.env.EMAIL_FORM_UPRIGHT_TAB !== '1') await tab.setViewportSize(page.viewportSize());
				return tab;
			},
			url: () => page.url(),
			title: () => page.title(),
			turn: async () => {
				await page.setViewportSize({ width: 844, height: 390 });
				return 'the viewport size';
			},
		});
		report(`iPhone-sized Chromium, ${way}`, 'email-form.mjs', result);
		await context.close();
	}
	fs.rmSync(certDir, { recursive: true, force: true });
	await chrome.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'player-charts') {
	// The player chart probe (player-charts.mjs), the same sequence run.mjs runs in Mobile Safari, with Playwright's
	// touchscreen for the taps: an iPad-sized and an iPhone-sized page with touch. It exports the two decks itself, as
	// run.sh does, through the real CLI (CHROME_PATH or Puppeteer's Chrome).
	const { execFileSync } = await import('node:child_process');
	const { PLAYER_CHARTS_DECKS, PLAYER_CHARTS_SOURCE, runPlayerCharts } = await import('./player-charts.mjs');
	const root = path.resolve(here, '..', '..', '..');
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'player-charts-'));
	const players = {};
	for (const [key, deck] of Object.entries(PLAYER_CHARTS_DECKS)) {
		players[key] = path.join(dir, `${key}.html`);
		execFileSync(process.execPath, [path.join(root, 'feybon.js'), path.join(root, deck), players[key], '--player', '-q'], { cwd: root, stdio: 'inherit' });
	}
	for (const shape of [{ label: 'iPad-sized', options: { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true } }, shapes.at(-1)]) {
		const context = await browser.newContext(shape.options);
		const page = await context.newPage();
		const result = await runPlayerCharts({
			players: { deck: `file://${players.deck}`, hostile: `file://${players.hostile}`, k4: `file://${players.k4}` },
			go: (url) => page.goto(url),
			// In a function scope of its own, as WebDriver's execute-script runs it, so a second call never redeclares a const.
			call: (expr) => page.evaluate(`(() => {\n${PLAYER_CHARTS_SOURCE}\nreturn ${expr};\n})()`),
			tap: async (x, y) => {
				const t0 = Date.now();
				await page.touchscreen.tap(x, y);
				return Date.now() - t0;
			},
			// Playwright's WebKit has no touch drag, so the swipe is pointer events sent from the page: it proves the
			// sequence, not Safari's gesture (run.mjs sends a real one through safaridriver).
			swipe: (x1, y1, x2, y2) =>
				page.evaluate(
					([a, b, c, d]) => {
						const stage = document.querySelector('#lp-stage');
						const send = (type, x, y) => stage.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 41, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y }));
						send('pointerdown', a, b);
						for (let k = 1; k <= 5; k++) send('pointermove', a + ((c - a) * k) / 5, b + ((d - b) * k) / 5);
						send('pointerup', 0, 0);
					},
					[x1, y1, x2, y2],
				),
		});
		report(shape.label, 'player-charts-probe.js', result);
		await context.close();
	}
	fs.rmSync(dir, { recursive: true, force: true });
	await browser.close();
	process.exit(failed ? 1 : 0);
}

if (process.env.PROBE === 'reload-tap') {
	// engine-retry.mjs's Reload press, judged off-device: the recorder it installs before the press, read by
	// `reloadTapReading`. A starved simulator stretched the tap into a long press, which sends no click (iPhone, run
	// 46108755390). The failing arm holds a synthetic touch for 800 ms on the page clock (#32), with no click; the control
	// is a real tap, which clicks.
	const { TAP_RECORDER, reloadTapReading } = await import('./engine-retry.mjs');
	const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
	const page = await context.newPage();
	await page.route('https://tap.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><button class="nacre-failed__retry" style="width:200px;height:80px">Reload</button>' }));
	const read = async () => reloadTapReading(await page.evaluate(() => window.__engineRetryTap));
	await page.clock.install();
	await page.goto('https://tap.test/');
	await page.evaluate(TAP_RECORDER);
	// Linux WebKit refuses `new Touch`; the recorder reads only the event's type, so a plain Event is the same signal.
	await page.evaluate(() => document.querySelector('button').dispatchEvent(new Event('touchstart', { bubbles: true })));
	await page.clock.runFor(800);
	await page.evaluate(() => document.querySelector('button').dispatchEvent(new Event('touchend', { bubbles: true })));
	const held = await read();
	console.log(`long hold: ${held}`);
	if (!/held \d+ ms and Safari treated it as a long press; no click reached the page/.test(held)) failed++;
	await page.evaluate(TAP_RECORDER);
	await page.touchscreen.tap(100, 40);
	const tapped = await read();
	console.log(`real tap: ${tapped}`);
	if (!/a click reached the page/.test(tapped)) failed++;
	await context.close();
	await browser.close();
	process.exit(failed ? 1 : 0);
}

if (process.env.PROBE === 'boot-report') {
	// studio-probe.js's first-wait message (and engine-retry's trace) carries show-editor.js's `feybonBootReport`. The
	// failing arm holds the Studio island's chunk, the request it never answers being the signal (#32), and the boot line
	// must name that island as unhydrated. The control loads the Studio whole: no island left unhydrated.
	const SHOW = fs.readFileSync(path.join(here, 'show-editor.js'), 'utf8');
	for (const hold of [true, false]) {
		const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1180, height: 820 } });
		const page = await context.newPage();
		let seen;
		const arrived = new Promise((r) => (seen = r));
		if (hold) await page.route('**/_astro/StudioIsland.*.js', () => seen());
		await page.goto(`${BASE}/studio/`, { waitUntil: hold ? 'domcontentloaded' : 'load' });
		if (hold) await arrived;
		else await page.waitForFunction(() => !!window.__feybonRenderMetrics, null, { timeout: 120000 });
		const report = await page.evaluate(`(() => {\n${SHOW}\nreturn feybonBootReport();\n})()`);
		console.log(`${hold ? 'island held' : 'control'}: ${report}`);
		const named = /unhydrated: [^)]*StudioIsland/.test(report);
		if (hold !== named) failed++;
		await context.close();
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}

if (process.env.PROBE === 'codec-support') {
	// The narration codec probe, as run.mjs runs it, in each of Playwright's engines (the iPhone answer needs the Mac's
	// simulator: Linux WebKit decodes with GStreamer, not Apple's media stack).
	const { chromium, firefox } = await import('@playwright/test');
	const { codecChecks } = await import('./codecs.mjs');
	// Suono's Opus encoder and Ogg writer (docs/src/lib/suono/opus.ts), the code the Studio ships, bundled by esbuild into
	// one plain script that puts them on `SuonoOpus`.
	const { buildSync } = await import('esbuild');
	const muxer = buildSync({ entryPoints: [path.join(here, '../../src/lib/suono/opus.ts')], bundle: true, format: 'iife', globalName: 'SuonoOpus', write: false }).outputFiles[0].text;
	const probe = `${muxer}\n${fs.readFileSync(path.join(here, 'codec-probe.js'), 'utf8')}`;
	const dir = path.join(here, 'codec-fixtures');
	const files = fs.readdirSync(dir).sort().map((name) => ({ name, b64: fs.readFileSync(path.join(dir, name)).toString('base64') }));
	await browser.close();
	for (const [name, engine] of Object.entries({ chromium, webkit, firefox })) {
		const b = await engine.launch();
		const page = await b.newPage();
		await page.route('https://codec.test/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>codec</title>' }));
		await page.goto('https://codec.test/');
		const r = await page.evaluate(`${probe}\nfeybonCodecProbe(${JSON.stringify(files)})`);
		for (const [k, v] of Object.entries(r.roundTrip)) console.log(`  ${name} round trip ${k}: ${v.ok ? `${v.kbps} kbps, ${v.extraMs} ms longer` : `NO (${v.error})`}${v.ogg ? `; our Ogg ${v.ogg.ok ? `${v.ogg.extraMs} ms longer, pre-skip ${v.ogg.preSkip}${v.ogg.preSkipReported ? ' reported' : ' default'}` : `NO (${v.ogg.error})`}` : ''}`);
		const steps = codecChecks(r);
		report(name, 'codec-probe.js', { ok: steps.every((s) => s.pass), error: steps.filter((s) => !s.pass).map((s) => s.name).join('; '), width: '-', steps });
		await b.close();
	}
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'present-narration') {
	// The narration probe, as run.mjs runs it, minus the footprint: import the 4K deck, install the stand-in voice, play
	// Present with Guide on, voice on and then off. The voice arm walks to slide NARRATION_TARGET_SLIDE (15), as run.mjs does,
	// with NARRATION_PLAY_S (300 s) only a ceiling; NARRATION_SILENT_S, when set, adds a reported voice-off arm.
	const { buildNarrationDeck, NARRATION_TITLE, narrationChecks } = await import('./present-narration.mjs');
	const NARRATION = withEditorHelper(fs.readFileSync(path.join(here, 'present-narration-probe.js'), 'utf8'));
	const deck = await buildNarrationDeck();
	const b64 = Buffer.from(deck.bytes).toString('base64');
	const arm = async (voice, seconds, untilSlide = 0) => {
		const out = { arm: voice ? 'voice on' : 'voice off', voice, samples: [] };
		const context = await browser.newContext(shapes.at(-1).options);
		const page = await context.newPage();
		await page.addInitScript(SEED);
		const call = (expr) => page.evaluate(`${NARRATION}\n${expr}`);
		try {
			await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
			await call(`feybonNarrationReceive(${JSON.stringify(b64)}, 0, 1)`);
			Object.assign(out, await call(`feybonNarrationImport(${JSON.stringify(NARRATION_TITLE)})`));
			await call(`feybonNarrationVoice(${JSON.stringify(process.env.NARRATION_VOICE || 'openrouter-gemini')})`);
			const played = await call(`feybonNarrationReady(${voice})`);
			out.total = played.total;
			// The tap a presenter makes, as run.mjs makes it with a WebDriver touch.
			await page.touchscreen.tap(played.x, played.y);
			await call('feybonNarrationStarted()');
			const t0 = Date.now();
			while (Date.now() - t0 < seconds * 1000) {
				// A sampling interval, as run.mjs reads every 30 s: what is read is work done (slide, clips, bytes), never time.
				await new Promise((r) => setTimeout(r, 10_000)); // flaky-ok: a sampling interval, the samples are judged on work done
				// Walk the deck as run.mjs does on the simulator (Next every 10 s), so both read the same work.
				await call('feybonNarrationNext()');
				const s = await call('feybonNarrationSample()');
				out.samples.push({ t: Math.round((Date.now() - t0) / 1000), ...s });
				console.log(`  ${out.arm} +${out.samples.at(-1).t}s: slide ${s.slide}, audio ${s.audio}, ${s.speech} spoken (${s.pcm} as PCM), ${s.liveMB} MB audio held of ${s.decodedMB} MB decoded at ${s.sampleRate} Hz`);
				// As run.mjs: the judged arm ends on WORK, once Present stands on the target slide (HARD RULE #32).
				if (untilSlide > 0 && (s.slide ?? 0) >= untilSlide) break;
			}
			out.playedS = Math.round((Date.now() - t0) / 1000);
			out.alive = out.samples.at(-1)?.mark === played.mark;
			out.pressure = await call('feybonNarrationPressure()');
			console.log(`  ${out.arm} after collection pressure: ${out.pressure.beforeMB} -> ${out.pressure.afterMB} MB of decoded audio uncollected (${out.pressure.clips} clips, ${out.pressure.decodedMB} MB decoded in all)`);
		} catch (e) {
			out.error = String(e.message || e).split('\n')[0].slice(0, 300);
		}
		await context.close();
		return out;
	};
	const TARGET_SLIDE = Number(process.env.NARRATION_TARGET_SLIDE || 15);
	const SILENT_S = Number(process.env.NARRATION_SILENT_S || 0);
	const arms = [await arm(true, Number(process.env.NARRATION_PLAY_S || 300), TARGET_SLIDE), ...(SILENT_S > 0 ? [await arm(false, SILENT_S)] : [])];
	const steps = narrationChecks(arms, { slides: deck.slides, audioCapMB: Number(process.env.NARRATION_AUDIO_CAP_MB || 40), memory: false, targetSlide: TARGET_SLIDE });
	report('iPhone-sized', 'present-narration-probe.js', { ok: steps.every((s) => s.pass), error: steps.filter((s) => !s.pass).map((s) => s.name).join('; '), width: arms[0].width, steps });
	await browser.close();
	process.exit(failed ? 1 : 0);
}

if (process.env.PROBE === 'playground-scroll') {
	// The Playground scroll probe, as run.mjs runs it, with a WHEEL where run.mjs drags a finger: Playwright has no touch
	// drag. The page side (psPrepare, psAfter) is the same file. ENGINE=chromium runs it where the drop was first measured,
	// which is how this probe shows it can fail: against a build without the guard in `applyWindow`, Chromium trials go red.
	const PS = fs.readFileSync(path.join(here, 'playground-scroll-probe.js'), 'utf8');
	const engine = process.env.ENGINE === 'chromium' ? (await import('@playwright/test')).chromium : webkit;
	const own = engine === webkit ? browser : await engine.launch();
	const trials = Number(process.env.TRIALS ?? 5);
	for (const { label, options } of [shapes[0], shapes.at(-1)]) {
		const steps = [];
		for (let i = 1; i <= trials; i++) {
			// Chromium refuses WebKit's device descriptor, so it gets the viewport alone.
			const context = await own.newContext(engine === webkit ? options : { viewport: options.viewport });
			const page = await context.newPage();
			const call = (expr) => page.evaluate(`${PS}\n${expr}`);
			try {
				await page.goto(`${BASE}/playground/?c=kpi&view=read`, { waitUntil: 'domcontentloaded' });
				// ARM=drop plays the browser's move, as the unit test does: the first swap after the scroll puts the frame back
				// where it started. Installed on the frame's prototype BEFORE psPrepare, so psPrepare's own hook wraps it and
				// counts the drop. Green only where `applyWindow` writes the scroll back.
				if (process.env.ARM === 'drop') {
					await page.waitForFunction(() => document.getElementById('preview')?.contentDocument?.querySelector('.feybon'), null, { timeout: 150000 });
					await page.evaluate(() => {
						const win = document.getElementById('preview').contentWindow;
						const native = win.Node.prototype.replaceChild;
						win.Node.prototype.replaceChild = function (fresh, old) {
							const y0 = win.scrollY;
							const out = native.call(this, fresh, old);
							if (window.__armDrop && win.scrollY > y0 - 1 && window.__armDrop.from < y0) {
								window.__armWhere = `parent ${this.className || this.tagName}, old ${old.tagName}${old.hasAttribute?.('data-lv-ph') ? ' ph' : ''} lfT=${!!old.__lfT}, fresh lfT=${!!fresh.__lfT}`;
								win.scrollTo({ top: window.__armDrop.from, behavior: 'instant' });
								window.__armDrop = null;
							}
							return out;
						};
					});
				}
				const ready = await call(`psPrepare(${Number(process.env.BURN ?? 150)})`);
				if (process.env.ARM === 'drop') await page.evaluate((from) => (window.__armDrop = { from }), ready.start.y);
				// Mobile WebKit in Playwright takes no wheel: there a script scrolls the frame, which checks the page side only. A
				// script's scroll carries no reader input, so the walk's re-land after the map opens rightly outranks it (the e2e
				// spec's wheel note says the same); it waits for that land, where run.mjs's real finger drag need not.
				if (engine === webkit && options.isMobile) {
					await page.waitForFunction(() => document.documentElement.dataset.pgLand === 'done', null, { timeout: 30000 });
					await page.evaluate((dy) => document.getElementById('preview').contentWindow.scrollBy(0, dy), 3 * ready.pane);
				}
				else {
					await page.mouse.move(ready.drag.x, ready.drag.bottom);
					await page.mouse.wheel(0, 3 * ready.pane);
				}
				const after = await call('psAfter()');
				const where = await page.evaluate(() => window.__armWhere ?? '');
				for (const s of after.steps) steps.push({ ...s, name: `trial ${i}: ${s.name}`, detail: `${s.detail}; drops ${after.drops.join(' ') || 'none'}${where ? `; arm hit ${where}` : ''}` });
			} catch (e) {
				steps.push({ name: `trial ${i}: the probe ran to the end`, pass: false, detail: String(e.message || e).split('\n')[0].slice(0, 300) });
			}
			await context.close();
		}
		report(`${label} (${engine === webkit ? 'webkit' : 'chromium'})`, 'playground-scroll-probe.js', { ok: steps.every((s) => s.pass), error: steps.filter((s) => !s.pass).map((s) => s.name).join('; '), width: options.viewport?.width ?? '', steps });
	}
	if (own !== browser) await own.close();
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'present-keepalive') {
	// The Present keep-alive probe, as run.mjs runs it: open Present, press Fullscreen, wait for the chrome to fade, a touch
	// tap on the slide (Playwright's touchscreen, where run.mjs sends a WebDriver touch), Play, Next, close. iPhone-sized only.
	const KEEP = fs.readFileSync(path.join(here, 'present-keepalive-probe.js'), 'utf8');
	const context = await browser.newContext(shapes.at(-1).options);
	const page = await context.newPage();
	await page.addInitScript(SEED);
	const call = (expr) => page.evaluate(`${KEEP}\n${expr}`);
	const r = {};
	let error = '';
	try {
		await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
		await call('feybonKeepaliveArmErrors()');
		const at = await call('feybonKeepalivePresentAt()');
		await page.touchscreen.tap(at.x, at.y);
		r.open = await call('feybonKeepaliveOpen()');
		r.immersive = await call('feybonKeepaliveImmersive()');
		await page.touchscreen.tap(r.immersive.x, r.immersive.y);
		r.shown = await call('feybonKeepaliveShown()');
		r.wakeAfterTap = await call('feybonKeepaliveWake()');
		r.play = await call('feybonKeepalivePlay()');
		r.next = await call('feybonKeepaliveNext()');
		r.close = await call('feybonKeepaliveClose()');
		r.voiceOn = await call('feybonKeepaliveVoiceOn()');
	} catch (e) {
		error = String(e.message || e).split('\n')[0].slice(0, 300);
	}
	// Playwright's WebKit has no Screen Wake Lock, so that one check is reported and not judged here (the Mac judges it).
	const steps = (await page.evaluate(`${KEEP}\nfeybonKeepaliveChecks(${JSON.stringify(r)}, { realSafari: false })`)).map((s) => (s.name.startsWith('Present holds') && !r.open?.hasApi ? { ...s, pass: true, detail: `${s.detail} (no Wake Lock API in Playwright WebKit: not judged here)` } : s));
	if (error) steps.push({ name: 'the probe ran to the end', pass: false, detail: error });
	report('iPhone-sized', 'present-keepalive-probe.js', { ok: steps.every((s) => s.pass), error: steps.filter((s) => !s.pass).map((s) => s.name).join('; '), width: r.open?.width, steps });
	await context.close();
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'present-fill-stage') {
	// The Fill Stage probe, as run.mjs runs it, at iPad Safari's width (1032 px, above `md`, so the Stage is offered).
	// Two arms: WebKit as it is (no click delegation, so the Stage's own pill, as on iPad Safari, §16), and REFUSED, where
	// the Stage refuses every request until the cell lifts it just before the tap.
	// The keepalive probe goes first, as run.mjs sends it: the Fill Stage probe builds on its helpers.
	const FILL = ['present-keepalive-probe.js', 'present-fill-stage-probe.js'].map((f) => fs.readFileSync(path.join(here, f), 'utf8')).join('\n');
	for (const arm of ['as-is', 'refused']) {
		const context = await browser.newContext(shapes[1].options);
		const page = await context.newPage();
		await page.addInitScript(SEED);
		const call = (p, expr) => p.evaluate(`${FILL}\n${expr}`);
		const r = {};
		let error = '';
		try {
			await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
			await call(page, 'feybonFillPresentAt()');
			await page.getByRole('button', { name: 'Present', exact: true }).click();
			r.present = await call(page, 'feybonFillPresentOpen(30000)');
			const popup = context.waitForEvent('page');
			await page.getByRole('dialog', { name: 'Present' }).getByRole('button', { name: 'Stage', exact: true }).click();
			const stage = await popup;
			r.windows = context.pages().length;
			r.stage = await call(stage, 'feybonFillStageReady(90000)');
			if (arm === 'refused') {
				await stage.evaluate(() => {
					const root = document.documentElement;
					window.__refuse = true;
					root.requestFullscreen = function (...a) {
						if (window.__refuse) return Promise.reject(new TypeError('declined'));
						return Element.prototype.requestFullscreen.apply(this, a);
					};
				});
			}
			// The Stage says how it fills (§16): Playwright's WebKit cannot hand a click across windows, so its pill shows on
			// its own and the console has no Fill Stage, as on iPad Safari. A console button (Chromium) is pressed instead.
			await call(stage, 'feybonFillStageWatch()');
			r.mode = await call(stage, 'feybonFillStagePill(15000)');
			await page.bringToFront();
			r.button = await call(page, 'feybonFillButtonNow()');
			if (r.button.present) {
				await page.getByRole('button', { name: 'Fill Stage' }).click();
				await page.waitForTimeout(3500); // the console's 2.5 s answer window, as run.mjs waits
				r.notice = await call(page, 'feybonFillNotice()');
				r.afterPress = await call(stage, 'feybonFillStageState(3000)');
			} else r.afterPress = r.mode;
			const taps = [];
			if (!r.afterPress.full && r.afterPress.hint) {
				await stage.evaluate(() => {
					window.__refuse = false;
				});
				await stage.bringToFront();
				await stage.mouse.click(40, 40);
				const st = await call(stage, 'feybonFillStageState(5000)');
				taps.push(st.full ? 'a click filled it' : 'a click did not');
				r.stageTapLog = await call(stage, 'feybonFillStageLog()');
			}
			r.taps = taps.join(', then ');
			r.end = await call(stage, 'feybonFillStageState(2000)');
			if (r.end.full && !r.button.present) r.exit = await call(stage, 'feybonFillStageExit(5000)');
			r.buttonAfter = await call(page, 'feybonFillButtonNow()');
		} catch (e) {
			error = String(e.message || e).split('\n')[0].slice(0, 300);
		}
		const steps = await page.evaluate(`${FILL}\nfeybonFillChecks(${JSON.stringify(r)})`);
		if (error) steps.push({ name: 'the probe ran to the end', pass: false, detail: error });
		steps.push({ name: 'the Stage took the pill path (no click delegation in WebKit)', pass: !r.button?.present && !r.afterPress?.full && !!r.afterPress?.hint, detail: JSON.stringify(r.afterPress) });
		// The Stage watcher (run.mjs's evidence on the iPad) must see the tap, the request and its answer, or its silence there means nothing.
		steps.push({ name: 'the Stage watcher sees the tap, the request and its answer', pass: /click~/.test(r.stageTapLog || '') && /RequestFullscreen\(active=/i.test(r.stageTapLog || '') && /resolved~|rejected:/.test(r.stageTapLog || ''), detail: r.stageTapLog || 'nothing' });
		report(`iPad-Safari-width ${arm}`, 'present-fill-stage-probe.js', { ok: steps.every((x) => x.pass), error: steps.filter((x) => !x.pass).map((x) => x.name).join('; '), width: r.present?.width, steps });
		await context.close();
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'compose-place') {
	// run.mjs's probe with Playwright in WebDriver's place: a turn is a viewport, read back from the page as on the Mac.
	const { runComposePlaceProbe } = await import('./compose-place.mjs');
	const upright = devices['iPhone 15 Pro'];
	const page = await (await browser.newContext(upright)).newPage();
	const wd = async (_method, url, body) => {
		if (url.endsWith('/url')) return page.goto(body.url, { waitUntil: 'domcontentloaded' });
		await page.evaluate((args) => {
			window.__probeArgs = args;
		}, body.args);
		return page.evaluate(`(function () { ${body.script} }).apply(null, window.__probeArgs)`);
	};
	const turn = async (to) => {
		await page.setViewportSize(to === 'sideways' ? devices['iPhone 15 Pro landscape'].viewport : upright.viewport);
		return { by: 'the viewport', notes: [] };
	};
	const result = await runComposePlaceProbe(wd, 'self', { base: BASE, turn, shot: async () => {} });
	console.log(`compose-place: ${result.ok ? 'PASS' : `FAIL (${result.error ?? result.untested})`} at ${result.width}px`);
	for (const s of result.steps) console.log(`  ${s.pass ? 'ok  ' : 'FAIL'} ${s.name} (${s.detail})`);
	await browser.close();
	process.exit(result.ok ? 0 : 1);
}

if (process.env.PROBE === 'present-landscape') {
	// The landscape probe, as run.mjs runs it, minus the footprint and the turn (the page here starts sideways): send the
	// 4K photo deck with spoken notes, import it, reload, open Present, read the canvas, play the captions on the phones,
	// step six slides. The iPad Pro 13-inch as Safari shows it sideways (1376 CSS px at 2x, less its bars), and the two
	// iPhone sizes, because the larger one is the closest a phone comes to the FOUR_K_FROM line.
	const { buildPresentDeck, PRESENT_TITLE_LANDSCAPE, presentChecks, landscapeChecks } = await import('./present-memory.mjs');
	const PRESENT = fs.readFileSync(path.join(here, 'present-memory-probe.js'), 'utf8');
	const PIECE = 4_000_000;
	const deck = await buildPresentDeck(undefined, undefined, '4k', PRESENT_TITLE_LANDSCAPE, true);
	const b64 = Buffer.from(deck.bytes).toString('base64');
	// Each device starts upright and is turned once Present is open, as a person does it and as run.mjs turns the
	// simulator: a phone held sideways shows the Studio no Present button at all.
	const sideways = [
		{ label: 'iPad-13-landscape', expect: process.env.IPAD_EXPECT || 'hd', captions: false, options: { viewport: { width: 1032, height: 1302 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, turned: { width: 1376, height: 958 } },
		{ label: 'iPhone-15-Pro-landscape', expect: 'hd', captions: true, options: { ...devices['iPhone 15 Pro'] }, turned: devices['iPhone 15 Pro landscape'].viewport },
		{ label: 'iPhone-15-Pro-Max-landscape', expect: 'hd', captions: true, options: { ...devices['iPhone 15 Pro Max'] }, turned: devices['iPhone 15 Pro Max landscape'].viewport },
	];
	const only = process.env.SHAPES ? process.env.SHAPES.split(',') : null;
	for (const shape of sideways.filter((x) => !only || only.includes(x.label))) {
		const out = { wantHeading: `${PRESENT_TITLE_LANDSCAPE}.`, rotatedBy: 'the viewport' };
		const context = await browser.newContext(shape.options);
		const page = await context.newPage();
		await page.addInitScript(SEED);
		const call = (expr) => page.evaluate(`${PRESENT}\n${expr}`);
		try {
			await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
			const n = Math.ceil(b64.length / PIECE);
			for (let i = 0; i < n; i++) await call(`feybonPresentReceive(${JSON.stringify(b64.slice(i * PIECE, (i + 1) * PIECE))}, ${i}, ${n})`);
			const imported = await call(`feybonPresentImport(${JSON.stringify(PRESENT_TITLE_LANDSCAPE)}, ${deck.slides})`);
			Object.assign(out, { importMs: imported.importMs, width: imported.width });
			await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
			await call(`feybonPresentReady(${JSON.stringify(PRESENT_TITLE_LANDSCAPE)})`);
			const opened = await call('feybonPresentOpen()');
			Object.assign(out, { openMs: opened.openMs, slides: opened.total, heading: opened.heading, box: opened.box });
			// NO_TURN=1 leaves the page upright: the failing arm for "the simulator is turned to landscape".
			await call('feybonPresentWatchTurn()');
			if (!process.env.NO_TURN) await page.setViewportSize(shape.turned);
			out.geo = await call('feybonPresentGeometry()');
			out.box = out.geo.box;
			if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${shape.label}-open.png`) });
			if (shape.captions) out.captions = await call('feybonPresentCaptions()');
			if (process.env.SHOTS && shape.captions) await page.screenshot({ path: path.join(process.env.SHOTS, `${shape.label}-captions.png`) });
			const stepped = await call('feybonPresentStep(6)');
			Object.assign(out, { stepsMs: stepped.steps.map((x) => x.ms), photos: stepped.steps.every((x) => x.photo), alive: (await call('feybonPresentAlive()')).mark === opened.mark });
		} catch (e) {
			out.error = String(e.message || e).split('\n')[0].slice(0, 300);
		}
		const g = out.geo || {};
		console.log(`${shape.label}: viewport ${g.innerW}x${g.innerH} at ${g.dpr}x, host ${g.hostW} px, slide ${g.slideW} px on screen, laid out ${g.box}`);
		if (process.env.TURN_TRACE) console.log(`  turn: ${g.turn}`);
		const steps = [...presentChecks(out, { slides: deck.slides, memory: false }), ...landscapeChecks(out, { expect: shape.expect, captions: shape.captions })];
		report(shape.label, 'present-memory-probe.js', { ok: steps.every((x) => x.pass), error: steps.filter((x) => !x.pass).map((x) => x.name).join('; '), width: out.width, steps });
		await context.close();
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'present-memory') {
	// The Present probe, as run.mjs runs it, minus the footprint (only the Mac can read the simulator's): send the deck,
	// import it, reload, open Present, step six slides. iPhone-sized only, as the suite runs it. BASELINE_URL adds a second
	// arm that is reported and not judged, as PRESENT_BASELINE_URL does on the Mac.
	const { buildPresentDeck, PRESENT_TITLE, PRESENT_TITLE_4K, presentChecks } = await import('./present-memory.mjs');
	const PRESENT = fs.readFileSync(path.join(here, 'present-memory-probe.js'), 'utf8');
	const PIECE = 4_000_000;
	const fixture = async (deckSize, title) => {
		const deck = await buildPresentDeck(undefined, undefined, deckSize, title);
		return { deck, b64: Buffer.from(deck.bytes).toString('base64'), title };
	};
	const hd = await fixture('', PRESENT_TITLE);
	const k4 = await fixture('4k', PRESENT_TITLE_4K);
	const arm = async (name, base, { deck, b64, title } = hd) => {
		const out = { arm: name, wantHeading: `${title}.` };
		const context = await browser.newContext(shapes.at(-1).options);
		const page = await context.newPage();
		await page.addInitScript(SEED);
		const call = (expr) => page.evaluate(`${PRESENT}\n${expr}`);
		try {
			await page.goto(`${base}/studio/`, { waitUntil: 'domcontentloaded' });
			const n = Math.ceil(b64.length / PIECE);
			for (let i = 0; i < n; i++) await call(`feybonPresentReceive(${JSON.stringify(b64.slice(i * PIECE, (i + 1) * PIECE))}, ${i}, ${n})`);
			const imported = await call(`feybonPresentImport(${JSON.stringify(title)}, ${deck.slides})`);
			Object.assign(out, { importMs: imported.importMs, width: imported.width });
			await page.goto(`${base}/studio/`, { waitUntil: 'domcontentloaded' });
			await call(`feybonPresentReady(${JSON.stringify(title)})`);
			const opened = await call('feybonPresentOpen()');
			Object.assign(out, { openMs: opened.openMs, slides: opened.total, heading: opened.heading, box: opened.box });
			const stepped = await call('feybonPresentStep(6)');
			Object.assign(out, { stepsMs: stepped.steps.map((s) => s.ms), photos: stepped.steps.every((s) => s.photo), alive: (await call('feybonPresentAlive()')).mark === opened.mark });
		} catch (e) {
			out.error = String(e.message || e).split('\n')[0].slice(0, 300);
		}
		await context.close();
		return out;
	};
	const mine = await arm('this build', BASE);
	const mine4k = await arm('this build, 4K deck', BASE, k4);
	const steps = [
		...presentChecks(mine, { slides: hd.deck.slides, memory: false }),
		...presentChecks(mine4k, { slides: k4.deck.slides, memory: false, box: '1280px' }).map((c) => ({ ...c, name: `4K deck · ${c.name}` })),
	];
	report('iPhone-sized', 'present-memory-probe.js', { ok: steps.every((s) => s.pass), error: steps.filter((s) => !s.pass).map((s) => s.name).join('; '), width: mine.width, steps });
	if (process.env.BASELINE_URL) {
		const b = await arm('baseline', process.env.BASELINE_URL.replace(/\/$/, ''));
		console.log(`baseline (not judged): ${b.error ? `ERROR ${b.error}` : `opened in ${b.openMs} ms, steps ${b.stepsMs.join('/')} ms`}`);
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'icon-grid') {
	// The icon grid probe, as run.mjs runs it on the iPhone: open the grid from the source pane and then from the preview,
	// a real touch tap on the first icon between open and check.
	const GRID = withEditorHelper(fs.readFileSync(path.join(here, 'icon-grid-probe.js'), 'utf8'));
	const context = await browser.newContext({ ...shapes.at(-1).options, permissions: [] });
	const page = await context.newPage();
	await page.addInitScript(SEED);
	await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
	const steps = [];
	let error;
	for (const where of ['source', 'preview']) {
		const open = await page.evaluate(`${GRID}\nfeybonIconGridOpen(${JSON.stringify(where)})`);
		steps.push(...open.steps);
		if (!open.ok) {
			error = `${where}: ${open.error}`;
			break;
		}
		await page.touchscreen.tap(open.x, open.y);
		const check = await page.evaluate(`${GRID}\nfeybonIconGridCheck(${JSON.stringify(where)}, ${JSON.stringify(open.name)}, ${Number(open.before) || 0})`);
		steps.push(...check.steps);
		if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `icon-grid-${where}.png`) });
		if (!check.ok) {
			error = `${where}: ${check.error}`;
			break;
		}
	}
	report('iPhone-sized', 'icon-grid-probe.js', { ok: !error, error, width: 393, steps });
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'empty-deck') {
	// The empty-deck tap, as run.mjs runs it after the Compose tap: empty the deck, a real touch on the start grid's
	// background, read the caret, put the deck back. A first visit (nothing stored), so the Studio opens in Compose.
	const EMPTY = withEditorHelper(fs.readFileSync(path.join(here, 'empty-deck-probe.js'), 'utf8'));
	// Each shape twice: as the Studio opens, and with the caret at the end of the source first, away from the lines the
	// editor has drawn (#4747: only the drawn lines went).
	const cases = shapes.flatMap((s) => [s, { ...s, label: `${s.label}, caret at the end`, atEnd: true }]);
	for (const { label, options, atEnd } of cases) {
		const context = await browser.newContext({ ...options, hasTouch: true });
		const page = await context.newPage();
		await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
		await inject(page, EMPTY);
		if (atEnd) {
			await page.evaluate(async () => {
				await feybonEmptyDeckParts().showSource();
				const view = feybonDeckView();
				view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
				await new Promise((r) => setTimeout(r, 300)); // CodeMirror draws the lines round the caret on its next frames
			});
		}
		const steps = [];
		const step = (name, pass, detail = '') => steps.push({ name, pass: !!pass, detail: String(detail) });
		let error;
		try {
			const prep = await page.evaluate(() => globalThis.feybonEmptyDeckPrep());
			step('the start grid shows on the emptied deck, with a still point on its background', prep.hit, `${prep.x},${prep.y} under ${prep.under}, still ${prep.still} frames`);
			step('the editor does not have the focus before the tap', !prep.focusedBefore);
			if (prep.hit) {
				await page.touchscreen.tap(prep.x, prep.y);
				const seen = await page.evaluate(() => globalThis.feybonEmptyDeckRead());
				step('a tap on the canvas gives the editor the focus', seen.focused, `active: ${seen.active}`);
				step('a caret, not a range, sits in the empty line', seen.inLine && seen.caret, `in ${seen.where}`);
				step('the start grid stays until something is typed', seen.shown);
				if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `empty-deck-${label}.png`) });
			}
			step('the saved deck is back in Source', await page.evaluate((t) => globalThis.feybonEmptyDeckRestore(t), prep.saved), `${prep.saved.length} characters`);
		} catch (e) {
			error = String(e.message || e);
		}
		const result = { ok: !error && steps.every((s) => s.pass), error, width: page.viewportSize()?.width, steps };
		report(label, 'empty-deck-probe.js', result);
		await context.close();
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'gallery-memory') {
	// The gallery reopen probe (#3441), as run.mjs runs it: a fresh page per tier, the counter installed, then the cycles.
	// The FAILING ARM is a page-side knob-free one: build `main` (or any commit before #3441), serve it on another port and
	// pass it as BASELINE_URL. Its arms are reported and must go red on (d); this build's must pass. Memory is not read here.
	const { galleryChecks, gallerySummary } = await import('./gallery-memory.mjs');
	const GALLERY = fs.readFileSync(path.join(here, 'gallery-memory-probe.js'), 'utf8');
	const CYCLES = Math.max(3, Number(process.env.GALLERY_CYCLES || 6));
	const TIERS = (process.env.GALLERY_TIERS || 'lite,full').split(',').map((s) => s.trim()).filter(Boolean);
	// The desktop shape too: the leak needs a dozen plain tiles on screen at LITE, which a phone never shows (MR-3, 1440x900).
	const galleryShapes = [{ label: 'desktop-sized', options: { viewport: { width: 1440, height: 900 } } }, ...shapes];
	const arms = [['this build', BASE, false]];
	if (process.env.BASELINE_URL) arms.push(['baseline', process.env.BASELINE_URL.replace(/\/$/, ''), true]);
	for (const { label, options } of galleryShapes) {
		for (const [name, base, reported] of arms) {
			for (const tier of TIERS) {
				const context = await browser.newContext(options);
				const page = await context.newPage();
				await page.addInitScript(SEED);
				await page.goto(`${base}/studio/?tier=${tier}`, { waitUntil: 'domcontentloaded' });
				await inject(page, GALLERY);
				const installed = await page.evaluate(() => globalThis.feybonGalleryInstall());
				const arm = { tier, cycles: [], memoryMB: [] };
				for (let i = 0; i < CYCLES; i++) {
					const c = await page.evaluate((n) => globalThis.feybonGalleryCycle(n), i);
					arm.cycles.push(c);
					if (!c.ok) break;
				}
				arm.shows = [];
				for (let i = 0; i < 3 && arm.cycles.every((c) => c.ok); i++) arm.shows.push(await page.evaluate((n) => globalThis.feybonGalleryShows(n), i));
				const steps = galleryChecks(arm);
				const ok = steps.every((s) => s.pass);
				console.log(`${label} ${gallerySummary(`${name} (${tier})`, arm)}`);
				if (reported) {
					console.log(`${label} gallery-memory-probe.js ${name} (${tier}): ${ok ? 'green' : 'RED'} [reported; the failing arm]`);
					for (const s of steps) console.log(`  ${s.pass ? 'ok  ' : 'red '} ${s.name}${s.detail ? ` (${s.detail})` : ''}`);
				} else {
					report(label, `gallery-memory-probe.js ${name} (${tier})`, { ok, error: steps.filter((s) => !s.pass).map((s) => s.name).join('; '), width: installed.width, steps });
				}
				await context.close();
			}
		}
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'new-deck-keyboard') {
	// Everything of new-deck-keyboard.mjs but the UI test: the proxy, the pages and what they report. WebKit on Linux has no
	// on-screen keyboard, so this reads what the keyboard follows on iOS: whether the focus landed inside the tap.
	const { OPENING, RUNS, TYPED, readyToTap, reported, startCaseProxy } = await import('./new-deck-keyboard.mjs');
	for (const run of RUNS) {
		const context = await browser.newContext(devices[run.turn === 'sideways' ? 'iPhone 15 Pro landscape' : 'iPhone 15 Pro']);
		const page = await context.newPage();
		const proxy = await startCaseProxy(BASE, run.key);
		await page.goto(proxy.start, { waitUntil: 'commit' });
		const steps = [];
		const step = (name, pass, detail = '') => steps.push({ name, pass: !!pass, detail });
		const ready = await readyToTap(proxy.at, run);
		step('the page is ready for the tap', ready.hit, JSON.stringify(ready.state));
		if (ready.hit && run.control) {
			await page.getByRole('button', { name: 'ND control' }).tap();
			step('the field takes the focus', (await reported(proxy.at, (s) => s.focused, 10000)).hit);
		} else if (ready.hit && run.wants) {
			await page.getByRole('button', { name: 'ND switcher' }).tap();
			await page.getByRole('menuitem', { name: 'New deck' }).tap();
			const got = await reported(proxy.at, (s) => s.started && s.inCompose, 20000);
			step('New deck opens with the focus in Compose', got.hit, JSON.stringify(got.state));
			step('the focus landed inside the tap', /^compose@(pointerup|touchend|mouseup|click)$/.test(got.state?.focus?.find((f) => f.startsWith('compose@')) ?? ''));
		} else if (ready.hit) {
			step('the page offers no New deck', !ready.state.switcher);
			// At the words, as a finger lands: they pass their touches to the pane behind them, so an element tap is refused.
			const at = await page.getByText(OPENING, { exact: true }).boundingBox();
			await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
			step('the page has nothing to type into', (await page.locator('[contenteditable="true"], textarea, input').filter({ visible: true }).count()) === 0);
			// The runner reads the page after the phone is upright again, where the switcher is back.
			await reported(proxy.at, () => proxy.at.taps > 0, 3000);
			const { width, height } = page.viewportSize();
			await page.setViewportSize({ width: height, height: width });
			step('upright again, the page offers New deck', (await reported(proxy.at, (s) => s.switcher, 10000)).hit);
			step('and at the tap it offered none', proxy.at.tapped?.switcher === false);
		}
		if (ready.hit && (run.wants || run.control)) {
			await page.keyboard.type(TYPED);
			step('the page sees what is typed', (await reported(proxy.at, (s) => String(s.text).includes(TYPED), 10000)).hit);
		}
		// The runner takes a tap the page never saw as one that was not made.
		if (ready.hit) step('the page counts the taps', (await reported(proxy.at, () => proxy.at.taps >= (run.wants && !run.control ? 2 : 1), 3000)).hit);
		const bad = steps.find((s) => !s.pass);
		report(`iPhone, ${run.turn}`, run.key, { ok: !bad, error: bad?.name, width: page.viewportSize().width, steps });
		proxy.close();
		await context.close();
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'menu-open') {
	// The ☰ menu opened the moment its live trigger exists, as run.mjs runs it: a fresh page, nothing loaded yet.
	const MENU = fs.readFileSync(path.join(here, 'menu-open-probe.js'), 'utf8');
	// The phone has no ☰ (its Menu is a drawer), so the two iPad shapes.
	for (const { label, options } of shapes.filter((s) => !s.label.startsWith('iPhone'))) {
		const context = await browser.newContext(options);
		const page = await context.newPage();
		await page.addInitScript(SEED);
		await page.goto(`${BASE}/studio/`, { waitUntil: 'commit' });
		// Evaluated, not added as a script tag: the page's CSP refuses an inline <script>, and a tag waits for the DOM.
		const r = await page.evaluate(`(async () => { ${MENU}\n return feybonMenuOpenProbe(); })()`);
		report(label, 'menu-open-probe.js', r);
		console.log(r.timeline.map((t) => `    ${t}`).join('\n'));
		await context.close();
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'logo-wall') {
	// The logo wall's first paint, as run.mjs runs it: a fresh page, the probe pastes its deck and steps onto the wall.
	// Its failing arm is in logo-wall-probe.js's header: it needs a source change and a rebuild, not a page-side knob.
	const WALL = withEditorHelper(fs.readFileSync(path.join(here, 'logo-wall-probe.js'), 'utf8'));
	for (const { label, options } of shapes) {
		const context = await browser.newContext(options);
		const page = await context.newPage();
		await page.addInitScript(SEED);
		await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
		await inject(page, WALL);
		report(label, 'logo-wall-probe.js', await page.evaluate(() => globalThis.feybonLogoWallProbe()));
		await context.close();
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'journeys') {
	// The journeys probe, as run.mjs runs it, at iPhone size: the first half, a second tab on the same profile, a real
	// reload of the first tab, then the after-reload half. One context is one profile, so the two tabs share the store.
	const JOURNEYS = withEditorHelper(fs.readFileSync(path.join(here, 'journeys-probe.js'), 'utf8'));
	const context = await browser.newContext(devices['iPhone 15 Pro']);
	// An init script, not a script tag: it also loads under a page CSP (STUDIO_URL=https://feybon.com), and it is
	// back after the reload without being added again.
	await context.addInitScript(`${JOURNEYS}\nObject.assign(globalThis, { feybonJourneysProbe, feybonJourneysPdf, feybonJourneysFullStorage, feybonJourneysSecondTab, feybonJourneysSeen, feybonJourneysAfterReload });`);
	const open = async () => {
		const page = await context.newPage();
		await page.addInitScript(SEED);
		await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
		return page;
	};
	const page = await open();
	// The stages, in run.mjs's order: decks and imports, PDF, two tabs (tab B closed only after tab A shows its sentence),
	// full storage, then the reload.
	const opened = await page.evaluate(() => globalThis.feybonJourneysProbe());
	report('iPhone-sized', 'journeys-probe.js', opened);
	const pdf = opened.ok ? await page.evaluate(() => globalThis.feybonJourneysPdf()) : { ok: false, steps: [] };
	if (opened.ok) report('iPhone-sized', 'journeys-probe.js PDF', pdf);
	// A red PDF stage does not stop the rest, as in run.mjs.
	if (opened.ok) {
		const tab = await open();
		const second = await tab.evaluate((a) => globalThis.feybonJourneysSecondTab(a), opened.deck);
		report('iPhone-sized', 'journeys-probe.js second tab', second);
		if (second.ok && second.said) report('iPhone-sized', 'journeys-probe.js first tab sees it', await page.evaluate((said) => globalThis.feybonJourneysSeen(said), second.said));
		await tab.close();
		report('iPhone-sized', 'journeys-probe.js full storage', await page.evaluate((r) => globalThis.feybonJourneysFullStorage(r), opened));
		// FAIL_ARM=lost-text: the reload half looks for a sentence nobody typed, as it would if the store had dropped it.
		// It must fail at "J2 the sentence typed before the reload survived" (HARD RULE #34's failing arm).
		const run = { ...opened, second: second.said };
		if (process.env.FAIL_ARM === 'lost-text') run.deck = { ...run.deck, said: `${run.deck.said} (never typed)` };
		await page.reload({ waitUntil: 'domcontentloaded' });
		report('iPhone-sized', 'journeys-probe.js after reload', await page.evaluate((r) => globalThis.feybonJourneysAfterReload(r), run));
	}
	await context.close();
	await browser.close();
	process.exit(failed ? 1 : 0);
}
if (process.env.PROBE === 'undo') {
	// The undo probe, as run.mjs runs it: the edit half, a real reload, then the after-reload half.
	for (const { label, options } of shapes) {
		const context = await browser.newContext(options);
		const page = await context.newPage();
		await page.addInitScript(SEED);
		await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
		await inject(page, UNDO);
		const first = await page.evaluate(() => globalThis.feybonUndoProbe());
		report(label, 'undo-probe.js', first);
		if (first.ok) {
			await page.reload({ waitUntil: 'domcontentloaded' });
			await inject(page, UNDO);
			report(label, 'undo-probe.js after reload', await page.evaluate(([b, a]) => globalThis.feybonUndoAfterReload(b, a), [first.before, first.after]));
		}
		await context.close();
	}
	await browser.close();
	process.exit(failed ? 1 : 0);
}
/**
 * Run a probe that asks for real taps, as run.mjs `composeProbePage` does over WebDriver: start it, and answer each
 * `__feybonTapRequest` with a touchscreen tap (a page with touch) or a mouse click, judged as run.mjs judges it: a caret,
 * in the block under the tap point, with the editor focused. Playwright's taps have no hold to stretch, so there is no
 * long-press guard here.
 */
async function tapRunner(page, fn, touch) {
	await page.evaluate((name) => {
		window.__feybonTapBridge = true;
		window.__composeResult = null;
		globalThis[name]().then(
			(r) => {
				window.__composeResult = r;
			},
			(e) => {
				window.__composeResult = { ok: false, error: String(e), steps: [] };
			},
		);
	}, fn);
	for (;;) {
		const handle = await page.waitForFunction(() => window.__composeResult || (window.__feybonTapRequest && !window.__feybonTapRequest.taken && window.__feybonTapRequest), null, { timeout: 360_000 });
		const next = await handle.jsonValue();
		if (next && 'ok' in next && 'steps' in next) return next;
		await page.evaluate(() => {
			window.__feybonTapRequest.taken = true;
		});
		if (touch) await page.touchscreen.tap(next.x, next.y);
		else await page.mouse.click(next.x, next.y);
		const seen = await page
			.waitForFunction(
				({ x, y }) => {
					const block = document.elementFromPoint(x, y)?.closest('h1, h2, h3, h4, h5, h6, p, li');
					const sel = getSelection();
					return !!(block && sel?.isCollapsed && block.contains(sel.anchorNode) && document.activeElement?.closest('.ProseMirror'));
				},
				{ x: next.x, y: next.y },
				{ timeout: 4000 },
			)
			.then(
				() => true,
				() => false,
			);
		const verdict = { ok: seen, detail: `${touch ? 'touchscreen tap' : 'mouse click'} at ${next.x},${next.y}${seen ? '' : '; no caret in the block, or the editor not focused'}` };
		await page.evaluate((v) => window.__feybonTapDone(v), verdict);
	}
}
/**
 * What comes before the first-visit probe in Mobile Safari, where every probe shares one session: a page that typed a deck,
 * then run.mjs's own reset. `FAIL_ARM=keep-decks` clears localStorage only, as run.mjs once did, and the probe must FAIL
 * saying which deck it opened (#4726).
 */
async function firstVisitAfterAnother(page) {
	await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
	await inject(page, SEED);
	await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
	await inject(page, withEditorHelper(fs.readFileSync(path.join(here, 'journeys-probe.js'), 'utf8')));
	await page.evaluate(async () => {
		const k = journeysKit({ steps: [] }); // journeys-probe.js, injected above
		await globalThis.feybonShowDeckEditor();
		const el = document.querySelector('.cm-content');
		const { view } = el.cmTile ?? el.cmView;
		view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '# Typed by an earlier probe\n\n---\n\n## Its second slide\n\n- One\n' }, userEvent: 'input.paste' });
		await k.saved('the deck the earlier probe typed');
	});
	await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
	await page.evaluate(process.env.FAIL_ARM === 'keep-decks' ? 'localStorage.clear()' : `${WIPE_STORAGE}()`);
}
// HOLD=<regex> answers no request whose URL matches, for the whole run: the failing arm for a probe's stall report
// (followups.d/3368-p1). `HOLD='/_astro/image-size-memo\.' ONLY=panes-probe.js SHAPES=iPad-Safari-width` must FAIL with
// the panes probe naming that step (`render gate image chunks`, and `image-size-memo not listed` under `after load`). The service worker is blocked while a hold is on,
// so every request reaches the page's route. ONLY and SHAPES pick probes and shapes by name, comma-separated.
const HOLD = process.env.HOLD ? new RegExp(process.env.HOLD) : null;
const only = (list, env, key) => {
	if (!process.env[env]) return list;
	const kept = list.filter((x) => process.env[env].split(',').includes(x[key]));
	if (!kept.length) throw new Error(`${env}=${process.env[env]} matches nothing; one of: ${list.map((x) => x[key]).join(', ')}`);
	return kept;
};
for (const { label, options } of only(shapes, 'SHAPES', 'label')) {
	for (const probe of only(PROBES, 'ONLY', 'file')) {
		const context = await browser.newContext(HOLD ? { ...options, serviceWorkers: 'block' } : options);
		const page = await context.newPage();
		if (HOLD) await page.route(HOLD, () => {});
		if (!probe.fresh) await page.addInitScript(SEED);
		else if (!HOLD) await firstVisitAfterAnother(page);
		await page.goto(`${BASE}/studio/`, { waitUntil: 'domcontentloaded' });
		await inject(page, probe.source);
		const result = probe.taps ? await tapRunner(page, probe.fn, !!options.hasTouch) : await page.evaluate((fn) => globalThis[fn](), probe.fn);
		console.log(`${label} ${probe.file}: ${result.ok ? 'PASS' : `FAIL (${result.error})`} at ${result.width}px`);
		for (const s of result.steps) console.log(`  ${s.pass ? 'ok  ' : 'FAIL'} ${s.name}${s.detail ? ` (${s.detail})` : ''}`);
		if (!result.ok) failed++;
		await context.close();
	}
}
await browser.close();
process.exit(failed ? 1 : 0);
