import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices, type Project } from '@playwright/test';
import { shardProjects } from './e2e/shard-plan.mjs';
import { BASE_URL, storagePin } from './e2e/storage-pin';

// Playwright E2E for the Studio (route `/studio/`). Governed by
// engineering/decisions/2026-06-28-experience-gating-playwright.md.
//
// WHY a built site, not `astro dev`: the dev server's Vite dep-optimizer throws
// 504 "Outdated Optimize Dep" on the Studio island's lazy imports (the engine +
// heavy lint/chat bundles), which makes the preview flaky. `astro preview` on a
// production build has no Vite optimizer — deterministic and prod-like. So the
// webServer builds then previews. Locally, `reuseExistingServer` picks up a
// preview you already have running so you don't rebuild every run.
//
// IT IS NOT THE SITE WE SHIP, and this note used to say the only difference was
// the slow `showcase:check` rasterization. `build:e2e` also skips
// `inject-modulepreload.mjs` and `hoist-stylesheets.mjs`, both of which REWRITE
// the head of every page: measured, `/playground/index.html` carries 41
// `<link rel="modulepreload">` from `npm run build` and 0 from `npm run build:e2e`.
// That moves hydration on the Playground by ~2.3s and is what hid #2125 from the
// nightly for as long as it did. Tracked in #2134 — until it is closed, a spec
// whose subject is resource ordering, first paint or a pre-hydration window has
// to say WHICH build produced the `dist` it was measured against.
//
// Browser: Chromium build 1255 ↔ @playwright/test 1.65.1, at
// PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers. The sandbox ships its own build (1243 as
// of 2026-11), so `globalSetup` installs 1255 beside it when it is missing (about 20 s). In CI, provision the pinned browser explicitly
// (the version pin IS the browser pin). See the decision doc
// §"Sandbox + CI browser provisioning".
//
// EVERY ENGINE RUNS HERE. Only Chromium is baked into the sandbox, so `globalSetup`
// (scripts/e2e-ensure-browsers.mjs) installs WebKit and Firefox the first time a selected
// project needs one (about 30 s, then they persist for the life of the sandbox), and fails
// the run if the install does not take. A missing browser is never a reason a test did not
// run: sessions used to report the `webkit-*` and `gecko` projects as "could not run here"
// off a launch error, and an older version of this note said "Chromium only / do NOT run
// playwright install here", which once stopped an investigation of #1554, a WebKit-only bug.
//
// trace + video are ON by default for a local run (decision doc §"Watching a run") so a run you start
// leaves an RPA-style, scrubable record. The Studio nightly records less (E2E_RECORD, below): it keeps a
// trace for each failed test, which is what makes a 3am failure reproducible without re-running.

