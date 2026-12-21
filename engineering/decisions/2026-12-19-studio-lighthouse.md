---
status: in-progress
summary: >
  Mobile /studio/ on Lighthouse, measured on this repo's build over HTTP/2: performance 71, and TBT (about 2.0 s on
  this machine) costs nearly all of the missing points. Why the numbers move: Lighthouse always measures a cold first
  visit, projects each task onto a phone from the host CPU, and is sensitive to the 191 requests that start before
  the first paint; the owner's doubled byte total is unverified. Four long tasks are about 70% of TBT (the first
  slide, a slide-layout pass, the engine's module evaluation, the lint core loaded at boot). Ships the SEO fix: two
  overlay islands in <head> pushed the metadata of 97 pages into <body>; SEO 91 to 100. Ranks the rest as a plan.
---

# Studio Lighthouse: what the score measures, why it moves, and what to fix (2026-12-19)

The owner asked whether `https://lattice.style/studio/` has room to improve on Lighthouse, and why the numbers move
between a first load, a repeat load and a plain reload. Their report (Lighthouse 13.8.0, mobile, 2026-12-18): performance
90, accessibility 100, best practices 100, SEO 91; FCP and LCP 1.4 s, TBT 300 ms, Speed Index 4.9 s, TTI 14.2 s,
3,687 KiB.

This note measures `/studio/` on this repo's own `npm run build` and docs build, ranks the wins, and ships the first one
(the SEO defect, §SEO).

## How it was measured

- **Build:** `main` at `03427163`, root `npm run build`, then `cd docs && npm run build`.
- **Servers:** `docs/scripts/serve-h2.mjs` (HTTP/2, gzip, `max-age=600`, a certificate Chromium trusts, as production
  is), plus `astro preview` (HTTP/1.1) for one comparison.
- **Lighthouse:** 13.6.0 from `docs/node_modules` with the nightly's mobile settings (`docs/lighthouserc.mobile.cjs`:
  390x844, 4x CPU, 150 ms RTT, 1.6 Mbps, simulated throttling), Chromium 158, 5 runs per arm.
- **Warm runs:** `disableStorageReset`, one priming load, then the measured load in the same browser.
- **Long tasks:** Playwright at 4x CPU with a `longtask` observer, and a CPU profile sliced to the longest tasks.
- **The live site** was measured the same way, as a comparison only.
- **Machine:** the cloud sandbox, Lighthouse `benchmarkIndex` 2,084 to 2,255.

## Medians, 5 runs each

| Arm | Perf | FCP | LCP | TBT | SI | TTI | KiB |
|---|---|---|---|---|---|---|---|
| Our build, HTTP/2, cold | 71 | 1.36 s | 1.36 s | 2,000 ms | 3.8 s | 9.7 s | 1,741 |
| Our build, HTTP/1.1, cold | 65 | 1.51 s | 1.51 s (1.36 to 5.87) | 2,562 ms | 5.8 s | 16.1 s | 1,840 |
| Our build, HTTP/1.1, warm | 72 | 0.69 s | 0.69 s | 2,246 ms | 2.5 s | 7.2 s | 0 |
| Live site, cold | 69 | 1.38 s | 1.38 s | 2,197 ms | 4.4 s | 9.6 s | 1,807 |

The live site and our HTTP/2 build agree, so our build stands in for production. TBT costs about 27 of the 29 missing
points on this machine; FCP, LCP and CLS are near perfect.

## Why the numbers move (the owner's question)

Four causes. Two are how Lighthouse works and stay; two are ours and are fixable.

1. **Cold or warm is by design.** Lighthouse empties the cache before every run, so it always reports a first visit.
   A warm load transfers 0 KiB and halves FCP and LCP (1.36 to 0.69 s), but TBT barely moves (2.0 to 2.2 s), because
   TBT is CPU work, not download. A person reloading in a browser also gets the service worker (`docs/public/sw.js`):
   visit 1 has none, visit 2 fills its cache, visit 3 is served from it. Each of those three loads measures
   differently, and none of them is what Lighthouse reports.
2. **The machine sets TBT.** Lighthouse's default mode loads the page at full speed, then projects each task onto a
   phone by multiplying its observed time by 4. A faster computer reports a smaller TBT for the same build: the owner's
   machine read 300 ms where this sandbox reads 2,000 ms. Compare numbers only from one machine, alternated, as the
   nightly does. This one stays.
3. **The simulation is sensitive to order, and we feed it a lot.** 191 requests (1.07 MB) start before the first paint,
   almost all of them modulepreloads for the Studio island. Over HTTP/1.1 the same paint, at the same real time (150 to
   260 ms), was simulated at 1.36 s on three runs and 5.3 to 5.9 s on two. A few milliseconds of jitter decide which
   requests the simulation counts toward LCP. Over HTTP/2, which GitHub Pages serves, the five runs agreed to 15 ms.
   Fewer requests before the first paint would make the number stable on any protocol. This one is ours.
