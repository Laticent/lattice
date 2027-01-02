# Development — the docs site and screenshots

## Previewing the docs site (Astro) + screenshots

The docs site under `docs/` (Astro + Starlight) hosts the landing page, the
**Studio**, the **Playground**, and the layout pages. **You can build, run, AND screenshot it in the cloud sandbox** — this
is the visual-verification path for any web-UI change. `npm run look -- <url>` captures it
(`engineering/visual-review.md` §Start here, which covers decks and PDFs too). Don't claim a web-UI change is
unverifiable here; run the site and look.

> Reviewing something *large* — every gallery, a whole-bucket audit, a
> responsive pass over many routes? Don't do it serially. Fan out parallel
> reviewer agents (one per deck/bucket/breakpoint), each running the tools
> below on its slice. See `engineering/visual-review.md`.

### The loop

```bash
# 1. ONE-TIME per sandbox: docs/ is a SEPARATE npm package, NOT a root
#    workspace, so the root `npm install` does not cover it.
cd docs && npm install

# 2. Serve with `npm run dev` — it runs the two sync steps (portal +
#    playground) THEN `astro dev`, and npm puts node_modules/.bin on PATH so
#    `astro` resolves. (Running `astro` BARE in a plain shell still fails — it
#    is not global; and the manual bin path SKIPS the sync steps, so the
#    preview can serve a stale bundle after a lib/ rebuild.) The site serves
#    at the ROOT base — pages live at http://127.0.0.1:4321/… (the old
#    project-page base, the repository's name, is retired; see astro.config.mjs).
cd docs && npm run dev > /tmp/astro.log 2>&1 &
#   wait until /tmp/astro.log prints "ready". In the cloud sandbox a plain `&`
#   server can get reaped — prefer the harness's run_in_background to keep it up.
#   Under an AI agent, astro 7 detects the agent and DAEMONIZES itself: the log
#   ends at "Dev server running at …" (never "ready"), `npx astro dev logs`
#   shows the server output, and `npx astro dev stop` stops it. Set
#   ASTRO_DEV_BACKGROUND=1 to keep it in the foreground instead.
#   The Studio paints from the dev server: `src/plugins/vite-public-esm-dev.mjs`
#   lets the site's runtime `import()` of the engine staged under public/
#   through, which Vite otherwise refuses with a 500. The first load after a
#   cold dep cache reloads the page once while Vite optimizes dependencies.

# 3. Screenshot any route, then VIEW the PNG with the Read tool (renders
#    inline) or SendUserFile.
cd ..   # back to repo root (look uses the docs workspace's Playwright, tools/lib/capture-env.js)
npm run look -- http://127.0.0.1:4321/studio/      # 1440/820/390 × light/dark
node tools/screenshot.js http://127.0.0.1:4321/studio/ \
  .scratch/shots/studio.png --width 1440 --height 900   # one width, one file
```

Both run the design kit's capture script (`design/kit/src/review-screen/scripts/capture.mjs`) on
Playwright's Chromium, or `CHROME_PATH`. `npm run look` takes every width and mode at once and
passes capture's flags through; `tools/screenshot.js` writes one file at one width. Shared flags:
`--width`/`--height` (screenshot.js) or `--widths`/`--height` (look), `--full` (the whole page),
`--wait <css>` (wait for a selector — useful for the Studio's hydrated panels), `--delay <ms>`,
`--storage k=v`. Write PNGs under `.scratch/` (gitignored, 14-day GC).

### Routes

| Route | URL |
| --- | --- |
| Landing | `http://127.0.0.1:4321/` |
| Studio | `…/studio/` |
| Gift link landing (key in the fragment; build one with `lib/core/gift-link.mjs`) | `…/gift/#v1.…` |
| Playground | `…/playground/` |
| Layouts index | `…/layouts/` |
| Libraries hub / a demo / its Learn page | `…/libraries/` · `…/libraries/suono/` · `…/libraries/suono/learn/` |
| Plugins hub / a demo / its Learn page | `…/plugins/` · `…/plugins/math/` · `…/plugins/math/learn/` |
| Release notes (one page per `release-notes/<version>.md`) | `…/releases/1.0.0/` |

**The release pages.** `/releases/<version>/` renders `release-notes/<version>.md` at the repo
root, read at build time with no copy under `docs/` (`docs/src/lib/release-notes.mjs`), so a new notes
file gets its page with no code change. The site footers' "What's new" opens the newest release. The
notes file is also the GitHub Release body, so its images name raw.githubusercontent.com; the page
swaps each for the copy the site build emits under `/_astro/` and fails the build on an image it
cannot serve itself. The page is server-rendered prose in `CatalogLayout`: no island of its own.

**The catalog (libraries + plugins).** Each library and author-facing plugin is one Markdown
file in `docs/src/content/catalog/<libraries|plugins>/<slug>.md`: its front matter feeds the
hub card and the demo's hero, its body is the Learn page, in a fixed teaching order
(`REQUIRED_SECTIONS` in `docs/src/lib/catalog.mjs`, held by `catalog.test.ts`). A plugin's
demo is generated from the file's `examples` (one slide each, through the live `Specimen`);
a library's demo is its own hand-built page under `docs/src/pages/libraries/<slug>/`, which
carries `<DemoBar>` and repeats the file's `promise` (the test checks it). A plugin's mark is not in the
catalog: it is the plugin manifest's `icon` (`lib/plugins/<name>/<name>.manifest.json`), drawn by
`lib/plugins/plugin-icon.mjs`; a library's mark is the `mark:` image its catalog file names. Adding one: write
the file, add the entry to `librariesNav` / `pluginsNav` in `nav.mjs` (same order — the nav
test checks), and, for a library, build its demo page.

The whole site chrome is ONE shared layout — `docs/src/components/site/SiteHeader.astro`
(brand · nav · ⌘K command palette · palette controls), rendered by
every standalone route AND the Starlight docs zone (`Header.astro`). Nav links are the
single source of truth in `docs/src/lib/nav.mjs` (`appsNav` and `contentNav` inline;
`catalogNav` = the Libraries and Plugins hub links) — add a new top-level entry there. The interactive bits live in the
`NavActions.tsx` island (search/command palette via `CommandMenu.tsx`, the mobile Sheet).
The universal search is the ⌘K command palette: it navigates anywhere, switches palette,
and full-text-searches the docs through the site's MiniSearch index, which
`scripts/build-search-index.mjs` writes to `dist/search/docs-index.json` after `astro build` (built site
only — in `npm run dev` the palette still navigates/themes, just without doc-text results). A page is in
the index when it marks an element `data-pagefind-body`: Starlight does that on each docs page, and the
name outlived Pagefind. `npm run check:search-index` fails a build whose index lost a page.

### React StrictMode on the island roots

The Studio and Playground island roots hydrate through thin wrapper components —
`StudioIsland.tsx` / `PlaygroundIsland.tsx` — that mount the real shell inside
`<StrictMode>`. StrictMode must be an *ancestor* of the layout whose effects
you want double-invoked, so wrapping at the island entry (not inside the shell's
own `return`) is what makes the shell's own top-level effects double-mount in dev.
That double-mount is the only automatic net for a missing-cleanup leak — an effect
that adds a listener / timer / subscription with no cleanup return — which no lint
rule catches (Biome's `useExhaustiveDependencies` checks the deps array, not the
cleanup). It's dev-only (StrictMode compiles to a pass-through in production
builds), so it ships on the island for free. When you add a new imperative island,
wrap it the same way and re-run the console probe — watch for errors thrown during
the mount → unmount → remount cycle, the tell for a cleanup gap.

