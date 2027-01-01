# Development — platform suites

## Platform suites (macOS, Windows and Android)

The per-PR CI is Linux only, so anything that depends on the operating system has no real-surface evidence there (HARD RULE #23). A
**platform suite** is a check that runs on a GitHub-hosted macOS or Windows runner (free on this public repo), chosen by the work.
One suite runs on Linux: `android-chrome-chooser` boots an Android emulator on `ubuntu-24.04`, the image that exposes KVM, and
drives Chrome on it through adb (`docs/scripts/android/`). Like every suite it runs on dispatch only
(about 6 Linux minutes a run, free here). `tools/check-ownership.js` admits `ubuntu-24.04` only for a suite whose `run`
is under `docs/scripts/android/`; a Linux check that needs no emulator belongs in `ci.yml`. A failure before its probe runs (no
AVD, no boot, no Chrome) writes the `no-session` mark, so triage reads it as infra and the nightly re-runs it once before alerting.
The registry is `.github/platform-suites.json`, the workflow is `.github/workflows/platform-suites.yml`, and the selection rule is
`tools/platform-suites-plan.js`. **Report-only**: the check is not required, and a red suite shows red.

- **When it runs: on dispatch only, since 2026-11-27.** The owner took the suites off the merge path and paused the nightly
  (the iOS Simulator and Windows suites were too flaky to run unattended), so `platform-suites.yml` has no `pull_request` and no
  `schedule` trigger; its header says how to undo that. Dispatch with `gh workflow run platform-suites.yml -f suites=export-confine`,
  or empty for all. One scheduled caller: `devices-weekly.yml` dispatches the weekly device pass (the core journeys
  in Windows Edge and on iPhone Safari) every Tuesday (studio-watch, 2026-12-14). A suite is **never a card-grade requirement**: `npm run evidence` lists the suites a diff reaches as an
  `optional` row, and without a green dispatched run a claim about a real macOS, Windows or iPad device stays UNVERIFIED (#23).
  The one exception is the iPhone Simulator (owner, 2026-12-27): a clean run of the `ios-safari-*-iphone` suites in CI, with an artifact from it, lifts a Studio UI
  card to VERY HIGH, and the card still lists the real iPhone as UNVERIFIED (`engineering/workflow/pre-merge-card.md` §The raise loop).
  The planner's pull-request rule is kept for that row and for the undo: a PR selects the suites whose `paths` match its diff
  (and all of them if the registry, planner or workflow changed), except a suite marked `"on_pull_request": false`. The iOS
  Simulator suites carry it (2026-10-29, `decisions/2026-10-29-ci-job-tiers.md`): 30-minute macOS jobs, often red on the
  simulator, gating nothing.
- **Add one:** an entry in the registry with `name`, `os`, `paths`, `run`, a `why` that names the OS-dependent behavior Linux cannot
  show, and `on_pull_request: false` if it should stay off pull requests if their trigger is ever re-added; then `npm run build:check` (`checkPlatformSuites`
  rejects a malformed entry, a `run` naming a deleted file, and an iOS Simulator suite that says `on_pull_request: true`).
  An iOS Simulator suite, one whose `run` calls `docs/scripts/ios-safari/run.sh`, is off pull requests by its command,
  with or without the flag, so a new one cannot land on PRs by forgetting it.
- **Use it as evidence:** link the run in the PR body under the claim it backs. The decision and its reasoning:
  `engineering/decisions/2026-10-18-platform-suites.md`.
- **Iterate on one with the warm harness** instead of dispatching again per round. A dispatch pays about 17 minutes
  before its first test on an iOS suite (queue wait, install, build, docs build); the harness pays that once. Open the PR,
  then ask the command center (or your desk, which asks it) for a harness run: one line naming the PR, the branch and
  `harness=<PR number>` (and `harness_os=windows-2025` for Windows; the command center picks the macOS lane), sent only when you can post commands at once (it
  stops after 15 idle minutes). **A session never
  dispatches a harness run itself.** Up to three macOS harnesses run at once, one per lane (`harness_lane=1`, `2` or `3`;
  1 when left out), and one Windows harness (owner, 2027-01-01: "we should make 3 the norm", command center event `b85f89e6-7d70-808e-aec1-6d7dd7cb9c01`; it replaces the one-at-a-time rule of 2026-11-21 for macOS). Each
  harness has its own Mac (3 cores, 7 GB) and runs one job at a time on it. The plan allows 5 macOS jobs at once, so three leaves two for
  the desktop build and the platform suites; when those need more, a harness in a free lane still waits for a Mac. The job's `concurrency` block (`group: platform-harness-<os>`, with
  `-lane-2` or `-lane-3` added for those lanes, `cancel-in-progress: false`) keeps one running and one waiting job per lane, and a new dispatch replaces
  the waiting one, so sessions that dispatch on their own cancel each other. The command center keeps one macOS queue and
  one Windows queue, sends the next macOS run to a free lane, and dispatches `platform-suites.yml` to a busy lane only once the
  previous run there has left the waiting slot (it is in progress). **A branch needs this workflow change to use lane 2 or 3:** GitHub runs the
  branch's own copy of the workflow, so a branch cut before it has no `harness_lane` input. Leave the input out there, and the run takes lane 1. When the harness replies **harness ready** on the PR, post commands as PR comments:
  `/harness suite <name> [KEY=value ...]`, `/harness sh` with a `bash` fenced block, `/harness rerun`,
  `/harness watch on|off`, `/harness status`, `/harness stop`; add `--no-build` to skip a rebuild. Each push to the branch
  is synced before the next job (a change to the iOS probes, `followups.d/` or `changelog.d/` alone skips the rebuild;
  anything else rebuilds), and with watch on (the default) a push re-runs the last job by itself, once. So after a push, either let that re-run be the round or post `/harness watch off` first: a command posted after the push runs as well, and the two queue one behind the other, each on the commit synced when it starts (#4085 lost a round to it: the re-run of a push ran on that push's commit after a newer push had landed). Results come back
  as PR comments. Only comments by the login that dispatched the run are executed (every session posts as the owner's account, so yours run when the command center dispatched), and never one that was edited: post a fresh comment instead of fixing a typo in place (the harness replies when it refuses an edited command). A suite's own inline variables (e.g.
  `DEVICES=iPhone` in its `run`) cannot be overridden; write the command out with `/harness sh`. It stops 90 minutes
  after it started (a running job is killed then), after 15 idle minutes, or on `/harness stop` once the current job ends;
  one pull request gets one harness per OS: a second dispatch for the same PR and OS waits for the first even on another lane, because both would run every command (only once the branch has this workflow change: a run dispatched before the branch took it is not matched). **So never dispatch a PR's second run for an OS until its first has ended:** a held run joins its lane's queue when it is let go, and would replace another PR's waiting run there. A macOS and a Windows harness may serve one PR together. When both do, each runs every command and each reply starts with its OS; add `--on=macos-26` or `--on=windows-2025` to the first line to send a command to one. A second dispatch to one lane waits, and a third replaces the waiting second without a word: that is why the command center dispatches the next run only once the waiting one is in progress, and waits on the run's status (`tools/wait-for.sh`), not only on the ready comment. A reply names the commit it ran on, and the build's commit too when they differ (after `--no-build`); a job that moves HEAD or edits a tracked file is reported and undone before the next one. Logs and `platform-suite-artifacts/` upload
  as `harness-<os>` when it ends. Evidence for the card is still a real suite run: once the harness has it green, link that
  harness run (its reply comment and artifact) or dispatch the suite once more. Contract and threat model:
  `engineering/decisions/2026-11-17-platform-harness.md`; the loop is `tools/platform-harness.js`.
- **Not worth a suite:** the Windows git-hook rules (`tools/prepare.js` under cmd.exe). Every Windows leg's `npm ci` already runs
  `prepare`, and it passed on `windows-latest` (run 39197530212); running the hooks themselves would run the whole unit suite there.
- **Alert:** a scheduled or manual run that fails or is cancelled (a timeout reads as cancelled) opens, or comments on, a GitHub issue titled "Nightly platform suites failed" (the
  `alert` job in the workflow: failed jobs and the run link; a person closes it). Pull requests do not alert, since their check shows red.
  **No test ran is not a finding** (since 2026-11-04, D1 and D2 on #3034). `alert` sorts the failed jobs with
  `tools/platform-suites-triage.js`: a job GitHub gave no runner (no steps), and an iOS job whose `run.sh` wrote `no-session`,
  ran no test. When every failure is one of those, the first attempt files nothing and
  `.github/workflows/platform-suites-supervisor.yml` re-runs the failed jobs once; a failure on that re-run is filed. Any real
  failure is filed at once and never re-run. The hand-off is an `alert-held` artifact: the supervisor acts only on a held
  run, and files the alert itself whenever it does not start the re-run, so a held failure is never left unfiled. Dispatch with
  `simulate=no-session` to exercise the path: every iOS suite reports "no probe ran" without starting a simulator, and the
  alert is written to the run's summary instead of the issue.
- **One docs build:** the iOS suites that serve the docs site carry `"docs_site": true`. The workflow's `docs-site` job builds it
  once on Linux, and each of those jobs downloads it into `docs/dist/`, where `run.sh` finds `.prebuilt` and skips its own build
  (65–94 s a job). Run by hand, `run.sh` still builds it.
- **Runner images are pinned:** every `runs-on` and every registry `os` names an image (`ubuntu-24.04`, `macos-26`,
  `windows-2025`), never `-latest`; `checkRunnerPins` in `tools/check-ownership.js` fails the build on one. A `-latest` label moves
  when GitHub says so, and Dependabot does not bump runner labels, so moving to a newer image is its own PR
  (`followups.d/3034-p7-review-runner-image-pins.md`).
- **Windows:** `build-windows` runs the full `npm run build` on `windows-2025` and `export-confine-windows` runs the CLI confinement
  checks after it. Getting there took four fixes (repo-relative paths with `/`, Biome through node, batched file lists, Biome's
  backslash paths and JSON), all in `tools/check-ownership.js` and `tools/check-lint-coverage.js`. `dead-code-windows` runs the
  `dead-code` pre-push check there (knip through node, since Windows cannot spawn the `.bin` shim) and plants an unused file
  to prove it fails. `docs-scrollbars-windows` serves the docs site built on Linux (`E2E_PREBUILT=1`; the site does not
  build on Windows yet, `followups.d/3345-p3-docs-build-on-windows.md`) and runs `scrollbar-width.spec.ts` and
  `wheel-sideways.spec.ts` in Chromium and Firefox against Windows' classic scrollbars. It prints the measured bar widths to the
  log and writes them to the `platform-suite-docs-scrollbars-windows-windows-2025` artifact. Its Firefox test launches a HEADED
  Firefox on an UNSIZED page (`viewport: null`): Playwright's headless Firefox reports `scrollbar-width: none` for every element,
  and a sized page runs in Firefox's Responsive Design Mode, which draws overlay bars 0px wide whatever the prefs say (#3345). `wait-for.sh` is a macOS suite that
  installs coreutils first (a stock runner has perl, no `timeout`, `gtimeout` or `flock`).
- **Office files in Apple's importer:** `office-quicklook` (`tools/office-quicklook.mjs`, dispatch and nightly only) exports a deck
  as an editable PowerPoint and renders every slide through `qlmanage` on macOS, the same Office importer iPhone Preview uses (it
  ignores embedded fonts and drew grouped icon shapes as specks: `decisions/2026-11-01-icon-font.md` § 3.6). It also renders rewritten
  variants of the same file (icons ungrouped, icons in their own group), so one run compares ways of writing a slide. The PNGs land in
  the run's `platform-suite-office-quicklook-macos-26` artifact.
- **iOS Safari:** `ios-safari-studio-ipad` and `ios-safari-studio-iphone` (`docs/scripts/ios-safari/run.sh`, one device per job through
  `DEVICES`) are the one place CI reaches real Mobile Safari. Each builds and serves the docs, boots a fresh iPad or iPhone iOS Simulator, writes the remote-automation defaults inside it, reboots it,,
  launches Safari, and drives it through `safaridriver` (plain WebDriver over `fetch` in `run.mjs`; Playwright cannot drive iOS).
  The page-side check is `studio-probe.js`, the same assertions as `studio-preview-inert-payloads.spec.ts` plus a detector control
  that must fire. `ios-safari-photo-ipad` and `ios-safari-photo-iphone` run the same recipe with `PROBE=photo`: `photo-probe.js` checks that the photo verdict's
  Coach finding and editor warning agree word for word, that the Coach's fix lands without the preview leaving the slide, and
  that a finding leaves with its slide (engineering/decisions/2026-10-26-photo-contrast-coach.md). The two were one suite
  until it ran out of its 30 minutes on a slow runner (#2961); split, each runs only when its own code changes. Every iOS suite that runs both devices except `ios-safari-font-cache` (one job with a 40-minute limit, by design) now runs
  one device per job through `DEVICES` (studio, undo and player-charts first, then photo, jpeg, photo-memory and chat-storage on 2026-11-20, after 6 of their nightly jobs were cancelled at the 30-minute
  limit, 5 of them with no test failed), so a slow second boot cannot cost the first device's result. Each iOS
  suite's `paths` name its own probe plus the shared `run.sh` and `run.mjs` (and `show-editor.js` for the suites that load it), so a probe edit runs one suite, not all of them.
  On the iPhone, the Studio suite also runs `icon-grid-probe.js` (#2578): Menu → Search / commands → Insert an icon…, a pick
  from the source pane (the span lands at the caret) and one from the Preview pane (copied, with a toast), each pick a real
  WebDriver touch tap because the clipboard write needs a user gesture; `PROBE=icon-grid node scripts/ios-safari/probe.selftest.mjs`
  runs it on Playwright's WebKit first.
  The Studio probes reach the editor through one helper, `show-editor.js` (`feybonShowDeckEditor`, sent ahead of each probe):
  on a phone it taps the Markdown source pane every 2 s until the editor shows, because a tap before the Studio hydrates does
  nothing, and it never taps a button inside the inert pre-paint skeleton, whose look-alike buttons do nothing. Each probe used
  to tap once and wait 15 s, which timed out on and off on the simulator (#2911). The photo probe's first wait asks only that
  the Studio has rendered (a phone mounts the editor when its pane is shown); the undo probe sends WebKit's undo or redo
  command only once `queryCommandEnabled` says there is a step to take, as Edit → Undo is enabled for a person, since a
  command sent before the typed step reached WebKit's undo stack raised nothing; and `run.sh`'s last in-place session
  attempt relaunches Safari first, because a timed-out session leaves Safari paired with it and the next is refused. Where the Coach is a sheet over the editor, the probe closes
  it the way a person does: the phone's back button, or the sheet's own close button at iPad Safari's width (a synthetic
  Escape, the old way, was sometimes never honored in the iPad simulator; it is now the last resort). It needs Xcode 26: Xcode 27 replaced Simulator.app and safaridriver then finds no iOS session host. Screenshots
  and the result JSON upload as the run's `platform-suite-…` artifact. `node docs/scripts/ios-safari/probe.selftest.mjs` runs the same
  probe on Playwright WebKit against a local `preview:e2e`, to prove a probe change before spending a macOS job on it. With `HOLD=<regex>` it never answers matching requests (the service worker blocked), the failing arm for a stall report: `HOLD='/_astro/image-size-memo\.' ONLY=panes-probe.js SHAPES=iPad-Safari-width` must fail with the panes probe's `render gate image chunks`. A simulator
  runs on the Mac's hardware, so it is not a physical device.
  `ios-safari-jpeg-ipad` and `ios-safari-jpeg-iphone` run the same recipe with `PROBE=jpeg`: `jpeg-probe.js` encodes a slide-sized synthetic photograph and four
  committed screenshots with the shared JPEG encoder (`@laticent/lastra` `createJpegEncoder`) and with Safari's own `toBlob`, on a blank page
  (no docs build). It fails when Safari's bytes for the reference picture differ from Node's or our luma falls under
  38 dB; the step summary records both encoders' sizes and Safari's color sampling, which Linux cannot show.
  `ios-safari-photo-memory-ipad` and `ios-safari-photo-memory-iphone` run it with `PROBE=photo-memory` (no docs build): `photo-memory.mjs` writes ten 12MP photos with
  `sips` and shows them in ten small frames, first by their own addresses, then through the Studio's preview-sized copies
  (`preview-image-scale.ts`, #2998). Each arm runs on a site of its own (`127.0.0.1`, then `[::1]`), because WebKit picks a content
  process per site and a port is not part of the site. `vmmap --summary` reads each simulator WebKit process's physical footprint
  (`ps` RSS does not see a decoded photo), and an arm counts each process's growth only, because a plain sum nets out memory
  another process frees during the arm. The suite fails when the originals cost under 60 MB or the copies more than 60% of them;
  CI has read 86 to 117 MB against 17 to 34 MB. It was part of `ios-safari-studio` until it took that job to 27.6 of its 30
  minutes.
  `ios-safari-present-memory` runs it with `PROBE=present-memory` (#3148, D1 on that PR), on the iPhone alone:
  `present-memory.mjs` packs a `.feybon` with eighteen phone-photo-sized PNGs (24 MB; the owner's deck was 33 MB of `data:`
  text and reloaded the tab on a real iPhone), `present-memory-probe.js` hands it to the Studio's own "Import deck…" input,
  the page reloads so the deck comes back from the browser's store, and Present opens and steps six slides, each timed until
  the next slide's heading shows and the photo it points at decodes. The footprint is read as `ios-safari-photo-memory-*` reads it, before
  Present, after it opens and after the steps. A step whose photo does not decode, a reload, or more than
  `PRESENT_MEMORY_CAP_MB` (300) fails it; the times are reported and never judged (HARD RULE #32: the first run read a
  1,965 ms step that a 2 s limit would have passed by 35 ms). The production site runs as a second arm
  (`PRESENT_BASELINE_URL`, time-boxed to 6 minutes) that is reported and never judged: the before until #3148 deployed,
  the live site after it. The first run
  (2026-11-12) read 795 MB on `main` and 124 MB on #3148, with no reload on either.
  `ios-safari-present-landscape-ipad` and `-iphone` run it with `PROBE=present-landscape` (#3304), one device per job:
  an iPad Pro 13-inch and an iPhone, turned sideways. The deck is the same photos at `size: 4k`, each slide with a spoken note. Present opens upright, then
  `run.mjs` turns the simulator through Simulator.app (Device > Rotate Left, then Command-Left; `simctl` has no rotate
  verb). It fails when the page is not sideways, or the slide is not laid out on the canvas `lib/core/screen-canvas.mjs`
  picks for the host width the page measures, when the layout never holds after the turn, or the slide spans under 45%
  of the screen's width. It also fails when the 4K deck is not on HD (in the Playwright self-test Present's chrome left
  the 13-inch iPad's slide host 1,099 CSS px), on the present-memory failures, and, on the iPhone, when the caption on
  screen does not wrap to two lines, does not play over the slide in a band sized to the sentence, or Play and Pause
  change the slide's size. It also logs, never judges, Present's layout through the turn: in Playwright's WebKit the
  slide host was a box under 100 px (34 to 100 px) for up to about 0.9 s, until the orientation `change` event started
  the rotation hold; real Mobile Safari showed no such box on either device, going straight from the upright width to
  the sideways one with the hold on. First iOS run (2026-11-22, run 45043454498): the 13-inch iPad's slide host was
  1,077 CSS px (2,154 device px, HD) and Present added 97 MB; the iPhone's was 544 CSS px (HD), Present added 126 MB, and
  a three-line caption fit its band exactly (69 px). Self-test:
  `PROBE=present-landscape node docs/scripts/ios-safari/probe.selftest.mjs` (`NO_TURN=1` is its failing arm for the turn).
  `ios-safari-present-fill-stage` runs it with `PROBE=present-fill-stage` (#4016), on the iPad Pro 13-inch alone (an
  iPhone never offers the Stage). It opens Present, then the Stage window by a real touch on Stage (a new tab on iPad).
  Safari cannot hand a click to another window, so the console has no Fill Stage and the Stage shows its own "Tap or
  click to fill the screen" pill (§16 of `engineering/decisions/2026-08-24-stage-console-split.md`). The probe taps it,
  a WebDriver touch first (twice, for a long press) and an element click if that did nothing, then leaves full screen
  by the page's own exit. It fails unless the console has no button, the pill shows, the Stage ends full screen with
  the pill gone, and the pill is back after the exit; it logs what the Stage received of each tap. Where a console button
  does show (a browser that can hand over the click), it presses that instead and checks the button ends pressed.
  Self-test: `PROBE=present-fill-stage node docs/scripts/ios-safari/probe.selftest.mjs`, two arms at 1032 px on
  Playwright's WebKit (no click delegation, so the pill path), the second refusing every request until just before the
  tap.
  `ios-safari-codec-support` runs it with `PROBE=codec-support` (no docs build, a blank page, the iPhone alone): the iOS arm
  of the narration codec bake-off. `codec-probe.js` decodes every file in `codec-fixtures/` (a 2 s Kokoro sentence as WAV,
  and the same in Opus/Ogg, Opus/WebM, Opus/MP4, Opus/CAF, AAC/MP4, AAC/ADTS, LAME MP3 with and without a gapless tag,
  FLAC and Vorbis) with `decodeAudioData` at 48 kHz, reports each one's added length, reads WebCodecs' `AudioEncoder` and
  `AudioDecoder` support, and round-trips the source through `AudioEncoder` and `AudioDecoder` (Opus 24 and 32 kbps,
  AAC 64). `codecs.mjs` fails it only on what the streaming design needs: Opus decodes from Ogg or WebM, with under 20 ms
  of lead-in, and round-trips through WebCodecs. Linux WebKit decodes with GStreamer, not Apple's stack, so only this
  run answers for an iPhone. `PROBE=codec-support node docs/scripts/ios-safari/probe.selftest.mjs` runs it in
  Playwright's Chromium, WebKit and Firefox.
  `ios-safari-present-narration` runs it with `PROBE=present-narration`, on the iPhone alone: the owner's iPhone reloaded
  the tab when Present played a 4K deck with narration and Guide on, and not with narration off (2026-11-17).
  `present-narration.mjs` builds a 30-slide `size: 4k` deck with an `@say{…}` note on every slide (about ten minutes of narration);
  `present-narration-probe.js` imports it, then, AFTER boot, installs a stand-in cloud voice: a selection, a stored key, and the
  speech call answered inside the page with silent WAV of the sentence's length. `NARRATION_VOICE=openrouter-gemini` (the
  default, the owner's: the reload happens with Gemini 3.1 Flash TTS through OpenRouter and not with Kokoro) is asked for
  `pcm` and answers headerless PCM, which the page wraps as a WAV `Blob` (`wavLike`); `openrouter`
  (Kokoro, WAV) and `gemini` (Gemini's own API, JSON with base64 WAV inside) cover the other cloud paths. After boot
  because boot checks a stored key with OpenRouter, and from the simulator that real call would reject a stand-in; no key
  is spent (HARD RULE #24). Present opens with Guide on; the probe presses Play (a WebDriver element click, then a touch tap, a mouse
  click and last a script click: on the simulator no WebDriver press reaches the page, run 44017516008 logged no events
  for any of them, so only the script click starts Present, and iOS then keeps audio SUSPENDED because it was no user
  gesture). So the probe walks the deck with Next every `NARRATION_STEP_S` (10), as a presenter would: each slide's
  narration is still requested, fetched and cached, which is the memory under test, though walking interrupts each
  reading so little is decoded. Voice on until Present reaches slide `NARRATION_TARGET_SLIDE` (15), judged on that work and
  never on how far a fixed time got it (`NARRATION_PLAY_S`, 600, is only a ceiling for a hung arm); a voice-off arm runs only when
  `NARRATION_SILENT_S` is set (reported, never judged); every 30 s it reads the slide, the audio state, the narration audio the page has
  decoded (a `decodeAudioData` wrapper; a `FinalizationRegistry` subtracts what the page lets go, but on the simulator it
  has never fired, so the number reads as all audio decoded), and the footprint.
  It fails when the voice arm stops before slide 15 or asks for under four sentences a slide, the page reloads, no audio was decoded or the decoded audio passes
  `NARRATION_AUDIO_CAP_MB` (40), the footprint reader reads under 50 MB before Present (it is not reading Safari), or the
  footprint grows past `NARRATION_MEMORY_CAP_MB` (300). `PROBE=present-narration node
  docs/scripts/ios-safari/probe.selftest.mjs` runs the steps in Playwright's WebKit at iPhone size (the voice arm walks to slide 15, with 300 s only a ceiling), walking the deck the same way. The first before/after pair
  (44025172449 without the 24 MB audio-cache cap, 44024954648 with it) peaked at +157 MB and +175 MB, but both runs likely held under 24 MB of clips,
  so the cap probably never fired in either; `docs/e2e/voice-cache-budget.spec.ts` is what shows the cap bounding the
  cache, in real engines with real Blobs. The owner's iPhone reload was Guide on a 4K deck (#3304), which the simulator
  cannot show because its audio never plays, so Guide never moves.
  `PROBE=present-memory [BASELINE_URL=<url>] node docs/scripts/ios-safari/probe.selftest.mjs` runs the same steps in
  Playwright's WebKit at iPhone size, without the footprint, so it proves the probe's steps, not the finding.
  `ios-safari-player-charts-ipad` and `ios-safari-player-charts-iphone` run it with `PROBE=player-charts` (#3259): chart
  detail cards in an EXPORTED HTML player, the only check that reaches them in Safari. `run.sh` exports
  `examples/chart-detail-reveal.md` and the checker's hostile deck (`player-charts-hostile.md`, an author `style` that once
  covered the whole player) with the real CLI and serves the two files; no docs build. `player-charts.mjs` holds the sequence
  and its checks, and `player-charts-probe.js` the page side: a WebDriver touch on a funnel band pins its card, which must sit in
  the top layer, inside the visible viewport and never under the finger, take touches, close on a second tap and on a tap
  elsewhere, and never turn the slide; in the hostile deck nothing the author styled may cover the player. A touch log records
  where each tap landed and which mark it hit, so a tap that missed and a card that did not open read differently.
  `PROBE=player-charts node docs/scripts/ios-safari/probe.selftest.mjs` runs the same sequence in Playwright's WebKit with its
  touchscreen, at iPad and iPhone size.
  `PROBE=gallery-memory` (#3441) opens and closes the Add slide gallery `GALLERY_CYCLES` times (default 6) with MR-3's
  steps (`docs/e2e/gallery-preview-metamorphic.spec.ts`): a stepped walk on the first open, so the preview pool reaches its
  high-water mark, then a flick and a close each cycle. `gallery-memory-probe.js` counts every preview document the page
  makes and every rewrite of a frame that already held one, and `run.mjs` reads the simulator's WebKit footprint after
  each close. The verdict is `gallery-memory.mjs` `galleryChecks`: after the first close, no rewrite and at most `SLACK`
  new documents. Memory is reported, never judged. Each tier in `GALLERY_TIERS` (default `lite,full`) is pinned with
  `?tier=`. It runs on the 13-inch iPad, an iPhone and Mac Safari at 1440×900, because the leak needs about a dozen tiles
  on screen and a phone shows three. `GALLERY_BASELINE_URL` adds reported arms on another site. It has no registry suite:
  run it on the warm harness, e.g. `PROBE=gallery-memory DEVICES=iPad,Mac bash docs/scripts/ios-safari/run.sh`.
  `PROBE=gallery-memory node docs/scripts/ios-safari/probe.selftest.mjs` runs the same steps in Playwright's WebKit at
  desktop, iPad and iPhone size. Its failing arm: rebuild with `main`'s `preview-pool.tsx` (before #3441) and run it again.
  LITE then rewrites 2, 3 and 6 kept frames in 3 reopens at 1440, 1180 and 1032 px, while the iPhone stays green
  with or without the fix.
  It also opens and closes the gallery three times at the TOP (`feybonGalleryShows`, MR-8's shape) and fails when a
  tile on screen still shows no slide 20 s after a reopen (check (e)). That is a real-device READING, not the gate: the
  blank-tile race needs the pool's pass to land while the phone sheet still slides, and Playwright's WebKit at full speed
  does not lose it, so (e) stays green locally with the fix taken out. MR-8 in `gallery-preview-metamorphic.spec.ts`
  holds the fix (red 3 of 3 without it).
  `ios-safari-font-cache` runs it with `PROBE=font-cache` (#3087, D2 A): does Safari read the Studio's warmed fonts
  (`studio-warm.ts`, 31 faces, about 2.7 MB) from its HTTP cache? `run.sh` serves the built site with
  `font-cache-server.mjs` instead of `preview:e2e`: GitHub Pages' `max-age=600` on every file, a 404 for `sw.js` (the
  worker would re-fetch the frame's requests itself and answer from Cache Storage, a separate question), and a log of every
  font request it answers. It serves two ports, one per arm, because a cache is keyed by origin and a simulator's Safari
  cache cannot be cleared between arms, and the arms differ in one thing: the warm port sends `max-age=600` on the font
  files, the control port `no-store`. On both, `font-cache-probe.js` waits until all 31 faces have been served, adds an
  emoji, a code block and `finish: sketch`, and counts every font request after the edit: none on the warm arm, some on
  the control arm, which proves the probe can see a miss. (A first cut told the frame's loads from the warm-up's fetches
  by `Sec-Fetch-Dest`; in Mobile Safari 26.5 neither arm saw a request marked `font`, so it proved nothing.)
  `run.mjs` seeds the Studio settings on the server's blank page (`/__probe/blank`), which fetches no font, and the probe
  fails the run if any face reached the server between the runner's first visit to the origin and the Studio's start. It
  used to seed on the landing page, whose slide previews fetch 8 faces at the iPad's 1032 px: on the warm port the Studio
  then read those from the cache, so the server saw 23 of 31 and the iPad's warm arm timed out (#3095). Counting them
  instead would let the warm arm pass on faces the Studio never warmed.
  `PROBE=font-cache node docs/scripts/ios-safari/probe.selftest.mjs`, with the server running, does the same on
  Playwright WebKit with a persistent profile: an ephemeral WebKit context keeps no disk cache across preview documents.
  It seeds on the same blank page first, as `run.mjs` does.
  `ios-safari-chat-storage-ipad` and `ios-safari-chat-storage-iphone` run it with `PROBE=chat-storage` (#3138), on dispatch only (`on_pull_request: false`; every suite is dispatch-only since 2026-11-27):
  `chat-storage-probe.js` plants two chat threads the way a build before #3138 saved them (`feybon-studio-chat-<deckId>`,
  one on the open deck, one on a deck never opened), `run.mjs` reloads the page for real, and the probe then waits up to a
  minute for the idle migration to empty localStorage of them and checks both arrive whole in IndexedDB
  (`feybon-studio-chats`). Last, it fills localStorage until Safari refuses, with Latin-1 and then non-Latin-1 text, and
  fails unless the allowance is within 3% of `local-quota.ts`' 5,242,272 characters and the non-Latin-1 one about half of it,
  the arithmetic the fill warning rests on. `PROBE=chat-storage node docs/scripts/ios-safari/probe.selftest.mjs` proves it on
  Playwright WebKit; against a build without the migration it fails on the move.
  `ios-safari-focus-sync` runs it with `PROBE=focus-sync` on an iPad Pro 13-inch alone (a phone is never wide enough for the
  Playground's two-pane layout, which starts above 820 px): `run.mjs` makes real WebDriver taps on editor lines (an element
  click; the harness found nothing else was needed) while `focus-sync-probe.js` keeps the page busy, and the suite fails when a tap
  moves the editor 2 px or more or leaves its slide uncentered. Two measured traps: a pane taller than the slide's offset cannot
  center slide 2 (it would need a negative scroll), so `lsTarget` waits until the preview's geometry has held still for 600 ms,
  then picks the first later slide whose line is on screen and which the preview can center (`lsCenterable`), and the tap loop
  picks again, with a log line, if the pane grows after that (in dispatch 43796904267 the iPad's frame was 1077 px at the
  taps, and slide 2 counts as centerable only at 891 px or less, so the pick was made before the frame reached its height and
  slide 2 failed every tap: `RESIZE_TO=1032x1376 VIEWPORT=1032x1000` on the selftest reproduces it); and a burner that never rests (work 150 ms every 100 ms) stalls iOS taps (`touchstart` arrives,
  `touchend` never does), so it works 150 ms and rests 75 ms (`FOCUS_SYNC_BURN_MS`, default 150). `node
  docs/scripts/ios-safari/focus-sync.selftest.mjs` runs the same loop on Playwright WebKit (`VIEWPORT=1032x1376` for the iPad
  Pro shape): on the code before `2937-p2` 37 of 40 taps move the editor, on the fix 0 of 40; without the burner both pass, and
  resting as long as it works catches only 1 to 5 of 40.
  **Start failures.** safaridriver sometimes cannot reach a fresh simulator ("The host application never became ready", "timed
  out while connecting to a Safari instance", "Booting Simulator.app"), and can die after such a timeout. Every iOS failure in
  `main`'s first three nightlies (2026-10-26 to 10-28) was one of these, on either device, before any probe code ran. `run.mjs`
  tries the session `SESSION_ATTEMPTS` times, 20 s apart, then exits **3** (no session, so no probe ran); it exits 3 at once
  when nothing answers on :4444. On exit 3, a boot failure, or a safaridriver that will not answer `/status`, `run.sh` gives the
  device one second start: a reboot, a fresh Safari and a fresh safaridriver. The first start makes 2 session attempts and the
  second 3. The second start runs only if another cycle of this device, plus every device still to come at the same cost,
  ends by `SUITE_DEADLINE` (1560 s of the script: the job's 30 minutes less about 3 before the Suite step and a minute's
  margin), so a restart never gets the job cancelled and its later devices lost. The Studio suite (a docs build, then an
  iPhone that took 12 minutes on one runner) usually has no room for the iPad's; jpeg and focus-sync do. A device refused
  its second start still gets the third session attempt `main` always made, in place. A probe failure (exit 1) is never
  retried. When every device that failed did so before any probe ran, `run.sh` exits 3 and writes
  `platform-suite-artifacts/no-session`, which hands the job to the supervisor above.
  **Every session request is bounded.** `run.mjs` gives each `POST /session` 150 s (`SESSION_TIMEOUT_MS`): safaridriver gives up
  on a simulator by itself after about 100–117 s, but on 2026-11-15 the attempt after such a timeout got no reply for 305 s,
  until Node's own headers timeout. A request past the bound exits 3. Between attempts `run.mjs` relaunches the simulator's
  Safari (2 s, then 18 s; `test/unit/tools/ios-safari-session.test.js` drives both against a fake safaridriver): a timed-out
  session leaves Safari paired with it, so the next attempt was refused ("already paired",
  2026-11-10) or hung (2026-11-15). The first attempt's own timeout is the simulator's: it hit 5 of the 11 nightlies from
  2026-11-05 to 11-15, on either device, after the same boot and launch steps as the runs it spared, so it stays bounded
  and retried rather than fixed here.
