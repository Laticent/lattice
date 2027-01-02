/**
 * Drive Mobile Safari in ONE booted iOS Simulator through safaridriver and run a probe there: studio-probe.js, then panes-probe.js (and on
 * the iPhone, icon-grid-probe.js), in the
 * real Studio (PROBE=studio, the default), photo-probe.js in the real Studio (PROBE=photo), the photo memory arms of photo-memory.mjs
 * on pages of their own (PROBE=photo-memory), jpeg-probe.js, the shared JPEG encoder
 * against Safari's own (PROBE=jpeg), focus-sync-probe.js, real taps on the Playground's editor under a busy page
 * (PROBE=focus-sync), playground-scroll-probe.js, a finger drag over the Playground's preview across a window move
 * (PROBE=playground-scroll), undo-probe.js, the Filo undo checks across a reload (PROBE=undo), or font-cache-probe.js, whether
 * the Studio's warmed fonts are read from Safari's cache (PROBE=font-cache, against font-cache-server.mjs), or chat-storage-probe.js,
 * chats moving from localStorage to IndexedDB across a reload and the localStorage allowance (PROBE=chat-storage), or what Present costs
 * on a deck of phone photos (PROBE=present-memory, present-memory.mjs and present-memory-probe.js), plays Present with
 * narration (PROBE=present-narration, present-narration.mjs and present-narration-probe.js), or chart detail cards in an
 * exported HTML player, opened and closed by real taps (PROBE=player-charts, player-charts.mjs), the Add slide gallery
 * opened and closed with its preview documents counted and the WebKit footprint read (PROBE=gallery-memory, gallery-memory.mjs),
 * the core journeys that lose a person's work, across a second window and a reload (PROBE=journeys, journeys-probe.js),
 * the storage vault's write, reload and read on /proto/vault/ (PROBE=vault, vault-probe.js), or the Studio's own photo move
 * into the vault and its move-back, across two reloads (PROBE=media-vault, media-vault-probe.js). SIM_UDID=mac drives the
 * Mac's own Safari instead (the undo probe's desktop half: the WebKit undo command, and a real ⌘Z key).
 * Plain WebDriver over fetch: no client library, so nothing new to install on the macOS runner.
 *
 *   SIM_UDID=<udid> SIM_LABEL=iPad [PROBE=jpeg] node scripts/ios-safari/run.mjs
 *
 * Env: WEBDRIVER_URL (safaridriver, default http://localhost:4444), STUDIO_URL (the served docs build, default
 * http://localhost:4321), ARTIFACT_DIR (where the screenshot and result JSON go), SESSION_ATTEMPTS (default 3). Exits 1 when the probe fails or
 * the session is not really iOS (a silent fallback to macOS Safari must never read as a pass). Exits 3 when no session
 * could be created at all (safaridriver never reached the simulator, or safaridriver itself is gone): no probe code ran,
 * so run.sh restarts safaridriver, reboots the device and tries once more.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { runComposePlaceProbe } from './compose-place.mjs';
import { runDeckDeleteProbe } from './deck-delete.mjs';
import { PAGE as EMAIL_FORM_PAGE, runEmailForm } from './email-form.mjs';
import { runEngineRetryProbe } from './engine-retry.mjs';
import { SLIDES, seedScript, TAPS, verdict } from './focus-sync-deck.mjs';
import { runLessonsProbe } from './lessons.mjs';
import { PLAYER_CHARTS_SOURCE, runPlayerCharts } from './player-charts.mjs';
import { runStartLateProbe } from './start-late.mjs';
import { inEditorOf, LONG_PRESS_MS, pressMovedOut, pressSelected, pressSelectedWord, tapClicked, tapHold, tapLag, tapVerdict } from './tap-guard.mjs';
import { WIPE_STORAGE } from './wipe-storage.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const WD = process.env.WEBDRIVER_URL || 'http://localhost:4444';
const BASE = process.env.STUDIO_URL || 'http://localhost:4321';
const UDID = process.env.SIM_UDID;
const LABEL = process.env.SIM_LABEL || 'iOS';
// Read up here, before the top-level await below runs the probe: a const declared lower down is not yet initialized then.
const RELOAD_WITHOUT_SW = process.env.PRESENT_RELOAD_WITHOUT_SW === '1';
const OUT = process.env.ARTIFACT_DIR || path.join(process.cwd(), 'ios-safari-artifacts');
const PROBE = process.env.PROBE || 'studio';
const ROOT = path.resolve(here, '..', '..', '..');
/** A Studio probe's source with the shared editor helper ahead of it (show-editor.js, `feybonShowDeckEditor`, #2911).
 * It sits up here because the top-level `await` below runs the probe, and a `const` read before its line throws. */
const SHOW_EDITOR = fs.readFileSync(path.join(here, 'show-editor.js'), 'utf8');
const withEditorHelper = (source) => `${SHOW_EDITOR}\n${source}`;
// The encoder goes in as its own source text, the way lib/export/chrome-recode.js sends it. The pictures: a slide-sized
// synthetic photograph made in the page, and the committed screenshots below. The page's bytes for the synthetic one must
// equal Node's: the same file in every engine is the encoder's contract.
const JPEG_PICTURES = [
	'engineering/decisions/2026-10-05-state-chart-tile-look/01-options-light.jpg',
	'engineering/decisions/2026-10-05-state-chart-tile-look/02-options-dark.jpg',
	'engineering/decisions/2026-09-29-inline-icons/tabler-contact-sheet-light.jpg',
	'engineering/decisions/2026-09-29-inline-icons/tabler-contact-sheet-dark.jpg',
];

if (!UDID) throw new Error('run.mjs: SIM_UDID is required');
fs.mkdirSync(OUT, { recursive: true });

async function wd(method, url, body, { timeoutMs } = {}) {
	// Let pending events in first. A `simctl` screenshot freezes this script for up to 30 s, safaridriver closes the idle
	// connection meanwhile, and a request sent before Node has read that goes down the dead one: ECONNRESET, "fetch failed"
	// (#4421, twice right after a screenshot). A local copy of it failed 5 of 10 times, and 0 of 25 with this line.
	await new Promise(setImmediate);
	const res = await fetch(`${WD}${url}`, {
		method,
		headers: { 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
	});
	const json = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${JSON.stringify(json.value ?? json).slice(0, 600)}`);
	return json.value;
}

const MAC = UDID === 'mac';
/** Exit code for "no session could be created": no probe code ran, and run.sh may restart the stack and try again. */
const NO_SESSION = 3;

/**
 * safaridriver sometimes cannot reach a freshly booted simulator ("The host application never became ready", "timed out
 * while connecting to a Safari instance", "Booting Simulator.app if not already running"): main's nightly lost 3 of its
 * first 3 days of iOS runs to it, each before any probe code ran, on either device. Retry the session SESSION_ATTEMPTS
 * times (default 3; run.sh passes 2 when it can still restart the device). When safaridriver itself is gone (a refused connection: it can die after a timed-out session), retrying here is
 * useless, so exit NO_SESSION at once and let run.sh restart it. Any other error is real.
 *
 * EVERY ATTEMPT IS BOUNDED (SESSION_TIMEOUT_MS, default 150 s). safaridriver gives up on a simulator by itself after about
 * 100-117 s ("timed out while connecting to a Safari instance"; nightlies 2026-11-06, 11-10, 11-13, 11-15), and the slowest
 * session it ever made took about 105 s from Safari's launch (2026-11-11). But on 2026-11-15 (run 43712612297) the attempt
 * after such a timeout got no reply at all: POST /session hung from 12:41:27 to 12:46:32, 305 s, until Node's own 300 s
 * headers timeout ended it as "fetch failed". A driver that holds a session request past 150 s is stuck: NO_SESSION, so
 * run.sh restarts it, in the time the job still has.
 *
 * SAFARI IS RELAUNCHED BEFORE EACH RETRY. A timed-out session leaves the simulator's Safari paired with it: the next attempt
 * was refused at once with "The Safari instance is already paired with another WebDriver session" (2026-11-10, run
 * 42819824102) or hung (2026-11-15). run.sh's in-place attempt relaunches Safari first, and on 2026-11-15 that attempt had a
 * session 23 s after the relaunch. The wait between attempts stays 20 s (2 s for the old Safari to go, 18 s for the new).
 * SAFARI_RELAUNCH_MS sets that wait for test/unit/tools/ios-safari-session.test.js only; unset, it is the same 2 s and 18 s.
 */
const ATTEMPTS = Number(process.env.SESSION_ATTEMPTS || 3);
const SESSION_TIMEOUT_MS = Number(process.env.SESSION_TIMEOUT_MS || 150000);
const RELAUNCH_MS = Number(process.env.SAFARI_RELAUNCH_MS || 20000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * One simctl call, bounded: a hung simctl must not hold the job either. A failure is logged, not fatal: the session decides.
 * 60 s, well under the 480 s that run.sh allows Safari's FIRST launch after a boot (its LAUNCH_LIMIT, from #3168): first
 * launches took 156 s and 252 s on run 43370280534, and 123 s on 43784118094. This relaunch hits an already booted device;
 * it took about 12 s on run 43776570714 and about 31 s on 43784118094. A relaunch past 60 s is logged and the retry still
 * runs; if that retry fails, run.mjs exits 3 and run.sh reboots for its second start, which pays the long first launch
 * under its own limit. A 480 s cap here would let one stuck relaunch spend 8 minutes first.
 * `terminate` gets 10 s of its own: in jobs 134052840145 and 134181405957 it ran out the full 60 s (ETIMEDOUT) and the launch
 * after it still started Safari and a session followed about 22 s later, so the wait bought nothing (ios-safari-font-cache).
 */
const SIMCTL_MS = { terminate: Number(process.env.SIMCTL_TERMINATE_MS || 10000) };
const simctl = (...args) => {
	try {
		execFileSync('xcrun', ['simctl', ...args], { stdio: 'inherit', timeout: SIMCTL_MS[args[0]] ?? 60000 });
	} catch (e) {
		console.log(`${LABEL}: xcrun simctl ${args.join(' ')} failed (${String(e.message).slice(0, 200)})`);
	}
};
async function createSession() {
	for (let attempt = 1; ; attempt++) {
		try {
			return await wd(
				'POST',
				'/session',
				{
					capabilities: {
						alwaysMatch: MAC ? { browserName: 'Safari', platformName: 'mac' } : { browserName: 'Safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': UDID },
					},
				},
				{ timeoutMs: SESSION_TIMEOUT_MS },
			);
		} catch (e) {
			const message = String(e.message);
			const stuck = e.name === 'TimeoutError';
			const gone = stuck || /fetch failed/.test(message) || e.cause?.code === 'ECONNREFUSED';
			if (gone || (attempt >= ATTEMPTS && /session not created/.test(message))) {
				const why = stuck ? `safaridriver did not answer POST /session within ${SESSION_TIMEOUT_MS} ms` : gone ? 'safaridriver is not answering' : `attempt ${attempt} of ${ATTEMPTS}`;
				console.log(`${LABEL}: no session (${why}): ${message.slice(0, 300)}`);
				process.exit(NO_SESSION);
			}
			if (!/session not created/.test(message)) throw e;
			console.log(`${LABEL}: session not created (attempt ${attempt} of ${ATTEMPTS}): ${message.slice(0, 200)}; relaunching Safari and trying again in 20 s`);
			if (MAC) {
				await sleep(RELAUNCH_MS);
			} else {
				simctl('terminate', UDID, 'com.apple.mobilesafari');
				await sleep(Math.min(2000, RELAUNCH_MS));
				simctl('launch', UDID, 'com.apple.mobilesafari');
				await sleep(RELAUNCH_MS - Math.min(2000, RELAUNCH_MS));
			}
		}
	}
}
const session = await createSession();
const id = session.sessionId;
const caps = session.capabilities || {};
let ok = false;
try {
	const platform = String(caps.platformName || '').toLowerCase();
	if (!MAC && platform !== 'ios') throw new Error(`the session is not iOS (platformName ${caps.platformName}): refusing a macOS fallback`);
	// safaridriver reports `macOS` (or `mac`) for the desktop session.
	if (MAC && !platform.startsWith('mac')) throw new Error(`the session is not macOS Safari (platformName ${caps.platformName})`);
	console.log(`${LABEL}: session on ${caps.platformName} ${caps.platformVersion || ''}, Safari ${caps.browserVersion || '?'}`);
	// The script limit must outlast a probe's own cold-start waits (150 s each since 2026-11-04, D3 on #3034) plus its steps.
	await wd('POST', `/session/${id}/timeouts`, { script: 360000, pageLoad: 180000 });
	const result = PROBE === 'lessons' ? await lessonsProbe(id) : PROBE === 'jpeg' ? await runJpegProbe(id) : PROBE === 'focus-sync' ? await runFocusSyncProbe(id) : PROBE === 'playground-scroll' ? await runPlaygroundScrollProbe(id) : PROBE === 'link-tap' ? await runLinkTapProbe(id) : PROBE === 'photo' ? await runPhotoProbe(id) : PROBE === 'undo' ? await runUndoProbe(id) : PROBE === 'journeys' ? await runJourneysProbe(id) : PROBE === 'chat-storage' ? await runChatStorageProbe(id) : PROBE === 'photo-memory' ? await runPhotoMemoryProbe(id) : PROBE === 'present-keepalive' ? await runPresentKeepaliveProbe(id) : PROBE === 'email-form' ? await runEmailFormProbe(id) : PROBE === 'deck-delete' ? await runDeckDeleteProbe(wd, id, { BASE, here, OUT, LABEL }) : PROBE === 'present-lifecycle' ? await runPresentLifecycleProbe(id) : PROBE === 'present-fill-stage' ? await runPresentFillStageProbe(id) : PROBE === 'present-memory' ? await runPresentMemoryProbe(id) : PROBE === 'present-landscape' ? await runPresentLandscapeProbe(id) : PROBE === 'present-narration' ? await runPresentNarrationProbe(id) : PROBE === 'codec-support' ? await runCodecProbe(id) : PROBE === 'font-cache' ? await runFontCacheProbe(id) : PROBE === 'player-charts' ? await runPlayerChartsProbe(id) : PROBE === 'vault' ? await runVaultProbe(id) : PROBE === 'media-vault' ? await runMediaVaultProbe(id) : PROBE === 'gallery-memory' ? await runGalleryMemoryProbe(id) : PROBE === 'narrated-export' ? await runNarratedExportProbe(id) : PROBE === 'import-quality' ? await runImportQualityProbe(id) : PROBE === 'menu-open' ? await studioPage(id, 'menu-open-probe.js', 'feybonMenuOpenProbe') : PROBE === 'sheet-fit' ? await runSheetFitProbe(id) : PROBE === 'start-late' ? await startLateProbe(id) : PROBE === 'compose-place' ? await composePlaceProbe(id) : await runStudioProbe(id);
	result.session = { platformName: caps.platformName, platformVersion: caps.platformVersion, browserVersion: caps.browserVersion, label: LABEL };
	console.log(`${LABEL}: ${result.ok ? 'PASS' : !result.error && result.untested?.length ? `NOT TESTED, neither pass nor fail (${result.untested.join('; ')})` : `FAIL (${result.error})`} at ${result.width}px — ${result.ua}`);
	for (const s of result.steps) console.log(`  ${s.pass ? 'ok  ' : 'FAIL'} ${s.name}${s.detail ? ` (${s.detail})` : ''}`);
	fs.writeFileSync(path.join(OUT, `${PROBE}-${LABEL}.json`), `${JSON.stringify(result, null, 2)}\n`);
	ok = !!result.ok;
} finally {
	try {
		const png = await wd('GET', `/session/${id}/screenshot`);
		fs.writeFileSync(path.join(OUT, `${PROBE}-${LABEL}.png`), Buffer.from(png, 'base64'));
	} catch (e) {
		console.log(`${LABEL}: no screenshot (${e.message})`);
	}
	await wd('DELETE', `/session/${id}`).catch(() => {});
}
process.exit(ok ? 0 : 1);


/**
 * Load a fresh Studio (settings seeded on its own origin first) and run one page-side probe in it. `seed: false` clears the
 * stored settings instead, so the Studio opens as it does for a new visitor (compose-probe.js): the session keeps
 * localStorage from the probes before it, and those stored Source.
 */
async function studioPage(id, file, fn, { seed = true } = {}) {
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/` });
	const settings = seed ? fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8') : "try { localStorage.removeItem('feybon-studio-settings'); } catch {}";
	await wd('POST', `/session/${id}/execute/sync`, { script: settings, args: [] });
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` });
	const probe = withEditorHelper(fs.readFileSync(path.join(here, file), 'utf8'));
	return wd('POST', `/session/${id}/execute/async`, {
		script: `${probe}\nconst done = arguments[arguments.length - 1];\n${fn}().then(done, (e) => done({ ok: false, error: String(e), steps: [] }));`,
		args: [],
	});
}

/** The start after a publish (start-late.mjs, #4651): PROBE=start-late, by hand on the warm harness. */
function startLateProbe(id) {
	return runStartLateProbe(wd, id, { turn: () => turnSimulator(id), shot: shotOf(id) });
}

/** Compose's place after a turn (compose-place.mjs, #4683): PROBE=compose-place, by hand on the warm harness. */
function composePlaceProbe(id) {
	return runComposePlaceProbe(wd, id, { base: BASE, turn: (to) => turnSimulator(id, to), shot: shotOf(id) });
}

/** The Studio's lessons, each taken to its end (lessons.mjs): PROBE=lessons, by hand on the warm harness. LESSONS=a,b takes only those. */
function lessonsProbe(id) {
	const type = (text) => wd('POST', `/session/${id}/actions`, { actions: [{ type: 'key', id: 'keys', actions: [...text].flatMap((value) => [{ type: 'keyDown', value }, { type: 'keyUp', value }]) }] });
	return runLessonsProbe(wd, id, { base: BASE, only: process.env.LESSONS?.split(','), turn: (to) => turnSimulator(id, to), tap: (at) => touchAt(id, at), type, shot: shotOf(id) });
}

/** Saves what the screen shows as `<probe>-<device>-<name>.png`. */
function shotOf(id) {
	return async (name) => fs.writeFileSync(path.join(OUT, `${PROBE}-${LABEL}-${name}.png`), Buffer.from(await wd('GET', `/session/${id}/screenshot`), 'base64'));
}

/**
 * The Studio suite (PROBE=studio): the preview payload probe (studio-probe.js), the pane-swap probe (panes-probe.js, #2916),
 * the logo wall first-paint probe (logo-wall-probe.js, #3492),
 * the sheet focus probe (sheet-focus-probe.js, #3108), the Library probe (library-probe.js, #3588) and the first-visit Compose probe (compose-probe.js), each on a fresh page, then on
 * the Compose page a touch tap on a paragraph and one on an empty deck's start grid (empty-deck-probe.js). One result: every step, each named for its probe, and a pass only when both pass. The photo suite
 * (PROBE=photo): the photo verdict probe, photo-probe.js. Each is its own platform suite with its own paths, so a sanitizer change
 * does not pay for the photo check and a Coach change does run it; together they used to make one job that ran out of its 30 minutes
 * on a slow runner. The photo memory arms (PROBE=photo-memory, #2998) are a suite of their own for the same reason: inside this
 * one they took the job to 27.6 minutes of its 30.
 */
async function runStudioProbe(id) {
	// A probe that fails gets its own screenshot NOW, before the next probe loads a fresh page over it: the session's one
	// screenshot is taken at the end, and on 2026-11-15 (run 43712612297) it showed the Compose probe's page, three probes
	// after the panes probe that failed.
	const shotIfFailed = async (name, r) => {
		if (r?.ok) return r;
		try {
			const png = await wd('GET', `/session/${id}/screenshot`);
			fs.writeFileSync(path.join(OUT, `${PROBE}-${LABEL}-${name}.png`), Buffer.from(png, 'base64'));
		} catch (e) {
			console.log(`${LABEL}: no screenshot of the failed ${name} probe (${e.message})`);
		}
		return r;
	};
	const preview = await shotIfFailed('preview', await studioPage(id, 'studio-probe.js', 'feybonStudioProbe'));
	const panes = await shotIfFailed('panes', await studioPage(id, 'panes-probe.js', 'feybonPanesProbe'));
	// A logo wall's first paint in the editing preview (logo-wall-probe.js, #3492): never the unpacked grid, then packed.
	const wall = await shotIfFailed('logo-wall', await studioPage(id, 'logo-wall-probe.js', 'feybonLogoWallProbe'));
	// Focus back on the opener after a sheet closes (ui/sheet.tsx, #3108), in real Mobile Safari.
	const focus = await shotIfFailed('sheet-focus', await studioPage(id, 'sheet-focus-probe.js', 'feybonSheetFocusProbe'));
	// The Library's section strip and Backup and restore dialog (library-probe.js, storage slice 4, #3588).
	const library = await shotIfFailed('library', await studioPage(id, 'library-probe.js', 'feybonLibraryProbe'));
	// A first visit, with nothing stored: Compose is the default and its slide toolbar holds still (compose-probe.js).
	const compose = await shotIfFailed('compose', await composeProbePage(id));
	// Then a real touch tap on a Compose paragraph, on that page, from a blurred editor. The probe above taps only its first
	// stop (the one that focuses the editor) and places its later carets through the Selection API, which never shows the
	// keyboard.
	const tap = compose.ok ? await composeTouchTap(id) : { ok: false, steps: [], error: 'skipped: the Compose probe failed' };
	// Then the empty deck, on that page: a real touch on the start grid's canvas gives Compose's empty line the caret, the
	// "tap here to start writing" hint's promise (empty-deck-probe.js; 2026-11-17-compose-empty-deck.md).
	const empty = compose.ok ? await shotIfFailed('empty-deck', await emptyDeckTap(id)) : { ok: false, steps: [], error: 'skipped: the Compose probe failed' };
	// The icon grid's phone path (icon-grid-probe.js, #2578): the iPhone only, where Menu → Search / commands is the way in.
	const icons = LABEL === 'iPhone' ? await shotIfFailed('icon-grid', await iconGridProbe(id)) : { ok: true, steps: [] };
	// A finger on the deck band leaves a Library just launched from the menu, on a fresh page each time (ui/sheet.tsx).
	const leave = await deckTapLeavesLibrary(id);
	if (!leave.ok) await shotIfFailed('deck-tap', leave);
	// Last, because it opens a tab: an engine sub-file that fails to load, and whether the preview's way back works in real
	// Safari (engine-retry.mjs, PR #3385). Its own origin, so nothing the probes above stored reaches it.
	// Twice: a dropped connection, then a 503. Browsers recover from the two differently (engine-retry.mjs).
	// ONLY ON A MANUAL DISPATCH (or ENGINE_RETRY=1 by hand). It costs minutes, and the iPad suite already ends near its
	// 30-minute job cap on a slow runner: on run 44966439518 Safari's launch took 207 s and the cap stopped the job inside
	// this probe. A nightly or pull-request run skips it, so their time is unchanged. Its regular home is its own nightly
	// suite, which the owner approved (followups.d/3385-p1-nightly-engine-retry-suite.md).
	const wantEngine = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' || process.env.ENGINE_RETRY === '1';
	const engineRun = (mode) => runEngineRetryProbe(wd, id, BASE, mode).catch((e) => ({ ok: false, error: String(e), steps: [] }));
	const skipped = { ok: true, steps: [{ name: 'skipped: runs on a manual dispatch only (job time)', pass: true }] };
	const drop = wantEngine ? await shotIfFailed('engine-retry-drop', await engineRun('drop')) : skipped;
	const http503 = wantEngine ? await shotIfFailed('engine-retry-503', await engineRun('503')) : { ok: true, steps: [] };
	const engine = { ok: !!drop.ok && !!http503.ok, error: [drop.error && `drop: ${drop.error}`, http503.error && `503: ${http503.error}`].filter(Boolean).join('; ') || undefined, steps: [drop, http503].flatMap((r, i) => (r.steps || []).map((x) => ({ ...x, name: `${i ? '503' : 'drop'} · ${x.name}` }))) };
	const named = (label, r) => (r.steps || []).map((s) => ({ ...s, name: `${label} · ${s.name}` }));
	return {
		ok: !!preview.ok && !!panes.ok && !!wall.ok && !!focus.ok && !!library.ok && !!compose.ok && !!tap.ok && !!empty.ok && !!icons.ok && !!leave.ok && !!engine.ok,
		error: [preview.error && `preview: ${preview.error}`, panes.error && `panes: ${panes.error}`, wall.error && `logo wall: ${wall.error}`, focus.error && `sheet focus: ${focus.error}`, library.error && `library: ${library.error}`, compose.error && `compose: ${compose.error}`, tap.error && `compose tap: ${tap.error}`, empty.error && `empty deck tap: ${empty.error}`, icons.error && `icon grid: ${icons.error}`, leave.error && `deck tap: ${leave.error}`, engine.error && `engine retry: ${engine.error}`].filter(Boolean).join('; ') || undefined,
		ua: panes.ua ?? preview.ua,
		width: panes.width ?? preview.width,
		steps: [...named('preview', preview), ...named('panes', panes), ...named('logo wall', wall), ...named('sheet focus', focus), ...named('library', library), ...named('compose', compose), ...named('compose tap', tap), ...named('empty deck tap', empty), ...named('icon grid', icons), ...named('deck tap', leave), ...named('engine retry', engine)],
	};
}

// Function declarations, not consts: the probes start from top-level code above, before a later `const` line has run.

/**
 * A finger on the deck band leaves a panel the ⋯ menu launched, on real Mobile Safari (e2e/back-gesture.spec.ts:172; the
 * cause and the fix are engineering/gotchas/studio-playground.md "A tap on a sheet's scrim does nothing in the sheet's
 * first moment"). On a fresh page each time so the Library loads cold: the Menu, then its Library row (opened with a
 * page-side click, a precondition), then a real WebDriver touch on the deck band above the sheet as soon as the Library
 * sheet is on screen, which is when its loading sheet swaps for the real one. A pass is the back stack at 0 and no sheet open. A phone layout only: on an iPad the
 * Library docks and has no deck band to tap.
 */
async function deckTapLeavesLibrary(id) {
	const run = (script) => wd('POST', `/session/${id}/execute/sync`, { script, args: [] });
	const steps = [];
	const step = (name, pass, detail = '') => steps.push({ name, pass: !!pass, detail: String(detail) });
	const touch = async (x, y) => {
		await wd('DELETE', `/session/${id}/actions`).catch(() => {});
		await wd('POST', `/session/${id}/actions`, {
			actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x, y }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }],
		});
		await wd('DELETE', `/session/${id}/actions`).catch(() => {});
	};
	// Polls a page-side expression (a script body that returns a value) until it is truthy.
	const until = async (script, ms, what) => {
		const t0 = Date.now();
		for (;;) {
			const v = await run(script);
			if (v) return v;
			if (Date.now() - t0 > ms) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
			await new Promise((r) => setTimeout(r, 50));
		}
	};
	const live = `(el) => !!el && !el.closest('[inert]') && el.getClientRects().length > 0`;
	try {
		await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` });
		const width = await until('return innerWidth', 10000, 'the page');
		if (width >= 500) {
			step('a phone layout to tap on', true, `not applicable at ${width}px: the Library docks here`);
			return { ok: true, steps };
		}
		// THE SETUP IS NOT THE STIMULUS. The Menu and its Library row are opened with a page-side click(), not a touch: they are
		// preconditions, and a simulator that stalls a touch on a button (held 1683 ms, no click, run 45082917575) failed the
		// repetition before the step under test began. Only the deck-band tap is a real WebDriver touch.
		// THE TAP TIMING IS THE TEST. The touch goes out straight after the Library sheet is seen, with no page-script call
		// between (the tap log is installed before the Menu opens; `touch()`'s own DELETE /actions is the only request ahead of
		// it, as in #3278's probe). One more page-script call there let Radix's setTimeout(0) pass, and then main's sheet.tsx
		// closed 10 of 10 (run 45082908088) where it leaves taps open with the tap in time.
		// A LONG PRESS IS NOT A TAP (tap-guard.mjs, the flaky-test coordinator's approval of 2026-11-16, applied here): when the
		// deck-band touch fails and the page saw it held LONG_PRESS_MS or more AND answered as a long press, the stimulus was not
		// a tap, so the repetition is done again ONCE from a fresh page, logged RE-DELIVERED, and its second outcome counts. A
		// re-delivered tap a second later would land after the gap and prove nothing either way. Anything else fails at once.
		const library = `return [...document.querySelectorAll('[role=dialog][data-state=open]')].some((d) => /Library/.test(d.querySelector('h2,[data-slot=sheet-title]')?.textContent ?? ''))`;
		const closed = `return (document.documentElement.dataset.overlayBack ?? '') + ' open=' + document.querySelectorAll('[role=dialog][data-state=open]').length`;
		const rowFind = `() => [...document.querySelectorAll('[role=dialog][data-state=open] button')].find((b) => (${live})(b) && b.textContent.trim().startsWith('Library'))`;
		const once = async (i) => {
			await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` });
			await until(`return !!document.querySelector('[aria-label="Live deck preview"] iframe.live')`, 30000, 'the live preview');
			await run(tapLogInstall());
			const menu = await until(`const b = [...document.querySelectorAll('button[aria-label="Menu"]')].find(${live}); if (!b) return false; b.click(); return true;`, 15000, 'the Menu button');
			if (!menu) throw new Error(`rep ${i}: no Menu button`);
			await until(`const b = (${rowFind})(); if (!b) return false; b.click(); return true;`, 15000, 'the Library row');
			await until(library, 15000, 'the Library sheet');
			// The deck band above the sheet, where a thumb reaches for "get out".
			await touch(Math.round(width / 2), 25);
			let last = '';
			const t0 = Date.now();
			while (Date.now() - t0 < 5000) {
				last = await run(closed);
				if (last === '0/0/0 open=0') return { ok: true };
				await new Promise((r) => setTimeout(r, 100));
			}
			const log = await run('return window.__tapLog');
			return { ok: false, last, log, hold: tapHold(log), selected: pressSelected(log), lag: tapLag(log) };
		};
		const REPS = 10;
		let passed = 0;
		for (let i = 1; i <= REPS; i++) {
			const first = await once(i);
			let r = first;
			let note = '';
			if (!first.ok && tapVerdict({ caret: false, hold: first.hold, selected: first.selected, delivery: 1, lag: first.lag }) === 'redeliver') {
				note = ` (the first touch was a long press, so the repetition was done again: held ${first.hold} ms, ${redeliverWhy(first.log)})`;
				console.log(`${LABEL}: deck tap ${i} RE-DELIVERED${note}`);
				r = await once(i);
			}
			const verdict = r.ok ? 'pass' : tapVerdict({ caret: false, hold: r.hold, selected: r.selected, delivery: r === first ? 1 : 2, lag: r.lag });
			const why = r.ok ? '' : verdict === 'fail-long-press' ? `; a long press both times (holds ${first.hold}, ${r.hold} ms)` : verdict === 'fail-sim-stall' ? `; ${simStall(r.log)}` : '';
			if (r.ok) passed++;
			step(`tap ${i}: the deck band closes the Library`, r.ok, `${note}${r.ok ? '' : `still ${r.last} after 5 s${why}; ${summarizeTapLog(r.log)}`}`);
		}
		const ok = passed === REPS;
		return { ok, steps, ...(ok ? {} : { error: `${REPS - passed} of ${REPS} deck taps left the Library open` }) };
	} catch (e) {
		// The page as it stood when a step gave up, so a setup miss can be told from the fix failing.
		let state = '';
		try {
			state = await run(
				`return JSON.stringify({ url: location.href, history: history.length, back: document.documentElement.dataset.overlayBack ?? null, dialogs: [...document.querySelectorAll('[role=dialog]')].map((d) => (d.dataset.state ?? '?') + ':' + (d.querySelector('h2,[data-slot=sheet-title]')?.textContent ?? '').trim()), menu: [...document.querySelectorAll('button[aria-label="Menu"]')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), b.closest('[inert]') ? 'inert' : 'live']; }), active: document.activeElement?.tagName + '.' + (document.activeElement?.getAttribute('aria-label') ?? '') })`,
			);
			state += `; ${summarizeTapLog(await run('return window.__tapLog'))}`;
		} catch (d) {
			state = `state unreadable: ${d.message}`;
		}
		step('deck tap', false, `${e.message}; state ${state}`);
		return { ok: false, steps, error: `${e.message}; state ${state}` };
	}
}

// Function declarations, not consts: the probes start from top-level code above, before a later `const` line has run.
function tapLogInstall() {
	return `
	const log = (window.__tapLog = { t0: performance.now(), events: [] });
	const inEditorOf = ${inEditorOf.toString()};
	const name = (el) => (el && el.nodeType === 1 ? el.tagName + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '') + (el.textContent ? ' "' + el.textContent.trim().slice(0, 20) + '"' : '') : String(el && el.nodeName));
	if (!window.__tapLogOn) {
		window.__tapLogOn = true;
		for (const type of ['touchstart', 'touchend', 'touchcancel', 'pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'contextmenu']) {
			window.addEventListener(type, (e) => {
				const L = window.__tapLog;
				if (!L) return;
				const pt = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0] : e;
				// The EVENT's own time (e.timeStamp, the same clock as performance.now()), not the listener's: a main thread blocked
				// between touchstart and touchend must not lengthen the hold the guard reads. lag is how late the listener ran.
				const now = performance.now();
				const at = e.timeStamp > 0 && e.timeStamp <= now ? e.timeStamp : now;
				L.events.push({ type, t: Math.round(at - L.t0), lag: Math.round(now - at), x: Math.round(pt.clientX), y: Math.round(pt.clientY), target: name(e.target), pointerType: e.pointerType || '' });
			}, { capture: true, passive: true });
		}
		// Focus moves too: a selection that leaves the editor names whoever took the focus (the undo doorbell, #3241's legend).
		for (const type of ['focusin', 'focusout']) {
			window.addEventListener(type, (e) => {
				const L = window.__tapLog;
				const el = e.target && e.target.nodeType === 1 ? e.target : null;
				const doorbell = !!(el && el.closest('[data-undo-doorbell]'));
				if (L) L.events.push({ type, t: Math.round(performance.now() - L.t0), lag: 0, x: 0, y: 0, inEditor: inEditorOf(el), doorbell, target: name(e.target) + (doorbell ? ' [undo doorbell]' : '') });
			}, { capture: true, passive: true });
		}
		document.addEventListener('selectionchange', () => {
			const L = window.__tapLog;
			if (!L) return;
			const sel = getSelection();
			const node = sel && sel.anchorNode;
			const host = node && (node.nodeType === 3 ? node.parentElement : node);
			L.events.push({ type: 'selectionchange', t: Math.round(performance.now() - L.t0), collapsed: !!(sel && sel.isCollapsed), inEditor: inEditorOf(host), text: sel ? String(sel).slice(0, 24) : '', target: name(node && node.nodeType === 3 ? node.parentElement : node) + (sel && !sel.isCollapsed && sel.focusNode ? ' .. focus in ' + name(sel.focusNode.nodeType === 3 ? sel.focusNode.parentElement : sel.focusNode) + ' @' + sel.focusOffset : '') });
		}, { capture: true, passive: true });
	}`;
}

/** One line for the tap log: the time from touchstart to touchend as the page saw it, where each event landed and on what, and the selection changes. */
function summarizeTapLog(log) {
	if (!log?.events) return 'no log';
	const ev = log.events;
	if (!ev.length) return 'NO EVENTS';
	const first = (type) => ev.find((e) => e.type === type);
	const ts = first('touchstart');
	const te = first('touchend') || first('touchcancel');
	const held = ts && te ? `${te.type === 'touchcancel' ? 'touchcancel' : 'touchend'} ${te.t - ts.t} ms after touchstart` : 'no touchstart/touchend pair';
	const parts = ev.map((e) => (e.type === 'selectionchange' ? `selectionchange@${e.t}${e.collapsed ? ' caret' : ` "${String(e.text).replace(/\s+/g, ' ').trim()}"`} in ${e.target}` : `${e.type}@${e.t}${e.lag ? `(+${e.lag})` : ''} ${e.x},${e.y} ${e.target}`));
	return `${held}; ${parts.slice(0, 30).join(' | ')}${parts.length > 30 ? ` | +${parts.length - 30} more` : ''}`;
}

/**
 * One finger touch at `at`, as a tap is: down then up with NO pause between them (a forced hold only for the long-press
 * control). The simulator stretches any hold it is sent: 150 ms arrived as 345 and 300 as 632 (dispatch 43798678775),
 * while taps with no pause arrived as 29-43 ms. Returns the gesture's WebDriver time in ms.
 */
async function touchAt(id, at, forcedHold = 0) {
	await wd('DELETE', `/session/${id}/actions`).catch(() => {});
	const t = Date.now();
	await wd('POST', `/session/${id}/actions`, {
		actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x: at.x, y: at.y }, { type: 'pointerDown', button: 0 }, ...(forcedHold ? [{ type: 'pause', duration: forcedHold }] : []), { type: 'pointerUp', button: 0 }] }],
	});
	const ms = Date.now() - t;
	await wd('DELETE', `/session/${id}/actions`).catch(() => {});
	return ms;
}

/**
 * The tap the Compose probe asks for at the stop that focuses the editor (compose-probe.js `tapInto`, #3291): delivered with
 * the same long-press guard as `composeTouchTap` (tap-guard.mjs), and judged by whether a caret landed in the block the
 * tapped point holds, with the editor focused. Returns the verdict the probe records as a step.
 */
async function probeTap(id, at) {
	const run = (script) => wd('POST', `/session/${id}/execute/sync`, { script, args: [] });
	const tries = [];
	for (let n = 1; n <= 2; n++) {
		if (n > 1) {
			// The multi-tap window: a second tap inside it is a double tap, which selects a word.
			await new Promise((r) => setTimeout(r, 1000));
			await run('document.activeElement?.blur?.(); getSelection()?.removeAllRanges();');
		}
		await run(tapLogInstall());
		const tapMs = await touchAt(id, at);
		const seen = await wd('POST', `/session/${id}/execute/async`, {
			args: [],
			script: `const done = arguments[arguments.length - 1];
				const t0 = performance.now();
				const read = () => {
					const sel = getSelection();
					const node = sel && sel.anchorNode;
					// The block under the tap point: the probe does not mark its target (a marked node is one ProseMirror redraws).
					const under = document.elementFromPoint(${at.x}, ${at.y});
					const block = under && under.closest('h1, h2, h3, h4, h5, h6, p, li');
					const inAim = !!(block && node && block.contains(node));
					const caret = !!(sel && sel.isCollapsed);
					const focused = !!(document.activeElement && document.activeElement.closest('.ProseMirror'));
					if ((inAim && caret && focused) || performance.now() - t0 > 4000) done({ inAim, caret, focused, picked: sel ? String(sel).slice(0, 40) : '', log: window.__tapLog || null });
					else requestAnimationFrame(read);
				};
				read();`,
		});
		const hold = tapHold(seen.log);
		const selected = pressSelected(seen.log);
		const decision = tapVerdict({ caret: seen.inAim && seen.caret && seen.focused, hold, selected, delivery: n, lag: tapLag(seen.log) });
		tries.push({ n, tapMs, hold, seen, decision });
		console.log(`${LABEL}: compose probe tap ${n} at ${at.x},${at.y} (${at.what}): gesture ${tapMs} ms; hold ${hold ?? 'none'} ms; ${decision}; page saw ${summarizeTapLog(seen.log)}`);
		if (decision !== 'redeliver') break;
		console.log(`${LABEL}: compose probe tap ${n} RE-DELIVERED: held ${hold} ms, ${redeliverWhy(seen.log)}`);
	}
	const last = tries.at(-1);
	const holds = tries.map((t) => `${t.hold ?? 'no touch'} ms`).join(', then ');
	const detail = `sent ${at.x},${at.y}; hold ${holds}${tries.length > 1 ? ` (the first was a long press, so the tap was delivered again: ${redeliverWhy(tries[0].seen.log)})` : ''}`;
	if (last.decision === 'pass') return { ok: true, detail };
	const why = last.decision === 'fail-long-press' ? 'the simulator delivered a long press both times' : last.decision === 'fail-sim-stall' ? simStall(last.seen.log) : `${last.seen.caret ? 'a caret' : `a SELECTION "${last.seen.picked}"`}${last.seen.inAim ? '' : ' outside the block'}${last.seen.focused ? '' : ', editor not focused'}${overBudget(last.hold)}`;
	return { ok: false, detail: `${detail}; ${why}` };
}

/** Why a tap is delivered again (tap-guard.mjs `pressSelected`): where Safari put the selection, so the job log shows it. */
function redeliverWhy(log) {
	const ends = (log?.events || []).filter((e) => e.type === 'selectionchange' && (e.collapsed === false || e.inEditor === false));
	const last = ends.at(-1);
	return last ? `Safari acted on a long press: ${last.collapsed ? 'a caret' : `"${String(last.text).trim()}"`} in ${last.target}${last.inEditor === false ? ', outside every editor' : ''}` : 'Safari acted on a long press';
}

/** A failed tap the guard reads as a stall (tap-guard.mjs `fail-sim-stall`): the hold, the lag, the click. It names no culprit. */
function simStall(log) {
	return `a STALLED tap (still a failure): held ${tapHold(log)} ms with the page's touch listeners ${tapLag(log)} ms late, and ${tapClicked(log) ? 'a' : 'NO'} click after the lift; the simulator or a long task on the page held it up`;
}