4. **Run-to-run spread on one machine** is about ±7% on TBT (1,833 to 2,124 ms over HTTP/2). Long tasks near the
   50 ms line count in one run and not the next. A median of 5 or more absorbs it, and fewer long tasks shrink it.

**The owner's 3,687 KiB is double ours, and UNVERIFIED.** Their report lists `lattice-runtime.js` and `esm/lint.js`
twice. Ours does too, but on both our build and the live site the second copy comes from cache: 0 KB re-downloaded
(the runtime prefetch, `2026-10-23-studio-boot-order.md`; the lint worker's own module map). A capture whose browser did
not reuse its cache would download both twice. That matches the doubled total and their later TTI (14.2 s against
9.6 s, because the network goes quiet later). Settling it needs their JSON's `transferSize` for the second
`lattice-runtime.js` row.

## Where TBT comes from

Lighthouse credits most of TBT to `/_astro/client.*.js` (1,360 ms a run). That is the file holding React's scheduler,
which starts the tasks; it is not where the time goes. A CPU profile of the four longest tasks, 4x CPU, HTTP/2, shows
the code. Together they are about 1.5 s of blocking time, roughly 70% of TBT:

| # | Task | Blocking | What runs |
|---|---|---|---|
| 1 | 661 ms at 1.5 s | ~611 ms | the first slide: `sanitize-slide-html` 21%, the `video-overlay` chunk 21%, `StudioIsland` 15%, `single-slide-render` 9%, `deck-preview-attrs` 8% |
| 2 | 502 ms at 3.9 s | ~452 ms | `slide-layout` 48%, `progress-track` 14%, `ComposeView` 9% |
| 3 | 279 ms at 1.05 s | ~229 ms | the engine's module evaluation (`esm/chunk-PKNSHWOU`, 49%) |
| 4 | 274 ms at 4.7 s | ~224 ms | `esm/lint.js` on the main thread: `ComposeView` loads the lint core at boot for a slide-title suggestion (`ComposeView.tsx:771`) |

The build carries no source maps, so naming the functions inside tasks 1 to 3 is the first step of each fix session.
Astro already mounts the island inside `startTransition`, so React yields while it renders; these tasks are work
React cannot split.

## The leads from the owner's report, on our build

| Lead | Holds? | Moves the score? |
|---|---|---|
| 1. Duplicate downloads | The requests repeat; the bytes do not (above) | No |
| 2. 10-minute cache on hashed assets | Yes, GitHub Pages sends `max-age=600` on every file and cannot be configured | No: Lighthouse empties the cache. Repeat visitors already get immutable caching from the service worker, which serves `/_astro/` and `/playground/v/` cache-first |
| 3. 1,450 KB `blob:` sheet, 97% unused | Yes: the preview frame's full theme sheet (`single-slide-render.ts:1276`) | Barely: ~80 ms of CPU, and Lighthouse does not score unused CSS |
| 3. `landing.css` render-blocking | Yes, 51 KB, 17 KB unused | Little: FCP already scores ~0.97 |
| 4. Unused JS on first load | Yes | Indirectly, through bytes on a slow network |
| 5. Long tasks | Yes, and they are the score (§Where TBT comes from) | Yes |
| 6. No meta description | The tag is in the HTML but outside the parsed `<head>` (§SEO) | SEO 91 to 100 |

## SEO: 97 pages carried their metadata in `<body>` (fixed here)

`ResourceHints.astro` renders in `<head>` on the standalone routes and mounted two islands there: the `?perf` overlay
and the `?storage` / `?system` overlay. An `<astro-island>` is not allowed in `<head>`, so the HTML parser ends the head
at the first one, and the `<title>`, meta description, canonical link and Open Graph tags after it land in `<body>`.
Lighthouse reads them only from `<head>`, as most crawlers and link-preview bots do. 97 of the 226 pages the gate checks were
affected, including `/`, `/studio/`, `/playground/` and every component page.

`scripts/check-discovery.mjs` already required one of each tag, but it split the file on its literal `</head>`, so it
passed. The fix:

- `components/site/SiteOverlays.astro` mounts both overlays in `<body>` on the seven routes that use `ResourceHints`.
  `ResourceHints` no longer mounts any island, and a test finds every route that renders `ResourceHints` and requires `SiteOverlays` in its `<body>`.
- `check-discovery.mjs` now reads the head as the parser does (`headAsParsed`) and fails the build on any element that
  ends it early. On the base build it finds the 97 pages; on this build it finds none.

Measured, base and head alternated, 5 runs each, HTTP/2: `/studio/` SEO 91 to 100 on every run; performance 71 and 71,
TBT 1,894 and 1,898 ms, FCP and LCP 1.36 s on both arms. `/` SEO 92 to 100 (one run each). Route bytes are unchanged.

## Ranked plan

By measured blocking time removed from mobile `/studio/`. The ceilings are this machine's; on the owner's faster
machine the same work turns their TBT of 300 ms into roughly 100 ms, worth about 6 points, which would put the score at
about 96.

| Slice | Work | Ceiling |
|---|---|---|
| S1 | The SEO fix above | SEO 91 to 100 (done) |
| S2 | Load the lint core after the first slide, or only in the worker (task 4) | ~224 ms |
| S3 | Break up the first-slide task (task 1): profile with source maps, then defer or yield | up to ~611 ms |
| S4 | Break up the 3.9 s task (task 2) | up to ~452 ms |
| S5 | The engine's module evaluation (task 3), `lib/engine` blast radius | up to ~229 ms |

The owner's calls, not built:

- **Hashed-asset caching.** (a) Leave it: the service worker already gives repeat visitors immutable caching, and the
  score cannot move. (b) Put Cloudflare in front of GitHub Pages with an immutable rule for `/_astro/*` and
  `/playground/v/*`: it helps only a repeat visitor without a service worker, and adds a hosting layer.
  Recommendation: (a).
- **Fewer requests before the first paint** (cause 3) would steady the number, but the boot order is a settled design
  (`2026-10-23-studio-boot-order.md` §4 item 3 says measure again before deciding). It stays a note until a slice
  needs it.

## S2: the lint core off the boot path (task 4)

The plan's S2. Task 4 was not one door but four, each hidden behind the one before: a fix for any one alone moved
nothing, because the next door loaded the core anyway. Found with CDP request initiators on a cold mobile load, patching
each door out of the built JS in turn, plus a checker's read of the code:

| # | Door | When | Now |
|---|---|---|---|
| 1 | StudioShell's pane-map effect (the welcome deck has a panes slide) | ~2.4 s | `pane-pages.ts` reads `lib/authoring/pane-split.mjs` |
| 2 | ComposeView's "Title · not shown" suggestion | ~3.9 s | synchronous, from `lib/authoring/title-guess.mjs` |
| 3 | Compose's Fix-all count (`deck-lint.lintCounts`), a whole-deck lint on the main thread | first slide + 1 s + idle | the lint worker (`compose-count` lane); the page core only when no worker can run |
| 4 | ComposeView's pill-editor kernels (`inlineEditors`) | mount | `esm/inline-editors.js`, its own ESM entry |

The moved code is the lint core's own: lint-core.js and slide-titles.js re-export the same functions, so `lattice lint`,
the pane map and the title field cannot drift (HARD RULES #1 and #7; `test/unit/authoring/boot-light-modules.test.js`).
Door 4 is the big one: the kernels need almost nothing the engine has not already loaded (7.7 KB raw beyond the
engine's closure, against 564 KB for `esm/lint.js`), and `tools/build-playground.js` now refuses an `inline-editors`
entry that reaches lint-core.js.

A fifth door stays, by design: the idle panel warm-up (`studio-panels.ts`) evaluates the core for Share and Slide
settings once the Studio is idle, so those panels still open on their first frame. It costs about 50 ms of blocking.

**Measured** (sandbox, mobile, 4x CPU, HTTP/2, base `main` b8479a44 and head alternated, order flipped each round):

| Instrument | Base | Head |
|---|---|---|
| Longtask blocking, Playwright, median of 8 | 2,020 ms (1,837 to 2,939) | 1,808 ms (1,691 to 2,321) |
| Lighthouse 13.6 TBT, median of 10 | 2,150 ms | 2,045 ms |
| Lighthouse perf / FCP / LCP / SI, medians of 10 | 70 / 1.36 s / 1.36 s / 3.81 s | 70 / 1.36 s / 1.36 s / 3.62 s |
| perf:startup first slide clear, p50 of 16 | 4.86 s (4.72 to 5.02) | 4.65 s (4.53 to 4.79) |
| perf:startup wire, medians | 2,184 KiB, 319 requests | 1,989 KiB, 309 requests |
| perf:startup first input (Next slide to clear), median of 16 | 451 ms | 476 ms |

The host was noisier than in the first measurement (Lighthouse `benchmarkIndex` 1,349 to 2,564), so the Lighthouse rows
show no regression but do not resolve the gain on their own; the longtask harness does. The first input is 25 ms
slower (permutation p of about 0.007). Two mechanisms were tested and ruled out: the panel warm-up (a build without it
read 0.63 s) and a colder JIT from moving the count to the worker (the count back on the main thread read 0.90 s). The
cause is open.

Bytes, from the route-budget gate's own `measure()`: studio eagerJsGz 637,954 to 637,974 B, engineJsGz 707,029 to
708,271 B, lintCoreGz 194,637 to 195,351 B (`docs/route-budget.d/s2-lint-core-off-boot.md`).

## Not measured

- A real phone, WebKit, and the owner's machine.
- Lighthouse 13.8 (we have 13.6).
- Function names inside tasks 1 to 3 (no source maps in the build).
- Performance on `/` beyond one run per arm.
