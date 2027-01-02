# Testing — the framework, the practice, and the traps

One testing guide for people and agents. Read it a section at a time:
`grep -n '^## ' engineering/testing.md`, then `sed -n 'A,Bp'` the one you need (A and B are line numbers from the grep).

- **Part 1** says what each tier of the Feybon suite can and cannot prove.
- **Part 2** says how to write a test that cannot flake, and what to do when one does.
- **Part 3** lists real traps, one example each, with the PR that taught it.

This guide is an index for its topic, not a second copy of the rules. The flaky-test shapes F1–F10
live in `engineering/decisions/2026-11-06-flaky-tests.md`, the commands in
`engineering/development.md`, and the binding rules in CLAUDE.md HARD RULES #23 and #32–#34.

---

## Part 1 — Five missions, mapped to Feybon

The framework comes from *Semantic Testing*, a talk on software testing (`examples/semantic-testing.md`, with a longer `examples/semantic-testing-deep-dive.md`). It is a proposed framework, not an
industry taxonomy. Its one idea: **classify a test by its mission, the risk it reduces, not by its
tool, its schedule or where it runs.** "A Playwright nightly" names a tool and a schedule. It does
not say what a pass proves.

| Mission | Question it answers | Feybon tier |
|---|---|---|
| **Unit** | Does the logic work, with everything around it controlled? | `node --test` (`npm test`, `test:<scope>`); vitest with jsdom in `docs/` (`cd docs && npm test`) |
| **Integration** | Do the parts work together with real, local resources? | `npm run test:integration`: the renderers, PDF page counts, marp-cli |
| **System** | Does the assembled product behave as it will for real users? | Playwright e2e on the built site across Chromium, WebKit and Gecko; the platform suites on real macOS, Windows and iOS Simulator; the nightlies |
| **Experience** | Can a person reach the outcome they wanted? | screenshots at 1440, 820 and 390 px; visual review; the owner's export sign-off (CLAUDE.md QUALITY BAR); the proof plan, written before the code, and its owner steps (`workflow/pre-merge-card.md` §Proof plan first) |
| **Safety** | Can the product cause harm, whatever its parts each do? | the sanitizer gates (#22), the `os-sandbox-measure` suite, the OpenRouter guard (#24), CodeQL |

- **Fidelity** is how close a test's conditions are to the real thing. Every tier below production
  substitutes something.
- A **fidelity gap** is a substitution that could change the answer. It does not void the test. It
  limits the claim the test supports, so name it.

HARD RULE #23 is this part's rule in one line: a claim that something is verified names its surface and carries an
artifact from that surface. Green CI is evidence only for what CI exercised.

## Unit tier

**What it is.** `node --test` over `test/unit/**` (`npm test`; one folder with `npm run
test:<scope>`; one file with `node --test <file>`), and vitest with jsdom for the docs site's React
code (`cd docs && npm test`).

**What it proves.** A pure function returns the right value at its boundaries. A lint rule fires on
the right input. A transform emits the right markup. Failures point at one function.

**Fidelity gaps.**

- **jsdom has no layout.** Every box measures 0 by 0, nothing scrolls, and no font loads. A unit
  test cannot show that something fits, overlaps or stays on screen.
- **No real browser timing.** jsdom runs microtasks and timers, not paint or the compositor.
  A test that passes in jsdom says nothing about a frame painting late.
- **Testing Library gives up after 3 s here.** `docs/vitest.setup.ts` sets `asyncUtilTimeout` to
  3 s (the library's own default is 1 s). A lazy module that loads inside
  that window is a race (Part 3, #3233).

## Integration tier

**What it is.** `npm run test:integration` over `test/integration/**`: the CLI renders real decks
through the real engine and headless Chrome, checks PDF page counts, and runs export-to-Marp
through marp-cli.

**What it proves.** The parts agree. The engine, the bundled CSS, the PDF writer and the browser
produce the slides we expect, with the page count we expect.

**Fidelity gaps.**

- **One engine.** Integration renders with Chromium only. WebKit and Gecko layout is not exercised.
  One exception, nightly only: `npm-plugin-export-check` (`test/integration/export-nightly/`, run by
  `test:integration:nightly`) drives WebKit and Firefox through docs' Playwright, and an engine that
  cannot start fails it rather than skipping. Off CI it installs whichever of the two the docs copy
  of Playwright lacks before it starts (`ensureEngines` in `docs/scripts/e2e-ensure-browsers.mjs`, the
  e2e suite's installer), so a fresh sandbox runs it as is; on CI, where `integration-nightly.yml`
  installs them, it only checks.
- **Linux only.** The per-PR runners are Linux. Font fallback, file-system case rules and sandboxing
  differ on macOS and Windows.
- **No user.** Nobody types, taps or scrolls. Interaction is out of scope here.

**Browser driver for new tests: Playwright** (owner, 2026-12-02, command center: "playwright for new
tests", event `68fa2a8d-b13d-49f2-a9ef-05f11bf89c08`). A NEW test that drives a browser uses Playwright,
launched on the same Chrome as the export (`executablePath`). The root has no Playwright dependency:
load docs' copy with `require(process.env.FEYBON_PLAYWRIGHT)` and
`FEYBON_PLAYWRIGHT=$PWD/docs/node_modules/playwright`, as `test/integration/export/player-no-js.test.js` does. Existing Puppeteer tests stay until #3759
moves them, and the export path (`feybon.js`, `lib/export/`) keeps Puppeteer until #3759's export slice
and the owner's sign-off. Do not add Puppeteer to a new file.

## System tier

**What it is.** Three surfaces.

- **Playwright e2e** on the built docs site (`cd docs && npm run test:e2e`), across the projects in
  `docs/playwright.config.ts`: Chromium at desktop, tablet and phone widths with and without touch,
  plus `webkit-phone`, `webkit-tablet` and `gecko`. WebKit and Firefox install themselves when a
  selected project needs them (`docs/scripts/e2e-ensure-browsers.mjs`). Per PR, CI runs only the
  `@smoke` subset on `desktop` (`studio-smoke`) and the `@phone-smoke` subset on `webkit-phone`
  (`studio-smoke-phone`, `npm run test:e2e:smoke:phone`); the full suite runs in the Studio E2E nightly. In the merge queue,
  `studio-journeys` (BLOCKING) runs every test tagged `@journey-<n>` on `desktop` and `webkit-phone`: one or two
  tests for each of the 13 core journeys in `docs/e2e-live/journeys.ts`, and the typed-text invariants.
- **Platform suites** (`.github/workflows/platform-suites.yml`, registry
  `.github/platform-suites.json`): real `macos-26` and `windows-2025` runners, and the iOS Simulator
  on macOS for the `ios-safari-*` suites. Dispatch-only since 2026-11-27 (owner decision; the workflow
  header says how to undo it): no pull request or nightly runs them, and a suite never sets a card's grade.
- **Nightlies** (`.github/workflows/*-nightly.yml`): the full e2e suite, integration, fit,
  overflow, perf and WebKit baselines, each filing a rolling issue on failure.

**Invariants, not only paths.** A path test checks that one action works ("delete works"). An invariant test
checks a promise holds whatever the person does next. `docs/e2e/typed-text-invariant.spec.ts` holds the first one,
*typed text is never lost*: it types a sentence, waits until the vault holds it, does one risky thing (reload, delete
another deck, delete the open deck, switch decks before the save lands, edit in a second tab, run out of storage),
then checks the sentence is in its deck after a reload and that every other deck's file in the vault has the same
SHA-256 as before. It runs on the shipped store (the storage vault, in a persistent profile from
`docs/e2e/vault-profile.ts`), tagged `@smoke` and `@phone-smoke`. A new way to lose work gets a test there, not a
new spec of its own.

**What it proves.** The built product behaves on a real engine, at a real viewport, on a real OS.

**Fidelity gaps.**

- **Playwright WebKit is not Safari.** It is WebKit on Linux, with a different GPU path and no iOS
  touch stack. Only the iOS Simulator suites reach Safari's touch behavior, and the Simulator is not
  a device either.
- **Emulated touch is not a finger.** Playwright's `hasTouch` sends synthetic touch events. Gesture
  timing and long-press detection belong to the platform, so test them in the iOS Simulator suites, not with `hasTouch`.
- **CI runs Playwright with 2 workers**; #34's load evidence runs at 4, as a margin.
- **CI load is not your laptop's.** A loaded runner reorders paints, timers and network replies.
  A race that never fails in a single-worker run can fail at 4 workers (Part 2).
- **Per-PR coverage is the smoke subset.** A test outside `@smoke` and `@phone-smoke` runs only in the nightly.
  Tag a test `@smoke` when a regression there would reach users before the nightly caught it. Tag it
  `@phone-smoke` when the phone or WebKit is where it breaks; a WebKit-only test carries `@phone-smoke` alone.
  Each tag costs every PR that test's run time: each job (`studio-smoke` for desktop, `studio-smoke-phone`) is capped at 20 min.
- **A core journey is tagged `@journey-<n>`**, with `n` its id in `docs/e2e-live/journeys.ts`. Tag a test that
  proves the journey end to end, cheaply; `test/unit/tools/journey-tags.test.js` fails when a journey has none. Each
  tag costs every merge-queue group that test's run time, and the job's budget is about 6–8 min.

## Experience tier

**What it is.** A person looks. Screenshots of every changed page at 1440, 820 and 390 px
(`tools/screenshot.js`); visual review of rendered slides (`engineering/visual-review.md`);
the owner's sign-off on any change to export bytes (CLAUDE.md QUALITY BAR); the proof plan before
the code, which names each claim's surface and puts the owner's steps for a device on the first card
(`engineering/workflow/pre-merge-card.md` §Proof plan first, with `npm run evidence` listing the surfaces
to drive).

**What it proves.** That a reader can use the slide or page: it reads, it fits, it looks right in both
modes, and a control is where a thumb can reach it.

**Fidelity gaps.**

- **A still image hides motion.** Jank, drift and a layout that moves as content grows are
  invisible in one screenshot (`engineering/jank.md`, `npm run check:jank`).
- **The reviewer is not the audience.** An agent's or an engineer's eye is a stand-in for a
  presenter in a real room. Say which one looked.

## Safety tier

**What it is.**

- **Sanitizer gates** (HARD RULE #22): `checkPreviewHtmlSinks`, `checkDocumentStyleSinks`,
  `checkCssTreeRewrapSinks` and `checkRuntimeMarkupSinks` in `tools/check-ownership.js`, run by
  `npm run build:check`. They find every place untrusted markup or CSS reaches a document.
- **`os-sandbox-measure`**, a platform suite on macOS and Windows
  (`test/integration/export/os-sandbox-measure.test.js`): it checks that the browser the export
  launches really runs with its OS sandbox on.
- **The OpenRouter guard** (HARD RULE #24, `checkOpenRouterBudget`): our paid key never reaches the
  site, a test, or a per-PR workflow.
- **The key-shaped-literal guard** (`checkKeyShapedLiterals`): no committed file carries a string
  shaped like a real API key, so a secret scanner has nothing to flag ([Test data](#test-data)).
- **CodeQL**, GitHub's default code-scanning setup, outside `ci.yml`.

**What it proves.** That the gates guard the known routes to harm, and catch a new route of a known
shape.

**Fidelity gaps.**

- **The gates find shapes, not intent.** A sink (code that writes untrusted markup or CSS into a
  document) written in a shape no gate looks for passes them.
  The threat model (`engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md`) names the
  shapes; read it before adding one.
- **Every part can pass its own check while the composition causes harm.** For example, a client
  that retries, a gateway that accepts each valid request and a processor that executes each one
  are each correct, and together they pay twice.

---

### The live check

Every tier above runs against code built on a runner. `live-check.yml` runs the short core-journey
subset against the **deployed** Studio, and checks that `https://feybon.com` serves no Studio. It catches what
only the deploy can break: hosting, caching, paths and a file the deploy left out. It runs:

- after a release reaches feybon.studio: the journeys, there;
- after a push to `main` reaches the test address: the journeys, there, with their own issue;
- after "Deploy docs site": the feybon.com check;
- daily at 15:17 UTC, and by hand: both, on feybon.studio and feybon.com (`-f url=` checks another site and never files).

The journeys come from the commit the Studio was built from, which its page names: feybon.studio serves the last
release, and `main`'s journeys may ask for something it does not have yet.

- **The journeys** live in one list, `docs/e2e-live/journeys.ts`. The live check runs the `live` subset.
  Planned on the studio-watch line: the merge queue runs all of them.
- **The weekly device pass** (`devices-weekly.yml`, Tuesdays) dispatches `platform-suites.yml` with the
  suites that cover the `devices` journeys (J1-J5, J7-J9): on iPhone Safari, `ios-safari-journeys-iphone`
  (`docs/scripts/ios-safari/journeys-probe.js`; try it on WebKit with `PROBE=journeys node
  scripts/ios-safari/probe.selftest.mjs`), the undo probe and Present; in Windows Edge, the live journeys
  (`npm run test:live:edge`) and every spec tagged `@journey-<n>` (`E2E_EDGE=1 … --project=edge`). Its
  failures land on the platform suites' own issue.
- **The spec** is `docs/e2e-live/live-site.spec.ts`, one test with one step per journey, so a failure
  names its journey. Config: `docs/playwright.live.config.ts` (no web server, `retries: 0`).
- **The alert** is one rolling issue, `[live-check] The live Studio fails a core journey` (the test address:
  `[live-check] The test Studio fails a core journey`). A green run
  comments on it; a person closes it.
- **Locally:** `cd docs && npm run test:live`. Set `LIVE_CHROMIUM` to a
  Chromium binary when the preinstalled one predates the pinned Playwright.

### The page-count canary

`page-count-canary.yml` checks that page counting still works on the live sites, so it cannot stop in silence. It
runs after each successful deploy of either site (never the test Studio, where we count nothing), daily at 16:43 UTC, and by hand. It needs no browser and sends no
visit.

- **What it checks** (`docs/scripts/page-count-canary.mjs`): each counted page carries exactly one current loader;
  the page's policy admits the loader's hash, the pinned beacon file and the report host; the pinned file answers
  with CORS and its bytes match the pinned hash; the report host still accepts a POST (a CORS preflight only); and
  each site recorded at least one page load in the last 72 hours, read from Cloudflare's analytics API with the repo
  secret `CLOUDFLARE_ANALYTICS_TOKEN` (Account Analytics: Read). The last check is the only one that sees a token
  Cloudflare refuses, and it sees it late: a site goes red once its last counted page load is 72 hours old. The window
  is 72 hours, not 24, because at today's few page loads a day a quiet day is ordinary. Without the secret that check
  fails.
- **After a deploy** it checks only the site that deployed, against `main` (never the triggering run's commit: the job
  can write issues). feybon.studio serves the last release, so its page is held to its own loader, not to main's. Failing page, report and beacon checks retry for 12 minutes, because the CDN serves the old page
  for up to 10; daily and hand runs check both sites and retry them for 2 minutes. The counts are read once, after the
  retries: waiting cannot change them.
- **The alert** is one rolling issue, `[page-counts] …`. The check is absolute, so a measured green run closes it.
- **Locally:** `cd docs && CLOUDFLARE_ANALYTICS_TOKEN=… npm run canary:page-counts` (without the token, the counts
  check fails and the rest still run).

## Part 2 — Write a test that cannot flake

A test passes or fails on the code alone (HARD RULE #32). Before you write one that waits, times,
randomizes or reaches the network, read `engineering/decisions/2026-11-06-flaky-tests.md`: its
table names the ten shapes F1–F10 and the fix for each. The short form:

- **Wait for a signal, not a duration.** `expect(locator).toHaveText(…)`, `page.waitForResponse(…)`,
  `expect.poll(…)`. Never `waitForTimeout` (F2).
- **Assert on work done, not on milliseconds.** Count calls, nodes or bytes
  (`test/helpers/work-count.js`). Speed belongs to `npm run bench` (F1, #19).
- **Fail a child process on a hang, not on a total.** Run a Node child through `runNode` (async) or
  `runNodeSync` (`test/helpers/spawn-progress.js`). It watches the CPU and disk reads of the child's whole
  process tree, Chromium included, and fails a tree that spins or sits idle, never a slow one. Disk reads count
  because a process waiting on a slow disk uses no CPU: a cold export on a CI runner was killed as hung for that
  (#4162). A `feybon.js` export takes `EXPORT_WATCH` (F4).
- **Read state after it settles.** Await the state you need, then assert; compare only what the test
  is about (F3).
- **Own your inputs.** Seed every random draw and print the seed (F5). Stub the network (F6). Give
  each test its own data, port and temp folder (F7). Pin the date, timezone, locale and fonts (F8).
- **Write temp files to `os.tmpdir()`**, never into `lib/` or `examples/`, where other tests walk
  (Part 3, #3238).
- **Build a scratch git repo with `scratchRepo()`** (`test/helpers/scratch-git.js`), never with a bare
  `mkdtemp` + `git init`. A hook's inherited `GIT_DIR` sends a bare one's `git add -A` to the real repo (Part 3).
- **No retries.** Playwright's `retries` is 0 and stays 0 (F9, #34).
- **Never click a control that is still moving.** A layout change answers the input that caused it, in the frame after
  its handlers finish; a control that moves later is a product bug a test must not wait out. `watchStillness`
  (`docs/e2e/stillness.ts`) fails on one (F10).

## Test data

**A fixture never embeds a key-shaped literal; build the key at run time.** A secret scanner
reads source, not intent: a string made of a provider's key prefix (`sk-ant-`, `sk-or-v1-`,
`sk-proj-`, `AIza`, `AQ.`, `ghp_`, `github_pat_`, `AKIA`, `xoxb-` …) followed by a long run of
key characters is flagged whether the key is live or a throwaway. On a public repository each flag becomes an alert
that only the owner can resolve, and changing the string later does not clear one already raised
on history.

So pass the prefix and the body as two strings:

```ts
import { fakeKey } from '../src/test/fake-key'; // docs/src/test/fake-key.ts
const key = fakeKey('sk-or-v1-', 'e2e-mock-key-0a0a'); // the same value, never one literal
```

Keep what the code under test reads: the prefix, the length and the character class a key-shape
matcher checks (`docs/src/components/studio/key-providers.ts`). Code that runs inside the page
and cannot import builds it with `['AIza', '…'].join('')`. `build:check` enforces this with
`checkKeyShapedLiterals` in `tools/check-ownership.js`, which scans every committed text file at
budget 0, with no allowlist. It counts 20 or more key characters after the prefix as "long" (for
`AKIA`, exactly 16 upper-case letters or digits), so a short placeholder such as `sk-or-v1-…`
passes; build a longer test key at run time all the same.

## Investigate a flaky test

Whoever first sees a test fail, by running it or by starting work after a red nightly, owns the fix
(HARD RULE #33). Never re-run it
to green, raise its timeout, or file it as a follow-up.

1. **Keep the trace first.** Playwright empties `test-results/` at the start of every run, so copy
   the failing trace out before you run anything again. From CI, download the run's artifact.
2. **Read the trace before forming a theory.** The values in it are the evidence: in #3243 the
   trace showed the tap at x 833 on a 393 px phone, which named the cause on its own.
3. **Reproduce under load.** `--workers=4 --repeat-each=10` (or more) on the one project that
   failed. Note the rate: "3 red in 20" is a measurement; "flaky" is not.
4. **Find the cause.** Ask what the test waits on, and what else could change it under load: a
   paint, a timer, a frame that is not yet laid out, a lazy module, another test's file.
5. **Fix the cause, then prove it** with the evidence below.

If steps 1–4 find no cause after you have reproduced the failure under load, `test.fixme` it with the three-part `// disabled:` note
(what you tried, the evidence, when to re-enable). Deleting a red test is not a fix.

**A Chrome launch that times out** ("Timed out after 30000 ms while waiting for the WS endpoint URL")
leaves no trace of its own: puppeteer says only that Chrome never printed its endpoint. Launch through
`launchOrExplain(puppeteer, opts)` from `test/helpers/chrome.js`, which appends the machine's state at the
failure: the wait, load, free memory, live Chrome processes, temp-dir space, the kernel's pressure-stall
share for CPU, I/O and memory, and the cgroup's process count against its limit. Two thirds of the way
through the wait it also snapshots the test's own child processes with their kernel state, so a stuck
Chrome reads as `chrome:D(…)` (waiting on disk), `chrome:R` (starved of CPU) or `chrome:S(<function>)`
(asleep in that kernel function). It never retries and adds no timeout (#33). To reproduce a launch outside a test, `tools/shared-chrome-lab/launch-probe.mjs` loops
launches across workers and reports every slow one.
`calco-chips.test.js` uses the helper because its one timeout could not be reproduced in 4,469 timed
launches (PR #3577).

## The evidence a test owes

Every new test, and every test whose assertion or wait changed, carries three things in its PR body
(HARD RULE #34). A *failing arm* is a deliberate break that turns the test red.

| Evidence | How |
|---|---|
| **A failing arm** | Break the product or revert the fix, watch the test go red, restore byte for byte. Name the break. |
| **Repeat runs, alone** | `--repeat-each=10` on one project for e2e; five runs for a unit file. |
| **Runs under load** | `--workers=4 --repeat-each=5` on the same project. |

A rename or a selector-only edit owes only the failing arm.

**From CI, when you cannot run the suite locally.** Dispatch `studio-e2e-nightly.yml` on your branch
with `spec`, and `repeat` and `workers` for the two runs:

```bash
gh workflow run studio-e2e-nightly.yml --ref <branch> -f spec=e2e/<name>.spec.ts -f repeat=10
gh workflow run studio-e2e-nightly.yml --ref <branch> -f spec=e2e/<name>.spec.ts -f repeat=5 -f workers=4
```

Send the second once the first has started: the workflow keeps one pending run per branch, so a
dispatch made while another is still pending replaces it. Each runs the test on
every project its tags reach. `repeat` (1 to 20) and `workers` (1 to 8) need a `spec`; the step
refuses anything else before Playwright starts.

A failing arm must go red on the old code and green on the new. If the race is too rare to hit by
load, inject the stall directly, as #3250 did with a temporary 2.5 s wait. List any arm that stayed
green on both in the PR body, so nobody repeats it.

## When to stop

CI runs Playwright with 2 workers (`workers: isCI ? 2 : undefined` in `docs/playwright.config.ts`).
HARD RULE #34 asks for evidence at 4 workers, twice that load, as a margin. If a test fails only
above 4 workers, and passes 50 or more runs at 4 workers, record that evidence in the PR or the
decision note and change no code. Hardening a test against a load CI never runs costs time CI will
never repay.

State the numbers: the load that broke it, the load CI runs, and the green run count.

---

## Part 3 — Gotchas

Each trap has one real example and the PR that taught it. For CI-specific symptoms, also read
`engineering/gotchas/ci.md`.

## `offsetTop` leaves out the frame's padding

**Trap.** In the Playground's preview frame, `.feybon` is each slide's `offsetParent` (because of
its `filter`), so `el.offsetTop` leaves out the frame's 36 px of html and body padding.

**Example.** `playground-stress.spec.ts` measured slide visibility with `offsetTop` and placed every
slide 36 px too high, a fifth of a slide. A slide the app rightly kept at just over half visible
measured 36–48%, and the swipe test went red 10 times in 60 at 4 workers.

**Do instead.** Place a slide at `getBoundingClientRect().top` plus the scroll, the way the app's
`frameBands` does. #3252 fixed the measure; #3253 fixed the same offset in the test's scroll-to-slide step.

**Gated.** `checkFlakyTests` counts `offsetTop` and `offsetLeft` in `docs/e2e/**` as the `offset-geometry` shape, held to `tools/flaky-test-baseline.json`. It skips `visualViewport.offsetTop`, a different property.

## Playwright's fake clock: `resume()` lets frames drift

**Trap.** Playwright keeps one fake clock per frame and replays the clock log into any frame born
later. After `clock.resume()`, a new frame replays the resume plus every real millisecond since, so
it can run ahead of the main frame. A later `clock.pauseAt()` then throws `Cannot fast-forward to
the past`.

**Example.** `deck-drop-import.spec.ts:269` resumed the clock between widths so a 1000 ms timer
could fire. A srcdoc preview frame booted between the test's read of the page time and its next `pauseAt`,
and the pause was refused.

**Do instead.** Advance time while staying paused: `clock.runFor(1100)` instead of `resume()`.
Every frame, including one born later, then sits at the same time (#3250).

**Gated.** `checkFlakyTests` counts every `<page>.clock.resume()` as the `clock-resume` shape, held to `tools/flaky-test-baseline.json`. A resume that is right where it is takes `// flaky-ok: <why>`.

## Playwright's fake clock: a first clock call after load can miss a frame

**Trap.** Playwright installs its clock on the first clock call, `install()` included: an init
script for documents born later, plus one pass over the frames that exist now. That pass skips,
without an error, a frame that is mid-navigation or has no script context yet. If the frame then
keeps its document (a navigation answered 204, or one that never commits), the next clock step
that reaches it throws `Cannot read properties of undefined (reading 'controller')`. That step can
be the same call's own, or any later call.

**Example.** `playground-map.spec.ts`'s scrollbar-drag test called `clock.setFixedTime` mid-test,
after the Playground and its srcdoc preview had loaded. The Studio E2E nightly of 2026-12-28 (run
52306866789, shard 14) failed on it. A preview navigation held at the server and answered 204 makes
both mid-jump tests fail 20 of 20 the same way. Four more tests in `video-overlay-provider.spec.ts`
and `studio-deleted.spec.ts` called `install()` after load, and now call it before (#4709).
A helper can hide the call: `markersSettled` (`marker-chrome.ts`) steps the clock, and one caller in
`gallery-preview-budget.spec.ts` never installed it. That test failed once in 103 under load. The helper
now refuses to run without an installed clock, so a forgotten install fails every time.

**Do instead.** Call `page.clock.install()` before the page's first `goto`. The init script then
carries the clock into every document as it is born, and the later call finds it everywhere.
`install()` fakes the same globals a late first call fakes, at real speed until you pause or fix
the time. It fakes them from the first document on, though, so the page's boot runs its timers
and frames on Playwright's clock too. Run the test under load after you move the call.

## Playwright's fake clock: a pause aimed a fixed margin ahead loses to a slow runner

**Trap.** `clock.pauseAt(t)` refuses a `t` the clock has already passed, and an installed clock
runs in real time until it is paused. A helper that reads the page's time and pauses a fixed
margin ahead loses whenever the read and the pause take longer than the margin together.

**Example.** `frame-clock.ts` `pauseFrames` paused 2 s ahead. At a load average of 23,
`present-beat.spec.ts:81` failed with `Cannot fast-forward to the past` (1 run in 60, 2026-12-07).

**Do instead.** When the pause is refused, read the time again and aim once more. A refused
`pauseAt` has already paused every frame before it throws (Playwright's in-page clock pauses, then
fast-forwards and throws), so the second read is exact and the second aim lands. `pauseFrames` does
this. Keep the margin small: `pauseAt` fires every timer that falls due in it.
`frame-clock.spec.ts` makes the pause arrive 2.5 s late and holds the helper to it.

## Playwright's fake clock: a frame-by-frame walk outruns the test's limit, and a chunk can commit late

**Trap.** Stepping the fake clock one 16 ms frame at a time costs two round trips a frame
(`frame-clock.ts` `stepFrame`). Under four workers that is about 110 ms a frame, so a walk of a
few hundred frames crosses a 60 s test limit with every assertion passing (F4). A bigger step
(`runFor(250)`) is cheap, and usually exact, because the clock awaits a real task after each
timer and React commits there. But not always: React can commit a timer's state a frame or two
after the timer fired, so a hold that starts inside a chunk can read up to 32 ms short.

**Example.** `present-beat.spec.ts`, "every handoff holds the finished slide", stepped about 390
frames and ran at a median of 55 s against 60 s at `--workers=4` (1 timeout in 8). Moved wholly
to 250 ms chunks, its 400 ms leave beat read 368 ms in 2 of 10 runs alone.

**Do instead.** Chunk where nothing is measured, and step frame by frame only across the window
the assertion reads, with a page-side frame sampler doing the timing. The test there chunks
while the read's measured pace leaves more than one chunk and ten frames of the slide's read,
then steps frames to the flip, and fails loudly if a hold began too soon after the switch for
the chunks to be ruled out (2026-11-21; the switch moved from a fixed 60% of the read on
2026-11-30, when the 60% walk ran 53 to 60 s against 60 s under six CPU burners).

## The device tier drops to Lite under load

**Trap.** The Studio's device-tier probe drops from Full to Lite when the main thread stalls at
boot. Under 4 workers that can happen mid-test, and the "switched to Lite mode" notice then covers
controls. The notice's timer pauses on hover, and each Playwright click retry hovers the notice, so
it never closes.

**Example.** `chat-photos:89` went red 1 in 50 at 4 workers on `webkit-phone`: the notice sat over
Send for the whole 15 s click budget. Playwright WebKit names its renderer "Apple GPU" on Linux, so
it starts at Full and has a tier to lose; Chromium (SwiftShader) and headless Firefox start at Lite.

**Do instead.** `docs/playwright.config.ts` seeds the Lite override into every Playwright browser
context. A spec that
tests the tier opts out and drives it on purpose (`device-tier-drop.spec.ts`) (#3245).

## On the iOS Simulator, a tap's hold stretches past the long-press threshold

**Trap.** In the iOS Simulator suites, the time between a touch's down and up events grows between
what the test requests and what Safari sees. The logs do not show whether the Simulator or the
WebDriver driver adds the time; WebDriver's own measured gesture stretched too. A tap with a short hold can therefore reach
Safari as a long press, which selects text instead of placing the caret. The coordinate is not the
problem: every logged tap landed exactly on the point sent. WebDriver's own gesture time does not
predict the result either, because Safari decides on the interval it sees.

**Example.** Platform-suite dispatch 43798678775 (`ios-safari-studio`, branch
`claude/webkit-shadow-and-ipad-tap`) logged the page's touch events on the iPad. A tap with no hold
reached Safari as 29–43 ms and placed the caret. A 150 ms hold reached it as 345 ms and placed the
caret. A 300 ms hold reached it as 632 ms and selected "point". 500 and 800 ms holds selected
"Workspace stop". On the iPhone, a 300 ms hold reached Safari as 1137 ms. This explains the earlier
failures, where a 739 ms gesture selected text and a 939 ms gesture did not.

**Do instead.** Send a tap with no hold between down and up, and assert on the page's own
touch-event log (the touchstart-to-touchend interval) rather than on WebDriver's gesture time. The
fix is tracked in `followups.d/3223-p1-ipad-compose-tap-lands-off-point.md`, written before this
measurement, whose coordinate theory these logs rule out.

## A simulated long press moves its selection on release

**Trap.** On the iOS Simulator, a WebDriver long press (`pointerDown`, a hold, `pointerUp`) selects the word under the
finger, as a real one does. When the finger lifts, the selection then moves to text above and left of the finger. A test
that reads the selection after the lift sees text the finger never touched, and the jump looks like a product defect.

**Example.** In the Studio that text is the screen-reader-only legend "Workspace stop" on the iPad and the hidden
"Feybon Studio" heading on the iPhone (nightly 44744978068, followups.d/3241-p1). It is not the Studio: on a bare page with
no Studio code, the same long press on an editable paragraph ended on the whole plain paragraph above it (dispatch
44856765533). A `pointerMove` back onto the point before the lift does not stop it (44850293408). Every logged `pointerup`
reaches the page at 0,0, which may be why. Because the simulator also stretches a tap into a long press (the gotcha above),
a slow tap can end with a caret in the legend.

**Do instead.** Do not assert on a selection after a simulated long press. A tap's precondition is `tap-guard.mjs`: a
gesture held 500 ms or more that left no caret in its target is re-delivered once when Safari acted on it, and a selection
that moved out of every editor after the lift counts as acting on it. Whether a real finger does the same is unverified,
and that check is tracked in `followups.d/3241-p1-compose-long-press-selects-sr-legend.md`.

## Testing Library's hidden 3 s clock and lazy panels

**Trap.** Testing Library's `waitFor` and `findBy*` give up after `asyncUtilTimeout`, which
`docs/vitest.setup.ts` sets to 3 s (the library's default is 1 s). Nothing in the test says so. A lazy React module that loads inside that window races it.

**Example.** Foundry is its own `React.lazy` split. Under 4 CPU burners its first open took
1485–1945 ms cold, and `studio.theme-depth` went red once in 64 runs.

**Do instead.** Load the module in `beforeAll` (`loadFoundry()` in `docs/src/test/panels.ts`),
the way the Studio warms it for a returning user. No wait budget changed (#3233).

## A page-wide role wait polls the whole Studio

**Trap.** `screen.findByRole` re-runs its query on every DOM mutation until it matches. Each run works out the role of
every element on the page, and the name and visibility of every match. While the Studio renders, that polling costs
more CPU than the render, and under load it pushes a wait past the 3 s budget above.

**Example.** Profiled on `studio.findings-fix`, the polling took 5.9 s of the file's CPU against 2.1 s for rendering
the Studio, and "Draft all" missed its 3 s budget in merge-queue run 47538269089 (#3843). Scoping every role wait in
`studio.controls` and `StudioShell` shows where it pays. A wait that polls while the Studio renders gets faster: the rail's
Open Library button went from 127–400 ms to 10–57 ms (one run 210 ms), idle and under load. A wait on a DOM that has
already settled (a menu that is already open) gains nothing, and neither file's total time moved beyond noise.

**Do instead.** Wait for the container first, then query inside it, with the helpers in `docs/src/test/regions.ts`:
`within(await findRegion(REGION.topBar)).findByRole(…)`, `findSection('Chrome')` for a settings section, and
`findPopup('menu' | 'listbox' | 'dialog', { name })` for a popup wherever it mounts. A container is found by a selector
the product already renders, so the control query keeps its role, name and visibility checks. A wait with a cold-load
budget passes the same budget to the container finder. Uniqueness is now checked inside the container, not page-wide.

## A test that writes into the tree races the deck walkers

**Trap.** Many tests walk `lib/layouts/` and `examples/` for every deck, and others walk `docs/src`,
`tools/` and the root. A file another test writes there and deletes appears in one walk's listing and
is gone when it reads it.

**Example.** `check-ownership.test.js` wrote `pricing.gallery.probe.tmp.md` into `lib/layouts/`;
`slide-boundaries.test.js` listed it, then hit ENOENT reading it.

**Do instead.** Write temp files to a `mkdtemp` folder under `os.tmpdir()`. Deck walkers also skip
`*.tmp.md`, which the gallery builders write beside decks while rendering (#3238).

**Gated.** `checkFlakyTests` counts a write, append, mkdir, mkdtemp, copy, rename, symlink or delete whose destination lands anywhere in the repository as the `tree-write` shape, held to `tools/flaky-test-baseline.json`. It skips a temp folder, `ROOT/.scratch`, `node_modules/` and a copy *from* the tree; outside `lib/` and `examples/` it counts only a path built from the root or the file's own folder. A bless write behind its env flag carries `// flaky-ok:`. It cannot see a path built in a loop or a helper; its Known limits list those.

## A scratch git repo that stages the real one

**Trap.** A test that builds a repo with `git init` and `git add -A` runs git with the environment it
inherited. A git hook, `git rebase --exec` and a linked worktree's hooks export `GIT_DIR` and `GIT_WORK_TREE`, so
every scratch command lands on the repo they name: `git add -A` stages its working tree, `git commit` commits to
its branch and `git config` rewrites its `.git/config`.

**Example.** On 2026-12-04 a session found its own 355 uncommitted files staged after a unit run (#3805). With
`GIT_DIR` aimed at a dirty throwaway repo, main's copies of `key-shaped-literals`, `flaky-test-census` and
`regex-census` staged its work; `changesets-release`, `merge-order`, `owner-merge-gate` and `pr-growth` made commits
on it; and four suites wrote `user.*`, `color.ui` or `core.autocrlf` into its config. Of the 16 test files that
build scratch repos, 8 had no guard and 8 pasted their own.

**Do instead.** `scratchRepo(prefix, { t })` from `test/helpers/scratch-git.js`. Requiring it drops the
repo-locating `GIT_*` variables from `process.env`, so a tool the test calls in-process is covered too, and caps
git's upward search at the temp folder. It refuses a folder inside the checkout and checks that git resolves the
new repo to that folder, and removes every folder it made when the process exits. Pass `scratchEnv()` to a child
process (a hook, a CLI) that runs git in the scratch repo; a file that runs git only in scratch repos calls
`isolateProcess()` so the tools it calls in-process see no hook variables or global config either.

**Gated.** `checkFlakyTests` counts a `git init` or `git clone` in a test file that does not load the helper as the
`scratch-git` shape, at budget 0 and never baselined. It reads an argv to `execFileSync` / `spawnSync` / `spawn`, a shell
string to `execSync` (a template such as `` `git init ${dir}` `` included) and a local wrapper such as
`(...a) => execFileSync('git', a)`. It cannot see `git -C ${dir} init`, a shell chain, `sh -c` or an argv built in a
variable; the header of `checkFlakyTests` lists every limit.

**If you were hit.** Check three things, and push nothing until they are clean:

- `git diff --cached --stat` lists files you never staged: `git reset -q` unstages them and leaves the working tree
  alone.
- `git log` shows commits you never made (`base`, `fixture`, `gate`, `x`): `git reset -q <your last own commit>`
  moves the branch back and leaves the working tree alone.
- `git config --local --list` shows `user.name=fixture`, `scratch` or `t`, `color.ui=always`, or `core.bare=true`:
  unset the stray key (`git config --local --unset <key>`) and set `core.bare` back to `false`.

## Playwright empties `test-results/` when a run starts

**Trap.** Playwright clears its output folder at the start of every run. Re-running a failed spec
deletes the trace that showed why it failed.

**Do instead.** Copy the trace (and `playwright-report/`) out of the folder before the next run.
From CI, download the run's artifact.

## A branch dispatch of a nightly can write to `main`'s rolling issue

**Trap.** Several nightlies file or append to their rolling issue on failure with no branch check.
Only their "passing again" step checks for `main`. A dispatch on your branch that fails therefore
comments on the issue that tracks `main`, and cannot close it.

**Example.** `fit-nightly.yml`, `overflow-nightly.yml`, `webkit-baselines-nightly.yml`,
`integration-nightly.yml` and `preview-e2e-nightly.yml` guard only the passing step with
`github.ref == 'refs/heads/main'`. `studio-e2e-nightly.yml` guards both, and a `spec:`-filtered
dispatch files nothing.

**Do instead.** Before dispatching one on a branch, read its issue step's `if:`. If it is unguarded,
say in your PR that any comment on the rolling issue came from your branch.

## puppeteer 24+ `executablePath()` returns a Promise

**Trap.** From puppeteer 24 on, `executablePath()` returns a Promise.
`node -p "require('puppeteer').executablePath()"` prints `Promise { '<path>' }`.

**Example.** After the CLI moved to puppeteer 25, fit, overflow and WebKit-baselines nightlies died
in their resolve step, and integration-nightly passed the Promise string to Playwright as a path.

**Do instead.** Wrap the call in `Promise.resolve(…)` and await it, which works with either version
(#3214).

## CodeMirror renders only the visible part of a long line

**Trap.** CodeMirror puts only the in-view part of a very long line into the DOM. Text near the
line's start may not be in the page at all.

**Example.** A photo written as a `data:` URL is one long line. An iOS probe looked for the line's
start while the editor was scrolled to its tail, and the warning it waited for was not in the DOM.

**Do instead.** Find text through the editor's own document (the `cmTile` view handle) and dispatch
the editor's `scrollIntoView` for the line before waiting on it (#3213).

## An editor underline waited for before lint has answered

**Trap.** Every CodeMirror underline in the Source editor comes from a lint pass, and the pass runs
in a worker that can take far longer than any fixed wait. A test that gives an underline N seconds
from some unrelated moment races the worker, not the product.

**Example.** The iOS photo probe gave the photo warning 20 s from the moment it scrolled to the
line. In the iOS Simulator the editor's first lint answer for the probe's deck came up to 14.9 s
after that scroll, about 20 s after the slide first showed (a cold lint worker loading the lint core). Lint-only warnings arrived in the
same instant as the photo warning, so lint was the slow step. Two runs in about 300 (an iPad and an
iPhone) ran out before lint had answered.

**Do instead.** Wait until the editor's root has `data-linted-chars` equal to the length of the
text it now holds (`Editor.tsx` `reportLint` stamps it for this). Then give the underline its own
short wait. Size the lint wait as a hang guard, not as a guess at speed. The stamp is a length, so
it cannot see a re-run on the same text (a new preview measurement): to see an underline go after
one, wait for the underline itself to go.

## A hover at the middle of a wrapped range opens nothing

**Trap.** CodeMirror opens a hover tooltip only for a pointer over a character that has rested
for 300 ms (`HoverPlugin.startHover` and `checkHover`). The middle of a wrapped range's bounding box
can fall in the gap between two rows, where CodeMirror finds no character, and a move every poll
keeps restarting the 300 ms.

**Example.** At phone width the photo probe hovered the middle of a class comment that wrapped onto
two rows. Only the lint gutter's marker rescued it, and the probe failed 2 of 120 runs under load
when that missed too.

A point measured once also goes stale: the editor can scroll after the range is found, and a
phone run under load hovered a line 250 px below the warning for the whole wait.

**Do instead.** Point at the middle of the range's first row (its first non-empty client rect), read
where it is at every move, and move again only after the last move had a full second to open a
tooltip.

## A test-set selection reaches ProseMirror late

**Trap.** ProseMirror learns of a DOM selection only from the browser's queued `selectionchange`
event. A test that sets a selection directly (`setBaseAndExtent`, `addRange`) leaves the editor
with no selection until that event arrives. #3260 never caught the trigger in a trace; a late event
under load is the explanation that fits the symptom. A person's mouse or
keyboard selection goes through ProseMirror's own handlers and never hits this.

**Example.** `compose-refine.spec.ts:92` set a selection, then waited for the Refine button, which
needs a selection. It failed once in 251 runs on `webkit-tablet`, and about once in 790 under a
stress recipe (four CPU burners, the live device tier).

**Do instead.** Dispatch the event yourself right after setting the selection:
`document.dispatchEvent(new Event('selectionchange'))`. A dispatched event runs ProseMirror's
listener synchronously, so the editor has read the selection before the test moves on. The same
recipe then passed 1,000 of 1,000 (#3260).

## A verdict read once, before the pane paints

**Trap.** A check that reads the page once, on a timer, can read before the thing it measures has
painted, and nothing reads it again.

**Example.** The Coach's photo-contrast watch read a slide 900 ms after the last change. On a phone,
tapping Preview ran that read while the pane was still swapping; the read came back empty, and the
finding never showed. `photo-contrast-coach.spec.ts:91` failed 13 in 100 under load.

**Do instead.** Read again on each paint until a read returns a result. The shell now hands the
watch a subscription to the preview's paints (#3211).

## A ready-wait any earlier render satisfies

**Trap.** A wait for "the panel has a report" passes on the report of the deck the Studio opened on, before the typed
deck has rendered. A press made then acts on the old deck, and the typed deck's report, landing next, resets it.

**Example.** `preview-fidelity.spec.ts`, "the diff names WHAT differs", waited for `/this slide alone|the whole deck/`.
The welcome deck reads "this slide alone", so under load the test pressed diff against the welcome deck. The typed
deck's report then started a new generation, the panel dropped that compare as it should, and the row the test waited
for never came (a 20 s timeout). With the page's timers held for 3 s after typing, it failed 3 in 3.

**Do instead.** Wait for a reading only the deck under test produces: its route and one row unique to it (a fact it
carries, its slide count). Then act.

## A panel pinned by its bottom edge moves the row you hover

**Trap.** A fixed panel placed with `bottom:` grows upward. When hovering a row opens its explanation below it,
everything above the explanation, the hovered row included, moves up by its height. The pointer is then over
something else, the row closes and drops back, and a press made while it moved loses its click (F10).

**Example.** The Studio's preview-fidelity panel rested bottom-left. Hovering "route" lifted the row 201 px, and
`preview-fidelity.spec.ts`, "names the slow route", lost its click on that row under six CPU burners: 1 in 56 beside `present-beat.spec.ts`, 1 in 24 alone. A row
opened by hover now has to stay put: "a row opened by hover stays under the pointer" samples it every frame.

**Do instead.** A panel whose rows open on hover rests `corner="top-left"` (`diagnostic-overlay.tsx`), so it grows
downward and the hovered row holds still.

## A render that fetches far more than it draws

**Trap.** A render can do much more work than its output shows, and under load the extra work
overruns a fixed budget.

**Example.** The chat's `render_slide` picture loaded 130 font files for one title slide. Under 4
workers it ran past its 15 s budget and the model got an empty picture, 9 red in 50.

**Do instead.** Load only the faces the slide draws: 130 fetches down to 30. The test now asserts the
fetch count (under 80), a work count rather than a time (#3240).

## A frame still on the desktop layout after a resize

**Trap.** Right after `setViewportSize`, the preview frame laid out for the old width can still be
the live one, its box reading the same twice in a row, with its photos far off the new screen.

**Example.** `collage-lightbox` typed at 1440 px, resized to the phone, and tapped x 833 on a 393 px
viewport. Nothing opened, 1–2 red in 50 at 4 workers on `webkit-phone`.

**Do instead.** Require the frame's box and the tap point to sit inside the current viewport before
tapping (#3243).

## A DevTools quota set after the page has written IndexedDB

**Trap.** Chromium's IndexedDB reads how much space an origin has left once, at that origin's first
write, and keeps the figure. `Storage.overrideQuotaForOrigin` sent after that write is never seen by
IndexedDB, even at a quota of 1 byte, though `Storage.getUsageAndQuota` reports the override as
active. A `quotaSize` of 0 leaves writes unlimited.

**Example.** `checkpoint-storage.spec.ts` set the quota to the measured usage plus 256 bytes right
after `gotoStudio`. It passed only when the override beat the Studio's startup writes: 5 red in 8 at
4 workers on `main`. In a bare page, an override made before the first write refused a 5 KB write
at a quota of 1 KB; the same override made after one write admitted 500 KB.

**Do instead.** Send the override before the page loads, as for a person whose storage is already
full, and use a quota of 1 byte, not 0. The Studio boots cleanly under it.

## A CodeMirror parse that runs out of time finishes in a second slice

**Trap.** CodeMirror parses a transaction with a 20 ms budget (`Work.Apply` in `@codemirror/language`). When the
budget runs out, `takeTree` keeps the tree it has, cut at the nested parse still running, and the next
`ensureSyntaxTree` (or the idle-time worker) starts a new parse from the fragments. So a count of parser calls per
edit is 1 on a fast machine and 2 on a stalled one.

**Example.** `deck-language.test.ts` "a keystroke, counted" expected 1 deck update and got 2: 2 red in 30 on clean
`main` under 6 CPU burners on 4 cores, and it ejected #3593 from the queue. The keystroke's first slice takes 0.6 ms
at p50; a stall of 20 ms or more (preemption, a GC pause) splits it.

**Do instead.** Make the second call cost nothing when the text is the one the fragments already read, and count
that work, not the calls. To hit the split on every run, replace `Date.now` with a clock that jumps 1 s per read
around `state.update`, and restore it before `ensureSyntaxTree` (#3593's ejection, #3627).

## Playwright's fake clock does not move a CSS transition

**Trap.** `page.clock` owns timers, `Date`, `performance.now()` and `requestAnimationFrame`. It does not own the
document timeline, so a CSS transition or animation runs on real time. `getComputedStyle` mid-transition returns
wherever that transition has got to in real milliseconds, however far the test moved the fake clock. Under load a
transition can lag several steps behind the virtual state.

**Example.** `present-beat.spec.ts`, "every handoff holds the finished slide", read the slide's progress from the rail
fill's computed transform, which eases with a 150 ms transition (`stage-chrome.js`). Under load the reading lagged the
virtual read by a chunk or more, the frame-by-frame window started late, and a hold began 64 ms into it (once in
the flake desk's 56-test repro on `main`, with `preview-fidelity.spec.ts` beside it). Stretching that transition to 1 s failed the test 3 in 3.

**Do instead.** Read the state the product set, not the paint easing toward it: the inline style React wrote
(`el.style.transform`), a `data-` attribute, or the text. Keep computed styles for what a viewer sees at rest.

## Toasts are off in tests: read the notice log

**Trap.** A toast floats over whatever the reader does next, so in a test it lands over whatever the next step clicks.
Specs learned to dismiss toasts, wait out their dwell or step around them, and the Studio moved its toaster to make
room for tests. In unit tests, Sonner's module-global store replayed a leftover toast into the next test and buried its
Undo past the third pill, where `pointer-events: none` refused the click (merge-queue run 47541814002).

**Do instead.** Nothing per test. Toasts are logged, never drawn, at the suite's top level (the owner, 2026-12-07: "as a
master tester i would turn off notifications toast … during tests. the only test that dont disable them are tests
that need to validate the toast comes up"). `lib/notify.ts` "Record mode" appends each notice, with its kind, text and
action labels, to `window.__feybonNotices` and draws nothing.

- **Unit tests.** `docs/vitest.setup.ts` installs a fresh log before every test. Read it with `docs/src/test/notices.ts`:
  `waitForNotice`, `findNotice`, `noticeTexts`, and `pressNotice(text, 'Undo')` to press an action.
- **E2E.** The config's storage pin (`docs/e2e/storage-pin.ts`) sets `feybon-notices: record` in every context. Read it
  with `docs/e2e/notices.ts` (re-exported from `studio-fixture.ts`): `expectNotice`, `noNotice`, `noticeTexts`,
  `pressNotice`, and `raisesNotice` when an earlier step already said the same words. The log belongs to one
  document: a reload starts a new one.
- **No dwell.** A logged notice stays open until it is replaced, pressed or dismissed; time never closes it. So
  whatever waits on a live Undo (Follow's prompts, `actionLive`) waits for the test to press or replace it.
- **A suite about the toast itself** opts back in with one line: `renderNotices()` in a unit file,
  `test.use({ storageState: RENDER_NOTICES })` in a spec. `renderNotices()` also waits out each drawn toast's 200 ms
  exit before the file's DOM goes: a closed toast's removal timer firing after jsdom's teardown is an unhandled error
  that fails a green run (merge-queue run 47887743785, #3959). `src/test/notices.teardown.test.tsx` holds it. `e2e/notices-render.spec.ts` draws and clicks one notice of
  each kind; `e2e/notices-quiet.spec.ts` fails if a notice ever covers a spec's click again.

Never locate `[data-sonner-toast]` outside those suites.

## The integration tier beside the e2e suite is not the load #34 asks for

**Trap.** Looping `npm run test:integration:pr` in the same sandbox as a Playwright run looks like a stronger load than
`--workers=4`, but it is a load CI never runs: the integration tier runs in the merge queue, not beside the e2e workers.
On a 4-core sandbox, with it running, a Studio tour's typing stopped for 30 s or more mid-word on WebKit while the page
kept painting (the screencast ran on; Vetrina's typing loop waits only on `setTimeout`). The cause of that stall is
not confirmed: starvation and a stall in the tour or save path both fit what was seen.

**Example.** `demo-mobile.spec.ts:445` [webkit-phone], 2026-12-05 (PR #3846). With the integration loop beside it the
test went 2/5 at 2 workers. A run taken as "4 workers, nothing else" went 4/5 with its WebKit tests at 2.5–3.0 min,
because one integration pass was still finishing in the background. On a machine checked idle, 4 workers went 35/35
(the whole file) and 52/52 (`:445` alone), with the WebKit tests at 1.1–1.6 min.

**Do instead.** Load with workers (#34's `--workers=4`) and, where needed, CPU burners. Before a run you call clean,
check that nothing else runs (`pgrep -fc 'node --test'` reads 0). A failure seen only with the integration tier beside
the suite is reported with its numbers and its trace, so the flake desk can decide whether it needs work.
A 30 s stall while the page keeps painting does not fit plain CPU starvation, so if CI or a real iPhone ever
reports `the tour made no progress for 30 s`, treat it as a possible stall in the tour or its save path, in the product.