/** Said beside a failed tap held past the tap budget, so the report names a long press instead of passing for a tap's result. */
function overBudget(hold) {
	return hold !== null && hold >= LONG_PRESS_MS ? `; held ${hold} ms, over the ${LONG_PRESS_MS} ms tap budget, so Safari may have read a long press` : '';
}

/**
 * The first-visit Compose probe (compose-probe.js) on a fresh page with nothing stored, with a tap runner: the probe is
 * started without waiting for it, and each tap it asks for (`__feybonTapRequest`) is delivered over WebDriver actions by
 * `probeTap` and answered through `__feybonTapDone`, until the probe's result is in.
 */
async function composeProbePage(id) {
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/` });
	// A FIRST VISIT, as the probe says: no settings AND no stored deck, in localStorage or in a database. Clearing less twice
	// handed it the deck an earlier probe had typed (iPad run 44850293408, F7 in flaky-tests.md; #4726).
	const wiped = await wd('POST', `/session/${id}/execute/async`, { script: `const done = arguments[arguments.length - 1];\n${WIPE_STORAGE}().then(done, (e) => done({ error: String(e) }));`, args: [] });
	if (wiped.error) return { ok: false, steps: [], error: `no first visit: ${wiped.error}` };
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` });
	const probe = withEditorHelper(fs.readFileSync(path.join(here, 'compose-probe.js'), 'utf8'));
	await wd('POST', `/session/${id}/execute/sync`, {
		script: `${probe}\nwindow.__feybonTapBridge = true; window.__feybonTapRequest = null; window.__composeResult = null;\nfeybonComposeProbe().then((r) => { window.__composeResult = r; }, (e) => { window.__composeResult = { ok: false, error: String(e), steps: [] }; });\nreturn true;`,
		args: [],
	});
	for (;;) {
		// One wait per message from the probe, bounded by the session's script timeout (360 s), as the probe's single call was.
		const next = await wd('POST', `/session/${id}/execute/async`, {
			args: [],
			script: `const done = arguments[arguments.length - 1];
				const look = () => {
					const req = window.__feybonTapRequest;
					if (window.__composeResult) done({ result: window.__composeResult });
					else if (req && !req.taken) { req.taken = true; done({ tap: { x: req.x, y: req.y, what: req.what } }); }
					else setTimeout(look, 100);
				};
				look();`,
		});
		if (next.result) return next.result;
		const verdict = await probeTap(id, next.tap);
		await wd('POST', `/session/${id}/execute/sync`, { script: 'window.__feybonTapDone(arguments[0]); return true;', args: [verdict] });
	}
}

/** The WebDriver round trip for a no-op script, the baseline the tap's gesture time is read against (median of three). */
async function wdRoundTrip(id) {
	const times = [];
	for (let i = 0; i < 3; i++) {
		const t = Date.now();
		await wd('POST', `/session/${id}/execute/sync`, { script: 'return 1;', args: [] });
		times.push(Date.now() - t);
	}
	return times.sort((a, b) => a - b)[1];
}

/**
 * The icon grid on the phone (icon-grid-probe.js, #2578 P2): from the Markdown source pane, then from the Preview pane, open the
 * grid through Menu → Search / commands → Insert an icon…, pick the first icon with a real WebDriver touch tap (the clipboard
 * write needs a user gesture), and read what the pick did: the span in the editor, or the copied toast. A screenshot of each
 * result goes in the artifacts, so a person sees the toast.
 */
async function iconGridProbe(id) {
	const source = withEditorHelper(fs.readFileSync(path.join(here, 'icon-grid-probe.js'), 'utf8'));
	const call = (expr) => wd('POST', `/session/${id}/execute/async`, { script: `${source}\nconst done = arguments[arguments.length - 1];\n${expr}.then(done, (e) => done({ ok: false, error: String(e), steps: [] }));`, args: [] });
	const steps = [];
	let first = true;
	for (const where of ['source', 'preview']) {
		if (first) {
			await wd('POST', `/session/${id}/url`, { url: `${BASE}/` });
			await wd('POST', `/session/${id}/execute/sync`, { script: fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8'), args: [] });
			await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` });
			first = false;
		}
		const open = await call(`feybonIconGridOpen(${JSON.stringify(where)})`);
		steps.push(...(open.steps || []));
		if (!open.ok) return { ok: false, steps, error: `${where}: ${open.error}`, ua: open.ua, width: open.width };
		await wd('DELETE', `/session/${id}/actions`).catch(() => {});
		// NO HOLD between down and up: a hold can read as a long press on a slow simulator (composeTouchTap).
		await wd('POST', `/session/${id}/actions`, {
			actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x: open.x, y: open.y }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }],
		});
		await wd('DELETE', `/session/${id}/actions`).catch(() => {});
		const check = await call(`feybonIconGridCheck(${JSON.stringify(where)}, ${JSON.stringify(open.name)}, ${Number(open.before) || 0})`);
		steps.push(...(check.steps || []));
		try {
			const png = await wd('GET', `/session/${id}/screenshot`);
			fs.writeFileSync(path.join(OUT, `${PROBE}-${LABEL}-icon-grid-${where}.png`), Buffer.from(png, 'base64'));
		} catch (e) {
			console.log(`${LABEL}: no screenshot of the icon grid's ${where} pick (${e.message})`);
		}
		if (!check.ok) return { ok: false, steps, error: `${where}: ${check.error}` };
	}
	return { ok: true, steps };
}

/**
 * A WebDriver touch tap on a Compose paragraph, as a finger does it: the caret lands in that paragraph, the editor has the
 * focus, and the paragraph carries the caret-line mark (`cs-active-line`). Also records whether the software keyboard came
 * up (the visual viewport shrinks), as a detail: a simulator with a hardware keyboard attached does not show it.
 */
async function composeTouchTap(id) {
	const run = (script) => wd('POST', `/session/${id}/execute/sync`, { script, args: [] });
	const steps = [];
	const step = (name, pass, detail = '') => steps.push({ name, pass: !!pass, detail: String(detail) });
	try {
		const target = await run(`
			document.activeElement?.blur?.(); getSelection()?.removeAllRanges();
			const ps = [...document.querySelectorAll('#studio-pane-editor .cs-host .ProseMirror > .cs-slide p')].filter((p) => p.textContent.trim().length > 8);
			const p = ps[1] || ps[0];
			if (!p) return null;
			window.__touchIndex = ps.indexOf(p);
			p.scrollIntoView({ block: 'center', behavior: 'instant' });
			return { text: p.textContent.slice(0, 40), vv: visualViewport ? visualViewport.height : innerHeight };`);
		if (!target) return { ok: false, steps, error: 'no Compose paragraph to tap' };
		// WHERE TO TAP, once the paragraph holds still. A slow simulator (runs 43522383932, 18.5 s and 6.8 s gestures) was
		// still scrolling or settling the page when the point was read, so the tap landed beside the paragraph: nothing was
		// selected, the editor never took the focus, and the caret stayed where it was. The point is read after the box has
		// stayed put for five frames (a signal, not a sleep), and only when the paragraph is the element under it.
		const aimAt = () => wd('POST', `/session/${id}/execute/async`, {
			args: [],
			script: `const done = arguments[arguments.length - 1];
				const t0 = performance.now();
				let last = '';
				let still = 0;
				const look = () => {
					const p = [...document.querySelectorAll('#studio-pane-editor .cs-host .ProseMirror > .cs-slide p')].filter((p) => p.textContent.trim().length > 8)[window.__touchIndex];
					const r = p.getBoundingClientRect();
					const x = Math.round(r.left + Math.min(r.width / 2, 40));
					const y = Math.round(r.top + r.height / 2);
					const key = x + ',' + y;
					still = key === last ? still + 1 : 0;
					last = key;
					const under = document.elementFromPoint(x, y);
					const hit = !!(under && p.contains(under));
					if ((still >= 5 && hit) || performance.now() - t0 > 10000) done({ x, y, still, hit, under: under ? under.tagName + '.' + under.className : 'none' });
					else requestAnimationFrame(look);
				};
				look();`,
		});
		let at = await aimAt();
		if (!at.hit) return { ok: false, steps, error: `the paragraph never held still under its tap point: at ${at.x},${at.y} the page shows ${at.under} (still for ${at.still} frames)` };
		// ONE DELIVERY: the touch, then what the page saw of it. WHAT THE PAGE SEES is a capture-phase log of every touch, pointer
		// and mouse event (time, clientX/clientY, target) and of each selectionchange and contextmenu, read back beside the point
		// WebDriver was sent. Its hold (touchstart to touchend) is logged on every delivery (followups.d/3223-p1).
		const rtt = await wdRoundTrip(id);
		const deliver = async (n, forcedHold = 0) => {
			await run('document.activeElement?.blur?.(); getSelection()?.removeAllRanges();');
			await run(tapLogInstall());
			await wd('DELETE', `/session/${id}/actions`).catch(() => {});
			// NO HOLD between down and up. A tap has none, and the simulator can stretch a hold: with an 80 ms pause here, a slow
			// iPad simulator (run 43266767594, the one whose session had already timed out once) read the tap as a long press and
			// selected the word under the finger, so the paragraph held a range, not a caret, and correctly got no caret-line mark.
			const tapMs = await touchAt(id, at, forcedHold);
			const seen = await wd('POST', `/session/${id}/execute/async`, {
				args: [],
				script: `const done = arguments[arguments.length - 1];
					const t0 = performance.now();
					const read = () => {
						const p = [...document.querySelectorAll('#studio-pane-editor .cs-host .ProseMirror > .cs-slide p')].filter((p) => p.textContent.trim().length > 8)[window.__touchIndex];
						const sel = getSelection();
						const node = sel && sel.anchorNode;
						const inP = !!(p && node && p.contains(node));
						const focused = !!(document.activeElement && document.activeElement.closest('.ProseMirror'));
						const marked = !!(p && p.classList.contains('cs-active-line'));
						const caret = !!(sel && sel.isCollapsed);
						if ((inP && caret && focused && marked) || performance.now() - t0 > 4000) done({ inP, caret, picked: sel ? String(sel).slice(0, 40) : '', focused, marked, vv: visualViewport ? visualViewport.height : innerHeight, active: document.activeElement && document.activeElement.className, where: node ? (node.nodeType === 3 ? node.parentElement : node)?.tagName + ' "' + String(node.textContent).slice(0, 30) + '"' : 'nothing', log: window.__tapLog || null });
						else requestAnimationFrame(read);
					};
					read();`,
			});
			const hold = tapHold(seen.log);
			const selected = pressSelected(seen.log);
			const landed = summarizeTapLog(seen.log);
			console.log(`${LABEL}: compose tap delivery ${n}: sent ${at.x},${at.y}; gesture ${tapMs} ms (WebDriver round trip ${rtt} ms); hold the page saw ${hold ?? 'none'} ms${selected ? (hold !== null && hold >= LONG_PRESS_MS ? ', which Safari answered as a long press' : ', a selection that left the editor (a short hold, so not a long press)') : ''}; page saw ${landed}; result ${seen.caret ? 'caret' : `SELECTED "${seen.picked}"`} in ${seen.where}`);
			return { seen, tapMs, hold, selected, landed, at: { x: at.x, y: at.y } };
		};
		// AIM AGAIN, THEN RE-SEND: what a re-delivery does, shared by the guarded tap and the forced control below. A long press
		// selects, and iOS can scroll the editor to show that selection, so the first point can sit on another block by now:
		// on job 137066156788 the re-sent tap at the same point landed in H2 "Probe slide two", above the paragraph. Read the
		// paragraph's point again, held still five frames as before; keep the old point when no still point is found.
		const reaimAndDeliver = async (n) => {
			const again = await aimAt();
			if (again.hit) at = again;
			else console.log(`${LABEL}: compose tap re-aim found no still point (${again.under} at ${again.x},${again.y}); re-sending at ${at.x},${at.y}`);
			return deliver(n);
		};
		// THE PRECONDITION, NOT A RETRY (tap-guard.mjs; the flaky-test coordinator's approval, 2026-11-16). A gesture the page saw
		// held for LONG_PRESS_MS or more was a long press, not the tap this step tests, and is delivered once more after the
		// multi-tap window (a second tap inside it is a double tap, which selects a word: a duration by its nature). A short tap
		// that misses the caret fails at once.
		const tries = [await deliver(1)];
		let decision = tapVerdict({ caret: tries[0].seen.inP && tries[0].seen.caret, hold: tries[0].hold, selected: tries[0].selected, delivery: 1, lag: tapLag(tries[0].seen.log) });
		if (decision === 'redeliver') {
			console.log(`${LABEL}: compose tap RE-DELIVERED: held ${tries[0].hold} ms, ${redeliverWhy(tries[0].seen.log)}`);
			await new Promise((r) => setTimeout(r, 1000));
			tries.push(await reaimAndDeliver(2));
			decision = tapVerdict({ caret: tries[1].seen.inP && tries[1].seen.caret, hold: tries[1].hold, selected: tries[1].selected, delivery: 2, lag: tapLag(tries[1].seen.log) });
		}
		const { seen, tapMs } = tries.at(-1);
		const holds = tries.map((t) => `${t.hold ?? 'no touch'} ms`).join(', then ');
		const why =
			decision === 'fail-long-press'
				? `, but the simulator delivered a long press, not a tap, on both deliveries (holds ${holds}; iOS reads ${LONG_PRESS_MS} ms or more as a long press)`
				: decision === 'fail-sim-stall'
					? `; ${simStall(tries.at(-1).seen.log)}`
					: `${seen.caret ? '' : `, but it SELECTED "${seen.picked}"`}${seen.inP ? '' : `; the selection sits in ${seen.where}`}${overBudget(tries.at(-1).hold)}`;
		step('a touch tap puts the caret in the tapped paragraph', decision === 'pass', `"${target.text}" at ${at.x},${at.y} (held still ${at.still} frames), gesture ${tapMs} ms, hold ${holds}${tries.length > 1 ? ` (the first was a long press, so the tap was delivered again: ${redeliverWhy(tries[0].seen.log)})` : ''}${decision === 'pass' ? '' : why}`);
		step('the editor has the focus after the tap', seen.focused, `active: ${seen.active}`);
		step('the tapped paragraph carries the caret-line mark', seen.marked);
		step('the software keyboard (detail only)', true, seen.vv < target.vv - 100 ? `up: viewport ${target.vv} to ${seen.vv}` : `not shown: viewport ${target.vv} to ${seen.vv}`);
		step('what the page saw of the tap (detail only)', true, tries.map((t, i) => `delivery ${i + 1}: sent ${t.at.x},${t.at.y}; ${t.landed}`).join(' || '));
		// A POSITIVE CONTROL for the guard, after the verdict and deciding nothing: one long press made on purpose (a 500 ms hold,
		// which the simulator stretches further), then the re-delivery the guard asks for. It shows, on the real simulator, that
		// the page's log reads a long press as one and that the tap delivered after it puts the caret back. It costs 9 to 14 s
		// a device (dispatch 43804038465), and its own try: a WebDriver error inside it is recorded here, never a red job.
		try {
			await new Promise((r) => setTimeout(r, 1000));
			const forced = await deliver('control-1', 500);
			const forcedCall = tapVerdict({ caret: forced.seen.inP && forced.seen.caret, hold: forced.hold, selected: forced.selected, delivery: 1 });
			let recovered = null;
			let stale = null;
			let moved = 0;
			if (forcedCall === 'redeliver') {
				await new Promise((r) => setTimeout(r, 1000));
				// THE RE-AIM'S FAILING ARM, made on purpose (the checker on #3444). A long press's selection can scroll the editor
				// so the first point sits on another block (job 137066156788), but no run produces that on demand. So scroll the
				// editor's scroller by 100 px, tap once at the OLD point (it should miss the paragraph), then aim again and tap
				// (it should put the caret). Detail only: both outcomes are recorded, neither decides the job.
				moved = await run(`const p = [...document.querySelectorAll('#studio-pane-editor .cs-host .ProseMirror > .cs-slide p')].filter((p) => p.textContent.trim().length > 8)[window.__touchIndex];
					let el = p && p.parentElement;
					while (el && !(el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
					if (!el) return 0;
					const before = el.scrollTop;
					el.scrollTop = before + 100;
					if (el.scrollTop === before) el.scrollTop = before - 100;
					return el.scrollTop - before;`);
				if (moved) stale = await deliver('control-stale');
				// The same re-aim and re-send the guarded tap above ships, so this run covers its lines.
				recovered = await reaimAndDeliver('control-2');
			}
			// Each of `pressSelected`'s two clauses on its own, so the release-jump clause (#3241) has a real-simulator artifact even
			// when the word clause catches the press first, plus where the selection sat after the lift (the checker on #3368).
			const flog = forced.seen.log;
			const lifted = (flog?.events || []).filter((e) => e.type === 'selectionchange').at(-1);
			const clauses = `word clause ${pressSelectedWord(flog) ? 'yes' : 'no'}, release-jump clause ${pressMovedOut(flog) ? 'yes' : 'no'}, last selection inEditor ${lifted ? String(lifted.inEditor) : 'none'}`;
			step('the long-press guard: a forced long press, then its re-delivery (detail only)', true, `forced hold ${forced.hold ?? 'no touch'} ms -> ${forcedCall} (${clauses})${stale ? `; editor scrolled ${moved} px, then a tap at the old point ${stale.at.x},${stale.at.y} -> ${stale.seen.inP && stale.seen.caret ? 'caret in the paragraph (the scroll did not move it off the point)' : `missed the paragraph: the touch landed on ${(stale.seen.log?.events || []).find((e) => e.type === 'pointerdown' || e.type === 'touchstart')?.target ?? 'nothing the page saw'} and left ${stale.seen.caret ? 'a caret' : `a selection ("${stale.seen.picked}")`} in ${stale.seen.where}`}` : forcedCall === 'redeliver' ? '; the editor would not scroll, so no stale-point arm' : ''}${recovered ? `; re-aimed to ${recovered.at.x},${recovered.at.y}, re-delivered hold ${recovered.hold ?? 'no touch'} ms -> ${recovered.seen.inP && recovered.seen.caret ? 'caret in the paragraph' : `no caret (SELECTED "${recovered.seen.picked}" in ${recovered.seen.where})`}` : ''}`);
		} catch (e) {
			step('the long-press guard: a forced long press, then its re-delivery (detail only)', true, `not run: ${String(e.message || e).slice(0, 200)}`);
		}
		return { ok: steps.every((x) => x.pass), steps };
	} catch (e) {
		return { ok: false, steps, error: String(e.message || e) };
	}
}

/**
 * The player chart suite (PROBE=player-charts, player-charts.mjs): chart detail cards in two exported HTML players, which
 * run.sh exports with the real CLI and serves at STUDIO_URL. The taps are WebDriver touches with no hold between down and
 * up (composeTouchTap says why), and each returns how long the gesture took, so a tap read as a long press names itself.
 */
async function runPlayerChartsProbe(id) {
	return runPlayerCharts({
		players: { deck: `${BASE}/chart-detail-reveal.html`, hostile: `${BASE}/hostile.html`, k4: `${BASE}/deck-4k.html` },
		go: (url) => wd('POST', `/session/${id}/url`, { url }),
		call: (expr) =>
			wd('POST', `/session/${id}/execute/async`, {
				args: [],
				script: `${PLAYER_CHARTS_SOURCE}\nconst done = arguments[arguments.length - 1];\nPromise.resolve().then(() => ${expr}).then(done, (e) => done({ ok: false, error: String(e) }));`,
			}),
		tap: async (x, y) => {
			await wd('DELETE', `/session/${id}/actions`).catch(() => {});
			const t0 = Date.now();
			await wd('POST', `/session/${id}/actions`, {
				actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x, y }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }],
			});
			const ms = Date.now() - t0;
			await wd('DELETE', `/session/${id}/actions`).catch(() => {});
			return ms;
		},
		swipe: async (x1, y1, x2, y2) => {
			await wd('DELETE', `/session/${id}/actions`).catch(() => {});
			await wd('POST', `/session/${id}/actions`, {
				actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x: x1, y: y1 }, { type: 'pointerDown', button: 0 }, { type: 'pointerMove', duration: 250, x: x2, y: y2 }, { type: 'pointerUp', button: 0 }] }],
			});
			await wd('DELETE', `/session/${id}/actions`).catch(() => {});
		},
	});
}