// THE DEVICE TIER, PINNED TO LITE in every context the suite opens (lib/device-tier.ts, decision note
// 2026-11-12-device-capability-tiers.md). Lite is what every engine effectively runs at in CI today. Chromium draws in
// software and headless Firefox has no WebGL, so both start at Lite. Playwright WebKit names its renderer "Apple GPU" even
// on Linux with no GPU, so it starts at Full, and a CI runner's CPU or boot probe then drops it to Lite within the first
// seconds of each test: pinned at Full instead, the nightly's WebKit tests ran 1.44x (webkit-phone) and 1.51x
// (webkit-tablet) as long and a shard overran its 45-minute step (#3245). Left live, that drop's notice once sat over the
// chat's Send button for a whole click budget (chat-photos.spec.ts, 1/50 at 4 workers). The pin is the person's
// Performance mode choice, stored before the first script runs, so a `?tier=` pin still outranks it. A spec about the tier
// opts out with `test.use({ storageState: storagePin({ tier: false, deck: false }) })` (device-tier, decline-screen, system-panel,
// device-tier-drop). The pin is seeded once per context, for this origin only. A context a spec opens itself
// (`browser.newContext()`) is pinned too: the test runner merges this `use` block, `storageState` included, into every
// context a test creates (playwright/lib/index.js `runBeforeCreateBrowserContext`); pass `storageState` to opt out, as
// studio-player-consent does. A page on another origin, or a load after `localStorage.clear()`, starts unpinned.
// TOASTS ARE RECORDED, NEVER DRAWN, in every context the suite opens (`feybon-notices: record`; lib/notify.ts "Record
// mode", e2e/notices.ts). A toast floats over whatever the next step clicks, and the suite had grown dismiss, wait-out
// and lift code around it. A spec about the toast itself opts back in with `test.use({ storageState: RENDER_NOTICES })`.
// `feybon-deck-storage: local` keeps deck text in localStorage, the way back of vault slice 3: the suite's helpers and
// many specs read and seed `feybon-studio-src-<id>` keys. deck-vault.spec.ts runs the shipped vault path in its own
// persistent profiles, which this pin does not reach. studio-fixture.ts gotoStudio sets the same key. All three keys
// are built in e2e/storage-pin.ts, so a spec that changes one keeps the others.
const isCI = !!process.env.CI;
// TIME-BALANCED LEGS. The nightly's `e2e` legs (twelve from 2026-12-04, sixteen from 2026-12-23, twenty from 2026-12-30) set E2E_SHARD=K/N instead of passing `--shard`.
// Playwright's `--shard` cuts the test list into equal COUNTS in project order, so the WebKit and Gecko
// projects all landed in the last legs (2026-11-16: legs 7 and 8 at 38.7 and 43.9 min against the
// 45-minute step, leg 1 at 22.1). With E2E_SHARD set, each project's testMatch becomes the spec files
// it runs in this leg, dealt by measured seconds per (project, spec) from e2e/shard-weights.json. Every
// pair lands in exactly one leg. Unset (a laptop, the per-PR jobs), nothing changes. e2e/shard-plan.mjs.
// E2E_SCOPE, read only with it, keeps the critical specs (`nightly`), the rest (`weekly`) or both (`all`, or unset).
const E2E_SHARD = process.env.E2E_SHARD;
const shard = (projects: Project[]): Project[] =>
	E2E_SHARD
		? shardProjects(projects, E2E_SHARD, {
				testDir: fileURLToPath(new URL('./e2e', import.meta.url)),
				weightsFile: fileURLToPath(new URL('./e2e/shard-weights.json', import.meta.url)),
				scope: process.env.E2E_SCOPE,
			})
		: projects;
// E2E_RECORD picks what each test records (decision doc §"Watching a run"). Unset or `on`: a trace and a video for every
// test, the local default, so a run you start yourself leaves the full scrubable record. `on-failure`: no video, and a
// trace kept only for a test that failed; the Studio nightly sets it (owner's 15A, 2026-12-21). `off`: neither; the
// weekly run, the per-PR smoke jobs and the platform suites set it. Unset or empty means `on`. Any other value stops the run, so a typo cannot quietly change what is kept.
const E2E_RECORD = process.env.E2E_RECORD || 'on'; // empty counts as unset, as it did before
const RECORDING = {
	on: { trace: 'on', video: 'on' },
	'on-failure': { trace: 'retain-on-failure', video: 'off' },
	off: { trace: 'off', video: 'off' },
} as const;
if (!Object.hasOwn(RECORDING, E2E_RECORD)) {
	throw new Error(`E2E_RECORD must be on, on-failure or off, got: ${E2E_RECORD}`);
}
const RECORD = RECORDING[E2E_RECORD as keyof typeof RECORDING];

/** The spec files under e2e/ that carry a `@journey-<n>` tag (docs/e2e-live/journeys.ts), for the `edge` project. */
function journeySpecs(): string[] {
	const dir = fileURLToPath(new URL('./e2e', import.meta.url));
	return readdirSync(dir, { recursive: true, encoding: 'utf8' })
		.filter((f) => f.endsWith('.spec.ts') && /@journey-\d/.test(readFileSync(path.join(dir, f), 'utf8')))
		.map((f) => `**/${f.split(path.sep).join('/')}`);
}