### Screenshot matrix for the pane split (Playground + Studio)

The editor|preview split (`docs/src/components/ui/split.tsx`, decision
`2026-07-02-resizable-editor-preview-panes.md`) adds *stateful* layouts, so a
visual pass over either surface covers: default split, editor collapsed,
preview collapsed (in Studio: including the collapsed preview rail sitting
beside the closed Inspector rail — the dual-rail adjacency is a named review
state), at 1440/820/390, light + dark. **Pin or clear the storage keys**
(`feybon-docs-split-playground` / `feybon-docs-split-studio`, plus their
`-collapsed` sessionStorage twins) before every shot — a stray persisted ratio
shifts every pixel.

### Traps (full entries in `gotchas.md`)

- **`docs/` is a separate package** → its own `npm install`; the root
  install / SessionStart hook does not cover it.
- **Running `astro` BARE → `sh: astro: not found`** (it isn't global) → use
  `npm run dev` (npm adds `node_modules/.bin` to PATH and runs the sync steps
  first); the bare-binary path skips the sync and can serve a stale bundle.
- **`pkill -f astro` self-kills** the shell whose command line contains
  "astro" → stop the server by PID or by port (`fuser -k 4321/tcp`) instead.
- **A service worker from a prior `astro preview` can shadow `astro dev`**
  (same origin) → dev builds self-unregister on load; one reload clears it.

### What the docs site tells crawlers and agents

`docs/src/lib/discovery.mjs` is the one list of which pages are indexable, and it builds
`/robots.txt` and `/llms.txt`. The sitemap filters with the same list. Every route that writes
its own `<head>` includes `docs/src/components/site/PageMeta.astro` for its canonical link and
Open Graph card. A new `noindex` page goes in `NOINDEX_PREFIXES` too: `docs/scripts/check-discovery.mjs`
runs after `astro build` and fails when a page and the list disagree, or when a page is missing
its canonical link. The sitemap's `lastmod` is each page's last content commit
(`docs/src/lib/lastmod.mjs`); a shallow checkout omits it. `docs/scripts/md-twins.mjs` writes a
plain-Markdown copy of every article page at its path plus `.md` (a layout page's copy is its
`.docs.md`), points each copy's site links at the other pages' copies, and fails the build on a
copy that leaks markup or still links an HTML page that has a copy.

**A published page never just disappears.** Search engines and bookmarks keep asking for a page
after it is gone, and get a 404: Search Console counted 14 on 2026-11-29, all retired layouts and
renamed libraries. `docs/src/lib/published-routes.txt` lists every indexable page the site has
published, and `check-discovery.mjs` fails the build when one is neither built nor forwarded.
- **You add a page:** the build fails until you run `npm run routes:record` in `docs/` after
  `npm run build`, then commit the ledger. It inserts each new route in sorted order.
- **You rename, retire or fold a page or a layout:** add its old path to `MOVED_ROUTES` in
  `docs/src/lib/discovery.mjs`, pointing at the page that covers it now. Astro writes a redirect
  stub there. The build also fails when a redirect points at a page that was not built, or when a
  page source still builds a page at an old path: Astro would quietly serve the stub instead of
  the page. Never delete a ledger line to make the check pass.

**A layout page carries its agent contract in plain HTML.** `robots.txt` keeps the `.md`
copies out of search, and a search-backed agent runs no script, so the page's static HTML is all
it reads. The capacity, density and venue budgets, each slot's written form and each variant's
slot change come from `agentContractFacts()` in `tools/build-layout-docs.js`, the function that
writes them into `<name>.docs.md`. `check-discovery.mjs` fails the build when a layout page's
visible text is missing any of them (`docs/scripts/component-contract.mjs`).

**A sentence that defines a directive names it without comment syntax too.** Indexers and AI tools
that strip HTML comments delete `<!-- @meta{NAME} -->` even from inline code, so a defining
sentence also writes the record as `@meta{NAME}`. The authoring guide, getting started and
the FFM spec intro do; `docs/scripts/directive-plain-words.test.mjs` strips their comments and fails
when a defining sentence loses the name. The agent kits have the same exposure (#3736).

**The agent pack lives at `/agents/`.** `docs/scripts/sync-portal.mjs` copies `dist/agent-kit/`
(built by `tools/build-agent-kit.mjs`) there verbatim, and `/llms.txt` sends agents to
`/agents/start.md` first, then `/agents/layouts.md`. `/llms-full.txt` joins the authoring contract into one
file for a tool that reads one URL (`docs/scripts/llms-full.mjs`, after `md-twins.mjs`); its parts
are `LLMS_FULL_PARTS` in `discovery.mjs`, with relative links made absolute outside code, and `check-discovery.mjs` fails a dead link or a part that is missing,
out of order or truncated, or a file over 200 KB. The same tree is published to Laticent/kits as `ai/`, so edit the kit's
generator, never the copies. The kit build fails on a link that leaves the kit, on Marp wording
outside `render/feybon-export-to-marp.md`, and on a `start.md` over 990 o200k tokens
(`START_TOKEN_MAX`: the owner's 1,500 on Claude's count, at the measured 1.51× ratio); `tools/agent-pack-eval.mjs`
(nightly) has a model write decks from `start.md` alone. Why: `engineering/decisions/2026-11-17-agent-pack.md`.
The design kit has its own on-demand eval, `tools/design-kit-eval.mjs`: does a model pick the right skill, and does
loading it raise a score that code checks (`2026-12-02-design-kit.md` §Measured: the skills on real models).
Every kit file that teaches the slide record also names it in plain words, so a reader that strips
HTML comments (a Markdown preview, a chat upload, a RAG loader) still sees `@meta{NAME}`:
`withPlainRecord` in the generator adds one line where a file names it only inside comments, as a
YAML comment in an example deck's front matter (a preview drops that, so each example deck also ships a
byte-identical `.txt` twin that a preview shows as written), and `test/unit/tools/agent-kit-plain-record.test.js`
fails a kit file, a `design/skills/` source or `AGENTS.md` that loses it (#3736).
The link-preview card is `docs/public/og/feybon.png`, drawn by `node tools/make-og-card.js`
(committed, like the PWA icons; re-run it after changing the lockup, the promise or the showcase
slides it uses).

`docs/scripts/csp.mjs` runs after every other step that rewrites HTML and gives every page a
strict, hash-based Content-Security-Policy, except the few it names in each build's output. **An inline script on
such a page is fine** (it is hashed at build); a script built at run time, an inline event handler
(`onerror=`), or a fetch to another origin is blocked, and `docs/e2e/site-csp.spec.ts` fails on it.
Slide previews are covered: the preview frames load their agents from a same-origin file
(`lib/core/frame-agents.mjs`), and the two sandboxes load through a same-origin shell
(`lib/packages/sandbox-shell.mjs`). The pages still without a policy, and how each closes:
`followups.d/3277-p1-csp-remaining-pages.md`. Why: `engineering/decisions/2026-11-17-site-discovery.md`.

**Page counts.** `docs/scripts/web-analytics.mjs` runs just before `csp.mjs` and writes one inline loader into every
page but a redirect stub. It starts Cloudflare Web Analytics only on `feybon.com` and `feybon.studio`, each with its
own token, never in an automated browser, and with `spa: false`, so a `replaceState` is never a page view. Anywhere
else (the desktop app, a preview, a local build) it does nothing. The beacon is pinned by version and SRI;
`BEACONS` in `csp.mjs` admits that one file and its report origin, nothing wider; `web-analytics.mjs --check` runs
last in the build. Keep personal values out of page paths: the beacon reports the page and referrer addresses without their query and
fragment, but with the full path (every field it sends: `privacy.md` §Page counts). The page-count canary
(`page-count-canary.yml`, `npm run canary:page-counts` in `docs/`) checks the live chain after each deploy and daily
(`engineering/testing.md` §The page-count canary). Why and
what was measured: `engineering/decisions/2026-12-26-web-analytics.md`.

### The docs site is an installable PWA (offline cache)

The site ships a web-app manifest (`docs/public/site.webmanifest`, icons
generated by `tools/make-pwa-icons.js`) and a **runtime-caching service
worker** (`docs/public/sw.js`): visited pages work offline (network-first
HTML, stale-while-revalidate assets, network-first for the Studio's layout
catalog and modifier vocabulary so the add-slide gallery never searches the
previous deploy's catalog, PDFs/PPTX/zips never cached), unvisited
navigations fall back to `/offline/` (`docs/public/offline/index.html`). The head tags +
registration live in ONE layout — `docs/src/components/site/PwaHead.astro` —
included by `<ResourceHints>` (standalone routes) and the `ThemeProvider`
override (Starlight docs zone). The worker registers on **production builds
only** and self-unregisters in dev; Playwright blocks it globally except
`e2e/pwa.spec.ts`. Rationale + strategy table:
`engineering/decisions/2026-07-02-docs-pwa.md`; the dev-shadowing trap:
`gotchas.md` § Docs site.

**The installed app is the Studio**, on its own origin: feybon.studio's copy of
the manifest launches `/` under the name "Feybon Studio", tapping the icon
focuses a running Studio rather than opening a second copy, and the icon
carries a New deck shortcut.

**feybon.studio changes only with a release.** A push to `main` publishes the
Studio to the test address, https://test.feybon.studio (also
https://test.feybon-studio.pages.dev; `studio-test-publish.yml`). It is the same
build, marked by `stage-studio-origin.mjs --test`: a "Test" label on the logo,
the name "Feybon Test", `+test` in the version, and `noindex`. Its decks are its
own. A release publishes its tag to feybon.studio (`studio-publish.yml`; RELEASE.md
§ The Studio). feybon.com still follows `main`. To stage the test copy locally:
`node docs/scripts/stage-studio-origin.mjs --test` after the build.
Both addresses keep the files of earlier versions for 30 days, each its own
(`docs/scripts/keep-old-files.mjs`; RELEASE.md § The Studio).

**Two origins, one build.** `npm run build` writes the whole site, `/studio/`
included, and two staging scripts cut it for its two hosts:
`docs/scripts/stage-studio-origin.mjs` makes feybon.studio's copy (the Studio
page at `/`, every other page a 301 to feybon.com), and
`docs/scripts/stage-site-origin.mjs` makes feybon.com's (`docs.yml`): it drops
`studio/`, the Studio's newcomer bake and every `_astro/` file only the Studio
reaches, so feybon.com/studio/ is a plain 404 with no forward. It fails when a
kept page links `/studio/` on feybon.com: link the Studio with `STUDIO_URL`
from `docs/src/lib/studio-home.mjs`. Local dev, previews and the e2e builds
keep `/studio/`. The live check proves both halves after each deploy
(`docs/e2e-live/`).
Install is offered in-app (Settings › Tours and help › Install the app;
`install-app.ts` + the `beforeinstallprompt` capture in `PwaHead.astro`).
Identity rationale: `engineering/decisions/2026-07-03-pwa-studio-identity.md`.

### Docs-site quality gates (responsive + web-perf)

The docs gates split by **gate species**: a deterministic check (layout width,
a property of the code) stays per-PR; the runner-coupled web-perf budget moved
to a nightly relative-regression watch (see
`engineering/decisions/2026-06-15-docs-perf-gating-policy.md`). All runnable
locally from `docs/`:

- **`npm run check:overflow`** (`docs/scripts/check-overflow.mjs`) — per-PR
  (runs in `ci.yml` `docs-build`, advisory via `continue-on-error`). A horizontal-overflow
  guard: loads every converted surface at **390 / 700 / 820 / 1440**
  (mobile / tablet-floor / tablet / desktop), exercises the interaction states (drawer/pane
  switches, overlay opens), and fails if any page is wider than its viewport (a
  pannable page breaks on touch). Needs a built `dist/` + `CHROME_PATH`.
  It measures **three different things**, and a case opts into the last two by name —
  reach for the right one, because they do not substitute for each other:

  | Measurement | Case key | Catches |
  | --- | --- | --- |
  | page `scrollWidth > clientWidth` | (always) | the page pans on touch |
  | element `scrollWidth > clientWidth` | `noSelfOverflow` | a row that fits the page but not itself, so the controls at its end are off-screen (#1381) |
  | child rects vs. the parent's **padding box** | `noChildSpill` | a box shrunk past its own non-shrinking children, which now paint outside it (#1417) |

  The third exists because the first two are blind to it. A flex item with `min-width: 0`
  may shrink below the intrinsic width of its `shrink-0` children; nothing about that grows
  any ancestor's `scrollWidth`, and `scrollWidth` on the offender itself under-reports too
  (an `overflow: visible` box omits its end padding, so 11px of real spill read as 1px).
  Any element engineered to *absorb* a row's pressure — the Studio deck pill is the
  canonical one — needs `noChildSpill`, precisely because keeping `scrollWidth` quiet is its
  job. A selector matching nothing is reported as a MISS under every one of the three, never
  as silence.
- **`npm run perf`** (= `perf:collect` to `.perf/local` + a report) — measures
  the current site, median-of-3 desktop (`lighthouserc.cjs`) + median-of-5 mobile
  (`lighthouserc.mobile.cjs`), and prints the numbers. **Report-only locally**
  (no base to diff against). The actual gate is the nightly:
  `.github/workflows/perf-nightly.yml` builds + measures `main@HEAD` vs the
  ~24h-ago commit back-to-back on one runner and diffs the medians
  (`scripts/perf-regression.mjs`) — a **relative** budget, not absolute
  thresholds (which rotted + flapped — issue #327). On a regression it opens a
  `[perf-nightly]` tracking issue. Tolerances live in `perf-regression.mjs`.
  **Speed numbers from before and after 2026-11-22 do not compare.** That day lhci
  0.15 → 0.16 (Lighthouse 12.6 → 13.6) landed through #3201 (`fe71a9956`), and Lighthouse 13
  measures the same build differently: TBT is 30–110% higher on the script-heavy pages
  (`/playground/`, `/studio/`, mobile `/`) and LCP is lower where the largest paint is text
  (`/layouts/` mobile 4.6 s → 1.4 s). Accessibility, SEO, CLS and the report files did not
  change. Best practices rose 3 points on one row (mobile `/studio/`) because Lighthouse 13
  dropped its `font-size` audit. A night's verdict is still sound, since both arms run the
  head's lhci; a trend line across the date is not. The table is in
  `decisions/2026-11-22-lighthouse-13-measurement-shift.md`.
- **BYTES are NOT gated by that nightly — they are gated per-PR.**
  `docs/scripts/check-route-budget.mjs` reads gzipped `/_astro/*.js` and the HTML
  document off the built `dist/`, compares them to `docs/route-budget.json`, and
  BLOCKS the merge (it runs at the end of the docs `build`, which `docs-build` runs
  in CI). It covers all five routes the nightly measures. The nightly used to carry a
  `script-size` metric too; it summed Lighthouse *network* records, so it measured what
  happened to load during a visit rather than what the build produced, and it filed
  false regressions nightly for weeks — deleted 2026-09-05
  (`decisions/2026-09-02-alarm-channel-saturation.md`). Read the split as: the nightly
  watches what only a browser can see (LCP, CLS, TBT, score), the ledger watches bytes.
  Do not add a bytes metric back to `perf-regression.mjs`; add a route to the ledger.
  **Each route has a soft target and a ceiling.** Past the ceiling the build fails.
  A PR may add up to 2KB of eager JS per route over `main` while the route stays at or
  under soft; every byte above soft is declared in the PR's own
  `docs/route-budget.d/<slug>.md` (`studio: +N` plus why). CI measures the growth by
  building the base (`docs/scripts/measure-route-base.sh`, about a minute); a local
  `check:route-budget` reports it as not checked. Numbers move only through
  `npm run route-budget:rebaseline` in its own PR, and raising one needs the owner's OK
  (`decisions/2026-09-29-route-budget-soft-hard.md`). `--metric` and `--route` narrow a reset
  to the metrics and routes the OK covers, so an OK for one route moves no other route that
  also sits above its soft target.

These live in `docs/package.json` (a separate package), so they are **not** in
the root capability index that `tools/build-capabilities.js` generates.

### Studio e2e suite (Playwright) — and running it in the sandbox

The Studio's real-browser e2e suite (`docs/e2e/*.spec.ts`, driven by
`docs/playwright.config.ts`) is **nightly, off the per-PR gate**
(`studio-e2e-nightly.yml`) — deliberately, per
`engineering/decisions/2026-06-28-experience-gating-playwright.md`. The two
sandbox specs, `code-packages.spec.ts` and `web-images.spec.ts`, also run in that workflow's own
`security` job, on Chromium, Gecko and WebKit with no retries: the whole suite overran its
45-minute step on most nights, and a leak must not wait on a suite that never reaches it. `player-host-parity.spec.ts` has its own
`player-parity` job for the same reason (Chromium only, two parts on two runners: the 27-deck corpus without
`system-design-foundations` in about 9 minutes, and that 234-slide deck alone in about 6).
`filo-live.spec.ts` runs in Firefox only in the `firefox-webrtc` job, inside Playwright's
container image (`mcr.microsoft.com/playwright:v<pin>-noble`): on the bare GitHub runner Firefox
finds no network address for WebRTC, and the spec skips Firefox on CI unless
`FILO_FIREFOX_WEBRTC` is set (followups.d/2959-p3-firefox-live-e2e-on-the-bare-runner.md). Bump the image tag with the Playwright pin. That
asymmetry is a footgun: a change to shared Studio chrome can pass every
PR-gating tier (unit/build/lint) while silently breaking specs that only the
nightly runs (the #780 drift; `2026-07-06-e2e-chrome-selector-contract.md`). So
**run the real specs when you touch Studio chrome** — the sandbox can, contrary
to the old assumption:

```
cd docs
npm ci                       # docs is a SEPARATE package; root install misses it
npm run build:e2e            # astro build (+ portal/playground sync) → dist/
npm run preview:e2e &        # astro preview on :4321 (playwright reuses it locally)
npm run test:e2e             # full suite, all three projects
npm run test:e2e:smoke       # the @smoke chrome subset only (desktop, 8-10 min)
npm run test:e2e:smoke:phone # the @phone-smoke subset (webkit-phone, 2 to 4 min on CI)
npm run test:e2e -- e2e/inspector.spec.ts --project=desktop   # one spec
npx playwright test --project=desktop --grep @perf             # preview render-path perf
```

**Every project runs in the sandbox, WebKit and Firefox included.** Only Chromium is baked into
the image, so the suite's `globalSetup` (`docs/scripts/e2e-ensure-browsers.mjs`) installs WebKit
and Firefox the first time a selected project needs one: about 30 seconds, once per sandbox.
If the install fails, the run fails with the command to fix it. **A missing browser is never a
reason a test did not run**, and "WebKit is not installed here" is not a result to report: run
the suite, and the browser installs itself. To run a spec on CI's runners instead, start the
nightly by hand on your branch with its `spec` input (Actions → Studio E2E nightly → Run
workflow, or `workflow_dispatch` with `spec: e2e/<name>.spec.ts`). It runs only those specs,
across every project, and files nothing on the rolling issue (only a scheduled or unfiltered
run on `main` does).

**The nightly's twenty `e2e` legs (eight until 2026-12-04, twelve until 2026-12-23, sixteen until 2026-12-30, each the owner's pick) are dealt by measured time, not by Playwright's `--shard`.** Twenty gives a leg on a slow runner room under the 45-minute step: runners differ about 1.4× in speed, and which leg draws a slow one is chance (`engineering/decisions/2026-12-23-nightly-legs-headroom.md`).
`--shard=K/N` cuts the test list into equal counts in project order, so every WebKit and Gecko
test landed in the last legs (2026-11-16: legs 7 and 8 at 38.7 and 43.9 min against the
45-minute step, leg 1 at 22.1). Each leg sets `E2E_SHARD=K/20` instead, and
`playwright.config.ts` gives every project the spec files it runs in that leg
(`docs/e2e/shard-plan.mjs`). The unit is one (project, spec file) pair. A pair with a weight in
`docs/e2e/shard-weights.json` (seconds) is dealt longest-first by `tools/shard-tests.js`'s
`plan()`, the balancer the unit and integration legs use, **one project at a time, into the
legs' running totals** (`plan()`'s `seed`), lightest project first. Dealing per project keeps
each big engine even: on the committed weights desktop, gecko, webkit-tablet and webkit-phone
each sit within 0.1 min per leg, and a small project with one big pair (compose-default's 6-minute
`lessons`) lands early, with the big engines' many small pairs filling around it. It matters
because an engine's speed moves from night to night: on 2026-11-17 webkit-tablet ran about 30%
over its weights, and one plan over all pairs had put 1.7 min of webkit-tablet in one leg and 6.4
in another. Replays of five nights' measured seconds read 1.01-1.03x the mean, but treat that as
optimistic: **heavy specs that share a leg slow each other** (about +55% on 2026-11-17), so a
plan's own run measures worse than a replay predicts. A pair with no weight goes to the leg a
hash of its name picks, so a new spec spreads out rather than piling into one leg. Every pair
lands in exactly one leg: check with `E2E_SHARD=K/20 npx playwright test --list` for each K, whose
union is the unsharded `--list` with no duplicates (both need a site build in `docs/dist`). Unset, nothing changes, so a laptop and the
per-PR jobs run as before.

**Re-bless the weights** when the legs drift past about 1.5x their mean. Download
`studio-e2e-text-1` to `-20` from three or more recent runs of the whole suite, scheduled or
dispatched with `spec: e2e/` (a subset's pairs would read as cheap, and so would a leg cut in the newest run), unzip each into `r<run id>-<K>/`, then run
`node scripts/e2e-shard-bless.mjs <dir>` from `docs/`. It prints each run's measured legs and the
plan the new weights would give (test seconds over 2 workers). A weight is each test's median over
the runs, summed over the tests in the newest one, so a file that grew is weighed at its new size; `--write` rewrites the weights.
`test/unit/tools/e2e-shard-plan.test.js` then fails if a leg, on a slow runner, is expected past 90% of the step's
limit: the suite needs more legs or less work. It reads the committed weights, so it sees growth at a re-bless, not before.

**`@perf` — the preview render-path measurement** (`e2e/studio-preview-perf.spec.ts`). Reports
raw per-render RENDER / FRAME / TOTAL for the two interactions that drive a preview render —
slide NAVIGATION and TYPING — at 4× CPU, over both a prose deck and 40 gallery slides, because
the cost axis is **content, not slide count**. It prints numbers rather than asserting
thresholds (a wall-clock assertion would be a flaky gate), and it is in **no project's grep**, so
it never runs on the PR path — invoke it deliberately with the command above. Use it for any
claim about preview cost: `scripts/frame-bench.mjs` drives an edit by focusing `.cm-content` and
typing, which does **nothing** in the shipped default posture where the editor is off-screen, so
it silently reports no warm samples at all. This spec reuses `studio-fixture`, which already
handles that (`gotoStudio` seeds `posture: 'craft'`; `getByLabel('Deck source')` fails loudly on a
hidden element; `setEditorContent` uses `insertText` so a multi-line deck's `---` separators
survive the editor's markdown auto-continuation). It also asserts that typing produced renders,
because a caret outside the shown slide records **zero** samples on a preview that renders only
the shown slide — which reads as "free" rather than as a broken harness.

**`@a11y` — the WCAG rule set over the website** (`e2e/axe-site.spec.ts`). axe-core over 12
routes at **all three widths** in **both color modes**, plus the site menu open. Routed to
`desktop`/`tablet`/`mobile`, so it DOES run on the nightly path — and the two extra axes are
load-bearing rather than thorough-for-its-own-sake: every `scrollable-region-focusable` finding
on this site exists only at 390px, and three defects lived behind a closed menu. It reuses the
repo's own `axe-core` (no `@axe-core/playwright`) and promotes axe's `equalRatio` *incomplete*
to a failure, because an exact 1:1 — ink identical to its ground, i.e. an invisible label — is
filed as `incomplete`, not as a violation. Budget zero, two adjudicated exceptions, and a
self-check that plants defects and requires them to be caught. Run one width with
`npx playwright test axe-site --project=mobile`. Rationale and the still-open list:
`engineering/decisions/2026-08-19-website-accessibility-gate.md`.

**The Live panel against fixtures** (`e2e/live-panel.spec.ts`, harness in `e2e/live-panel-harness/`).
The Studio mounts `LivePanel` only inside a live session, which needs a relay and a second browser.
The panel is pure over `LiveView` + `LiveActions` (`live-model.ts`), so the harness mounts the REAL
layout with a fixture view and records every action it calls; the spec bundles it with the site's
own Tailwind plugin and the palette tokens at test time (never committed, HARD RULE #2), so what it
renders is what the Studio renders. It covers what a person sees and can do in the panel, at 1440
and 390 px, and on real WebKit at iPhone 15 Pro size (`@webkit-phone`): the call row (join, mute, leave), the leave and end confirmations (they act once), the
person menu staying on screen, the narrowest docked column, and an axe scan of the panel and the
person menu in both color modes. Run it with `npx playwright test e2e/live-panel.spec.ts` from
`docs/`; it needs no relay and no WebRTC, and runs in seconds. The transport (knock, admit, edit
sync, regency, real calls) is covered by `tools/live-session-check.mjs` today, on demand, and later
by two-browser specs against a local relay (nightly only). Two things the axe helper does on
purpose, both measured: a scan with a Radix menu open drops only `aria-hidden-focus` (the menu marks
the page behind it `aria-hidden` and traps focus, and `assertFocusTrapped` proves the trap in the
same test), and the scan reads the resting state with the pointer moved away, because a hovered row
has its own lower contrast, which is a recorded follow-up (filed in followups.d/ with this PR).

**Note the distinct-tool boundary.** `tools/check-shadcn-bridge-contrast.js` grades the token
MATH of the shadcn bridge and `tools/contrast-audit.js` grades the palette token pairs; neither can
see which CSS rule wins. The 1:1 nav label that motivated the `@a11y` gate passed both. Token
gates and a rendered-DOM scan are complements, not alternatives.

The pinned Chromium (build 1194 ↔ `@playwright/test` 1.56.1) belongs at
`PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`. Some sandbox images ship a different build
there instead (seen 2026-10-27 and again 2026-11-06: only 1243). The suite's `globalSetup`
(`docs/scripts/e2e-ensure-browsers.mjs`) now installs the pinned build beside it when it is
missing (about 20 s), with the docs package's own CLI; it used to refuse and stop the run with
"fix PLAYWRIGHT_BROWSERS_PATH", so every project failed before its first test. By hand, for a
tool outside the suite, use the same CLI, never a bare `npx playwright`, which can fetch another
version: `cd docs && node node_modules/playwright/cli.js install chromium`. `CHROME_PATH` is the
*Puppeteer* cache and is irrelevant to Playwright.

**The `@visual` snapshot bless DOES run here** (corrected 2026-09-01). This
section used to say it "genuinely can't run here (runner-specific AA)" and
stayed "nightly/UNVERIFIED locally per HARD RULE #23". The stated *cause* was
right; the conclusion did not follow. #1426 measured it: CI's own rendered PNGs,
range-fetched out of the nightly's 3.6 GB artifact and diffed against the
sandbox's renders of the same commit, differ by 2,627 px (desktop), 1,078
(tablet) and 765 (mobile) — ratios 0.0011–0.0023, **4–9x inside** the
`maxDiffPixelRatio: 0.01` the config already carries, and confined to a single
text run's subpixel fringing rather than spread across the image.

So the sandbox and CI do **not** render identically, and a baseline blessed here
still passes there. The margin is what makes a sandbox bless valid, not
identity — and the margin scales with how much small text the shot contains, so
a Studio change that puts much more small type on screen eats into it. Watch it
rather than assuming it.

**What that margin is for the CURRENT baselines is still unmeasured, and the
reason is worth knowing** (2026-09-02). #1426's 0.0011-0.0023 were measured on the
images #2028 replaced, so they do not carry over. Two halves, one of them now a
number:

- **Sandbox vs. the committed baseline: exactly zero.** Re-rendered here and
  compared at `maxDiffPixels: 0` **and `threshold: 0`** — no per-pixel tolerance at
  all — all three viewports are pixel-identical. So these baselines are sandbox
  renders, and the whole `maxDiffPixelRatio: 0.01` is available to absorb the
  sandbox-to-CI divergence rather than partly spent before CI sees them.
- **CI vs. the committed baseline: not obtainable from a green run.** A PASSING
  `toHaveScreenshot` writes no actual, expected or diff PNG, and the nightly
  uploads only `playwright-report/**` + `test-results/**` — whose traces carry
  lossy JPEG screencast frames, not the lossless comparison image. #1426's
  range-fetch worked because there were actuals to fetch; on green baselines there
  are none. Getting the number needs a run deliberately instrumented to FAIL
  (tolerance pinned to 0, so the comparator reports the true pixel count), and every
  route to one costs something outside the change. **`studio-e2e-nightly.yml`** is the
  only CI workflow that runs these specs, and its issue step has no event guard, so a
  `workflow_dispatch` posts to the rolling issue #1705 like a scheduled failure would.
  **`ci.yml` cannot be used as-is**: its one Playwright step is `test:e2e:smoke`
  (`--project=desktop --grep @smoke`), and `@visual` is neither `@smoke` nor
  desktop-only — so reaching it there takes a job edit, not just a push, and the
  instrumented run reds a live PR either way. Neither is a thing to fire off in
  passing — ask first.

**The shot's subject is a fixture, not the seeded deck** (2026-09-02). It used
to be `DECKS[0]`, whose editor pane fills a third of the frame — so the welcome
deck's copy was baked into all three PNGs, and one line of that copy is the live
catalog count (then `61 components / 14 themes`), held current by <!-- rename-vocabulary: keep (quotes the old copy) -->
`test/unit/playground/welcome-deck-counts.test.js`. Adding a layout therefore
turned three baselines red in a PR that never touched the Studio, and the only
available answer was a re-bless — the one thing this section tells you not to do
casually. `docs/e2e/visual-fixture.ts` now supplies a seven-slide deck carrying
no number the repo tracks. **Editing that file means re-blessing**, which is the
point: the re-bless is now a deliberate act, not a side effect. The spec asserts
the fixture's slide count against the slide rail before shooting — seed the deck
without JSON-encoding the source and the store silently boots the one-slide
blank starter, which is a starter deck photographed as a baseline.

**The PDF-export journeys DO run here** (corrected 2026-08-10). This section used
to say they need a Google-Fonts CDN the sandbox blocks; `journeys/author-export`
and `journeys/chart-export` were driven green repeatedly against the real Share
sheet during #1552, download artifact and all. Don't skip them on the old advice.

**A DEPLOYED page IS reachable from here — through a loopback reverse proxy.** The
sandbox gives *Node* an agent proxy (`HTTPS_PROXY`) and Chromium does not inherit it,
so `page.goto('https://…')` on any external host fails while `fetch()` in the same
repo succeeds. The failure mode varies by session — measured as `ERR_CONNECTION_RESET`
here, and as an `SSL_CONNECT net_error -101` on the tunnelled handshake (with no
certificate error anywhere in the net log, while `openssl` through the identical proxy
completed TLS 1.3 with `Verification: OK`) during #1776. The conclusion is the same
either way, and it is NOT "the deployed preview cannot be checked": put Node in the
middle. It fetches, Chromium only ever speaks to `127.0.0.1`, and what renders is the
real deployed bytes rather than a local rebuild of them — which is the whole point,
since a local build is exactly the thing a deployed-preview check is not allowed to
substitute (HARD RULE #23).

```js
// Run from docs/ (playwright lives there). Verified against a real deployed page.
import http from 'node:http';
import { chromium } from 'playwright';
const origin = new URL(process.argv[2]).origin;
const server = http.createServer(async (req, res) => {
  const up = await fetch(new URL(req.url, origin), { redirect: 'follow' });
  res.writeHead(up.status, { 'content-type': up.headers.get('content-type') || 'application/octet-stream' });
  res.end(Buffer.from(await up.arrayBuffer()));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.address().port}/`);
```

Same-origin subresources ride along (the handler rewrites nothing — it forwards the
path). CROSS-origin ones do not, so a page that pulls a font or script from another
host renders without it; widen the handler to proxy those origins too before reading
anything into a missing asset. PR #1776's body claims the deployed Cloudflare preview
was UNVERIFIED because "Chromium cannot reach any external host through the agent
proxy" — that is false and this is what it should have said; the correction is on that
PR as comment 5387941880.

**WebKit and Firefox install themselves.** Only Chromium is baked in
(`/opt/pw-browsers`, and not always the pinned build: see above). The `@webkit-phone`, `@webkit-tablet` and `gecko` projects
need WebKit or Firefox, and the suite's `globalSetup` installs whichever is missing after the
site build and before the first test (UI mode selects every project, so it installs both) (`npx playwright install-deps` then `install`, into `PLAYWRIGHT_BROWSERS_PATH`; it
never touches the Chromium pin). To install by hand, for a tool outside the suite:

```
npx playwright install-deps webkit firefox   # as root; the binaries will not launch without these
npx playwright install webkit firefox        # about 30 s together, measured 2026-10-15
```

Once installed they persist for the life of the sandbox. A `browserType.launch: Executable
doesn't exist` error from outside the suite means install it, not skip it.

**Fixed sleeps are gated.** Every `page.waitForTimeout(...)` call under `docs/e2e/**` —
whatever its argument — must carry an entry in `SANCTIONED_E2E_SLEEPS`
(`tools/check-ownership.js`, via `build:check`) saying why it is not a poll. A fixed wait on a nightly suite is a bet
that a loaded box finishes inside a guessed interval, and losing it looks exactly like
a real failure (#1526). The gate fails three ways: an **unlisted** sleep, a **stale**
entry whose sleep is gone, and a **drifted count**.

That third one is the reason it exists rather than a grep. The census **parses** the
suite (TypeScript compiler API) instead of matching text, because two hand-rolled
attempts got it wrong in ways that mattered: a `\d+`-only regex never saw
`waitForTimeout(SETTLE_STEP_MS)` in `studio-header-fit`, and a hand-written
comment/string blanker read the three backticks inside the regex literal
``/^\s*(```|~~~)/`` in `studio-preview-perf` as a template literal and swallowed four
real sleeps with the build green.

Counts are of *waits*, not of `waitForTimeout(` matches: a sleep that is the **entire
body** of a named function counts once per reference to that name. `back-gesture`'s
`settle` is one declaration called 23 times, so a text census recorded that file as
"14" (the figure #1526 carries, from before #1564 folded its raw sleeps into the helper —
not re-derivable from the current tree) while it held 24 fixed waits — adding a 24th `settle(page)` call now fails the
build. A function that merely *contains* a sleep among other work is not a helper and
counts once.

Before adding one, do what #1526 asks: **name the signal it waits for.** If there is
one, poll it bounded. If there is not — because the expected outcome is "nothing
changes" — keep the sleep, and note that a `MutationObserver` (record, dwell, then
assert the trace stayed empty) is usually stronger than sampling once at the end.
Entries seeded as `UNJUDGED` are inherited, not blessed: they record only that the
sleep exists.

**`page.mouse.*` is a real pointer drag — but never a *touch* drag.** Playwright's
`page.mouse.down/move/up` makes Chromium synthesize the full `pointerdown`/`pointermove`/
`pointerup` sequence, so a mouse-driven spec **genuinely** exercises an `onPointerDown`
handler + its `document` pointer listeners (a drag/reposition test is real, not theater —
`docs/e2e/diagnostics-overlay.spec.ts`). BUT the `mobile` project in `playwright.config.ts`
sets only `viewport` — **no `hasTouch`/`isMobile`** — so `page.mouse` there is *still* a
pointer drag; re-tagging a drag spec `@mobile`/`@crosswidth` buys **zero** touch coverage,
and near a clamp edge it just adds flake. If you actually need touch, opt in per-spec with
`test.use({ hasTouch: true })` + `page.touchscreen` / `locator.tap()` — and even then, real
iOS Safari touch (pointer-capture / `touch-action` / momentum) can't be reached headless, so
it stays **UNVERIFIED** per HARD RULE #23.

**Changing shared Studio chrome — the selector-drift checklist.** Many specs
target controls by accessible name (`getByRole('button', { name: 'Deck scope' })`,
`getByRole('status')`), an implicit contract centralized in
`docs/e2e/studio-fixture.ts` (the `CHROME` map + `openInspector` and the other
helpers). Before merging any change to a control's **accessible name, role,
presence, or location**:

1. Update the `CHROME` map (and helpers) in `studio-fixture.ts` — route the
   selector through it so a rename is a one-file fix, not an N-spec sweep.
2. `grep -rn "<old accessible name>" docs/e2e` — repoint or retire **every** hit
   (sweep the class, not the one line a reviewer flagged).
3. Watch for **role collisions** — a new `role="status"` / `role="dialog"` can
   make an existing `getByRole` ambiguous. Toasts are not on screen in e2e at
   all: read them from the notice log (`engineering/testing.md`).
4. Update **both** tiers — unit **and** e2e — and run `npm run test:e2e:smoke`
   (or the touched specs). State in the PR whether the e2e suite was actually run.

The `@smoke`-tagged subset is the chrome sanity net: 224 tests on the desktop
project, 8 to 10.5 minutes on CI's 2 workers, plus the site build. The same
PR also runs the `@phone-smoke` tests on `webkit-phone` in their own job,
`studio-smoke-phone` (`npm run test:e2e:smoke:phone`), split off so each job keeps
its own margin under its cap: the typed-text invariants, the brand mark, and single tests of what breaks
on a phone or on WebKit alone, such as a slide turned sideways (`--list` names them all). Its 32 tests
took 153 s on 2027-01-01, and the 17 green runs before that 137 to 219 s with 30. One slow run in
December took 4.1 min, so the step stops at
7 minutes. **On CI it records no trace and no video** (`E2E_RECORD=off`, set only on those jobs):
recording was about a third of its time (11.9 min recorded, 8.2 min not, same
155 passing) and the job was hitting its 20-minute cap. A smoke failure still
uploads its screenshot and error context; for the trace, re-run the failed spec
locally, where recording is on by default (`npx playwright test <spec>
--project=desktop`), or read it from the nightly, which keeps a trace for each
failed test (`E2E_RECORD=on-failure`, no video).
It runs on every docs-touching PR via the **`studio-smoke`** job in
`ci.yml` — but **advisory**: it sits outside the required `ci` gate (like
`golden-diff`), so a red reports fast but doesn't block merge or jam the queue.
Promotion to merge-**blocking** (move `studio-smoke` into `ci`'s `needs`) waits
on an observed nightly green streak per the experience-gating doc's §3 — tracked
in #800. The full suite still runs in the nightly.

**Two things about that streak, before you go counting it.** The nightly workflow
was **schema-invalid** from #1500 until 2026-08-10 — `runs-on` was dropped in a
comment rewrite, so every run was a zero-job startup failure and the cron never
fired. Any streak starts from that fix, not from the workflow's creation date. And
the deterministic `e2e` job now exits **0 by design when specs fail** (the shape
`perf`/`preview-e2e`/`integration` all use, so the artifact and issue steps always
run), which means a green Actions list does **not** mean a green suite. Read the
streak off the rolling `[studio-e2e]` issue's history instead. Both are recorded in
`engineering/decisions/2026-08-10-nightly-invalid-and-silent.md`.

---