/**
 * The email form probe (PROBE=email-form, #4751, email-form.mjs): the home page's form, sent by a real press, against a stand-in
 * that run.sh puts behind the real name.
 */
async function runEmailFormProbe(id) {
	return runEmailForm({
		way: process.env.EMAIL_FORM_WAY,
		dist: path.join(ROOT, 'docs', 'dist'),
		certDir: process.env.EMAIL_FORM_CERT_DIR,
		go: (url) => wd('POST', `/session/${id}/url`, { url }),
		call: async (expr) => {
			const r = await wd('POST', `/session/${id}/execute/async`, {
				args: [],
				script: `${EMAIL_FORM_PAGE}\nconst done = arguments[arguments.length - 1];\nPromise.resolve().then(() => ${expr}).then((value) => done({ value }), (e) => done({ error: String(e) }));`,
			});
			if (r?.error) throw new Error(`${expr}: ${r.error}`);
			return r?.value;
		},
		presses: [
			{ by: 'an element click', press: () => probeDriver(id, EMAIL_FORM_PAGE).elementClick('feybonEmail.button()') },
			// Twice: the driver can also lose the first touches of a session (engineering/gotchas/studio-playground.md).
			{ by: 'a touch', top: true, press: (at) => touchAt(id, at) },
			{ by: 'a second touch', top: true, press: (at) => touchAt(id, at) },
		],
		here: () => wd('GET', `/session/${id}/window`),
		tabs: () => wd('GET', `/session/${id}/window/handles`),
		use: (handle) => wd('POST', `/session/${id}/window`, { handle }),
		open: async () => (await wd('POST', `/session/${id}/window/new`, { type: 'tab' })).handle,
		url: () => wd('GET', `/session/${id}/url`),
		title: () => wd('GET', `/session/${id}/title`),
		shot: deviceShot,
		turn: async () => {
			const { by, notes } = await turnSimulator(id);
			if (!by) console.log(`${LABEL}: the simulator did not turn: ${notes.join(' | ')}`);
			return by;
		},
	});
}

/**
 * THE EMPTY DECK'S CANVAS TAP (empty-deck-probe.js), on the Compose page the tap above left: the page empties the deck and
 * names a still point on the start grid's own background, WebDriver sends one touch there, and the page reads the result:
 * the editor has the focus, a caret sits in the empty line, and the grid is still up. Then the page puts the deck back in Source, so
 * the icon grid probe after this sees the deck it expects. The long-press precondition is composeTouchTap's (tap-guard.mjs).
 */
async function emptyDeckTap(id) {
	const probe = withEditorHelper(fs.readFileSync(path.join(here, 'empty-deck-probe.js'), 'utf8'));
	const page = (call) => wd('POST', `/session/${id}/execute/async`, { args: [], script: `${probe}\nconst done = arguments[arguments.length - 1];\n(${call}).then(done, (e) => done({ error: String(e) }));` });
	const steps = [];
	const step = (name, pass, detail = '') => steps.push({ name, pass: !!pass, detail: String(detail) });
	let saved = null;
	try {
		const prep = await page('feybonEmptyDeckPrep()');
		if (prep.error) return { ok: false, steps, error: `emptying the deck: ${prep.error}` };
		saved = prep.saved;
		step('the start grid shows on the emptied deck, with a still point on its background', prep.hit, `${prep.x},${prep.y} under ${prep.under}, still ${prep.still} frames`);
		step('the editor does not have the focus before the tap', !prep.focusedBefore);
		if (prep.hit) {
			const deliver = async (n) => {
				await wd('POST', `/session/${id}/execute/sync`, { script: tapLogInstall(), args: [] });
				// THE START GRID'S FALLBACK, made visible. When Safari withholds the tap's click, the grid's touch release arms a
				// START_GRID_CLICK_WAIT_MS (500 ms) timer that puts the caret (StudioShell `armStartGridFallback`). A failure with
				// no click and no focus (iPad, job 137920664351) could be the timer never armed, armed and cancelled by a later
				// press, or fired without the focus taking. The log shows presses and focus already; this adds the timer's set and
				// its firing, so the next such failure names which. Probe-only: the page's own timer still runs as written.
				await wd('POST', `/session/${id}/execute/sync`, {
					args: [],
					script: `if (!window.__startGridTimerLog) {
						window.__startGridTimerLog = true;
						const set0 = window.setTimeout;
						window.setTimeout = function (fn, ms, ...rest) {
							if (ms !== 500 || typeof fn !== 'function') return set0.call(this, fn, ms, ...rest);
							const L = window.__tapLog;
							if (L) L.events.push({ type: 'timer500-set', t: Math.round(performance.now() - L.t0), lag: 0, x: 0, y: 0, target: '' });
							return set0.call(this, function () {
								const M = window.__tapLog;
								if (M) M.events.push({ type: 'timer500-fire', t: Math.round(performance.now() - M.t0), lag: 0, x: 0, y: 0, target: String(document.activeElement && document.activeElement.tagName) });
								return fn.apply(this, arguments);
							}, ms, ...rest);
						};
					}`,
				});
				await wd('DELETE', `/session/${id}/actions`).catch(() => {});
				// NO HOLD between down and up, for composeTouchTap's reason: a simulator can stretch a hold into a long press.
				await wd('POST', `/session/${id}/actions`, {
					actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x: prep.x, y: prep.y }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }],
				});
				await wd('DELETE', `/session/${id}/actions`).catch(() => {});
				const seen = await page('feybonEmptyDeckRead()');
				const hold = tapHold(seen.log);
				console.log(`${LABEL}: empty deck tap delivery ${n}: sent ${prep.x},${prep.y}; hold ${hold ?? 'none'} ms; page saw ${summarizeTapLog(seen.log)}`);
				return { seen, hold, selected: pressSelected(seen.log) };
			};
			const tries = [await deliver(1)];
			let decision = tapVerdict({ caret: tries[0].seen.focused && tries[0].seen.inLine && tries[0].seen.caret, hold: tries[0].hold, selected: tries[0].selected, delivery: 1, lag: tapLag(tries[0].seen.log) });
			if (decision === 'redeliver') {
				console.log(`${LABEL}: empty deck tap RE-DELIVERED: held ${tries[0].hold} ms, ${redeliverWhy(tries[0].seen.log)}`);
				await new Promise((r) => setTimeout(r, 1000));
				tries.push(await deliver(2));
				decision = tapVerdict({ caret: tries[1].seen.focused && tries[1].seen.inLine && tries[1].seen.caret, hold: tries[1].hold, selected: tries[1].selected, delivery: 2, lag: tapLag(tries[1].seen.log) });
			}
			const { seen } = tries.at(-1);
			const holds = tries.map((t) => `${t.hold ?? 'no touch'} ms`).join(', then ');
			step('a tap on the canvas gives the editor the focus', seen.focused, `active: ${seen.active}; hold ${holds}${decision === 'fail-long-press' ? ` (a long press on both deliveries; iOS reads ${LONG_PRESS_MS} ms or more as one)` : decision === 'fail-sim-stall' ? `; ${simStall(seen.log)}` : ''}`);
			step('a caret, not a range, sits in the empty line', seen.inLine && seen.caret, `in ${seen.where}`);
			step('the start grid stays until something is typed', seen.shown);
			step('the software keyboard (detail only)', true, seen.vv < prep.vv - 100 ? `up: viewport ${prep.vv} to ${seen.vv}` : `not shown: viewport ${prep.vv} to ${seen.vv}`);
			// THE WITHHELD CLICK, made on purpose (the checker on #3436). Safari sometimes sends a tap's touch events and then no
			// mousedown and no click (jobs 137060162549, 137066156788, 137285553830); the grid's touch release then arms a
			// fallback that puts the caret. A run does not produce that on demand, so cancel this one tap's touchstart and
			// touchend, which should stop Safari synthesizing its mouse events, and read that no click came and the caret still
			// sits in the line. Cancelling touchend alone did not withhold the click on the iPhone simulator (job 137390775014):
			// when the click comes anyway, the fallback was not exercised, and the step says so instead of failing.
			await wd('POST', `/session/${id}/execute/sync`, {
				args: [],
				script: `document.activeElement?.blur?.(); getSelection()?.removeAllRanges();
					window.__withheldClicks = 0;
					window.__withheldCancel = (e) => e.preventDefault();
					window.__withheldCount = () => window.__withheldClicks++;
					document.addEventListener('touchstart', window.__withheldCancel, { capture: true, passive: false });
					document.addEventListener('touchend', window.__withheldCancel, { capture: true, passive: false });
					document.addEventListener('click', window.__withheldCount, true);`,
			});
			const held = await deliver('withheld');
			const clicks = await wd('POST', `/session/${id}/execute/sync`, {
				args: [],
				script: `document.removeEventListener('touchstart', window.__withheldCancel, { capture: true });
					document.removeEventListener('touchend', window.__withheldCancel, { capture: true });
					document.removeEventListener('click', window.__withheldCount, true);
					return window.__withheldClicks;`,
			});
			const w = held.seen;
			step('a tap whose click Safari withholds still puts the caret in the empty line (the release fallback)', clicks > 0 || (w.focused && w.inLine && w.caret), clicks === 0 ? `no click came; active: ${w.active}; in ${w.where}; hold ${held.hold ?? 'no touch'} ms` : `UNVERIFIED: Safari sent the click anyway (${clicks}) despite the canceled touchstart and touchend, so the fallback did not run; the click put the caret (${w.focused && w.inLine && w.caret ? 'in the line' : `not in the line: ${w.where}`})`);
		}
	} catch (e) {
		step('the empty deck tap ran', false, String(e.message || e).slice(0, 300));
	}
	// Always put the deck back, pass or fail: the probes after this one read it.
	if (saved !== null) {
		const back = await page(`feybonEmptyDeckRestore(${JSON.stringify(saved)})`).catch((e) => ({ error: String(e.message || e) }));
		step('the saved deck is back in Source', back === true, back === true ? `${saved.length} characters` : back?.error);
	}
	return { ok: steps.length > 0 && steps.every((x) => x.pass), steps };
}

/** The photo memory suite (PROBE=photo-memory): the two arms below, on pages of their own (no docs build). */
async function runPhotoMemoryProbe(id) {
	const memory = await runPhotoMemory(id);
	const page = await wd('POST', `/session/${id}/execute/sync`, { script: 'return { ua: navigator.userAgent, width: innerWidth };', args: [] }).catch(() => ({}));
	return { ...memory, ua: page?.ua, width: page?.width };
}

/**
 * The photo memory arms (photo-memory.mjs, #2998): ten distinct 12MP photos in ten preview-sized frames, first by their own
 * addresses, then through the preview-sized copies, each arm on its own origin so Safari gives it a fresh content process. The
 * memory is the physical footprint of the simulator's WebKit content and GPU processes, read on the Mac 6 s after the photos land, as
 * each process's growth over a read taken on the arm's empty page (growthMB: memory another process frees meanwhile does not
 * cancel it). The copies run first, each arm on its own site (photo-memory.mjs). Checks: the original arm costs at least
 * 60 MB (CI has read 86 to 117 MB; under that, the reader is not reading Safari's processes and the last check would pass on
 * nothing), and the copies cost at most 60% of it (Linux WebKit: 27%; CI: 15 to 32%).
 */
async function runPhotoMemory(id) {
	const { startPhotoMemoryFixture, simulatorWebContentMB, growthMB } = await import('./photo-memory.mjs');
	const FRAMES = 10;
	const TILE = 180;
	const fixture = await startPhotoMemoryFixture(FRAMES);
	console.log(`${LABEL}: photo-memory fixture ready in ${fixture.buildMs} ms (${fixture.madePhotos} photos made, the rest reused)`);
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const arms = [];
	const driverUp = () => fetch(`${WD}/status`).then((r) => r.ok, () => false);
	const runArm = async (i, scaled) => {
		await wd('POST', `/session/${id}/url`, { url: fixture.origins[i] });
		await sleep(3000);
		const r0 = Date.now();
		const base = await simulatorWebContentMB();
		const readMs = Date.now() - r0;
		const t = Date.now();
		const ran = await wd('POST', `/session/${id}/execute/async`, {
			script: `const done = arguments[arguments.length - 1]; window.run(${FRAMES}, ${scaled}, ${TILE}, window.devicePixelRatio).then(done, (e) => done({ error: String(e) }));`,
			args: [],
		});
		const settledMs = Date.now() - t;
		await sleep(6000);
		const g = growthMB(base, await simulatorWebContentMB());
		return { arm: scaled ? 'scaled' : 'original', baseMB: g.baseMB, aboveBaseMB: g.grew, freedMB: g.freed, settledMs, readMs, copies: !!ran?.copies, error: ran?.error };
	};
	try {
		// The copies first: a run's leftovers lower the NEXT arm's reading as they are freed, and the
		// originals arm is the one that must clear a floor.
		for (const [i, scaled] of [true, false].entries()) {
			const name = scaled ? 'scaled' : 'original';
			// A WebDriver call can drop mid-arm (an iPhone run lost safaridriver's connection, ECONNRESET, inside the
			// arm's script). That once threw out of the whole run and its results. Now the arm is tried once more while
			// safaridriver still answers, and otherwise fails as a named step with the error.
			for (let attempt = 1; ; attempt++) {
				try {
					const a0 = Date.now();
					const arm = await runArm(i, scaled);
					console.log(`${LABEL}: memory arm ${name}: ${arm.aboveBaseMB} MB above ${arm.baseMB} MB (others freed ${arm.freedMB} MB), photos settled in ${arm.settledMs} ms, one memory read ${arm.readMs} ms, arm ${Date.now() - a0} ms${arm.error ? `, page error ${arm.error}` : ''}`);
					arms.push(arm);
					break;
				} catch (e) {
					const message = `${String(e.message || e).slice(0, 200)}${e.cause?.code ? ` (${e.cause.code})` : ''}`;
					const up = await driverUp();
					console.log(`${LABEL}: memory arm ${name} attempt ${attempt} lost its WebDriver call: ${message}; safaridriver ${up ? 'still answers' : 'is gone'}`);
					if (attempt < 2 && up) continue;
					arms.push({ arm: name, error: `the WebDriver call failed: ${message}` });
					break;
				}
			}
			if (arms.at(-1).error && arms.at(-1).aboveBaseMB === undefined) break;
		}
	} finally {
		fixture.close();
	}
	const scaled = arms.find((a) => a.arm === 'scaled') ?? { error: 'not run' };
	const orig = arms.find((a) => a.arm === 'original') ?? { error: 'not run' };
	const steps = [
		{ name: 'the original photos cost the simulator WebKit at least 60 MB', pass: orig.aboveBaseMB >= 60 && !orig.error, detail: orig.aboveBaseMB === undefined ? orig.error : `${orig.aboveBaseMB} MB above ${orig.baseMB} MB (other processes freed ${orig.freedMB} MB), settled in ${orig.settledMs} ms` },
		{ name: 'the frames showed preview-sized copies', pass: !!scaled.copies && !scaled.error, detail: scaled.error || '' },
		{ name: 'the copies cost at most 60% of the originals', pass: scaled.aboveBaseMB !== undefined && orig.aboveBaseMB !== undefined && scaled.aboveBaseMB <= orig.aboveBaseMB * 0.6, detail: `${scaled.aboveBaseMB ?? '?'} MB vs ${orig.aboveBaseMB ?? '?'} MB (other processes freed ${scaled.freedMB ?? '?'} MB), settled in ${scaled.settledMs ?? '?'} ms` },
	];
	const failed = steps.filter((s) => !s.pass);
	return { ok: failed.length === 0, error: failed.map((s) => s.name).join('; ') || undefined, arms, steps };
}
async function runPhotoProbe(id) {
	return studioPage(id, 'photo-probe.js', 'feybonPhotoProbe');
}

/**
 * The Present memory probe (PROBE=present-memory, PR #3148): a deck of eighteen phone-photo-sized pictures (present-memory.mjs,
 * 24 MB, about the owner's 33 MB of `data:` text) imported through "Import deck…", the page reloaded so the deck comes back
 * from the browser's store, then Present opened and stepped six slides. Each step is timed until the next slide's heading
 * AND photo are painted (present-memory-probe.js). The simulator's WebKit footprint is read on the Mac before Present
 * opens, after it opens and after the steps (photo-memory.mjs).
 *
 * Two arms when PRESENT_BASELINE_URL is set (the suite sets the production site): this build, which must pass, and the
 * baseline, which is only reported and has a time budget. Before #3148 merged, that baseline was the before; after it, it
 * is the last deploy, so a nightly compares `main` with what is live. The verdict is
 * present-memory.mjs `presentChecks`: work, not time (HARD RULE #32). PRESENT_MEMORY_CAP_MB defaults to 300: the first run
 * (2026-11-12, run 43238984976) read 124 MB on this change and 795 MB on `main`. A simulator has no memory limit, so this is
 * the cost an iPhone would weigh, not the reload itself.
 */