export default defineConfig({
	testDir: './e2e',
	globalSetup: './scripts/e2e-ensure-browsers.mjs',
	// One slow surface (engine paint inside a srcdoc iframe) sets the timeout floor.
	timeout: 60_000,
	expect: {
		timeout: 15_000,
		// Committed pixel baselines for the @visual specs (the 2026-06-28 doc's
		// deferred follow-up, now implemented). Determinism comes from three pins:
		// the @playwright/test version IS the browser (rasterizer) pin; the
		// stylePath pins fonts to DejaVu with the webfont fetches blocked (see
		// e2e/visual.css + visual.spec.ts); animations/caret are neutralized here.
		// The small maxDiffPixelRatio absorbs sub-pixel AA noise only. Re-bless
		// deliberately with `npm run test:e2e:bless` — in the SAME PR as an
		// intentional look change, like the slide golden-diff baselines.
		toHaveScreenshot: {
			maxDiffPixelRatio: 0.01,
			stylePath: './e2e/visual.css',
			animations: 'disabled',
			caret: 'hide',
		},
	},
	fullyParallel: true,
	forbidOnly: isCI,
	// No retries anywhere (HARD RULE #34): a retry turns a flaky test into a pass
	// nobody sees. A test that fails once is fixed at its cause (#33). Held at 0 by
	// checkPlaywrightRetries in tools/check-ownership.js.
	retries: 0,
	workers: isCI ? 2 : undefined,
	reporter: isCI
		? [['list'], ['html', { open: 'never' }], ['github']]
		: [['list'], ['html', { open: 'never' }]],
	outputDir: 'test-results',
	use: {
		baseURL: BASE_URL,
		storageState: storagePin(),
		// What each test records, from E2E_RECORD (above). Recording is about a third of a run's time (measured
		// on 4 cores, 2 workers, the 155 @smoke tests: 11.9 min recorded, 8.2 min not, the same 155 pass), so the
		// per-PR smoke jobs record nothing (`off`) and the Studio nightly a trace for each failed test and no
		// video (`on-failure`); perf-nightly leaves it unset. A failure keeps its screenshot and error context
		// unless its spec turns them off (ai-mastro does, to keep the key out of artifacts). For the full
		// recording of one failing test (its video too), re-run it locally, where recording is on by default:
		// `cd docs && npx playwright test <spec> --project=<project> --grep '<test title>'`.
		trace: RECORD.trace,
		video: RECORD.video,
		screenshot: 'only-on-failure',
		actionTimeout: 15_000,
		navigationTimeout: 40_000,
		// The site ships a service worker (docs/public/sw.js). Keep it OUT of the
		// e2e contexts by default: a controlling worker re-originates same-origin
		// GETs, which makes them invisible to page.route/context.route mocks
		// (playground-paint.spec.ts stubs Mermaid/KaTeX/fonts that way). The PWA
		// spec opts back in with test.use({ serviceWorkers: 'allow' }).
		serviceWorkers: 'block',
	},
	// Tag routing:
	//   (untagged)   functional oracles — desktop only (no need to re-run per width)
	//   @mobile      mobile-layout-specific (single swappable pane) — mobile only;
	//                the two-pane layout applies at ≥ tablet, so these can't run there
	//   @crosswidth  same assertion worth running at desktop AND mobile — a functional
	//                oracle whose ANSWER could differ at 390px (a pane that is swapped in
	//                rather than mounted, a control that moved into the drawer), not a
	//                screenshot. Carried by 19 test titles across six spec files today — paint,
	//                Playground state and explore, editor lint, the gallery budget and the
	//                Vetrina captions — so this parenthetical names the SCOPE. It used to read
	//                "(the paint check)", naming ONE of those files, which read as a definition
	//                of the tag and was wrong for the other five. Count it from TEST TITLES
	//                (`--list`), not from files mentioning the string: `studio-shell-parity`
	//                and `playground-stress` both discuss `@crosswidth` in prose and neither
	//                carries it — shell-parity says in so many words that it must not.
	//   @parity      input-verb parity (keyboard/wheel/touch) — ALL THREE widths, in
	//                BOTH pointer states (the `*-touch` projects). A verb that works at
	//                the width the feature was written on and nowhere else is the exact
	//                bug #1294 reported, so these can never be desktop-only. Distinct
	//                from @crosswidth (desktop+mobile) and from @visual (screenshots):
	//                these are functional oracles.
	//   @visual      screenshot evidence — all three widths
	//   @a11y        the axe rule set over the website — ALL THREE widths, like @visual and
	//                for the same reason turned into a hard requirement: every
	//                `scrollable-region-focusable` finding on this site exists only at
	//                390px, where a table or code block starts to overflow, so a
	//                desktop-only scan called those pages clean. Picked up on `desktop`
	//                via grepInvert; named explicitly on the other two.
	//   @webkit-phone   real WebKit at devices['iPhone 15 Pro'] — engine behavior a Chromium
	//                   project cannot stand in for (history traversal, #1226)
	//   @webkit-tablet  real WebKit at a wide+short box — engine DIVERGENCE in layout, where
	//                   the viewport is as load-bearing as the engine (#1227)
	projects: shard([
		// DESKTOP. The `@webkit` half of its grepInvert reads "webkit-ONLY", not "mentions webkit".
		// It used to be a bare `/@mobile|@webkit/`, which was right while every `@webkit-*`
		// spec was webkit-exclusive — and silently wrong the moment one also wanted a
		// desktop run: adding `@webkit-phone` to a `@crosswidth` test DROPPED it from this
		// project, trading the coverage it had for the coverage it was gaining. The negative
		// lookahead is anchored so it tests the WHOLE title: a test carrying `@crosswidth`
		// keeps its desktop run and additionally gets its WebKit one; a webkit-exclusive
		// test is still excluded here, which is what `webkit-phone`/`webkit-tablet` are for.
		// Measured: `desktop` holds 494 tests BOTH BEFORE AND AFTER the change that introduced
		// this pattern — net zero. The two new `@webkit-phone` tags alone would have cut it to
		// 492, and this lookahead is what puts those two arms back; 492 is an intermediate
		// state no commit holds, so do not read it as a before. The real delta is on
		// `webkit-phone`, 18 -> 20, and every other project's list is byte-identical.
		{
			name: 'desktop',
			use: { viewport: { width: 1440, height: 900 } },
			grepInvert: /@mobile|@player-parity|^(?!.*@crosswidth).*@webkit/,
		},
		// THE WEEKLY DEVICE PASS IN EDGE (devices-weekly.yml, suite `studio-journeys-edge-windows`): the specs tagged with a
		// `devices` journey (docs/e2e-live/journeys.ts: 1-5 and 7-9), in the Edge a Windows runner has installed. Present only
		// with E2E_EDGE=1, so no Linux run (the nightly, a session's full run) tries to start an Edge it does not have.
		...(process.env.E2E_EDGE === '1'
			? [
					{
						name: 'edge',
						use: { channel: 'msedge', viewport: { width: 1440, height: 900 } },
						grep: /@journey-[1-57-9]\b/,
						// Edge is desktop Chromium: skip what the `desktop` project skips (a phone-only or WebKit-only spec, like
						// print-pdf-route.spec.ts, whose own header says desktop Chromium takes the print dialog instead).
						grepInvert: /@mobile|@player-parity|^(?!.*@crosswidth).*@webkit/,
						// Load only the spec files that carry a journey tag: on Windows, loading the whole suite trips specs
						// that build paths from a file URL by hand (run 49459272799, 'D:\\D:\\…'). Found when the
						// config loads, so a newly tagged spec joins without editing this list.
						testMatch: journeySpecs(),
					},
				]
			: []),
		// THE SHIPPED DEFAULT, COMPOSE (engineering/decisions/2026-11-10-compose-first.md §6). Every other project's fixture
		// stores Source, because the helpers type Markdown, so the mode a new visitor lands in was covered only by the
		// Compose specs. This one stores no mode: the core Studio specs (smoke, undo and Live, lessons, the pane sync) boot in
		// Compose, and the helpers open Source only where they type Markdown (studio-fixture.ts `toSourceIfCompose`). Desktop
		// size, nightly only: per-PR CI runs `--project=desktop`.
		{
			name: 'compose-default',
			use: { viewport: { width: 1440, height: 900 } },
			testMatch: /(smoke|filo-[a-z-]+|lessons|studio-pane-sync|compose-first|compose-fidelity)\.spec\.ts$/,
			grepInvert: /@mobile|@player-parity|@perf|^(?!.*@crosswidth).*@webkit/,
		},
		// THE HOST-PARITY SPEC (e2e/player-host-parity.spec.ts). Both hosts must measure text the same
		// way, and a hosted runner's two Chromium modes do not: the CLI's page (`headless: 'new'`) takes
		// whole-pixel or fractional glyph advances from the machine's font settings, while Playwright's
		// headless shell defaults to full hinting. `--font-render-hinting=none` pins the Studio side to
		// the fractional advances the CLI side gets, so the spec compares CODE, not font configuration.
		// A real browser's settings still differ; the parity claim is per browser build AND per font
		// configuration (engineering/pipeline.md).
		{
			name: 'player-parity',
			use: {
				viewport: { width: 1440, height: 900 },
				launchOptions: { args: ['--font-render-hinting=none'] },
			},
			grep: /@player-parity/,
		},
		// A RAISED BROWSER MINIMUM FONT SIZE — the low-vision setting at Chrome's
		// Settings -> Appearance -> Customize fonts. `--blink-settings=minimumFontSize` is the
		// same Blink knob that setting drives, so this is the real axis and not an emulation of
		// one. It exists because every other project here runs at the default size, which made
		// text metrics a structural blind spot: the shell's bands were frozen measurements and
		// disagreed with the app by up to 39px for these readers, with nothing able to see it
		// (#1496). 24px is the top of Chrome's own picker — the worst case, not a middling one.
		{
			name: 'minfont',
			use: {
				viewport: { width: 1280, height: 720 },
				launchOptions: { args: ['--blink-settings=minimumFontSize=24,minimumLogicalFontSize=24'] },
			},
			grep: /@minfont/,
		},
		// The SAME width as `desktop`, with a touchscreen. "Desktop" is a device class,
		// not an input: the machine may be a tower with a wheel mouse (the `desktop`
		// project) or a laptop whose screen takes fingers (this one), and slide
		// navigation owes both (#1294). A separate project rather than `hasTouch` on
		// `desktop`, because touch emulation flips the pointer media query — which is
		// what `hasFinePointer()` reads to decide whether picking a slide takes the
		// caret. Folding it in would silently change every other desktop spec.
		{
			name: 'desktop-touch',
			use: { viewport: { width: 1440, height: 900 }, hasTouch: true },
			grep: /@parity/,
		},
		{
			name: 'tablet',
			use: { viewport: { width: 820, height: 1180 } },
			grep: /@visual|@a11y/,
		},
		{
			name: 'mobile',
			use: { viewport: { width: 390, height: 844 } },
			grep: /@mobile|@crosswidth|@visual|@a11y/,
		},
		// The touchscreen halves of tablet and phone. Same widths as the two projects
		// above, and deliberately SEPARATE from them for the reason the `desktop-touch`
		// note gives: `hasTouch` flips `(pointer: coarse)`, and the editor restyles on it
		// (`editor-theme.ts` raises `.cm-content` to 16px to defeat the iOS zoom-on-focus),
		// which re-wraps every line. Folding touch into `tablet` moved 4.2% of the pixels
		// in the committed `@visual` baseline — 4x the configured tolerance — for a spec
		// that has nothing to do with touch. So the visual baselines keep the pointer state
		// they were blessed under, and the parity verbs get their own projects.
		{
			name: 'tablet-touch',
			use: { viewport: { width: 820, height: 1180 }, hasTouch: true },
			grep: /@parity/,
		},
		{
			name: 'mobile-touch',
			use: { viewport: { width: 390, height: 844 }, hasTouch: true },
			grep: /@parity/,
		},
		// TWO non-Chromium projects, each deliberately narrow. They exist for DIFFERENT
		// reasons and must not share a tag — hence `@webkit-phone` / `@webkit-tablet` and the
		// exact greps below. A single `@webkit` would cross-run each spec on the other's
		// surface, where it is meaningless or simply wrong (a phone drawer-gesture spec at an
		// iPad-landscape box drives the two-pane layout, not the drawer). `grepInvert` on
		// `desktop` matches both by prefix, so a webkit-EXCLUSIVE test does not run there; one
		// that also carries `@crosswidth` keeps its desktop run too (see that project's note).
		//
		// PHONE (#1226): the back-gesture guard is a navigation mechanism whose first
		// implementation passed every Chromium check here and still failed on a real iPhone.
		// History-traversal timing is engine behavior, so a Chromium project cannot stand in
		// for it — and without a committed WebKit run the "verified on iPhone 15 Pro" claim
		// lives only in a scratch file nobody can re-run (HARD RULE #23).
		{
			name: 'webkit-phone',
			use: { ...devices['iPhone 15 Pro'] },
			grep: /@webkit-phone/,
		},
		// TABLET (#1227): layout bugs that exist because two engines resolve the same box
		// differently — a stretched flex item's cross size, which WebKit pinned to the
		// first-layout `max-width` and never re-resolved. Chromium cannot express that class
		// at all, so a Chromium-only suite reported green on a slide visibly broken on an iPad.
		// The VIEWPORT is the oracle as much as the engine: #1227 needs wide AND short
		// (≳1130 x ≲730 — an iPad in landscape under Safari's chrome). Re-measured on the
		// reverted fix, WebKit at 1440x900 / 820x1180 / 390x844 is CLEAN — every viewport the
		// other projects run. 1180x703 is the box where it bites.
		{
			name: 'webkit-tablet',
			use: { browserName: 'webkit', viewport: { width: 1180, height: 703 } },
			grep: /@webkit-tablet/,
		},
		// GECKO — the third engine, and the newest of these projects for the oldest reason:
		// a capability shipped as "verified" was reported broken on Firefox by a human, on a
		// surface the Chromium suite had certified green. The Fullscreen API is exactly the
		// shape of thing that needs its own engine: the request is granted or refused by the
		// BROWSER, against its own permissions model and its own rule for what counts as a
		// user gesture, none of which Blink's answer predicts.
		//
		// Deliberately NOT grepInverted out of `desktop`: a `@gecko` spec runs on BOTH, at the
		// same viewport, which is the whole point — the value is in the two engines
		// disagreeing, and that is invisible if only one of them runs the test.
		{
			name: 'gecko',
			use: { browserName: 'firefox', viewport: { width: 1440, height: 900 } },
			grep: /@gecko/,
		},
	]),
	webServer: {
		// E2E_PREBUILT=1 serves a docs/dist/ built elsewhere: the Windows platform suite downloads the Linux build, because
		// the docs site does not build on Windows (tools/check-ownership.js, checkPlatformSuites; #3345). studio-smoke
		// (ci.yml) builds in its own step so the build log shows, then sets it.
		command: process.env.E2E_PREBUILT === '1' ? 'npm run preview:e2e' : 'npm run build:e2e && npm run preview:e2e',
		url: `${BASE_URL}/studio/`,
		reuseExistingServer: !isCI,
		timeout: 300_000,
		stdout: 'ignore',
		stderr: 'pipe',
	},
});