async function runPresentMemoryProbe(id) {
	const { buildPresentDeck, PRESENT_TITLE, PRESENT_TITLE_4K, presentChecks } = await import('./present-memory.mjs');
	const { simulatorWebContentMB, growthMB } = await import('./photo-memory.mjs');
	const CAP_MB = Number(process.env.PRESENT_MEMORY_CAP_MB || 300);
	const PIECE = 4_000_000;
	const fixture = async (deckSize, title) => {
		const deck = await buildPresentDeck(undefined, undefined, deckSize, title);
		const b64 = Buffer.from(deck.bytes).toString('base64');
		return { deck, b64, pieces: Math.ceil(b64.length / PIECE), title };
	};
	const hd = await fixture('', PRESENT_TITLE);
	const deck = hd.deck;
	const source = fs.readFileSync(path.join(here, 'present-memory-probe.js'), 'utf8');
	const call = (expr) => wd('POST', `/session/${id}/execute/async`, { script: `${source}\nconst done = arguments[arguments.length - 1];\nPromise.resolve().then(() => ${expr}).then(done, (e) => done({ error: String(e) }));`, args: [] });
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const mac = UDID === 'mac';
	const readMB = async () => (mac ? new Map() : simulatorWebContentMB());
	const failIf = (r, what) => {
		if (r?.error) throw new Error(`${what}: ${r.error}`);
		return r;
	};
	const arm = async (name, base, { b64, pieces, title, deck: armDeck } = hd) => {
		const out = { arm: name, base, wantHeading: `${title}.` };
		try {
			await wd('POST', `/session/${id}/url`, { url: `${base}/` });
			await wd('POST', `/session/${id}/execute/sync`, { script: fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8'), args: [] });
			await wd('POST', `/session/${id}/url`, { url: `${base}/studio/` });
			for (let i = 0; i < pieces; i++) failIf(await call(`feybonPresentReceive(${JSON.stringify(b64.slice(i * PIECE, (i + 1) * PIECE))}, ${i}, ${pieces})`), 'sending the deck');
			const imported = failIf(await call(`feybonPresentImport(${JSON.stringify(title)}, ${armDeck.slides})`), 'importing the deck');
			out.importMs = imported.importMs;
			out.previousPersisted = imported.previousPersisted;
			out.ua = imported.ua;
			out.width = imported.width;
			// A fresh page: the deck comes back from the browser's store, and nothing the import held is still in memory.
			await wd('POST', `/session/${id}/url`, { url: `${base}/studio/` });
			failIf(await call(`feybonPresentReady(${JSON.stringify(title)})`), 'the deck after the reload');
			// Settle times, not waits for a signal: memory has no "settled" event. runPhotoMemory reads the same way, and the
			// margin is wide (102-124 MB read against the 300 MB cap), so a slow runner shifts a reading, not the verdict.
			await sleep(8000);
			const m0 = await readMB();
			const opened = failIf(await call('feybonPresentOpen()'), 'opening Present');
			out.openMs = opened.openMs;
			out.slides = opened.total;
			out.heading = opened.heading;
			out.box = opened.box;
			await sleep(3000);
			const m1 = await readMB();
			const stepped = failIf(await call('feybonPresentStep(6)'), 'stepping through Present');
			out.stepsMs = stepped.steps.map((s) => s.ms);
			out.photos = stepped.steps.every((s) => s.photo);
			out.schemes = [...new Set(stepped.steps.map((s) => s.scheme))].join('/');
			await sleep(3000);
			const m2 = await readMB();
			out.alive = (await call('feybonPresentAlive()'))?.mark === opened.mark;
			const open = growthMB(m0, m1);
			const all = growthMB(m0, m2);
			out.baseMB = all.baseMB;
			out.openGrewMB = open.grew;
			out.grewMB = all.grew;
			out.freedMB = all.freed;
		} catch (e) {
			out.error = String(e.message || e).slice(0, 500);
			// What the page waits on when an arm stalls (reported, never judged): pending requests and a screenshot.
			out.stall = await reloadStallReport(id);
			if (!mac) {
				try {
					execFileSync('xcrun', ['simctl', 'io', UDID, 'screenshot', path.join(OUT, `${PROBE}-${LABEL}-stall-${name.replace(/\W+/g, '-')}.png`)], { timeout: 30000, stdio: 'ignore' });
				} catch {}
			}
		}
		if (out.stall) console.log(`${LABEL}: present arm ${name} stalled: ${JSON.stringify(out.stall)}`);
		console.log(`${LABEL}: present arm ${name}: the previous arm's page persisted: ${out.previousPersisted ?? 'unknown'}`);
		console.log(`${LABEL}: present arm ${name}: ${out.error ? `ERROR ${out.error}` : `slide laid out ${out.box} wide, opened in ${out.openMs} ms, steps ${out.stepsMs.join('/')} ms, ${out.grewMB} MB above ${out.baseMB} MB (Present alone ${out.openGrewMB} MB), photos ${out.schemes}, ${out.alive ? 'no reload' : 'THE PAGE RELOADED'}`}`);
		return out;
	};
	// The 4K arm (#3304): the same photos on a `size: 4k` deck, judged like the first arm and on one more check, that the
	// presented slide is laid out at HD's 1280 px. A 4K frame is the one WebKit paid for at 3840x2160 times the density
	// squared, and an iPhone reloaded the tab presenting one (owner, 2026-11-20).
	const k4 = await fixture('4k', PRESENT_TITLE_4K);
	const arms = [await arm('this build', BASE), await arm('this build, 4K deck', BASE, k4)];
	const baseline = process.env.PRESENT_BASELINE_URL;
	// The baseline is reported, never judged, so a slow production Studio must not spend the job's 30 minutes: past its
	// budget it is recorded as over budget and the job ends (process.exit below drops the call still in flight).
	const BASELINE_BUDGET_MS = Number(process.env.PRESENT_BASELINE_BUDGET_MS || 6 * 60_000);
	if (baseline) arms.push(await Promise.race([arm('baseline', baseline.replace(/\/$/, '')), sleep(BASELINE_BUDGET_MS).then(() => ({ arm: 'baseline', error: `over its ${BASELINE_BUDGET_MS / 1000} s budget` }))]));
	const a = arms[0];
	const steps = [
		...presentChecks(a, { slides: deck.slides, capMB: CAP_MB, memory: !mac }),
		...presentChecks(arms[1], { slides: k4.deck.slides, capMB: CAP_MB, memory: !mac, box: '1280px' }).map((c) => ({ ...c, name: `4K deck · ${c.name}` })),
	];
	const failed = steps.filter((s) => !s.pass);
	return { ok: failed.length === 0, error: failed.map((s) => s.name).join('; ') || undefined, ua: a.ua, width: a.width, deckBytes: deck.bytes.length, arms, steps };
}

/**
 * The gallery reopen probe (PROBE=gallery-memory, #3441): the Add slide gallery opened and closed GALLERY_CYCLES times
 * (default 6) in real Mobile Safari, MR-3's steps each time (gallery-memory-probe.js), at each tier in GALLERY_TIERS
 * (default `lite,full`, each pinned with `?tier=`: the leak was a LITE pool's). After every close the runner reads the
 * simulator's WebKit footprint on the Mac (photo-memory.mjs); the verdict counts documents and rewrites
 * (gallery-memory.mjs `galleryChecks`), never time or memory (HARD RULE #32).
 *
 * With GALLERY_BASELINE_URL set (the production site, which is `main` without this change until it deploys), each tier
 * also runs there. The baseline is REPORTED, never judged, so its own red is the failing arm: the same probe, the code
 * before the fix. Each baseline arm has a time budget, GALLERY_BASELINE_BUDGET_MS (default 6 minutes), as present-memory's.
 */
async function runGalleryMemoryProbe(id) {
	const { galleryChecks, gallerySummary, totalMB } = await import('./gallery-memory.mjs');
	const { simulatorWebContentMB } = await import('./photo-memory.mjs');
	const source = fs.readFileSync(path.join(here, 'gallery-memory-probe.js'), 'utf8');
	const seed = fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8');
	const CYCLES = Math.max(3, Number(process.env.GALLERY_CYCLES || 6));
	const TIERS = (process.env.GALLERY_TIERS || 'lite,full').split(',').map((s) => s.trim()).filter(Boolean);
	const mac = UDID === 'mac';
	const call = (expr) => wd('POST', `/session/${id}/execute/async`, { script: `${source}\nconst done = arguments[arguments.length - 1];\nPromise.resolve().then(() => ${expr}).then(done, (e) => done({ ok: false, error: String(e) }));`, args: [] });
	const arm = async (name, base, tier) => {
		const out = { arm: name, base, tier, cycles: [], memoryMB: [] };
		try {
			await wd('POST', `/session/${id}/url`, { url: `${base}/` });
			await wd('POST', `/session/${id}/execute/sync`, { script: seed, args: [] });
			await wd('POST', `/session/${id}/url`, { url: `${base}/studio/?tier=${tier}` });
			const installed = await call('feybonGalleryInstall()');
			out.ua = installed?.ua;
			out.width = installed?.width;
			for (let i = 0; i < CYCLES; i++) {
				const c = await call(`feybonGalleryCycle(${i})`);
				out.cycles.push(c);
				if (!c?.ok) break;
				out.memoryMB.push(mac ? null : totalMB(await simulatorWebContentMB()));
			}
			// (e) MR-8's shape, on the same page: three opens closed at the top, each read for blank tiles.
			out.shows = [];
			for (let i = 0; i < 3 && out.cycles.every((c) => c?.ok); i++) out.shows.push(await call(`feybonGalleryShows(${i})`));
		} catch (e) {
			out.error = String(e.message || e).slice(0, 300);
		}
		out.steps = out.error ? [{ name: 'the arm ran', pass: false, detail: out.error }] : galleryChecks(out);
		console.log(`${LABEL}: ${gallerySummary(name, out)}`);
		return out;
	};
	// The Mac half (SIM_UDID=mac) is the wide shape: MR-3 met the leak at 1440x900, where a LITE pool's twelve frames are
	// all on screen at once. A phone shows about three tiles and an iPad about nine.
	if (mac) await wd('POST', `/session/${id}/window/rect`, { width: 1440, height: 900 }).catch((e) => console.log(`${LABEL}: no window resize (${e.message})`));
	const arms = [];
	for (const tier of TIERS) arms.push(await arm(`this build (${tier})`, BASE, tier));
	const baseline = process.env.GALLERY_BASELINE_URL;
	const BUDGET_MS = Number(process.env.GALLERY_BASELINE_BUDGET_MS || 6 * 60_000);
	if (baseline) {
		for (const tier of TIERS) {
			const name = `baseline (${tier})`;
			const b = await Promise.race([arm(name, baseline.replace(/\/$/, ''), tier), sleep(BUDGET_MS).then(() => ({ arm: name, tier, error: `over its ${BUDGET_MS / 1000} s budget`, steps: [] }))]);
			b.reported = true;
			arms.push(b);
		}
	}
	const judged = arms.filter((a) => !a.reported);
	const steps = judged.flatMap((a) => a.steps.map((s) => ({ ...s, name: `${a.arm} · ${s.name}` })));
	// The baseline's steps are listed for the record, marked as reported: they never fail the run.
	for (const a of arms.filter((x) => x.reported)) for (const s of a.steps || []) console.log(`  ${s.pass ? 'ok  ' : 'red '} [reported] ${a.arm} · ${s.name}${s.detail ? ` (${s.detail})` : ''}`);
	const failed = steps.filter((s) => !s.pass);
	return { ok: failed.length === 0, error: failed.map((s) => s.name).join('; ') || undefined, ua: judged[0]?.ua, width: judged[0]?.width, arms, steps };
}

/**
 * Turn the booted simulator sideways, or back upright. simctl has no rotate verb, so this drives Simulator.app, the way a person at the
 * Mac does: show the device in it, then Device > Rotate Left from its menu bar; if the page is still upright, the same
 * command's shortcut (Command-Left). Each try waits for the PAGE to report a landscape viewport (a signal, bounded:
 * HARD RULE #32). Returns which try turned it, or '' with what each try said; the verdict then fails "the simulator is
 * turned to landscape" by name rather than judging an upright screen as a sideways one.
 */
async function turnSimulator(id, to = 'sideways') {
	const [item, key] = to === 'sideways' ? ['Rotate Left', 123] : ['Rotate Right', 124];
	let size = '';
	const there = async () => {
		const [w, h] = (await wd('POST', `/session/${id}/execute/sync`, { script: 'return [innerWidth, innerHeight];', args: [] })) || [0, 0];
		size = `${w}x${h}`;
		return to === 'sideways' ? w > h : h > w;
	};
	const settled = async () => {
		for (let i = 0; i < 30; i++) {
			if (await there()) return true;
			await sleep(500);
		}
		return false;
	};
	if (await there()) return { by: `already ${to}`, notes: [] };
	const notes = [];
	const osa = (lines) => execFileSync('osascript', lines.flatMap((l) => ['-e', l]), { timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
	try {
		execFileSync('open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', UDID], { timeout: 30000 });
		await sleep(8000); // Simulator.app has no "window shown" signal to wait on from here; the page check below is the judge.
	} catch (e) {
		notes.push(`open Simulator: ${String(e.message || e).slice(0, 120)}`);
	}
	const tries = [
		['the Device menu', ['tell application "Simulator" to activate', 'delay 1', `tell application "System Events" to tell process "Simulator" to click menu item "${item}" of menu 1 of menu bar item "Device" of menu bar 1`]],
		[to === 'sideways' ? 'Command-Left' : 'Command-Right', ['tell application "Simulator" to activate', 'delay 1', `tell application "System Events" to key code ${key} using command down`]],
	];
	for (const [by, lines] of tries) {
		try {
			osa(lines);
		} catch (e) {
			// Judge the page all the same: on a slow Mac the command can time out after it has turned the phone (run 52475494502).
			notes.push(`${by}: ${String(e.stderr || '').trim().slice(0, 160) || String(e.message || e).slice(0, 160)}`);
		}
		if (await settled()) return { by, notes };
		notes.push(`${by}: ran, the page did not turn (${size})`);
	}
	return { by: '', notes };
}

/**
 * The Present LANDSCAPE probe (PROBE=present-landscape, #3304): the 4K photo deck presented on a simulator turned
 * sideways, the case the 🚦 card named as unrun. The iPad Pro 13-inch (run.sh picks it) is the iPad with the widest
 * landscape screen, about 2,752 device px, over FOUR_K_FROM; Present's own chrome leaves its slide host about 1,100 CSS
 * px, so the rule lays the deck out on HD (the Linux self-test read 1,099 px). An iPhone turned sideways plays the deck
 * with its spoken notes, so the captions ride over the slide (#3333) in the band #3304 sized to its sentence.
 *
 * Present opens upright and the simulator is turned after (turnSimulator): a phone held sideways shows the Studio
 * no Present button, and turning mid-Present is what a presenter does. Then the canvas is read (feybonPresentGeometry),
 * the captions played on the phone (feybonPresentCaptions), and six slides stepped. The footprint is read before
 * Present, after the turn and after the steps, judged against PRESENT_MEMORY_CAP_MB like the upright probe. The verdict
 * is present-memory.mjs `presentChecks` plus `landscapeChecks`: states and sizes, never time (HARD RULE #32).
 */
/**
 * The Studio reload after a 4K photo import stalls on the FIRST arm in a fresh Safari profile: the page stays on its boot
 * placeholder and safaridriver's navigation returns 408 after pageLoad (main 27021f0, run 50218790916). These two
 * diagnostics name what is stuck, and are reported, never judged:
 *   - reloadStallReport: after a failed reload, every resource the document references that has no performance entry yet
 *     (a request still in flight never gets one), the navigation's timings, and the service worker's state.
 *   - PRESENT_RELOAD_WITHOUT_SW=1 (RELOAD_WITHOUT_SW, at the top): unregister the service worker before the reload, so the run says whether the reload
 *     stalls without it.
 */
async function reloadStallReport(id) {
	const script = `
		const names = new Set(performance.getEntriesByType('resource').map((e) => e.name));
		const nav = performance.getEntriesByType('navigation')[0];
		const refs = [...document.querySelectorAll('script[src], link[href][rel~="stylesheet"], link[href][rel~="modulepreload"], link[href][rel~="preload"], img[src], iframe[src]')].map((el) => el.src || el.href);
		const sw = navigator.serviceWorker;
		return {
			readyState: document.readyState,
			controller: sw && sw.controller ? sw.controller.state : null,
			nav: nav ? { type: nav.type, workerStart: Math.round(nav.workerStart), responseEnd: Math.round(nav.responseEnd), dcl: Math.round(nav.domContentLoadedEventEnd), load: Math.round(nav.loadEventEnd) } : null,
			// At 250 (the default buffer, full) "pending" is not proof: a request finished after the buffer filled has no entry.
			resources: names.size,
			pending: refs.filter((u) => u && !u.startsWith('blob:') && !u.startsWith('data:') && !names.has(u)).map((u) => u.replace(location.origin, '')).slice(0, 20),
			slowest: performance.getEntriesByType('resource').sort((a, b) => b.duration - a.duration).slice(0, 6).map((e) => [e.name.replace(location.origin, ''), Math.round(e.startTime), Math.round(e.duration)]),
			imagesLoading: [...document.images].filter((i) => !i.complete).length,
			iframes: [...document.querySelectorAll('iframe')].map((f) => (f.src || 'srcdoc').replace(location.origin, '')).slice(0, 8),
		};`;
	try {
		return await wd('POST', `/session/${id}/execute/sync`, { script, args: [] }, { timeoutMs: 30000 });
	} catch (e) {
		return { error: String(e.message || e).slice(0, 200) };
	}
}

/**
 * The landscape probe's reload, with what it reports around it (reported, never judged): the service worker's state
 * before (unregistered first under PRESENT_RELOAD_WITHOUT_SW), the caches once the deck is back, and on a stall the
 * pending requests and a screenshot. Caches are read only after the reload: a read before it waits out the backlog.
 */
async function reloadWithReport(id, call, shot, out, url, title) {
	const caught = (e) => ({ error: String(e.message || e).slice(0, 200) });
	out.swBefore = await call(`feybonWorkerState(${RELOAD_WITHOUT_SW}, false)`, 'reading the service worker').catch(caught);
	try {
		await wd('POST', `/session/${id}/url`, { url });
		await call(`feybonPresentReady(${JSON.stringify(title)})`, 'the deck after the reload');
		out.swAfter = await call('feybonWorkerState(false, true)', 'reading the caches').catch(caught);
	} catch (e) {
		out.stall = await reloadStallReport(id);
		shot('stall');
		throw e;
	}
}

function logReloadReport(out) {
	console.log(`${LABEL}: service worker before the reload${RELOAD_WITHOUT_SW ? ' (unregistered for this arm)' : ''}: ${JSON.stringify(out.swBefore)}`);
	console.log(`${LABEL}: the caches after the reload: ${JSON.stringify(out.swAfter)}`);
	if (out.stall) console.log(`${LABEL}: the reload stalled: ${JSON.stringify(out.stall)}`);
}

async function runPresentLandscapeProbe(id) {
	const { buildPresentDeck, PRESENT_TITLE_LANDSCAPE, presentChecks, landscapeChecks } = await import('./present-memory.mjs');
	const { simulatorWebContentMB, growthMB } = await import('./photo-memory.mjs');
	const CAP_MB = Number(process.env.PRESENT_MEMORY_CAP_MB || 300);
	const PIECE = 4_000_000;
	const phone = /iphone/i.test(LABEL);
	const deck = await buildPresentDeck(undefined, undefined, '4k', PRESENT_TITLE_LANDSCAPE, true);
	const b64 = Buffer.from(deck.bytes).toString('base64');
	const pieces = Math.ceil(b64.length / PIECE);
	const source = fs.readFileSync(path.join(here, 'present-memory-probe.js'), 'utf8');
	const call = async (expr, what) => {
		const r = await wd('POST', `/session/${id}/execute/async`, { script: `${source}\nconst done = arguments[arguments.length - 1];\nPromise.resolve().then(() => ${expr}).then(done, (e) => done({ error: String(e) }));`, args: [] });
		if (r?.error) throw new Error(`${what}: ${r.error}`);
		return r;
	};
	const { shot } = probeDriver(id, source);
	const out = { wantHeading: `${PRESENT_TITLE_LANDSCAPE}.` };
	try {
		await openSeededStudio(id);
		for (let i = 0; i < pieces; i++) await call(`feybonPresentReceive(${JSON.stringify(b64.slice(i * PIECE, (i + 1) * PIECE))}, ${i}, ${pieces})`, 'sending the deck');
		const imported = await call(`feybonPresentImport(${JSON.stringify(PRESENT_TITLE_LANDSCAPE)}, ${deck.slides})`, 'importing the deck');
		Object.assign(out, { importMs: imported.importMs, ua: imported.ua, width: imported.width });
		await reloadWithReport(id, call, shot, out, `${BASE}/studio/`, PRESENT_TITLE_LANDSCAPE);
		await sleep(8000); // memory has no "settled" event: the upright probe reads the same way
		const m0 = await simulatorWebContentMB();
		const opened = await call('feybonPresentOpen()', 'opening Present');
		Object.assign(out, { openMs: opened.openMs, slides: opened.total, heading: opened.heading });
		await call('feybonPresentWatchTurn()', 'watching the turn');
		const turned = await turnSimulator(id);
		out.rotatedBy = turned.by || `nothing (${turned.notes.join('; ')})`;
		console.log(`${LABEL}: turned by ${out.rotatedBy}${turned.notes.length && turned.by ? ` after ${turned.notes.join('; ')}` : ''}`);
		out.geo = await call('feybonPresentGeometry()', 'reading the canvas');
		out.box = out.geo.box;
		shot('sideways');
		await sleep(3000);
		const m1 = await simulatorWebContentMB();
		if (phone) {
			out.captions = await call('feybonPresentCaptions()', 'playing the captions');
			shot('captions');
		}
		const stepped = await call('feybonPresentStep(6)', 'stepping through Present');
		Object.assign(out, { stepsMs: stepped.steps.map((x) => x.ms), photos: stepped.steps.every((x) => x.photo) });
		await sleep(3000);
		const m2 = await simulatorWebContentMB();
		out.alive = (await call('feybonPresentAlive()', 'the page mark'))?.mark === opened.mark;
		const open = growthMB(m0, m1);
		const all = growthMB(m0, m2);
		Object.assign(out, { baseMB: all.baseMB, openGrewMB: open.grew, grewMB: all.grew, freedMB: all.freed });
	} catch (e) {
		out.error = String(e.message || e).slice(0, 300);
	}
	logReloadReport(out);
	const g = out.geo || {};
	console.log(`${LABEL}: sideways ${g.innerW}x${g.innerH} at ${g.dpr}x, slide host ${g.hostW} px (${Math.round((g.hostW || 0) * (g.dpr || 0))} device px), laid out ${g.box}; ${out.grewMB ?? '?'} MB above ${out.baseMB ?? '?'} MB`);
	// Reported, not judged: what Present showed between the turn and the rotation hold (see feybonPresentWatchTurn).
	console.log(`${LABEL}: through the turn (hold ${g.sawHold ? 'seen' : 'not seen'}): ${g.turn || 'no rows'}`);
	const steps = [...presentChecks(out, { slides: deck.slides, capMB: CAP_MB, memory: true }), ...landscapeChecks(out, { expect: 'hd', captions: phone })];
	const failed = steps.filter((x) => !x.pass);
	return { ok: failed.length === 0, error: failed.map((x) => x.name).join('; ') || undefined, ua: out.ua, width: g.innerW ?? out.width, deckBytes: deck.bytes.length, arm: out, steps };
}

/**
 * The Present narration probe (PROBE=present-narration): the owner's iPhone reloaded the tab when Present played a 4K deck
 * with narration and Guide on, and not with narration off (2026-11-17). present-narration.mjs builds a deck of that shape;
 * present-narration-probe.js imports it, installs a stand-in cloud voice that answers in the page (no key spent, HARD
 * RULE #24): NARRATION_VOICE=openrouter-gemini (the default, the owner's: Gemini 3.1 Flash TTS through OpenRouter,
 * headerless PCM), openrouter (Kokoro, WAV) or gemini (Gemini's own API, JSON with base64 WAV inside). Then it opens
 * Present on slide 1 with Guide on and presses Play: on the simulator only a script click reaches the page, so audio stays
 * suspended and the probe walks the deck with Next (see the loop below). Two arms on one fresh Studio each: voice ON for
 * slide NARRATION_TARGET_SLIDE (15, judged on that work; NARRATION_PLAY_S is only a ceiling). A voice OFF arm runs
 * only when NARRATION_SILENT_S is set (reported, never judged).
 * Every 30 s the probe reads where Present is, the narration audio the page has decoded and still holds, and the
 * simulator's WebKit footprint (photo-memory.mjs). The verdict is present-narration.mjs `narrationChecks`: work, not time
 * (HARD RULE #32). A simulator has no memory limit, so it shows the cost an iPhone weighs, not the reload itself.
 */
async function runPresentNarrationProbe(id) {
	const { buildNarrationDeck, NARRATION_TITLE, narrationChecks } = await import('./present-narration.mjs');
	const { simulatorWebContentMB, growthMB } = await import('./photo-memory.mjs');
	const CAP_MB = Number(process.env.NARRATION_MEMORY_CAP_MB || 300);
	const AUDIO_CAP_MB = Number(process.env.NARRATION_AUDIO_CAP_MB || 40);
	// The voice arm walks to TARGET_SLIDE and is judged on that work (HARD RULE #32): the simulator's pace per Next moved
	// from about 18 s to 27 s between runs (44024954648, 45044335860), and a fixed 6-minute arm then read as a failure. PLAY_S
	// is only the ceiling a hung arm stops at.
	const TARGET_SLIDE = Number(process.env.NARRATION_TARGET_SLIDE || 15);
	const PLAY_S = Number(process.env.NARRATION_PLAY_S || 600);
	// The voice-off arm is reported and never judged, and it cost about 4 of the job's 30 minutes (run 45048900320 ended
	// 19 s inside the limit). Opt in with NARRATION_SILENT_S for a comparison run.
	const SILENT_S = Number(process.env.NARRATION_SILENT_S || 0);
	const SAMPLE_S = 30;
	const STEP_S = Number(process.env.NARRATION_STEP_S || 10);
	// The owner's voice by default: Gemini 3.1 Flash TTS through OpenRouter, where the reload happens; not with Kokoro.
	const VOICE = process.env.NARRATION_VOICE || 'openrouter-gemini';
	const deck = await buildNarrationDeck();
	const b64 = Buffer.from(deck.bytes).toString('base64');
	// With the shared helper ahead of it, for `feybonWatch` / `feybonStallReport` (show-editor.js, #2988).
	const source = withEditorHelper(fs.readFileSync(path.join(here, 'present-narration-probe.js'), 'utf8'));
	const call = (expr) => wd('POST', `/session/${id}/execute/async`, { script: `${source}\nconst done = arguments[arguments.length - 1];\nPromise.resolve().then(() => ${expr}).then(done, (e) => done({ error: String(e) }));`, args: [] });
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const mac = UDID === 'mac';
	const readMB = async () => (mac ? new Map() : simulatorWebContentMB());
	const failIf = (r, what) => {
		if (r?.error) throw new Error(`${what}: ${r.error}`);
		return r;
	};
	const arm = async (voice, seconds, untilSlide = 0) => {
		const out = { arm: voice ? 'voice on' : 'voice off', voice, samples: [] };
		try {
			await wd('POST', `/session/${id}/url`, { url: `${BASE}/` });
			await wd('POST', `/session/${id}/execute/sync`, { script: fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8'), args: [] });
			await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` });
			failIf(await call(`feybonNarrationReceive(${JSON.stringify(b64)}, 0, 1)`), 'sending the deck');
			const imported = failIf(await call(`feybonNarrationImport(${JSON.stringify(NARRATION_TITLE)})`), 'importing the deck');
			Object.assign(out, { importMs: imported.importMs, ua: imported.ua, width: imported.width });
			failIf(await call(`feybonNarrationVoice(${JSON.stringify(VOICE)})`), 'installing the stand-in voice');
			// A settle time, as runPresentMemoryProbe reads: memory has no "settled" event.
			await sleep(8000);
			const m0 = await readMB();
			const played = failIf(await call(`feybonNarrationReady(${voice})`), 'opening Present');
			out.total = played.total;
			// A real touch on Play, as a presenter's: iOS unlocks audio only for one (the first run's scripted click left
			// the voice arm on slide 1 for its whole eight minutes). composeTouchTap delivers its taps the same way.
			// PRESS PLAY THE WAY A PERSON DOES. Play's handler resumes Present's AudioContext (Suono `unlock()`), and iOS only
			// allows that inside a real user gesture: a scripted click() started Present with audio suspended, so narration
			// never began (run 43993979079); a WebDriver touch action never reached Play's click handler at all (44000481706,
			// 44007265415). A WebDriver ELEMENT click is a native click Safari counts as a gesture. The ladder is the one the
			// focus-sync probe uses (element click, touch tap, mouse click), and the way that worked is logged.
			const release = () => wd('DELETE', `/session/${id}/actions`).catch(() => {});
			const pointer = (type, extra = []) => async () =>
				wd('POST', `/session/${id}/actions`, {
					actions: [{ type: 'pointer', id: type === 'touch' ? 'finger' : 'mouse', parameters: { pointerType: type }, actions: [{ type: 'pointerMove', duration: 0, x: played.x, y: played.y }, { type: 'pointerDown', button: 0 }, ...extra, { type: 'pointerUp', button: 0 }] }],
				});
			const ways = [
				[
					'element click',
					async () => {
						const el = await wd('POST', `/session/${id}/execute/sync`, { script: `${source}\nreturn feybonNarrationPlayButton();`, args: [] });
						const ref = el?.['element-6066-11e4-a52e-4f735466cecf'] ?? Object.values(el || {})[0];
						if (!ref) throw new Error('no Play button to click');
						await wd('POST', `/session/${id}/element/${ref}/click`, {});
					},
				],
				['touch tap', pointer('touch', [{ type: 'pause', duration: 80 }])],
				['mouse click', pointer('mouse', [{ type: 'pause', duration: 50 }])],
				// Last: a scripted click, which run 43993979079 showed DOES start Present. iOS does not count it as a gesture,
				// so audio stays suspended (each sample logs `audio suspended`); the probe then walks the deck with Next, and judges
				// the narration fetched per slide, not what was played.
				['script click', async () => failIf(await call('feybonNarrationScriptClick()'), 'the scripted click')],
			];
			let started = null;
			const tried = [];
			await call('feybonNarrationEvents()');
			for (const [name, press] of ways) {
				await release();
				await call('feybonNarrationEvents()');
				try {
					await press();
				} catch (e) {
					tried.push(`${name} threw ${String(e.message || e).slice(0, 120)}`);
					continue;
				}
				await release();
				started = await call('feybonNarrationStarted(5000)');
				// What the page saw of this press, and what the dock reads after it: a failure names its own cause.
				const seen = await call('feybonNarrationEvents()');
				const dock = await call('feybonNarrationDock()');
				tried.push(`${name}: ${started?.error ? 'not playing' : 'playing'} (events ${JSON.stringify(seen)}, dock ${JSON.stringify(dock)})`);
				if (!started?.error) {
					out.pressedWith = name;
					break;
				}
			}
			console.log(`${LABEL}: narration ${out.arm}: pressing Play: ${tried.join('; ')}`);
			if (!out.pressedWith) throw new Error(`Present never started: ${tried.join('; ')}`);
			const t0 = Date.now();
			let peak = 0;
			// WALK THE DECK. On the iOS Simulator no WebDriver press reaches the page (run 44017516008 logged no events for an
			// element click, a touch tap or a mouse click), so only a script click starts Present, and iOS keeps audio suspended
			// after one: narration stays on its first sentence. The memory under test is the narration the page fetches and
			// keeps, and that is fetched per slide on navigation whether or not audio runs. So the probe presses Next every
			// STEP_S, as a presenter would, and reads the page and the footprint every SAMPLE_S.
			let nextSample = SAMPLE_S;
			while (Date.now() - t0 < seconds * 1000) {
				await sleep(STEP_S * 1000);
				await call('feybonNarrationNext()');
				// The judged arm stops on WORK: once Present stands on the target slide, take a last sample and end the arm.
				const reached = untilSlide > 0 && ((await call('feybonNarrationSample()'))?.slide ?? 0) >= untilSlide;
				if (!reached && (Date.now() - t0) / 1000 < nextSample) continue;
				nextSample += SAMPLE_S;
				const s = await call('feybonNarrationSample()');
				const g = growthMB(m0, await readMB());
				peak = Math.max(peak, g.grew);
				out.samples.push({ t: Math.round((Date.now() - t0) / 1000), grewMB: g.grew, ...s });
				out.baseMB = g.baseMB;
				console.log(`${LABEL}: narration ${out.arm} +${out.samples.at(-1).t}s: slide ${s?.slide}, audio ${s?.audio}, ${s?.speech} spoken (${s?.pcm} as PCM), ${s?.liveMB} MB audio held of ${s?.decodedMB} MB decoded, WebKit +${g.grew} MB above ${g.baseMB} MB${s?.mark === played.mark ? '' : ', THE PAGE RELOADED'}`);
				if (s?.mark !== played.mark || reached) break;
			}
			out.playedS = Math.round((Date.now() - t0) / 1000);
			out.peakGrewMB = peak;
			out.alive = out.samples.at(-1)?.mark === played.mark;
			// Reported, never judged: the audio still uncollected after the page is pushed to collect. It tells collection
			// lag (falls to a few clips) from audio something still holds (stays high); see feybonNarrationPressure.
			const p = await call('feybonNarrationPressure()').catch((e) => ({ error: String(e.message || e).slice(0, 120) }));
			out.pressure = p;
			console.log(`${LABEL}: narration ${out.arm} after collection pressure: ${p?.error ? `ERROR ${p.error}` : `${p.beforeMB} -> ${p.afterMB} MB of decoded audio uncollected (${p.clips} clips, ${p.decodedMB} MB decoded in all)`}`);
		} catch (e) {
			out.error = String(e.message || e).slice(0, 300);
			console.log(`${LABEL}: narration ${out.arm}: ERROR ${out.error}`);
		}
		return out;
	};
	const arms = [await arm(true, PLAY_S, TARGET_SLIDE), ...(SILENT_S > 0 ? [await arm(false, SILENT_S)] : [])];
	const steps = narrationChecks(arms, { slides: deck.slides, capMB: CAP_MB, audioCapMB: AUDIO_CAP_MB, memory: !mac, targetSlide: TARGET_SLIDE });
	const failed = steps.filter((s) => !s.pass);
	return { ok: failed.length === 0, error: failed.map((s) => s.name).join('; ') || undefined, ua: arms[0].ua, width: arms[0].width, voice: VOICE, deckBytes: deck.bytes.length, arms, steps };
}

/** How a step's detail notes that Present loaded under the Studio's "Loading Present…" cover. */
function coverNote(s, first = false) {
	return s.covered ? ` (Present loaded under its cover${first ? ' first' : ''})` : '';
}

/**
 * Open Present by REAL presses, as the keepalive and lifecycle probes do: WebDriver's ELEMENT click (a user gesture with
 * no finger hold), then up to two WebDriver touches at the button if that opened nothing. A touch the page saw held
 * LONG_PRESS_MS or more was a long press, which iOS never turns into a click, so it is delivered once more (tap-guard.mjs,
 * followups.d/3223-p1). `wait(ms)` names the probe's own open wait (`feybonKeepaliveOpened`, `feybonLifecycleWaitOpen`),
 * which runs on while the Studio's "Loading Present…" cover shows; no press follows while it shows, since a press there
 * lands on the cover and cancels the open. Returns the last wait's state and what each press did.
 */
async function pressPresent(d, wait) {
	const taps = [];
	await d.call('feybonKeepalivePresentAt()');
	await d.call('feybonKeepaliveArmTap()');
	await d.elementClick('feybonKeepaliveHelpers().presentButton()');
	let s = await d.call(wait(30000));
	const saw = s.log ? ` (the page saw: ${(s.log.events || []).map((e) => e.type).join(' ') || 'no event'})` : '';
	taps.push(`${s.open ? 'an element click' : `an element click that opened nothing${saw}`}${coverNote(s, true)}`);
	for (let attempt = 0; attempt < 2 && !s.open && !s.loading; attempt++) {
		// Measured again each time: the element click scrolls the button into view, so an earlier position is stale.
		const at = await d.call('feybonKeepalivePresentAt()');
		await d.call('feybonKeepaliveArmTap()');
		await d.touchTap(at.x, at.y);
		s = await d.call(wait(8000));
		const hold = tapHold(s.log ?? (await d.call('({ events: (window.__kaTap || { events: [] }).events })')));
		taps.push(`${hold === null ? 'a touch the page never saw' : `a touch held ${hold} ms`}${coverNote(s)}`);
		if (hold !== null && hold < LONG_PRESS_MS) break;
	}
	if (s.loading) taps.push('Present still loading under its cover');
	return { s, taps: taps.join(', then ') };
}

/**
 * The Present keep-alive probe (PROBE=present-keepalive, PR #3333): what keeps a playing deck playing on an iPhone, in
 * real Mobile Safari. Present opens on the Studio's own deck and must hold a screen wake lock; Fullscreen, which iPhone
 * Safari cannot grant, turns on the immersive layout and its chrome fades; a REAL WebDriver touch tap on the slide brings
 * the chrome back; Play puts the captions on the slide with a moving highlight; Next while playing plays the next slide
 * on its own with the lock still held; closing stops the narration. The verdict is present-keepalive-probe.js
 * `feybonKeepaliveChecks`: states reached, never durations (HARD RULE #32).
 */
/**
 * The WebDriver verbs a page probe drives with, bound to one session and to the probe's source, which goes ahead of every
 * script so its helpers exist in whichever window is current. `elementClick` is WebDriver's ELEMENT click (a real gesture
 * to Safari, with no finger hold); `touchTap` is a WebDriver touch at a point, which a slow simulator can stretch into a
 * long press (tap-guard.mjs).
 */
function probeDriver(id, source) {
	const call = async (expr) => {
		const r = await wd('POST', `/session/${id}/execute/async`, { script: `${source}\nconst done = arguments[arguments.length - 1];\nPromise.resolve().then(() => ${expr}).then(done, (e) => done({ error: String(e) }));`, args: [] });
		if (r?.error) throw new Error(`${expr}: ${r.error}`);
		return r;
	};
	const elementClick = async (expr) => {
		const el = await wd('POST', `/session/${id}/execute/sync`, { script: `${source}\nreturn ${expr};`, args: [] });
		const ref = el?.['element-6066-11e4-a52e-4f735466cecf'] ?? (el ? Object.values(el)[0] : null);
		if (!ref) throw new Error(`no element for ${expr}`);
		await wd('POST', `/session/${id}/element/${ref}/click`, {});
	};
	const touchTap = (x, y) => wd('POST', `/session/${id}/actions`, { actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x, y }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] }).then(() => wd('DELETE', `/session/${id}/actions`).catch(() => {}));
	const shot = deviceShot;
	const switchTo = (handle) => wd('POST', `/session/${id}/window`, { handle });
	return { id, call, elementClick, touchTap, shot, switchTo };
}

/** The Studio with the probe's seeded settings: the site first (settings live on its origin), then /studio/. */
async function openSeededStudio(id) {
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/` });
	await wd('POST', `/session/${id}/execute/sync`, { script: fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8'), args: [] });
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` });
}

/**
 * The verdict, run in Node from the same source the page ran (its functions touch no DOM at definition): the probe's
 * `checks` function over the record `r`, plus a failed step when the drive threw. Logs one line; returns ok, error, steps.
 */
function probeVerdict(source, checks, r, error, title, opts) {
	const sandbox = {};
	vm.createContext(sandbox);
	vm.runInContext(source, sandbox);
	const steps = sandbox[checks](r, opts);
	if (error) steps.push({ name: 'the probe ran to the end', pass: false, detail: error });
	console.log(`${LABEL}: ${title}: ${steps.map((x) => `${x.pass ? 'ok' : 'FAIL'} ${x.name}${x.detail ? ` (${x.detail})` : ''}`).join(' | ')}`);
	const failed = steps.filter((x) => !x.pass);
	return { ok: failed.length === 0, error: failed.map((x) => x.name).join('; ') || undefined, steps };
}

async function runPresentKeepaliveProbe(id) {
	const source = fs.readFileSync(path.join(here, 'present-keepalive-probe.js'), 'utf8');
	// Present and the slide take WebDriver's ELEMENT click first: a real user gesture to Safari (it grants activation, so
	// the wake lock), with no finger hold for a slow simulator to stretch into a long press. Scripted touches did exactly
	// that on three of four macOS runs (holds of 406 to 25318 ms).
	const { call, touchTap, elementClick } = probeDriver(id, source);
	const r = {};
	let error = '';
	try {
		await openSeededStudio(id);
		await call('feybonKeepaliveArmErrors()');
		// Present opens from a REAL touch: WebKit grants the wake lock only inside a user gesture.
		// A slow simulator can stretch a WebDriver tap into a long press, which iOS never turns into a click (tap-guard.mjs,
		// followups.d/3223-p1). Read the hold the page saw; a long press is delivered again ONCE, the shape tap-guard uses.
		// A slow simulator can take well past 8 s to open Present from a click (run 44774104460: Safari took 175 s to launch).
		// pressPresent waits for the state with a wide bound, and never touches the button's spot once Present is up (the
		// dialog covers it) or while its loading cover shows (a touch there cancels the open).
		const pressed = await pressPresent({ call, touchTap, elementClick }, (ms) => `feybonKeepaliveOpened(${ms})`);
		r.taps = pressed.taps;
		r.open = await call('feybonKeepaliveOpen()');
		r.immersive = await call('feybonKeepaliveImmersive()');
		// A real finger: a WebDriver touch at the slide, as the owner taps it, re-delivered ONCE if iOS read it as a long press
		// (no click follows a long press, so the tap rule never sees it): the same guard as the Present tap above.
		const slideHolds = [];
		await call('feybonKeepaliveArmTap()');
		await elementClick('feybonKeepaliveHelpers().backdrop()');
		r.shown = await call('feybonKeepaliveShown()');
		slideHolds.push(r.shown.shown ? 'an element click' : 'an element click that showed nothing');
		for (let attempt = 0; attempt < 2 && !r.shown.shown; attempt++) {
			await call('feybonKeepaliveArmTap()');
			await touchTap(r.immersive.x, r.immersive.y);
			r.shown = await call('feybonKeepaliveShown()');
			const hold = tapHold(await call('({ events: (window.__kaTap || { events: [] }).events })'));
			slideHolds.push(hold === null ? 'a touch the page never saw' : `a touch held ${hold} ms`);
			if (hold !== null && hold < LONG_PRESS_MS) break;
		}
		r.slideTaps = slideHolds.join(', then ');
		r.wakeAfterTap = await call('feybonKeepaliveWake()');
		r.play = await call('feybonKeepalivePlay()');
		r.next = await call('feybonKeepaliveNext()');
		r.close = await call('feybonKeepaliveClose()');
		r.voiceOn = await call('feybonKeepaliveVoiceOn()');
	} catch (e) {
		error = String(e.message || e).slice(0, 300);
	}
	return { ...probeVerdict(source, 'feybonKeepaliveChecks', r, error, 'present keep-alive', { realSafari: true }), ua: r.open?.ua, width: r.open?.width };
}

/**
 * The Present lifecycle probe (PROBE=present-lifecycle, #4458): one lifecycle of Present's place, in real Mobile Safari,
 * with real WebDriver touch swipes. iPad: tap rail slide 3, Present, swipe left twice, close, tap rail slide 2, Present
 * must open on 2. iPhone: Present, swipe left twice, close, Present must open on 1 again. Present opens from WebDriver's
 * ELEMENT click, then a touch at the button if that opened nothing (the keepalive probe's guard: a slow simulator can
 * stretch a touch into a long press), then a scripted click if the simulator lost both; no press lands while the
 * "Loading Present…" cover shows, since a press there cancels the open. The slide turns ONLY by touch swipes. The verdict is present-lifecycle-probe.js
 * `feybonLifecycleChecks`: states reached, never durations (HARD RULE #32). A simulator, not the owner's device, so a
 * card cites "iOS Simulator" (HARD RULE #23).
 */
async function runPresentLifecycleProbe(id) {
	// The keepalive probe goes first: its Present-button helpers open Present here too.
	const source = ['present-keepalive-probe.js', 'present-lifecycle-probe.js'].map((f) => fs.readFileSync(path.join(here, f), 'utf8')).join('\n');
	const d = probeDriver(id, source);
	const r = {};
	let error = '';
	const swipe = async () => {
		const at = await d.call('feybonLifecycleSwipeAt()');
		await wd('DELETE', `/session/${id}/actions`).catch(() => {});
		await wd('POST', `/session/${id}/actions`, {
			actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x: at.x1, y: at.y }, { type: 'pointerDown', button: 0 }, { type: 'pointerMove', duration: 250, x: at.x2, y: at.y }, { type: 'pointerUp', button: 0 }] }],
		});
		await wd('DELETE', `/session/${id}/actions`).catch(() => {});
	};
	const openPresent = async () => {
		const pressed = await pressPresent(d, (ms) => `feybonLifecycleWaitOpen(${ms})`);
		let s = pressed.s;
		const taps = [pressed.taps];
		// The simulator loses taps here, not the Studio: on every iOS run so far (50916566447, 51966197140, 51973124407) the
		// element click reached the page as a bare touchstart and the next touch not at all; only a third press worked, and only
		// when the simulator did not stretch it into a long press (51966197140: held 19 s, no click). How Present opens is not
		// this probe's question (the keepalive and Studio suites prove a real tap opens it); where it opens is. So, as the
		// fill-stage probe does, a scripted click on the same button ends the open, and the detail says it was needed.
		if (!s.open && !s.loading) {
			await d.call('(feybonKeepaliveHelpers().presentButton().click(), true)');
			s = await d.call('feybonLifecycleWaitOpen(30000)');
			taps.push(`${s.open ? 'a scripted click' : 'a scripted click that opened nothing'}${coverNote(s)}`);
			if (s.loading) taps.push('Present still loading under its cover');
		}
		return { s, taps: taps.join(', then ') };
	};
	// A rail click that lands before the Studio answers selects nothing (iPad run 50911315262: Present then rightly opened
	// on slide 1). Click until the rail marks the slide selected, three tries, and report each, so the verdict names it.
	const pickRail = async (i) => {
		const taps = [];
		let picked = false;
		for (let attempt = 0; attempt < 3 && !picked; attempt++) {
			await d.elementClick(`feybonLifecycleHelpers().rail()[${i}]`);
			picked = await d.call(`feybonLifecycleWaitPicked(${i}, 8000)`);
			taps.push(picked ? 'an element click' : 'an element click that selected nothing');
		}
		return { picked, taps: taps.join(', then ') };
	};
	const close = async () => {
		await d.elementClick(`feybonKeepaliveHelpers().button('Exit present')`);
		let s = await d.call('feybonLifecycleWaitClosed(8000)');
		if (s.open) {
			// The chrome can fade on a touch device; a scripted click on the same button is still Present's own close.
			r.closeBy = 'a scripted click, after an element click left Present open';
			await d.call(`(feybonKeepaliveHelpers().button('Exit present').click(), true)`);
			s = await d.call('feybonLifecycleWaitClosed(8000)');
		}
		return s;
	};
	try {
		await openSeededStudio(id);
		r.ready = await d.call('feybonLifecycleReady()');
		const ipad = LABEL === 'iPad';
		const [a, b, c] = ipad ? [3, 5, 2] : [1, 3, 1];
		if (ipad) r.pickFirst = await pickRail(2);
		const first = await openPresent();
		r.first = first.s;
		r.firstTaps = first.taps;
		d.shot('1-open');
		await swipe();
		r.swipe1 = await d.call(`feybonLifecycleWaitAt(${a + 1}, 8000)`);
		await swipe();
		r.swipe2 = await d.call(`feybonLifecycleWaitAt(${b}, 8000)`);
		d.shot('2-swiped');
		r.closed = await close();
		d.shot('3-closed');
		if (ipad) r.pickAgain = await pickRail(1);
		const again = await openPresent();
		r.reopen = await d.call(`feybonLifecycleWaitAt(${c}, 4000)`);
		r.reopenTaps = again.taps;
		d.shot('4-reopened');
	} catch (e) {
		error = String(e.message || e).slice(0, 300);
	}
	return { ...probeVerdict(source, 'feybonLifecycleChecks', r, error, 'present lifecycle', { device: LABEL }), ua: r.ready?.ua, width: r.ready?.width };
}

/**
 * The Fill Stage probe (PROBE=present-fill-stage, #4016): Present's Fill Stage button on an iPad, in real Mobile Safari.
 * The Studio opens Present; a REAL WebDriver click on Stage opens the Stage window (a new tab on iPad); back on the
 * console, a real click on Fill Stage. Then the Stage is read: full screen in one press, or the "Tap or click to fill the
 * screen" hint. On the hint path the probe switches to the Stage and taps it, a WebDriver touch first and then, if iOS
 * read that as nothing, an element click. It passes when the Stage ends full screen, the
 * hint is gone and the console shows Fill Stage pressed. The verdict is present-fill-stage-probe.js `feybonFillChecks`:
 * states reached, never durations (HARD RULE #32). This is the 🚦 card's ceiling for #4016: a simulator, not the
 * owner's iPad, so the card says "iOS Simulator", never "a real iPad" (HARD RULE #23).
 */
async function runPresentFillStageProbe(id) {
	// The keepalive probe goes first: the Fill Stage probe builds on its helpers.
	const source = ['present-keepalive-probe.js', 'present-fill-stage-probe.js'].map((f) => fs.readFileSync(path.join(here, f), 'utf8')).join('\n');
	const d = probeDriver(id, source);
	const r = {};
	let error = '';
	try {
		await openSeededStudio(id);
		await fillOpenPresent(d, r);
		const handles = await fillOpenStage(d, r);
		// Fill Stage on the console only where the browser can hand it the click (§16); on iPad Safari, the Stage's pill.
		r.button = await d.call('feybonFillButtonNow()');
		if (r.button.present) await fillPressFill(d, r, handles);
		else {
			await d.switchTo(handles.stage);
			r.afterPress = r.mode;
		}
		await fillTapStage(d, r);
		r.stageTapLog = (await d.call('feybonFillStageLog()').catch(() => '')) || '';
		r.end = await d.call('feybonFillStageState(2000)');
		d.shot('stage-end');
		// Any exit brings the pill back: here the page's own exit, as the browser's exit control or a swipe does.
		if (r.end.full && !r.button.present) r.exit = await d.call('feybonFillStageExit(5000)');
		await d.switchTo(handles.console);
		r.buttonAfter = await d.call('feybonFillButtonNow()');
	} catch (e) {
		error = String(e.message || e).slice(0, 300);
	}
	return { ...probeVerdict(source, 'feybonFillChecks', r, error, 'fill stage'), ua: r.present?.ua, width: r.present?.width, arm: r };
}

/** The hold the page saw, from its own event times (tap-guard.mjs `tapHold`, on the Fill Stage probe's log format). */
function fillHold(events) {
	const t = (type) => {
		const m = new RegExp(`${type}@[^ ]*~(\\d+)`).exec(events);
		return m ? Number(m[1]) : null;
	};
	const a = t('touchstart');
	const b = t('touchend');
	return a !== null && b !== null ? b - a : null;
}

/**
 * Press a console button the way a finger does: a WebDriver touch, delivered again ONCE when the page saw no click from
 * it (the slow simulator's long press, tap-guard.mjs), then a WebDriver element click as the last resort. `done()` says
 * whether the press took. On the iPad a real element click first left the finger down (run 49170366391: pointerdown and
 * touchstart, never touchend), so the touch goes first. Returns how it took and what the page saw of each try.
 */
async function fillPressButton(d, label, done) {
	const seen = [];
	for (let attempt = 1; attempt <= 2; attempt++) {
		await d.call('feybonFillLog()');
		const at = await d.call(`feybonFillButtonAt(${JSON.stringify(label)})`);
		if (!at) throw new Error(`no visible ${label} button`);
		await d.touchTap(at.x, at.y);
		const took = await done();
		const events = (await d.call('feybonFillLog()')).events;
		const hold = fillHold(events);
		seen.push(`touch ${attempt} at ${at.x},${at.y}${hold === null ? '' : `, held ${hold} ms`}: ${events}`);
		if (took) return { by: `a touch (try ${attempt})`, seen };
		if (/click@/.test(events)) break; // a click reached the page and did nothing: no second touch
	}
	await d.call('feybonFillLog()');
	try {
		await d.elementClick(`feybonFillHelpers().${label === 'Present' ? 'presentButton()' : `button(${JSON.stringify(label)})`}`);
	} catch (e) {
		seen.push(`an element click threw (${String(e.message).slice(0, 80)})`);
	}
	const took = await done();
	seen.push(`an element click: ${(await d.call('feybonFillLog()')).events}`);
	return { by: took ? 'an element click' : '', seen };
}

/** Present: a real click, then a touch at the button, then a script click (Present itself needs no gesture; the iPad
 * Present-landscape suite opens it by script). Each attempt logs what the page received. */
async function fillOpenPresent(d, r) {
	await d.call('feybonFillPresentAt()');
	await d.call('feybonFillArmLog()');
	const tries = [
		['a real click', () => d.elementClick('feybonFillHelpers().presentButton()')],
		['a touch', async () => {
			const at = await d.call("feybonFillButtonAt('Present')");
			console.log(`${LABEL}: Present at ${JSON.stringify(at)}`);
			await d.touchTap(at.x, at.y);
		}],
		['a script click', () => d.call('feybonFillHelpers().presentButton().click()')],
	];
	const seen = [];
	for (const [how, act] of tries) {
		try {
			await act();
			r.present = await d.call('feybonFillPresentOpen(15000)');
			r.presentBy = how;
			break;
		} catch (e) {
			seen.push(`${how}: ${(await d.call('feybonFillLog()')).events}`);
			console.log(`${LABEL}: ${how} did not open Present (${String(e.message).slice(0, 120)})`);
			// A press on the "Loading Present…" cover cancels the open it shows: never press again while it is up.
			if (await d.call('feybonKeepaliveHelpers().loading()')) {
				seen.push('Present still loading under its cover');
				break;
			}
		}
	}
	r.presentLog = seen.join(' | ');
	if (!r.present) throw new Error('Present never opened');
}

/** The Stage opens a window, which Safari allows only on a real gesture: never a script click. Returns both handles. */
async function fillOpenStage(d, r) {
	const consoleHandle = await wd('GET', `/session/${d.id}/window`);
	const before = await wd('GET', `/session/${d.id}/window/handles`);
	let stageHandle = null;
	const stagePress = await fillPressButton(d, 'Stage', async () => {
		for (let i = 0; i < 20 && !stageHandle; i++) {
			const now = await wd('GET', `/session/${d.id}/window/handles`);
			r.windows = now.length;
			stageHandle = now.find((x) => !before.includes(x)) || null;
			if (!stageHandle) await sleep(500);
		}
		return !!stageHandle;
	});
	r.stageBy = stagePress.by;
	r.stageLog = stagePress.seen.join(' | ');
	console.log(`${LABEL}: Stage: ${r.stageBy || 'no window'}; ${r.stageLog}`);
	if (!stageHandle) throw new Error(`no Stage window opened (${r.windows} windows)`);
	await d.switchTo(stageHandle);
	r.stage = await d.call('feybonFillStageReady(90000)');
	// Watched from before the press: run 50353021868 drew no hint, and only the Stage can say whether the console's
	// message arrived and what its own request answered.
	await d.call('feybonFillStageWatch()');
	// The pill (pill mode) or nothing (console mode): read before the console, as the Stage shows it on its own.
	r.mode = await d.call('feybonFillStagePill(15000)');
	await d.switchTo(consoleHandle);
	return { console: consoleHandle, stage: stageHandle };
}

/**
 * Fill Stage on the console, pressed until the console shows it took: its notice (the hint path) or aria-pressed
 * (filled). POLLED, not one read after a fixed wait: the notice can be gone again by then (run 50370335681 read none
 * after 3.5 s, pressed again, and spent the hint's 20 s before its first tap). The console waits up to 2.5 s for the
 * Stage's answer, so each check polls 15 times, 250 ms apart (longer on a slow simulator). What the console showed is
 * kept at once: run 49173675993 saw it take, and then the simulator stopped answering before anything was recorded.
 */
async function fillPressFill(d, r, handles) {
	const fillPress = await fillPressButton(d, 'Fill Stage', async () => {
		for (let waited = 0; waited <= 3500; waited += 250) {
			const n = await d.call('feybonFillNotice()');
			const b = await d.call('feybonFillButton(1000)');
			r.fillTook = { notice: n.text, pressed: b.pressed };
			if (/Tap or click the Stage/.test(n.text) || b.pressed) return true;
			await sleep(250);
		}
		return false;
	});
	console.log(`${LABEL}: when Fill Stage took, the console showed ${JSON.stringify(r.fillTook)}`);
	r.notice = { text: r.fillTook?.notice || '' };
	r.fillLog = `${fillPress.by || 'nothing took'}; ${fillPress.seen.join(' | ')}`;
	console.log(`${LABEL}: Fill Stage: ${r.fillLog}`);
	await d.switchTo(handles.stage);
	// No screenshot here: `simctl io screenshot` is slow on the runner, and it spent the hint's 20 s before the first tap
	// (run 50323192446: both touches reached the Stage, and no request was made). The end screenshot shows the outcome.
	r.afterPress = await d.call('feybonFillStageState(3000)');
}

/**
 * On the hint path, tap the Stage: a touch first, as a finger taps (run 49176906522's element click came first, reached
 * the Stage with no activation, and disarmed it); twice, since the slow simulator can read the first touch as a long
 * press and the Stage stays armed (§15.3); an element click last, though on iPadOS it carries no activation.
 */
async function fillTapStage(d, r) {
	const taps = [];
	let st = r.afterPress;
	const armed = !st.full && !!st.hint;
	for (let attempt = 1; armed && attempt <= 2 && !st.full; attempt++) {
		const at = await d.call('feybonFillStageTapAt()');
		await d.touchTap(at.x, at.y);
		st = await d.call('feybonFillStageState(5000)');
		taps.push(st.full ? `touch ${attempt} filled it` : `touch ${attempt} did not`);
	}
	if (taps.length && !st.full) {
		try {
			await d.elementClick('document.body');
			st = await d.call('feybonFillStageState(5000)');
			taps.push(st.full ? 'an element click filled it' : 'an element click did not');
		} catch (e) {
			taps.push(`an element click failed (${String(e.message).slice(0, 80)})`);
		}
	}
	r.taps = taps.join(', then ');
}

/**
 * The font cache probe (font-cache-probe.js, PROBE=font-cache): the control arm on STUDIO_URL, where font-cache-server.mjs
 * refuses the warm-up, then the warm arm on WARM_URL, each a fresh Studio on its own origin so each starts with a cold
 * cache. Both arms must pass: the control proves the probe can see a miss, the warm arm is the finding.
 */
async function runFontCacheProbe(id) {
	const source = withEditorHelper(fs.readFileSync(path.join(here, 'font-cache-probe.js'), 'utf8'));
	const steps = [];
	let last = null;
	for (const [arm, origin] of [
		['control', BASE],
		['warm', process.env.WARM_URL || 'http://localhost:4322'],
	]) {
		// Seeded on the server's blank page, not the landing page: the landing page's slide previews fetch faces (8 at the
		// iPad's width), and on the warm port the Studio then read those from the cache, so the server never saw them and the
		// warm arm could not prove the Studio warmed all 31 itself (#3095). `since` is stamped before the first page of this
		// origin, so the probe can check that nothing before the Studio fetched a face.
		const since = Date.now();
		await wd('POST', `/session/${id}/url`, { url: `${origin}/__probe/blank` });
		await wd('POST', `/session/${id}/execute/sync`, { script: fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8'), args: [] });
		await wd('POST', `/session/${id}/url`, { url: `${origin}/studio/` });
		last = await wd('POST', `/session/${id}/execute/async`, {
			script: `${source}\nconst done = arguments[arguments.length - 1];\nfeybonFontCacheProbe(${JSON.stringify(arm)}, ${since}).then(done, (e) => done({ ok: false, error: String(e), steps: [] }));`,
			args: [],
		});
		steps.push(...(last.steps || []).map((s) => ({ ...s, name: `${arm} · ${s.name}` })));
	}
	const failed = steps.filter((s) => !s.pass);
	return { ok: failed.length === 0, error: failed.map((s) => s.name).join('; ') || undefined, ua: last?.ua, width: last?.width, steps };
}

/** Run `call`, an expression that returns a probe's result promise, in the page after `source`: one execute/async. */
function callProbe(id, source, call) {
	return wd('POST', `/session/${id}/execute/async`, {
		script: `${source}\nconst done = arguments[arguments.length - 1];\n${call}.then(done, (e) => done({ ok: false, error: String(e), steps: [] }));`,
		args: [],
	});
}

/**
 * The journeys probe (journeys-probe.js, PROBE=journeys): the core journeys that lose a person's work, on this device. The
 * first half in a fresh Studio (decks, import, PDF, full storage); then a SECOND WebDriver window on the same Studio,
 * which must show deck A's sentence and saves one of its own (two tabs); then the first window is reloaded for real and
 * the last half checks nothing typed was lost (devices-weekly.yml, docs/e2e-live/journeys.ts).
 */
async function runJourneysProbe(id) {
	const source = withEditorHelper(fs.readFileSync(path.join(here, 'journeys-probe.js'), 'utf8'));
	const steps = [];
	const errors = [];
	// Each stage's steps are kept even when a later stage, or WebDriver itself, fails: a red run names how far it got.
	const stage = async (prefix, call) => {
		try {
			const r = await call();
			steps.push(...(r?.steps || []).map((s) => ({ ...s, name: prefix ? `${prefix} · ${s.name}` : s.name })));
			if (!r?.ok) errors.push(r?.error || `${prefix || 'first tab'} failed`);
			return r ?? { ok: false };
		} catch (e) {
			errors.push(`${prefix || 'first tab'}: ${e.message}`);
			return { ok: false };
		}
	};
	const done = (ua, width) => ({ ok: errors.length === 0 && steps.every((s) => s.pass), error: errors.join('; ') || steps.filter((s) => !s.pass).map((s) => s.name).join('; ') || undefined, ua, width, steps });
	const run = (call) => callProbe(id, source, call);
	// One execute call per stage: WebDriver caps each at 360 s, and a simulator's PDF build alone can take minutes.
	const opened = await stage('', () => studioPage(id, 'journeys-probe.js', 'feybonJourneysProbe'));
	if (!opened.ok) return done(opened.ua, opened.width);
	// A red stage does not stop the rest: a weekly run reports every journey, not only the first that failed.
	await stage('', () => run('feybonJourneysPdf()'));
	// Two tabs BEFORE full storage, so the refused-save stubs can never touch this tab's state first. Tab B stays open
	// until tab A shows its sentence (as typed-text-invariant.spec.ts does), so it is never closed mid-save.
	const home = await wd('GET', `/session/${id}/window`);
	const second = await stage('second tab', async () => {
		const tab = await wd('POST', `/session/${id}/window/new`, { type: 'tab' });
		if (!tab?.handle) throw new Error(`no second window (${JSON.stringify(tab)})`);
		await wd('POST', `/session/${id}/window`, { handle: tab.handle });
		await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` });
		return { ...(await run(`feybonJourneysSecondTab(${JSON.stringify(opened.deck)})`)), handle: tab.handle };
	});
	await wd('POST', `/session/${id}/window`, { handle: home }).catch((e) => errors.push(`back to the first tab: ${e.message}`));
	if (second.ok && second.said) await stage('', () => run(`feybonJourneysSeen(${JSON.stringify(second.said)})`));
	if (second.handle) {
		await wd('POST', `/session/${id}/window`, { handle: second.handle }).catch(() => {});
		await wd('DELETE', `/session/${id}/window`).catch((e) => errors.push(`closing the second tab: ${e.message}`));
		await wd('POST', `/session/${id}/window`, { handle: home }).catch((e) => errors.push(`back to the first tab: ${e.message}`));
	}
	await stage('', () => run(`feybonJourneysFullStorage(${JSON.stringify(opened)})`));
	await stage('after reload', async () => {
		await wd('POST', `/session/${id}/refresh`, {});
		return run(`feybonJourneysAfterReload(${JSON.stringify({ ...opened, second: second.said })})`);
	});
	return done(opened.ua, opened.width);
}

/**
 * The undo probe (undo-probe.js): the edit half in a fresh Studio, a real reload through WebDriver, then the after-reload
 * half. On the Mac it then presses a real ⌘Z (a WebDriver key action, which Safari delivers as a keydown) if the text is
 * still unchanged, since a Mac's keyboard needs no on-screen button.
 */
async function runUndoProbe(id) {
	const source = withEditorHelper(fs.readFileSync(path.join(here, 'undo-probe.js'), 'utf8'));
	const run = (call) => callProbe(id, source, call);
	const first = await studioPage(id, 'undo-probe.js', 'feybonUndoProbe');
	if (!first.ok) return first;
	await wd('POST', `/session/${id}/refresh`, {});
	const second = await run(`feybonUndoAfterReload(${JSON.stringify(first.before)}, ${JSON.stringify(first.after)})`);
	const steps = [...first.steps, ...(second.steps || []).map((s) => ({ ...s, name: `after reload · ${s.name}` }))];
	let ok = !!second.ok;
	let error = second.error;
	if (MAC) {
		const text = () => wd('POST', `/session/${id}/execute/sync`, { script: `${source}\nreturn undoProbeKit({ steps: [] }).deckText();`, args: [] });
		const t0 = Date.now();
		while ((await text()) === first.after && Date.now() - t0 < 20000) {
			await wd('POST', `/session/${id}/actions`, {
				actions: [{ type: 'key', id: 'kb', actions: [{ type: 'keyDown', value: '\uE03D' }, { type: 'keyDown', value: 'z' }, { type: 'keyUp', value: 'z' }, { type: 'keyUp', value: '\uE03D' }] }],
			});
			await new Promise((r) => setTimeout(r, 1000));
		}
		const now = await text();
		const pass = now === first.before;
		steps.push({ name: 'after reload · a real ⌘Z key undid the edit made before the reload', pass, detail: pass ? '' : JSON.stringify(String(now).slice(-40)) });
		// A Mac's undo after a reload is the ⌘Z key. Safari's Edit → Undo not reaching the history then
		// is a known gap (followups.d/2959-p3-mac-edit-menu-undo-after-reload.md): reported on its step, not failing the run.
		for (const s of steps) {
			if (!s.pass && /WebKit offers its undo command/.test(s.name)) {
				s.pass = true;
				s.name = `${s.name} — KNOWN GAP on macOS, followups.d/2959-p3-mac-edit-menu-undo-after-reload.md`;
			}
		}
		ok = pass && steps.every((s) => s.pass);
		error = ok ? undefined : [steps.filter((s) => !s.pass).map((s) => s.name).join('; '), pass ? '' : 'the ⌘Z key did not undo after the reload'].filter(Boolean).join('; ');
	}
	return { ok, error, ua: second.ua ?? first.ua, width: first.width, steps };
}

/**
 * The chat storage probe (chat-storage-probe.js): plant the threads an earlier build left in localStorage in a booted
 * Studio, reload for real, then check they moved to IndexedDB and measure the localStorage allowance
 * (engineering/decisions/2026-11-11-studio-storage-pointer-records.md §11).
 */
async function runChatStorageProbe(id) {
	const source = fs.readFileSync(path.join(here, 'chat-storage-probe.js'), 'utf8');
	const first = await studioPage(id, 'chat-storage-probe.js', 'feybonChatStorageProbe');
	if (!first.ok) return first;
	await wd('POST', `/session/${id}/refresh`, {});
	const second = await wd('POST', `/session/${id}/execute/async`, {
		script: `${source}\nconst done = arguments[arguments.length - 1];\nfeybonChatStorageAfterReload(${JSON.stringify(first.seed)}).then(done, (e) => done({ ok: false, error: String(e), steps: [] }));`,
		args: [],
	});
	const steps = [...first.steps, ...(second.steps || []).map((s) => ({ ...s, name: `after reload · ${s.name}` }))];
	return { ok: !!second.ok, error: second.error, ua: second.ua ?? first.ua, width: first.width, steps };
}

/**
 * The narrated Webpage export on real Mobile Safari (PROBE=narrated-export, narrated-export-probe.js, PR 4085): store a
 * fake OpenRouter key and the cloud voice, reload for real, then export a 30-slide deck as a narrated Webpage three times
 * on the loaded runner, against a fake voice in the page (HARD RULE #24). Two WebDriver calls per export (start it, then wait
 * for its file), so none outlives the 360 s script timeout. Run it with the warm harness or by hand; it has no suite entry.
 */
async function runNarratedExportProbe(id) {
	const source = withEditorHelper(fs.readFileSync(path.join(here, 'narrated-export-probe.js'), 'utf8'));
	const call = (expr) =>
		wd('POST', `/session/${id}/execute/async`, {
			script: `${source}\nconst done = arguments[arguments.length - 1];\nPromise.resolve(${expr}).then(done, (e) => done({ ok: false, error: String(e), steps: [] }));`,
			args: [],
		});
	const first = await studioPage(id, 'narrated-export-probe.js', 'feybonNarratedExportSeed');
	if (!first.ok) return { ok: false, error: first.error, ua: first.ua, width: first.width, steps: first.steps || [] };
	await wd('POST', `/session/${id}/refresh`, {});
	const parts = [await call('feybonNarratedExportSetup()')];
	if (parts[0].ok) for (let n = 1; n <= 3; n++) {
		// No busy workers here: the runner is the load (load average 300-770, #3523).
		const started = await call(`feybonNarratedExportRound(${n}, { load: false })`);
		parts.push(started);
		if (!started.ok) break;
		// Wait while the export works: up to four waits of 240 s, each its own call. Only an error, or no file at the end, fails.
		let done = await call('feybonNarratedExportAwait()');
		for (let w = 1; done.pending && w < 4; w++) done = await call('feybonNarratedExportAwait()');
		parts.push(done);
		if (!done.ok) break;
	}
	parts.push(await call('feybonNarratedExportFinish()'));
	const steps = [...first.steps, ...parts.flatMap((p) => p.steps || [])];
	const ok = parts.every((p) => p.ok);
	return { ok, error: ok ? undefined : parts.filter((p) => !p.ok).map((p) => p.error).join('; '), ua: parts[0].ua ?? first.ua, width: first.width, steps };
}

/**
 * The storage vault on real Mobile Safari (PROBE=vault, vault-probe.js): write through the vault's OPFS worker on
 * /proto/vault/, reload for real, read every file back. Run it with the warm harness or by hand; it has no suite entry.
 */
/** A whole-device screenshot (Safari's toolbar shows), named `${PROBE}-${LABEL}-${name}.png`; a failure is logged, not thrown. */
function deviceShot(name) {
	try {
		execFileSync('xcrun', ['simctl', 'io', UDID, 'screenshot', path.join(OUT, `${PROBE}-${LABEL}-${name}.png`)], { timeout: 30000, stdio: 'ignore' });
	} catch (e) {
		console.log(`${LABEL}: no ${name} screenshot (${String(e.message).slice(0, 120)})`);
	}
}

/**
 * The kit's phone drawer and dialog on real Mobile Safari (PROBE=sheet-fit, sheet-fit-probe.js, #4421): on /proto/sheet-page/
 * (a long page) and /proto/sheet/ (a page that cannot scroll, like the Studio's), each step's checks are the probe's, with a
 * whole-device screenshot at the open and focused steps so Safari's toolbar shows. The swipe is a real WebDriver touch
 * dragged down from the drawer's top. Run it with the warm harness (`/harness sh`); it has no suite entry.
 */
async function runSheetFitProbe(id) {
	const source = fs.readFileSync(path.join(here, 'sheet-fit-probe.js'), 'utf8');
	const call = (stepName) =>
		wd('POST', `/session/${id}/execute/async`, {
			script: `${source}\nconst done = arguments[arguments.length - 1];\nfeybonSheetFitProbe(${JSON.stringify(stepName)}).then(done, (e) => done({ ok: false, error: String(e), steps: [] }));`,
			args: [],
		});
	/** Drags one finger down by `dy`. It must end on screen: WebDriver refuses a move out of the viewport. */
	const drag = async (at, dy) => {
		await wd('DELETE', `/session/${id}/actions`).catch(() => {});
		const moves = Array.from({ length: 6 }, (_, i) => ({ type: 'pointerMove', duration: 40, x: at.x, y: at.y + Math.round((dy * (i + 1)) / 6) }));
		await wd('POST', `/session/${id}/actions`, {
			actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x: at.x, y: at.y }, { type: 'pointerDown', button: 0 }, ...moves, { type: 'pointerUp', button: 0 }] }],
		});
		await wd('DELETE', `/session/${id}/actions`).catch(() => {});
	};
	const steps = [];
	const geometry = {};
	let ok = true;
	let error;
	const DRAWER = ['prepare', 'open', 'focus', 'blur', 'close', 'prepare', 'reopen', 'swipe-target', 'swiped'];
	const DIALOG = ['prepare', 'dialog-open', 'dialog-focus', 'dialog-close'];
	/** Logs a step's result, with every check it did not meet. */
	const report = (slug, stepName, r) => {
		console.log(`${LABEL}: sheet-fit ${slug} ${stepName} ${r.ok ? 'ok' : 'FAIL'} ${JSON.stringify(r.geometry || r.point || '')} ${r.error || ''}`);
		for (const s of (r.steps || []).filter((x) => !x.pass)) console.log(`${LABEL}:   not met: ${s.name} (${s.detail})`);
		if (r.ok) return;
		ok = false;
		error = error || r.error || `${slug} ${stepName} failed`;
	};
	/** One run on a freshly loaded page, so a drawer left open cannot fail the dialog's checks. A step that threw ends it. */
	const run = async (page, slug, names) => {
		await wd('POST', `/session/${id}/url`, { url: `${BASE}${page}` });
		for (const stepName of names) {
			const r = await call(stepName);
			steps.push(...(r.steps || []));
			if (r.geometry) geometry[`${slug}-${stepName}`] = r.geometry;
			if (/open|focus/.test(stepName)) deviceShot(`${slug}-${stepName}`);
			if (r.point) {
				const refused = await drag(r.point, 200).then(() => '', (e) => String(e.message || e).slice(0, 300));
				r.steps.push({ name: `${page} ${stepName}: the driver sent the drag`, pass: !refused, detail: refused });
				steps.push(r.steps.at(-1));
				if (refused) r.ok = false;
			}
			report(slug, stepName, r);
			if (r.error) return;
		}
	};
	for (const names of [DRAWER, DIALOG]) {
		await run('/proto/sheet-page/', 'page', names);
		await run('/proto/sheet/', 'app', names);
	}
	return { ok, error, width: geometry['page-open']?.drawer?.right, steps, geometry };
}

async function runVaultProbe(id) {
	const source = fs.readFileSync(path.join(here, 'vault-probe.js'), 'utf8');
	const call = (expr) =>
		wd('POST', `/session/${id}/execute/async`, {
			script: `${source}\nconst done = arguments[arguments.length - 1];\nPromise.resolve(${expr}).then(done, (e) => done({ ok: false, error: String(e), steps: [] }));`,
			args: [],
		});
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/proto/vault/` });
	const first = await call('feybonVaultProbe()');
	if (!first.ok) return { ok: false, error: first.error, ua: first.ua, width: first.width, steps: first.steps || [] };
	await wd('POST', `/session/${id}/refresh`, {});
	const second = await call(`feybonVaultAfterReload(${JSON.stringify(first.seed)})`);
	const steps = [...first.steps, ...(second.steps || []).map((s) => ({ ...s, name: `after reload · ${s.name}` }))];
	return { ok: !!second.ok, error: second.error, ua: second.ua ?? first.ua, width: first.width, steps };
}

/**
 * The Studio's photo move into the vault and its move-back on real Mobile Safari (PROBE=media-vault, media-vault-probe.js,
 * vault slice 2): plant two photos the pre-slice-2 way, reload so the move runs, check the vault files and the backup and
 * turn the way back on, reload so the move-back runs, check the rows. Run it with the warm harness or by hand; it has no
 * suite entry.
 */
/**
 * The import quality probe (PROBE=import-quality, #4153): two JPEGs from lastra's encoder (q98 and q60) imported through
 * the Library with the JPEG choice, so Safari's own encoder (ImageIO) writes the re-save; the stored copies are read back
 * and held to the picture policy by import-quality.mjs `judge`: at most min(own, 90), never bigger. Run through the warm
 * harness (`/harness sh`), not a registered suite.
 */
async function runImportQualityProbe(id) {
	const { inputs, bigInput, judge } = await import('./import-quality.mjs');
	const ins = inputs();
	const big = bigInput();
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/` });
	await wd('POST', `/session/${id}/execute/sync`, { script: fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8'), args: [] });
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` });
	const probe = fs.readFileSync(path.join(here, 'import-quality-probe.js'), 'utf8');
	const page = await wd('POST', `/session/${id}/execute/async`, {
		script: `${probe}\nconst done = arguments[arguments.length - 1];\nfeybonImportQualityProbe(arguments[0], arguments[1]).then(done, (e) => done({ ok: false, error: String(e), steps: [] }));`,
		args: [ins.map(({ name, b64 }) => ({ name, b64 })), { name: big.name, b64: big.b64 }],
	});
	return judge(page, ins, big);
}

async function runMediaVaultProbe(id) {
	const source = fs.readFileSync(path.join(here, 'media-vault-probe.js'), 'utf8');
	const call = (expr) =>
		wd('POST', `/session/${id}/execute/async`, {
			script: `${source}\nconst done = arguments[arguments.length - 1];\nPromise.resolve(${expr}).then(done, (e) => done({ ok: false, error: String(e), steps: [] }));`,
			args: [],
		});
	const first = await studioPage(id, 'media-vault-probe.js', 'feybonMediaVaultProbe');
	if (!first.ok) return { ok: false, error: first.error, ua: first.ua, width: first.width, steps: first.steps || [] };
	await wd('POST', `/session/${id}/refresh`, {});
	const second = await call(`feybonMediaVaultAfterMove(${JSON.stringify(first.seed)})`);
	const steps = [...first.steps, ...(second.steps || []).map((s) => ({ ...s, name: `after reload · ${s.name}` }))];
	if (!second.ok) return { ok: false, error: second.error, ua: second.ua ?? first.ua, width: first.width, steps };
	await wd('POST', `/session/${id}/refresh`, {});
	const third = await call(`feybonMediaVaultAfterMoveBack(${JSON.stringify(first.seed)})`);
	steps.push(...(third.steps || []).map((s) => ({ ...s, name: `after the second reload · ${s.name}` })));
	return { ok: !!third.ok, error: third.error, ua: third.ua ?? first.ua, width: first.width, steps };
}

/**
 * THE PLAYGROUND SCROLL PROBE (PROBE=playground-scroll, playground-scroll-probe.js): a real finger drags the Playground's
 * Explore preview, with the map open and the page kept busy, and the page checks that the preview stayed where the finger
 * left it and that the rail and the walk bar followed. `applyWindow` writes the scroll back when a window move drops it
 * (#3428); this is that guard on WebKit, on the device. Several fresh loads per device (PLAYGROUND_SCROLL_TRIALS, default 6,
 * odd ones quiet and even ones with the burner), each with one finger drag and a script scroll after it (safaridriver stops answering after a second drag over
 * the frame), so the walk crosses at least one window move.
 * A trial fails the suite.
 */
async function runPlaygroundScrollProbe(id) {
	const probe = fs.readFileSync(path.join(here, 'playground-scroll-probe.js'), 'utf8');
	const burn = Number(process.env.PLAYGROUND_SCROLL_BURN_MS ?? 150);
	const trials = Number(process.env.PLAYGROUND_SCROLL_TRIALS ?? 6);
	// EVERY CALL HAS A DEADLINE. The first harness run (#3428, run 45065714489) hung after psPrepare on both devices for
	// 16 minutes until the connection failed, and named nothing. Now a stuck step fails as itself, and the log says which.
	const t0 = Date.now();
	const step = (what) => console.log(`${LABEL}: +${Math.round((Date.now() - t0) / 1000)}s ${what}`);
	const call = (expr, timeoutMs) =>
		wd(
			'POST',
			`/session/${id}/execute/async`,
			{
				script: `${probe}\nconst done = arguments[arguments.length - 1];\nPromise.resolve().then(() => ${expr}).then(done, (e) => done({ error: String(e) }));`,
				args: [],
			},
			{ timeoutMs },
		);
	const drag = async (x, y1, y2) => {
		await wd('DELETE', `/session/${id}/actions`, undefined, { timeoutMs: 30000 }).catch(() => {});
		await wd(
			'POST',
			`/session/${id}/actions`,
			{ actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x, y: y1 }, { type: 'pointerDown', button: 0 }, { type: 'pointerMove', duration: 250, x, y: y2 }, { type: 'pointerUp', button: 0 }] }] },
			{ timeoutMs: 60000 },
		);
		await wd('DELETE', `/session/${id}/actions`, undefined, { timeoutMs: 30000 }).catch(() => {});
	};
	const result = { ua: '', width: 0, burn, steps: [], trials: [], ok: false };
	let doing = 'reading the user agent';
	try {
		result.ua = await wd('POST', `/session/${id}/execute/sync`, { script: 'return navigator.userAgent', args: [] }, { timeoutMs: 30000 });
		for (let i = 1; i <= trials; i++) {
			// Odd trials on a quiet page, even ones with the burner: a step that only sticks under load names itself.
			const ms = i % 2 === 0 ? burn : 0;
			doing = `trial ${i} (burn ${ms} ms): loading the Playground`;
			step(doing);
			await wd('POST', `/session/${id}/url`, { url: `${BASE}/playground/?c=kpi&view=read&t=${i}` }, { timeoutMs: 120000 });
			doing = `trial ${i} (burn ${ms} ms): psPrepare`;
			step(doing);
			const ready = await call(`psPrepare(${ms})`, 240000);
			if (ready?.error) throw new Error(`${doing}: ${ready.error}`);
			result.width = ready.width;
			// ONE real finger drag, then a script scroll the rest of the way. On the hosted simulator safaridriver stopped
			// answering after the first touch drag over the preview frame (harness run 45073632825: drag 1 took 32 s, and the
			// next call got no answer at all, burner off), so a second drag ends the session. The script scroll waits for the
			// walk's land, as a scroll with no reader input must (probe.selftest.mjs says why), and crosses a window move.
			doing = `trial ${i} (burn ${ms} ms): the finger drag`;
			step(doing);
			await drag(ready.drag.x, ready.drag.bottom, ready.drag.top);
			doing = `trial ${i} (burn ${ms} ms): the script scroll`;
			step(doing);
			const scrolled = await call('psScrollRest()', 60000);
			if (scrolled?.error) throw new Error(`${doing}: ${scrolled.error}`);
			doing = `trial ${i} (burn ${ms} ms): psAfter`;
			step(doing);
			const after = await call('psAfter()', 90000);
			if (after?.error) throw new Error(`${doing}: ${after.error}`);
			result.trials.push({ trial: i, burn: ms, start: ready.start, y: after.y, pane: after.pane, rail: after.rail, bar: after.bar, inView: after.inView, drops: after.drops, ok: after.ok });
			console.log(`${LABEL}: trial ${i} (burn ${ms} ms): ${after.ok ? 'ok' : 'FAIL'} scrollY ${after.y} (pane ${after.pane}), rail ${after.rail + 1}, bar ${after.bar}, in view ${after.inView}, swaps that dropped the scroll: ${after.drops.length ? after.drops.join(' ') : 'none'}`);
			for (const s of after.steps) result.steps.push({ ...s, name: `trial ${i}: ${s.name}` });
		}
		result.ok = result.trials.length === trials && result.trials.every((t) => t.ok);
	} catch (e) {
		result.error = `stuck or failed while ${doing}: ${e.name === 'TimeoutError' ? 'no answer before its deadline' : String(e)}`;
		step(result.error);
		// Stop a burner left running, so the screenshot and the next session see a page that answers.
		await wd('POST', `/session/${id}/execute/sync`, { script: 'clearInterval(window.__psBurner)', args: [] }, { timeoutMs: 15000 }).catch(() => {});
	}
	return result;
}

/**
 * LT_HID=1: a press through the Simulator's HID layer (AXe, else idb), the path a real finger takes, so iOS's own
 * long-press recognizer runs: text selection, the Copy / Look Up menu, the cancel it sends the page. WebDriver's
 * touches never reach that recognizer, which is how every WebDriver hold passed while a real iPhone selected the
 * whole slide (owner's recording, 2026-12-24). A point is the page's client point plus the web view's offset on the
 * screen, measured once by a tap the page records (`ltCalArm` / `ltCalRead`).
 */
// Read on first use and kept on the function: the probes run from the top of this module, before any `let` or
// `const` this far down is set (harness runs on #4352 hit both), and a function declaration is there from the start.
function hid() {
	if (hid.tool === undefined) hid.tool = process.env.LT_HID ? hidTool() : null;
	return hid.tool;
}
function hidTool() {
	// LT_HID=xcui: XCTest's press, built by xcui/ (LT_XCTESTRUN names the .xctestrun xcodebuild wrote).
	if (process.env.LT_HID === 'xcui') return 'xcui';
	for (const t of ['axe', 'idb']) {
		try {
			execFileSync('which', [t], { stdio: 'ignore' });
			return t;
		} catch {}
	}
	throw new Error('LT_HID=1 needs axe or idb on the PATH');
}
/** Run a tool and throw with what it printed, so a failing press says why (harness run 51495049995 hid it). */
function hidRun(cmd, args) {
	try {
		execFileSync(cmd, args, { timeout: 60000, stdio: 'pipe' });
	} catch (e) {
		throw new Error(`${cmd} ${args.slice(0, 4).join(' ')} failed: ${String(e.stderr || e.stdout || e.message).trim().slice(-400)}`);
	}
}
function hidTouch(x, y, phase) {
	hidRun('axe', ['touch', '-x', String(Math.round(x)), '-y', String(Math.round(y)), `--${phase}`, '--udid', UDID]);
}
/** XCTest's press: xcodebuild runs the one UI test with the point and the hold in its environment. */
function xcuiHold(x, y, ms) {
	return new Promise((resolve, reject) => {
		const env = { ...process.env, TEST_RUNNER_LT_X: String(Math.round(x)), TEST_RUNNER_LT_Y: String(Math.round(y)), TEST_RUNNER_LT_MS: String(ms) };
		const args = ['test-without-building', '-xctestrun', process.env.LT_XCTESTRUN, '-destination', `id=${UDID}`, '-only-testing:PressUITests/Press/testPress'];
		const child = spawn('xcodebuild', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
		let out = '';
		child.stdout.on('data', (b) => (out = (out + b).slice(-2000)));
		child.stderr.on('data', (b) => (out = (out + b).slice(-2000)));
		const t = setTimeout(() => child.kill('SIGKILL'), 180000);
		child.on('close', (code) => {
			clearTimeout(t);
			if (code === 0) resolve();
			else reject(new Error(`xcodebuild press failed (${code}): ${out.trim().slice(-400)}`));
		});
	});
}
/** One press of `ms`: AXe's down, a wait and its up; idb's timed tap. */
async function hidHold(x, y, ms) {
	if (hid() === 'xcui') return xcuiHold(x, y, ms);
	if (hid() === 'idb') {
		hidRun('idb', ['ui', 'tap', '--duration', String(ms / 1000), String(Math.round(x)), String(Math.round(y)), '--udid', UDID]);
		return;
	}
	hidTouch(x, y, 'down');
	await sleep(ms);
	hidTouch(x, y, 'up');
}
async function hidOffset(k) {
	if (k.hidOff) return k.hidOff;
	const at = { x: 200, y: 300 };
	await k.d.call('ltCalArm()');
	await hidHold(at.x, at.y, 60);
	await sleep(800);
	const got = await k.d.call('ltCalRead()');
	if (!got) throw new Error('the calibration tap never reached the page');
	k.hidOff = { dx: at.x - got.x, dy: at.y - got.y };
	console.log(`${LABEL}: HID (${hid()}) offset ${k.hidOff.dx},${k.hidOff.dy}`);
	return k.hidOff;
}
async function hidPress(k, x, y, holdMs, shot) {
	const o = await hidOffset(k);
	if (hid() === 'xcui') {
		// xcodebuild takes seconds to start the press, so a timer from here would shoot before the finger lands. The
		// press returns at the lift, and what a hold leaves (the bubble, a selection, iOS's menu) is still up then.
		await hidHold(x + o.dx, y + o.dy, holdMs || 60);
		if (shot) k.d.shot(shot);
		return;
	}
	const timer = shot ? setTimeout(() => k.d.shot(shot), (holdMs || 0) + 1500) : null;
	try {
		await hidHold(x + o.dx, y + o.dy, holdMs || 60);
		if (shot) await sleep((holdMs || 0) + 2000);
	} finally {
		clearTimeout(timer);
	}
}

/** The verbs and the record one link-tap run shares: a real touch (with an optional hold), the tab count, a tap that a
 *  slow simulator stretched into a long press sent again once, and the step list. */
function linkTapKit(id) {
	const source = withEditorHelper(fs.readFileSync(path.join(here, 'link-tap-probe.js'), 'utf8'));
	const d = probeDriver(id, source);
	const t0 = Date.now();
	const steps = [];
	const k = { id, d, source, steps };
	k.log = (what) => console.log(`${LABEL}: +${Math.round((Date.now() - t0) / 1000)}s ${what}`);
	k.add = (name, pass, detail) => steps.push({ name, pass: !!pass, detail });
	k.handles = () => wd('GET', `/session/${id}/window/handles`, undefined, { timeoutMs: 30000 });
	// `shot`: capture the device screen on a timer, `holdMs` + 1.5 s after the finger goes down, so the screen is captured
	// even when the press never returns. A hold on a plain link opens Safari's link menu, and safaridriver stopped
	// answering while it was up (harness runs #1 and #2 on #4352); `simctl` needs no WebDriver.
	k.press = async (x, y, holdMs, shot) => {
		if (hid()) return hidPress(k, x, y, holdMs, shot);
		await wd('DELETE', `/session/${id}/actions`, undefined, { timeoutMs: 30000 }).catch(() => {});
		const hold = holdMs ? [{ type: 'pause', duration: holdMs }] : [];
		const timer = shot ? setTimeout(() => d.shot(shot), holdMs + 1500) : null;
		try {
			await wd('POST', `/session/${id}/actions`, { actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x, y }, { type: 'pointerDown', button: 0 }, ...hold, { type: 'pointerUp', button: 0 }] }] }, { timeoutMs: 60000 });
		} finally {
			if (shot) await sleep(holdMs + 2000);
			clearTimeout(timer);
		}
		await wd('DELETE', `/session/${id}/actions`, undefined, { timeoutMs: 30000 }).catch(() => {});
	};
	k.tap = async (what) => {
		const target = await d.call(`ltTarget('${what}')`);
		await d.call('ltState()');
		for (let attempt = 1; ; attempt++) {
			await k.press(target.x, target.y, 0);
			await sleep(2500);
			const state = await d.call('ltState()');
			const hold = tapHold({ events: state.log ?? [] });
			if (hold == null || hold < LONG_PRESS_MS || attempt > 1) return { target, state, hold, attempt };
			k.log(`${what}: the tap reached the page as a ${hold} ms hold; sending it once more`);
		}
	};
	k.prepare = async (n) => {
		await wd('POST', `/session/${id}/url`, { url: `${BASE}/` }, { timeoutMs: 120000 });
		await wd('POST', `/session/${id}/execute/sync`, { script: `${source}\ntry { localStorage.setItem('feybon-docs-pg-source', LT_DECK); } catch {}`, args: [] }, { timeoutMs: 30000 });
		await wd('POST', `/session/${id}/url`, { url: `${BASE}/playground/?view=edit&t=${n}` }, { timeoutMs: 120000 });
		return d.call('ltPrepare()');
	};
	k.clicked = (state, href) => state.log?.find((e) => e.type === 'click' && e.href === href) ?? null;
	return k;
}

/** The pages LT_CASE holds a link on, one per harness run (a hold that opens Safari's menu ends the session). A function,
 *  not a top-level const: run.mjs runs its probe from top-level code above this point, before a const here is set. */
function linkTapCasePages() {
	const link = '<a href="https://example.com/docs" target="_blank" rel="noopener noreferrer">A web page</a>';
	return {
	link,
	top: `<p style="font:28px/1.6 sans-serif;padding:40px 24px">${link}</p>`,
	srcdoc: `<iframe id="cf" style="width:100%;height:240px;border:0" srcdoc='<p style="font:28px/1.6 sans-serif;padding:40px 24px">${link}</p>'></iframe>`,
	scaled: `<iframe id="cf" style="width:100%;height:240px;border:0" srcdoc='<div style="width:1280px;transform:scale(0.3);transform-origin:0 0"><p style="font:64px/1.6 sans-serif;padding:40px">${link}</p></div>'></iframe>`,
};
}

/** The page script for one LT_CASE: build the page, then answer where its link is, in the top page's CSS pixels. */
function linkTapCaseScript(name) {
	const pages = linkTapCasePages();
	return `const done = arguments[arguments.length - 1]; document.body.innerHTML = ${JSON.stringify(pages[name])}; const f = document.getElementById('cf'); const go = () => { const doc = f ? f.contentDocument : document; const o = f ? f.getBoundingClientRect() : { left: 0, top: 0 }; const r = doc.querySelector('a').getBoundingClientRect(); done({ x: Math.round(o.left + r.left + Math.min(r.width / 2, 30)), y: Math.round(o.top + r.top + r.height / 2) }); }; const wait = () => (!f || f.contentDocument?.querySelector('a') ? go() : setTimeout(wait, 100)); wait();`;
}

/**
 * LT_CASE: one press-and-hold, on one kind of page, captured on the device screen during the hold and 4 s after the lift.
 * Reported, never judged: the owner's iPhone selected text on a hold in the Playground preview (2026-12-21), and these
 * pages say where that starts (a plain page, a srcdoc frame, a scaled slide in one, or the preview itself, `preview`).
 */
async function linkTapCase(k, name) {
	let at;
	if (name === 'preview') {
		await k.prepare(1);
		await k.d.call('ltGo(LT_SLIDE.web)');
		at = await k.d.call(`ltTarget('web')`);
	} else {
		await wd('POST', `/session/${k.id}/url`, { url: `${BASE}/404-link-case?${name}` }, { timeoutMs: 120000 });
		at = await wd('POST', `/session/${k.id}/execute/async`, { script: linkTapCaseScript(name), args: [] }, { timeoutMs: 30000 });
	}
	k.log(`case ${name}: holding at ${at.x},${at.y}`);
	setTimeout(() => k.d.shot(`case-${name}-after`), 1500 + 5500);
	await k.press(at.x, at.y, 1500, `case-${name}-hold`).catch((e) => k.log(`case ${name}: the press did not return (${String(e.message).slice(0, 80)})`));
	await sleep(4000);
	k.add(`case ${name}: captured`, true, `case-${name}-hold.png, case-${name}-after.png`);
}

async function linkTapHttp(k, base) {
	await k.d.call('ltGo(LT_SLIDE.http)');
	const http = await k.tap('http');
	k.d.shot('1-http');
	const tabs = (await k.handles()).length;
	const onLink = http.state.log.filter((e) => e.type === 'click' && e.href).length;
	k.add('http: the refused address is plain text', http.target.link.links === 0, `${http.target.link.links} http link elements`);
	k.add('http: a tap on its words opens nothing', onLink === 0 && tabs === base.tabs && http.state.top === base.top, `clicks on a link ${onLink}, tabs ${tabs}, page ${http.state.top}`);
	k.add('http: the tap reached the page', http.state.log.some((e) => e.type === 'touchstart' && e.trusted), `hold ${http.hold} ms, attempt ${http.attempt}`);
}

async function linkTapSlide(k, base) {
	const before = await k.d.call('ltGo(LT_SLIDE.slide)');
	const slide = await k.tap('slide');
	k.d.shot('2-slide');
	const click = k.clicked(slide.state, '#1');
	const tabs = (await k.handles()).length;
	k.add("slide: a tap on the slide link is the page's, not the browser's", click?.trusted && click.prevented, JSON.stringify(click));
	k.add('slide: the preview moves to slide 1', before.slide1 < 0.5 && slide.state.slide1 >= 0.95, `slide 1 in view ${before.slide1} → ${slide.state.slide1}, walk ${before.counter?.at} → ${slide.state.counter?.at}`);
	k.add('slide: the frame stays a srcdoc frame, the page where it was, no tab', slide.state.frame === 'about:srcdoc' && slide.state.top === base.top && tabs === base.tabs, `frame ${slide.state.frame}, page ${slide.state.top}`);
}

async function linkTapHold(k, base) {
	// A fresh page: the phone step leaves Safari's phone menu up, and harness run #3 captured that menu instead of the hold.
	await k.prepare(3);
	await k.d.call('ltGo(LT_SLIDE.web)');
	const target = await k.d.call(`ltTarget('web')`);
	await k.d.call('ltState()');
	// The press returns after the lift; the bubble stays up 2.5 s after it, so the page is read at once, then the screen.
	await k.press(target.x, target.y, 1500);
	const after = await k.d.call('ltState()');
	k.d.shot('4-web-hold');
	const tabs = (await k.handles()).length;
	k.add('hold: the page shows the address in its bubble, the Studio\'s one', after.tip === 'https://example.com/docs' && after.tipIn === 'page', `bubble: ${after.tip} (drawn by the ${after.tipIn}); 4-web-hold.png`);
	const l = target.link;
	k.add('hold: the web link carries its real address for the menu', l.href === 'https://example.com/docs' && l.title === l.href && l.target === '_blank' && /noopener/.test(l.rel || ''), JSON.stringify(l));
	k.add('hold: a press-and-hold opens nothing', tabs === base.tabs, `tabs ${tabs}; the device screen shows what Safari drew: 4-web-hold.png`);
}

/** The tab the web tap opened: its address and whether it has an opener, read in the tab, which is then closed. */
async function linkTapNewTab(k, tab, home, shot = '5-web-tab') {
	await k.d.switchTo(tab);
	let url = '';
	for (let i = 0; i < 30 && !/^https:\/\/example\.com\/docs/.test(url); i++) {
		if (i) await sleep(500);
		url = await wd('GET', `/session/${k.id}/url`, undefined, { timeoutMs: 15000 }).catch(() => '');
	}
	const opener = await wd('POST', `/session/${k.id}/execute/sync`, { script: 'return window.opener === null', args: [] }, { timeoutMs: 15000 }).catch((e) => `error: ${e.message}`);
	k.d.shot(shot);
	await wd('DELETE', `/session/${k.id}/window`, undefined, { timeoutMs: 15000 }).catch(() => {});
	await k.d.switchTo(home);
	return { url, opener };
}

/** The tab a step opened: a window handle not in `known`, waited for up to `ms`. */
async function linkTapNewHandle(k, known, ms = 10000) {
	for (let waited = 0; waited <= ms; waited += 500) {
		const tab = (await k.handles()).find((h) => !known.includes(h));
		if (tab) return tab;
		await sleep(500);
	}
	return null;
}

/** Press the bubble's Open button (a tap in a preview shows the address with Open, #4533) and read the tab it opens. */
async function linkTapPressOpen(k, known, shot) {
	const open = await k.d.call('ltOpenTarget()');
	if (open.error) return { error: open.error };
	await k.press(open.x, open.y, 0);
	const tab = await linkTapNewHandle(k, known);
	if (!tab) {
		k.d.shot(`${shot}-no-tab`);
		return { error: 'no new tab after Open' };
	}
	const home = await wd('GET', `/session/${k.id}/window`, undefined, { timeoutMs: 15000 });
	return linkTapNewTab(k, tab, home, shot);
}

async function linkTapWeb(k, base) {
	await k.prepare(2);
	base.top = (await k.d.call('ltState()')).top;
	await k.d.call('ltGo(LT_SLIDE.web)');
	const known = await k.handles();
	const web = await k.tap('web');
	k.d.shot('5-web-tap');
	const early = await linkTapNewHandle(k, known, 1500);
	const click = k.clicked(web.state, 'https://example.com/docs');
	k.add("web: the tap is the page's, and the browser opens nothing on its own", click?.trusted && click.prevented && !early, `${JSON.stringify(click)}; tab before Open: ${early ? 'yes' : 'none'}`);
	k.add('web: the tap shows the address with Open (5-web-tap.png)', web.state.tip === 'https://example.com/docs' && web.state.open, `bubble: ${web.state.tip}, Open: ${web.state.open} (hold ${web.hold} ms, attempt ${web.attempt})`);
	const opened = await linkTapPressOpen(k, known, '5-web-tab');
	k.add('web: Open opens the address in a new tab', /^https:\/\/example\.com\/docs/.test(opened?.url ?? ''), opened.error ?? opened.url);
	k.add('web: the new tab has no opener', opened?.opener === true, String(opened?.opener ?? opened.error));
	const after = await k.d.call('ltState()');
	k.add('web: the Playground stays where it was', after.top === base.top && after.frame === 'about:srcdoc', `page ${after.top}, frame ${after.frame}`);
}

/** Last: the call prompt is Safari's own and may hold the session. A tap shows the address with Open (#4533); Open hands
 *  the link to Safari from the page (link-open.mjs `handOffLink`), which offers the call. */
async function linkTapPhone(k, base, result) {
	await k.d.call('ltGo(LT_SLIDE.phone)');
	const phone = await k.tap('phone');
	k.d.shot('3-phone-tap');
	k.add('phone: the tap shows the number with Open, and Safari offers nothing yet (3-phone-tap.png)', phone.state.tip === '+15550100' && phone.state.open, `bubble: ${phone.state.tip}, Open: ${phone.state.open}`);
	await k.d.call('ltHandOffWatch()');
	const open = await k.d.call('ltOpenTarget()');
	if (!open.error) await k.press(open.x, open.y, 0);
	await sleep(2500);
	const handOffs = await k.d.call('ltHandOffs()').catch(() => '(no answer)');
	result.phoneAlert = await wd('GET', `/session/${k.id}/alert/text`, undefined, { timeoutMs: 15000 }).catch((e) => `(no WebDriver alert: ${String(e.message).slice(0, 80)})`);
	k.d.shot('3-phone');
	await wd('POST', `/session/${k.id}/alert/dismiss`, {}, { timeoutMs: 15000 }).catch(() => {});
	const tabs = (await k.handles()).length;
	const after = await k.d.call('ltState()').catch(() => ({ top: '(no answer)' }));
	k.add('phone: Open hands the number to Safari from the page, which offers the call (3-phone.png)', !open.error && handOffs === 1, `${open.error ?? 'Open pressed'}; hand-offs ${handOffs}; WebDriver alert: ${result.phoneAlert}`);
	k.add('phone: no tab, the page where it was', tabs === base.tabs && after.top === base.top, `page ${after.top}`);
}

/**
 * LT_STUDIO: the Studio's preview, then Present. Their slide box ignores the pointer (the holder owns swipe, pinch and
 * zoom), so a press-and-hold is the holder's (docs/src/playground/link-hold-host.js): a REAL WebDriver hold on the
 * link must draw the address bubble in the page, open nothing, select no text, and the slide box must refuse
 * selection and the callout. The owner's iPhone selected the whole slide here (2026-12-23, event 1daff00b). The
 * Simulator never shows Safari's own long-press UI (harness run 50966115248), so the page's state is the verdict and
 * the device screen, captured mid-hold, is the picture.
 */
/**
 * LT_HID=xcui: a REAL press-and-hold in the Studio preview. Safari takes no real input while WebDriver drives it, so
 * the session that loaded the deck ends first (harness runs 51495049995 and 51504985188: no real tap reached the
 * page). XCTest then holds the link by its text and reads what iOS shows: the address bubble, or the edit menu a
 * selection raises. The screen is captured after.
 */
async function linkTapStudioXcui(k, id) {
	// Ending a session closes its tab (run 51510375437 showed Safari's start page), so the page is opened in plain
	// Safari: a seed page on the test server writes the link deck as the welcome deck's edited source (studio-store.ts
	// SRC_PREFIX, JSON-encoded as the store reads it: run 51518596374 wrote it raw and got the built-in deck) and the
	// settings seed-settings.js writes, then opens the Studio on that deck.
	await wd('DELETE', `/session/${id}`, undefined, { timeoutMs: 30000 }).catch(() => {});
	// The owner's case (screen recording, 2026-12-24): the link-safety demo deck, slide 3's "the docs", zoomed in.
	const deck = fs.readFileSync(path.join(here, '..', '..', '..', 'examples', 'link-safety.md'), 'utf8');
	const seed = `<!doctype html><meta charset="utf-8"><script>${fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8')}
try{localStorage.setItem('feybon-studio-src-welcome',JSON.stringify(${JSON.stringify(deck).replace(/</g, '\\u003c')}));localStorage.setItem('feybon-studio-active',JSON.stringify({deckId:'welcome',slideIndex:2}));}catch(e){}
location.replace('/studio/?deck=welcome');</script>`;
	fs.writeFileSync(path.join(here, '..', '..', 'dist', 'lt-seed.html'), seed);
	execFileSync('xcrun', ['simctl', 'openurl', UDID, `${BASE}/lt-seed.html`], { timeout: 60000, stdio: 'ignore' });
	const outFile = path.join(OUT, 'xcui-result.txt');
	fs.rmSync(outFile, { force: true });
	const env = { ...process.env, TEST_RUNNER_LT_LINK: 'the docs', TEST_RUNNER_LT_TIP: 'https://example.com/docs', TEST_RUNNER_LT_MS: '1500', TEST_RUNNER_LT_ZOOM: process.env.LT_ZOOM || '4', TEST_RUNNER_LT_OUT: outFile };
	const args = ['test-without-building', '-xctestrun', process.env.LT_XCTESTRUN, '-destination', `id=${UDID}`, '-only-testing:PressUITests/HoldLink/testHoldLink'];
	let out = '';
	try {
		out = execFileSync('xcodebuild', args, { env, timeout: 180000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
	} catch (e) {
		out = `${e.stdout || ''}${e.stderr || ''}`;
	}
	deviceShot('7-studio-preview-real-hold');
	try {
		out += `\n${fs.readFileSync(outFile, 'utf8')}`;
	} catch {}
	const line = (out.match(/LT_RESULT [^\n]*/) || ['LT_RESULT none'])[0];
	// xcodebuild's own word when the test printed no result: why it never pressed (run 51518596374 said nothing).
	if (!/LT_RESULT /.test(out)) console.log(`${LABEL}: xcodebuild said: ${out.split('\n').filter((l) => /error|fail|Test Case|LT_|Testing/i.test(l)).slice(-15).join(' / ')}`);
	const frame = (out.match(/LT_LINK_FRAME [^\n]*/) || [''])[0];
	// Every step the test reached, in order: a press that breaks names the step it broke at.
	const steps = (out.match(/LT_(?:STEP|PINCH_ON) [^\n]*/g) || []).map((l) => l.replace(/^LT_(?:STEP )?/, '')).join(' > ');
	console.log(`${LABEL}: steps ${steps || 'none'}; ${line} ${frame}`);
	k.add('studio preview, real press: the link is there to press', /link=found/.test(line), line);
	k.add('studio preview, real press: the address bubble shows', /bubble=true/.test(line), line);
	k.add('studio preview, real press: iOS raises no Copy / Look Up menu (nothing selected)', /menu=(\s|$)/.test(line), `${line}; 7-studio-preview-real-hold.png`);
}

/**
 * LT_STUDIO=taps (#4533): a REAL WebDriver tap on a link in the Studio preview shows the address with Open, and Open
 * opens it in a new tab with no opener (claim 8); a swipe and a pinch that start on the link still swipe and zoom, and
 * open nothing (claim 12); in Present one tap opens it at once and leaves the controls as they were (claim 11). The
 * slide box ignores the pointer, so every touch here reaches the pane, which hit-tests it (link-press.ts).
 */
async function linkTapStudioTap(k, base, tag) {
	const target = await k.d.call(`ltStudioTarget('preview')`);
	const known = await k.handles();
	let st;
	for (let attempt = 1; ; attempt++) {
		await k.d.call('ltStudioWatch()');
		await k.press(target.x, target.y, 0);
		await sleep(2000);
		st = await k.d.call(`ltStudioState('preview')`);
		const held = st.presses?.[0];
		// A tap the slow simulator stretched into a hold shows the hold's bubble, without Open: not this step's stimulus.
		if (st.tipOpen || attempt > 1 || held == null || held < LONG_PRESS_MS) break;
		k.log(`preview ${tag}: the tap reached the page as a ${held} ms hold; sending it once more`);
		await k.d.call('ltStudioClear()');
	}
	k.d.shot(`8-preview-${tag}-tap`);
	const early = await linkTapNewHandle(k, known, 1500);
	k.add(`studio preview ${tag}: a tap shows the address with Open, and nothing opens yet (8-preview-${tag}-tap.png)`, st.tip === 'https://example.com/docs' && st.tipOpen && !early, `bubble: ${st.tip}, Open: ${st.tipOpen}, tab before Open: ${early ? 'yes' : 'none'}, presses ${JSON.stringify(st.presses)} ms, slide scale ${target.scale}`);
	const opened = await linkTapPressOpen(k, known, `8-preview-${tag}-tab`);
	k.add(`studio preview ${tag}: Open opens the address in a new tab with no opener`, /^https:\/\/example\.com\/docs/.test(opened?.url ?? '') && opened.opener === true, opened.error ?? `${opened.url}, no opener: ${opened.opener}`);
	const after = await k.d.call(`ltStudioState('preview')`);
	k.add(`studio preview ${tag}: the Studio stays where it was`, after.top === base.top, `page ${after.top}`);
}

/** One finger, or two, as W3C touch pointers: each path is [start, end] in page pixels, moved over `ms`. */
async function linkTapGesture(k, paths, ms) {
	await wd('DELETE', `/session/${k.id}/actions`, undefined, { timeoutMs: 30000 }).catch(() => {});
	const actions = paths.map(([from, to], i) => ({ type: 'pointer', id: `finger${i}`, parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x: from.x, y: from.y }, { type: 'pointerDown', button: 0 }, { type: 'pointerMove', duration: ms, x: to.x, y: to.y }, { type: 'pointerUp', button: 0 }] }));
	try {
		await wd('POST', `/session/${k.id}/actions`, { actions }, { timeoutMs: 60000 });
		return null;
	} catch (e) {
		return String(e.message || e).slice(0, 200);
	} finally {
		await wd('DELETE', `/session/${k.id}/actions`, undefined, { timeoutMs: 30000 }).catch(() => {});
	}
}

async function linkTapStudioGestures(k) {
	const known = await k.handles();
	// To slide 2 by a real tap on Next, then a swipe to the RIGHT that starts on its link: back to slide 1. The link
	// sits at the slide's left edge, so a swipe left from it had no room for the 45 px a swipe needs (present-transport
	// `swipeAction`; harness run 51718473241 moved 37 px).
	const next = await k.d.call('ltPreviewNextAt()');
	if (!next.error) await k.press(next.x, next.y, 0);
	await sleep(2000);
	const on2 = await k.d.call(`ltStudioState('preview')`);
	const t = await k.d.call(`ltStudioTarget('preview')`);
	await k.d.call('ltStudioWatch()');
	const swipeErr = next.error ?? (on2.slide === 'The second slide' ? await linkTapGesture(k, [[{ x: t.x, y: t.y }, { x: t.x + 200, y: t.y }]], 250) : `Next left the preview on "${on2.slide}"`);
	await sleep(2000);
	const sw = await k.d.call(`ltStudioState('preview')`);
	k.d.shot('9-preview-swipe');
	const swTab = await linkTapNewHandle(k, known, 500);
	k.add('studio preview: a swipe that starts on a link turns the slide, and opens nothing (9-preview-swipe.png)', !swipeErr && sw.slide === 'A web page' && !sw.tip && !swTab, swipeErr ?? `slide "${sw.slide}", bubble ${sw.tip}, tab ${swTab ? 'yes' : 'none'}, presses ${JSON.stringify(sw.presses)} ms`);
	await k.d.call('ltStudioClear()').catch(() => {});
	// A pinch with one finger on the link zooms the slide.
	const p = await k.d.call(`ltStudioTarget('preview')`);
	await k.d.call('ltStudioWatch()');
	const pinchErr = await linkTapGesture(k, [[{ x: p.x, y: p.y }, { x: Math.max(8, p.x - 70), y: p.y }], [{ x: p.x + 50, y: p.y + 20 }, { x: p.x + 170, y: p.y + 20 }]], 400);
	await sleep(2000);
	const pz = await k.d.call(`ltStudioState('preview')`);
	k.d.shot('9-preview-pinch');
	const pzTab = await linkTapNewHandle(k, known, 500);
	k.add('studio preview: a pinch with a finger on the link zooms, and opens nothing (9-preview-pinch.png)', !pinchErr && pz.zoomed && !pz.tip && !pzTab, pinchErr ? `the two-finger pinch could not be sent: ${pinchErr}` : `zoomed ${pz.zoomed}, bubble ${pz.tip}, tab ${pzTab ? 'yes' : 'none'}, presses ${JSON.stringify(pz.presses)} ms`);
	await k.d.call('ltStudioClear()').catch(() => {});
}

async function linkTapPresentTap(k, base, tag, waitFaded) {
	const known = await k.handles();
	// Sideways on a phone, Present is immersive and its controls fade: tap while they are away, the case a tap could flip.
	if (waitFaded) for (let i = 0; i < 20 && (await k.d.call('ltPresentChrome()')).shown; i++) await sleep(500);
	const before = await k.d.call('ltPresentChrome()');
	const target = await k.d.call(`ltStudioTarget('present')`);
	await k.d.call('ltStudioWatch()');
	const under = await k.d.call(`ltEventsArm(${target.x}, ${target.y})`);
	await k.press(target.x, target.y, 0);
	const tab = await linkTapNewHandle(k, known, 10000);
	const ev = await k.d.call('ltEvents()').catch((e) => ({ error: String(e.message) }));
	k.log(`present ${tag}: at ${target.x},${target.y} under ${JSON.stringify(under)}; then ${JSON.stringify(ev)}`);
	const after = await k.d.call('ltPresentChrome()').catch(() => ({ shown: '(no answer)' }));
	k.d.shot(`10-present-${tag}-tap`);
	const home = await wd('GET', `/session/${k.id}/window`, undefined, { timeoutMs: 15000 });
	const opened = tab ? await linkTapNewTab(k, tab, home, `10-present-${tag}-tab`) : null;
	k.add(`present ${tag}: one tap opens the address in a new tab with no opener`, /^https:\/\/example\.com\/docs/.test(opened?.url ?? '') && opened.opener === true, opened ? `${opened.url}, no opener: ${opened.opener}` : 'no new tab');
	k.add(`present ${tag}: the tap leaves the controls as they were (10-present-${tag}-tap.png)`, before.shown === after.shown && !ev.overview, `immersive ${before.immersive}, controls shown ${before.shown} → ${after.shown}, overview ${ev.overview}, ${before.width}x${before.height}`);
	const st = await k.d.call(`ltStudioState('present')`);
	k.add(`present ${tag}: the Studio stays where it was`, st.top === base.top, `page ${st.top}`);
}

async function linkTapStudio(k, where, base) {
	if (where === 'present') await k.d.call('ltStudioPresent()');
	const target = await k.d.call(`ltStudioTarget('${where}')`);
	const tabs = (await k.handles()).length;
	await k.d.call('ltStudioWatch()');
	await k.press(target.x, target.y, 1500, `6-studio-${where}-hold`);
	const st = await k.d.call(`ltStudioState('${where}')`);
	const after = (await k.handles()).length;
	k.add(`studio ${where}: a hold shows the link's address in the bubble`, st.tip === 'https://example.com/docs', `bubble: ${st.tip}; slide scale ${target.scale}; 6-studio-${where}-hold.png`);
	k.add(`studio ${where}: no text is selected, and the slide box refuses selection`, !st.selected && st.userSelect === 'none', `selected "${st.selected}"${st.selectedIn ? ` in ${st.selectedIn}` : ''}, user-select ${st.userSelect}`);
	k.add(`studio ${where}: the hold opens nothing`, after === tabs && st.top === base.top, `tabs ${tabs} → ${after}, page ${st.top}`);
	// A hold on the slide's empty space, low, near the status bar: nothing on the whole page is selected.
	const blank = await k.d.call(`ltStudioBlank('${where}')`);
	await k.press(blank.x, blank.y, 1500, `6-studio-${where}-blank-hold`);
	const bl = await k.d.call(`ltStudioState('${where}')`);
	k.add(`studio ${where}: a hold on empty slide space selects nothing anywhere on the page`, !bl.selected, `selected "${bl.selected}"${bl.selectedIn ? ` in ${bl.selectedIn}` : ''} at ${blank.x},${blank.y}; 6-studio-${where}-blank-hold.png`);
}

/**
 * LT_READ: a REAL tap on a link inside a diagram in the Studio's Reading view (#4553, claim 11). The view draws the deck
 * in the page, with no frame, so the page's own click rule (read-article-link.mjs) opens the link: exactly one new tab,
 * at the address, with no opener, and the Studio stays where it was, the article open. A new tab opened from a tap on an
 * SVG link is where iOS Safari's popup blocking could refuse it. A tap the simulator stretched into a long press is sent
 * again once, and only when no tab opened (tap-guard.mjs, as `k.tap` does).
 */
async function linkTapReadTap(k, target, known) {
	for (let attempt = 1; ; attempt++) {
		await k.press(target.x, target.y, 0);
		await sleep(2500);
		const read = await k.d.call('ltReadState()');
		const hold = tapHold({ events: read.log ?? [] });
		const opened = (await k.handles()).length > known.length;
		if (opened || hold == null || hold < LONG_PRESS_MS || attempt > 1) return { read, hold, attempt };
		k.log(`read: the tap reached the page as a ${hold} ms hold; sending it once more`);
	}
}

async function linkTapRead(k, base) {
	const known = await k.handles();
	const target = await k.d.call('ltReadTarget()');
	const { read, hold, attempt } = await linkTapReadTap(k, target, known);
	const tab = await linkTapNewHandle(k, known);
	const tabs = (await k.handles()).length;
	k.d.shot('8-read-tap');
	const click = read.log?.find((e) => e.type === 'click' && e.href === target.href) ?? null;
	k.add('read: the diagram link carries the web address', target.href === 'https://example.com/docs', JSON.stringify(target));
	k.add("read: the tap is the page's, which opens the tab", click?.trusted && click.prevented, JSON.stringify(click));
	k.add('read: exactly one new tab', tabs === known.length + 1, `tabs ${known.length} → ${tabs} (hold ${hold} ms, attempt ${attempt})`);
	const home = await wd('GET', `/session/${k.id}/window`, undefined, { timeoutMs: 15000 });
	const opened = tab ? await linkTapNewTab(k, tab, home) : null;
	k.add('read: the new tab opens the address', /^https:\/\/example\.com\/docs/.test(opened?.url ?? ''), opened ? opened.url : 'no new tab');
	k.add('read: the new tab has no opener', opened?.opener === true, String(opened?.opener));
	const after = await k.d.call('ltReadState()');
	k.add('read: the Studio stays where it was, the article open', after.top === base.top && after.article, `page ${after.top}, article ${after.article}`);
}

/**
 * THE DECK-LINK PROBE (PROBE=link-tap, link-tap-probe.js; #4352, claim 14): on an iPhone, in the Playground preview as a
 * phone shows it (Explore), a REAL touch on each kind of deck link does the one safe thing (lib/core/link-open.mjs):
 *
 *   http   the refused address is plain text: no link element carries it, and a tap on its words opens nothing;
 *   slide  a slide link moves the preview to its slide, and the frame stays a srcdoc frame (it never loads the page);
 *   web    a tap on the web link opens it in a NEW TAB, with no opener, and the Playground stays where it was;
 *   phone  a phone link is handed to Safari as it is (the page does not cancel it), which offers the call;
 *   hold   a press-and-hold on the web link shows the preview's own bubble with the link's address, and opens nothing.
 *   read   (LT_READ=1, alone) a tap on a diagram link in the Studio's Reading view opens one new tab, no opener (#4553).
 *          (Safari's long-press UI never shows on the hosted simulator, not even for a plain link: LT_CASE says so.)
 *
 * Each step captures the device screen (`simctl io screenshot`). A tap a slow simulator stretched into a long press
 * (tap-guard.mjs LONG_PRESS_MS) is not the stimulus a tap step tests: it is sent again once, the shape the flake desk
 * approved for the Compose tap (tap-guard.mjs).
 */
async function runLinkTapProbe(id) {
	const k = linkTapKit(id);
	const result = { ua: '', width: 0, steps: k.steps, ok: false };
	// The steps that can hold the session go last: the phone prompt and the holds (Safari's link menu, see `k.press`).
	const stages = [
		['loading the Playground and opening Explore', async (base) => {
			result.width = (await k.prepare(1)).width;
			base.top = (await k.d.call('ltState()')).top;
			base.tabs = (await k.handles()).length;
		}],
		['the http words', (base) => linkTapHttp(k, base)],
		['the slide link', (base) => linkTapSlide(k, base)],
		['the web tap', (base) => linkTapWeb(k, base)],
		['the phone link', (base) => linkTapPhone(k, base, result)],
		['the press-and-hold on the web link', (base) => linkTapHold(k, base)],
	];
	const base = {};
	let doing = 'reading the user agent';
	try {
		result.ua = await wd('POST', `/session/${id}/execute/sync`, { script: 'return navigator.userAgent', args: [] }, { timeoutMs: 30000 });
		if (process.env.LT_CASE) stages.splice(0, stages.length, [`the hold case ${process.env.LT_CASE}`, () => linkTapCase(k, process.env.LT_CASE)]);
		if (process.env.LT_STUDIO && hid() === 'xcui') stages.splice(0, stages.length, ['a real XCTest press-and-hold in the Studio preview', () => linkTapStudioXcui(k, id)]);
		else if (process.env.LT_STUDIO)
			stages.splice(
				0,
				stages.length,
				['loading the Studio with the link deck', async (b) => {
					await wd('POST', `/session/${id}/url`, { url: `${BASE}/` }, { timeoutMs: 120000 });
					await wd('POST', `/session/${id}/execute/sync`, { script: fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8'), args: [] }, { timeoutMs: 30000 });
					await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` }, { timeoutMs: 180000 });
					result.width = (await k.d.call('ltStudioPrepare()')).width;
					b.top = (await k.d.call(`ltStudioState('preview')`)).top;
				}],
				...(hid() === 'xcui'
					? []
					: process.env.LT_STUDIO === 'taps'
						? [
								['a tap and Open in the Studio preview, upright', (b) => linkTapStudioTap(k, b, 'upright')],
								['a swipe and a pinch that start on the link', () => linkTapStudioGestures(k)],
								['a tap in Present, upright', async (b) => {
									await k.d.call('ltStudioPresent()');
									await linkTapPresentTap(k, b, 'upright', false);
								}],
								['a tap in Present, sideways', async (b) => {
									const turned = await turnSimulator(id);
									k.add('the simulator is turned sideways', !!turned.by, turned.by || turned.notes.join('; '));
									if (turned.by) await linkTapPresentTap(k, b, 'sideways', true);
								}],
								['a tap and Open in the Studio preview, sideways', async (b) => {
									await k.d.call('ltPresentClose()');
									if ((await k.d.call('ltPresentChrome()')).width > (await k.d.call('ltPresentChrome()')).height) await linkTapStudioTap(k, b, 'sideways');
									else k.add('studio preview sideways: the simulator stayed sideways', false, 'upright after Present closed');
								}],
							]
						: [
								['the hold in the Studio preview', (b) => linkTapStudio(k, 'preview', b)],
								['the hold in Present', (b) => linkTapStudio(k, 'present', b)],
							]),
			);
		if (process.env.LT_READ)
			stages.splice(
				0,
				stages.length,
				['loading the Studio with the diagram deck, at Read, as an article', async (b) => {
					await wd('POST', `/session/${id}/url`, { url: `${BASE}/` }, { timeoutMs: 120000 });
					await wd('POST', `/session/${id}/execute/sync`, { script: fs.readFileSync(path.join(here, 'seed-settings.js'), 'utf8'), args: [] }, { timeoutMs: 30000 });
					await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` }, { timeoutMs: 180000 });
					await k.d.call('ltReadPrepare()');
					await wd('POST', `/session/${id}/url`, { url: `${BASE}/studio/` }, { timeoutMs: 180000 });
					result.width = (await k.d.call('ltReadOpen()')).width;
					b.top = (await k.d.call('ltReadState()')).top;
				}],
				['the tap on the diagram link', (b) => linkTapRead(k, b)],
			);
		for (const [name, run] of stages) {
			doing = name;
			k.log(name);
			await run(base);
		}
		result.ok = k.steps.every((s) => s.pass);
		result.error = k.steps.filter((s) => !s.pass).map((s) => s.name).join('; ') || undefined;
	} catch (e) {
		result.error = `stuck or failed while ${doing}: ${e.name === 'TimeoutError' ? 'no answer before its deadline' : String(e)}`;
		k.log(result.error);
		k.d.shot('stuck');
	}
	return result;
}

/**
 * The Playground's click-a-line check (docs/e2e/playground-focus-sync.spec.ts) on real Mobile Safari. Each tap is a real
 * WebDriver tap on the editor line, not a script: a scripted click would not move CodeMirror's caret the way a finger does.
 * The page is kept busy on purpose (FOCUS_SYNC_BURN_MS of work per 100 ms), the load that made the old code move the editor.
 */
async function runFocusSyncProbe(id) {
	const probe = fs.readFileSync(path.join(here, 'focus-sync-probe.js'), 'utf8');
	const burn = Number(process.env.FOCUS_SYNC_BURN_MS ?? 150);
	// Every call re-sends the probe source: WebDriver runs each script in its own scope. The burner lives on `window`.
	const call = (expr) =>
		wd('POST', `/session/${id}/execute/async`, {
			script: `${probe}\nconst done = arguments[arguments.length - 1];\nPromise.resolve(${expr}).then(done, (e) => done({ error: String(e) }));`,
			args: [],
		});
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/` });
	await wd('POST', `/session/${id}/execute/sync`, { script: seedScript, args: [] });
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/playground/?view=edit` });
	const result = { ua: '', width: 0, steps: [], ok: false };
	try {
		const ready = await call(`lsPrepare(${SLIDES}, 0)`);
		if (ready?.error) throw new Error(ready.error);
		result.width = ready.width;
		result.ua = await wd('POST', `/session/${id}/execute/sync`, { script: 'return navigator.userAgent', args: [] });
		await call('lsWatch()');
		const second = await call('lsTarget()');
		if (second?.error) throw new Error(second.error);
		if (!second) throw new Error('no slide after the first can be both tapped (its line on screen) and centered by the preview on this device');
		const TARGETS = [1, second];
		console.log(`${LABEL}: tapping slide 1 and slide ${second} alternately`);
		/** The slide tap `i` aims at. The preview can still change height after the pick, and a slide it can no longer
		 *  center fails every tap for the page's geometry, not the sync's: pick again, and say so in the log. */
		const aim = async (i) => {
			if (i % 2 === 0) return 1;
			if (!(await call(`lsCenterable(${TARGETS[1]})`))) {
				const next = await call('lsTarget()');
				if (next?.error) throw new Error(next.error);
				if (!next) throw new Error(`slide ${TARGETS[1]} can no longer be centered and no other slide can: ${await call(`lsFrame(${TARGETS[1]})`)}`);
				console.log(`${LABEL}: the preview changed height, so slide ${TARGETS[1]} can no longer be centered: tapping slide ${next} instead`);
				TARGETS[1] = next;
			}
			return TARGETS[1];
		};
		const rows = [];
		const methods = new Set();
		/** One tap on the line of `slide`: an element click first, then a touch tap by coordinates if the caret did not land. */
		const tap = async (label, slide) => {
			const before = await wd('POST', `/session/${id}/execute/sync`, { script: `${probe}\nreturn lsBefore();`, args: [] });
			await call('lsEvents()');
			const line = await wd('POST', `/session/${id}/execute/sync`, { script: `${probe}\nreturn lsFind(${slide});`, args: [] });
			const ref = line['element-6066-11e4-a52e-4f735466cecf'] ?? Object.values(line)[0];
			/** One way of tapping, tried until the caret lands: what each did, as the page saw it, goes into the failure message. */
			const attempts = [];
			const touch = (x, y, move, hold) => [
				{
					type: 'pointer',
					id: 'finger',
					parameters: { pointerType: 'touch' },
					actions: [
						{ type: 'pointerMove', duration: move, x, y },
						{ type: 'pointerDown', button: 0 },
						{ type: 'pause', duration: hold },
						{ type: 'pointerUp', button: 0 },
					],
				},
			];
			const mouse = (x, y) => [
				{
					type: 'pointer',
					id: 'mouse',
					parameters: { pointerType: 'mouse' },
					actions: [
						{ type: 'pointerMove', duration: 0, x, y },
						{ type: 'pointerDown', button: 0 },
						{ type: 'pause', duration: 50 },
						{ type: 'pointerUp', button: 0 },
					],
				},
			];
			const ways = [
				['element click', () => wd('POST', `/session/${id}/element/${ref}/click`, {})],
				['touch tap', async () => wd('POST', `/session/${id}/actions`, { actions: touch(...Object.values(await call(`lsCenter(${slide})`)), 0, 80) })],
				['slow touch tap', async () => wd('POST', `/session/${id}/actions`, { actions: touch(...Object.values(await call(`lsCenter(${slide})`)), 100, 200) })],
				['mouse click', async () => wd('POST', `/session/${id}/actions`, { actions: mouse(...Object.values(await call(`lsCenter(${slide})`))) })],
			];
			let method = '';
			const release = () => wd('DELETE', `/session/${id}/actions`).catch(() => {});
			for (const [name, run] of ways) {
				await release();
				await call('lsEvents()');
				let note = '';
				try {
					await run();
				} catch (e) {
					note = ` threw ${String(e.message).slice(0, 120)}`;
				}
				const landed = await call(`lsCaret(${slide}, 3000)`);
				const seen = await call('lsEvents()');
				await release();
				attempts.push(`${name}${note}: ${landed ? 'caret placed' : 'no caret'}; events ${JSON.stringify(seen)}`);
				if (landed) {
					method = name;
					break;
				}
				await call('lsEvents()');
			}
			if (!method) {
				const state = await call(`lsState(${slide})`);
				throw new Error(`${label} on slide ${slide}: no way of tapping placed the caret.\n  ${attempts.join('\n  ')}\n  page: ${state}`);
			}
			methods.add(method);
			console.log(`${LABEL}: ${label} on slide ${slide} landed by ${method}`);
			const row = await call(`lsAfter(${slide}, ${before})`);
			if (row?.error) throw new Error(`${label} on slide ${slide}: ${row.error}`);
			return row;
		};
		// Four taps on a quiet page first: they tell a tap that never lands (the harness) from one the burner starves.
		const quiet = [];
		for (let i = 0; i < 4; i++) quiet.push(await tap(`quiet tap ${i + 1}`, await aim(i)));
		const q = verdict(quiet);
		result.steps.push({ name: 'four taps on a quiet page', pass: q.ok, detail: `${q.uncentered} left the slide uncentered, ${q.jumps} moved the editor; landed by ${[...methods].join(', ')}` });
		if (q.uncentered) {
			// Say what the page looked like once, with the first slide that did not center.
			const miss = quiet.findIndex((x) => x.centered === false);
			result.steps.push({ name: 'a slide that did not center', pass: false, detail: `${await call(`lsState(${quiet[miss].slide})`)} frame: ${await call(`lsFrame(${quiet[miss].slide})`)}` });
		}
		await call(`lsBurn(${burn})`);
		for (let i = 0; i < TAPS; i++) rows.push(await tap(`tap ${i + 1}`, await aim(i)));
		const v = verdict(rows);
		result.steps.push({ name: `${v.taps} taps under the burner (${burn} ms)`, pass: v.ok, detail: `${v.uncentered} left the slide uncentered, ${v.jumps} moved the editor, worst ${Math.round(v.worst)} px` });
		result.rows = rows;
		if (!v.ok || !q.ok) result.error = `quiet: ${q.uncentered} uncentered, ${q.jumps} jumps of ${q.taps}; under the burner: ${v.uncentered} uncentered, ${v.jumps} jumps of ${v.taps}, worst ${Math.round(v.worst)} px`;
		result.ok = v.ok && q.ok;
	} catch (e) {
		result.error = String(e?.message ?? e);
	}
	return result;
}

/**
 * The narration codec probe (PROBE=codec-support, codec-probe.js): the iOS arm of the narration codec bake-off. On a blank
 * page it decodes every file in codec-fixtures/ with decodeAudioData, reads what WebCodecs' AudioEncoder and AudioDecoder
 * support, and round-trips the 2 s source speech through AudioEncoder and AudioDecoder (Opus, AAC). Linux WebKit uses
 * GStreamer, so only this run can say what an iPhone decodes and encodes. The checks are the streaming design's needs
 * (codecs.mjs `codecChecks`); everything else is reported for the bake-off.
 */
async function runCodecProbe(id) {
	const { codecChecks } = await import('./codecs.mjs');
	// The page gets Suono's Ogg writer (docs/src/lib/suono/ogg-opus.ts), the one the Studio uses, as plain script: esbuild
	// strips the types, and its `export`s are removed.
	// Suono's Opus encoder and Ogg writer (docs/src/lib/suono/opus.ts), the code the Studio ships, bundled by esbuild into
	// one plain script that puts them on `SuonoOpus`.
	const { buildSync } = await import('esbuild');
	const muxer = buildSync({ entryPoints: [path.join(ROOT, 'docs/src/lib/suono/opus.ts')], bundle: true, format: 'iife', globalName: 'SuonoOpus', write: false }).outputFiles[0].text;
	const probe = `${muxer}\n${fs.readFileSync(path.join(here, 'codec-probe.js'), 'utf8')}`;
	const dir = path.join(here, 'codec-fixtures');
	const files = fs.readdirSync(dir).sort().map((name) => ({ name, b64: fs.readFileSync(path.join(dir, name)).toString('base64') }));
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/` });
	const r = await wd('POST', `/session/${id}/execute/async`, {
		script: `${probe}\nconst done = arguments[arguments.length - 1];\nfeybonCodecProbe(arguments[0]).then(done, (e) => done({ error: String(e) }));`,
		args: [files],
	});
	if (r?.error) return { ok: false, error: r.error, steps: [] };
	for (const [f, d] of Object.entries(r.decode)) console.log(`${LABEL}: decode ${f}: ${d.ok ? `ok, +${d.extraMs} ms` : `NO (${d.error})`}`);
	console.log(`${LABEL}: WebCodecs encoder ${JSON.stringify(r.encoder)}`);
	console.log(`${LABEL}: WebCodecs decoder ${JSON.stringify(r.decoder)}`);
	for (const [k, v] of Object.entries(r.roundTrip)) console.log(`${LABEL}: round trip ${k}: ${v.ok ? `${v.bytes} B, ${v.kbps} kbps, ${v.extraMs} ms longer, encode ${v.encodeXRealtime}x realtime` : `NO (${v.error})`}${v.ogg ? `; as our Ogg: ${v.ogg.ok ? `${v.ogg.bytes} B, ${v.ogg.extraMs} ms longer, pre-skip ${v.ogg.preSkip}${v.ogg.preSkipReported ? ' reported' : ' default'}` : `NO (${v.ogg.error})`}` : ''}`);
	console.log(`${LABEL}: Opus in a worker: ${r.worker?.ok ? `${r.worker.bytes} B, ${r.worker.encodeXRealtime}x realtime` : `NO (${r.worker?.error})`}`);
	const steps = codecChecks(r);
	const failed = steps.filter((s) => !s.pass);
	return { ok: failed.length === 0, error: failed.map((s) => s.name).join('; ') || undefined, ...r, width: r.width, steps };
}

async function runJpegProbe(id) {
	const { createJpegEncoder } = await import('@laticent/lastra');
	const probe = fs.readFileSync(path.join(here, 'jpeg-probe.js'), 'utf8');
	await wd('POST', `/session/${id}/url`, { url: `${BASE}/` });
	const images = JPEG_PICTURES.map((p) => ({ name: path.basename(p), b64: fs.readFileSync(path.join(ROOT, p)).toString('base64') }));
	const result = await wd('POST', `/session/${id}/execute/async`, {
		script: `${probe}\nconst done = arguments[arguments.length - 1];\nfeybonJpegProbe(${createJpegEncoder.toString()}, arguments[0]).then(done, (e) => done({ ok: false, error: String(e), steps: [] }));`,
		args: [images],
	});
	if (result.reference) {
		const photo = new Function(`${probe}\nreturn syntheticPhoto;`)()(2560, 1440);
		const enc = createJpegEncoder({ width: 2560, height: 1440, quality: 90 });
		enc.addRows(photo, 1440);
		const sha = (b) => createHash('sha256').update(b).digest('hex');
		const same = sha(Buffer.from(result.reference, 'base64')) === sha(enc.finish());
		result.steps.push({ name: 'the same bytes as Node', pass: same, detail: same ? '' : 'Safari wrote different bytes from the same pixels' });
		if (!same) {
			result.ok = false;
			result.error = 'Safari wrote different bytes from the same pixels';
		}
		delete result.reference;
	}
	if (result.total) console.log(`${LABEL}: Safari's encoder ${result.total.native} B, ours ${result.total.ours} B over ${result.rows.length} pictures`);
	return result;
}

/**
 * The office probe (PROBE=office): each one-slide editable .pptx that tools/office-quicklook.mjs cut (its index.json),
 * opened in Mobile Safari, which previews an Office file with the same importer as Preview in the Files app, and
 * captured. One screenshot a slide, under office/ in the artifacts: the review is by eye against LibreOffice and Quick
 * Look, so a step fails only when Safari could not open the file or capture it.
 */
