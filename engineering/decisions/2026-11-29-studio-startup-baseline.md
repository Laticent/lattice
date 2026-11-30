---
status: shipped
summary: Current-main Studio startup baseline for #3644 (E0) on desktop and the throttled phone, and the generation-aware readiness probe that measures it (E1).
---

# Studio startup baseline, and what "ready" means (#3644 E0, E1)

**The answer.** On `main` dc71bc6d, the Studio shows the correct slide, unobstructed, in a median **1.6–1.8 s cold and
1.2–1.4 s on reload on desktop**, and **5.8–6.0 s cold and 3.8–4.1 s on reload on the throttled phone** (HTTP cache; the
service-worker cells are slower, in the table below). None of the 240
HTTP loads, and none of the 240 service-worker loads, reached #3644's §6 targets (500 ms cold, 150 ms warm), even at p99.
A worker-served reload is slower than an HTTP-cache reload in every cell (desktop welcome 2.05 s against 1.22 s). The phone
spends about 3 s in long tasks before it is usable. The first Next-slide click shows the next slide in 80 ms on desktop and
450–490 ms on the phone (target 16 ms).

**Raw records.** This baseline's 480 records stayed on the machine that measured them and are not kept: raw measurements go
in workflow artifacts, never git (owner, 2026-11-29), and the workflow could not run before it was on `main`. The tables
below are the record. For a durable artifact, run **Studio startup bench (manual)** with `ref` dc71bc6d; its numbers come
from a GitHub runner and do not compare with these.

## How to measure a build

```
# a production build of the docs site, served over HTTP/2 with a trusted certificate
npm ci && npm run build && cd docs && npm ci && npm run build
node scripts/serve-h2.mjs dist 4430 &
URL=https://localhost:4430/studio/ PROFILES=desktop,phone DECKS=welcome,saved40 CACHE=reload RUNS=30 OUT=run.jsonl npm run perf:startup
```

Two builds: serve the second on 4431 and set `ARMS=base=https://localhost:4430/studio/,head=https://localhost:4431/studio/`.
The arms then alternate, the order rotated each round, so drift lands on both. On GitHub: run **Studio startup bench (manual)**
with `ref` and `compare_ref`. `SUMMARY=run.jsonl npm run perf:startup` re-prints a summary without a browser. Compare builds only
within one run on one machine: absolute numbers from different machines do not compare.

## What each milestone means

`docs/scripts/startup-probe.mjs` is injected before navigation and stamps each milestone once, in the page's own
`performance.now()` (ms since navigation start), from a requestAnimationFrame loop:

| Milestone | True when |
|---|---|
| host | the live preview host (`[aria-label="Live deck preview"]`) exists |
| iframe | its `iframe.live` exists |
| dom | the frame holds a `.lattice` document: any slide (the old bench's "first slide") |
| correct | the expected slide's heading, the expected slide index (`__latticeShownSlide`), no document loading (`__latticePendingLoad`), the newest render done (`data-lattice-gate` 6), and the frame's document written by that newest render (`__latticeShownGen`, new in this change) |
| gate | the frame's font gate is open (`__latticeFontsSettled`) |
| fonts | `document.fonts.status` is `loaded` in the frame. The gate also opens on its 1.5 s backstop, so `gate` alone is not proof |
| clear | the frame and every ancestor, in both documents, are displayed and visible with an opacity product of at least 0.99; the frame is on screen; and a hit test at five points finds no element that paints over it. Held for two frames at the same box |
| workspace | clear, and the editor and controls are usable: desktop, the active editor (Compose or Source) plus Next slide, Present and Share; phone, the bottom bar's Preview and Compose (the phone mounts no editor until its pane is chosen) |
| first input | after workspace and one quiet second: click Next slide, time the pointer event to the NEXT slide being clear |

**Why "clear" needed its own hit test.** The Studio's preview frame, slot, host and pane are all `pointer-events: none`, so a
plain `elementFromPoint` never returns the frame and would call every slide covered. The probe hit-tests with pointer events
forced on through a constructed stylesheet (no DOM mutation for the page's observers), and counts an element above the frame
as covering it only if it paints: a background, border, shadow, image, replaced element or text. A transparent wrapper does
not hide the slide; a `pointer-events: none` loader does.

**The probe cannot pass a wrong frame.** `test/integration/invariants/startup-probe.test.js` builds the host the way
`single-slide-render.ts` leaves it, breaks one thing at a time and requires the probe to reject it. Cases: another slide,
another slide index, an older render on screen, a document still loading, the newest render short of done, no slide
document, the font gate closed, frame at opacity 0, an ancestor at 0.5, a hidden ancestor, the slide hidden inside the
frame, a loader over the frame (with and without pointer events), a panel over one corner, the frame off screen. Two
controls must pass, including the Studio's `pointer-events: none` frame. Failing arms: with the hit test removed, 3 cases
fail; with the generation check removed, 1 fails; with the paint check always false, 4 fail. 20 repeat runs and 10 runs at 2× CPU oversubscription were green. It runs in the PR integration tier (`test:integration:pr`), so a change that breaks the probe goes red.

**What the probe costs.** Each frame reads computed styles up the frame's ancestry, and once the frame holds the right slide
it runs five hit tests that force layout. It stops one second after workspace. The cost is the same on every build it
measures; it is not subtracted.

## Method

- **Build.** `main` at dc71bc6d plus this change's one-line `__latticeShownGen` stamp (an expando assignment at each commit),
  `npm run build` then the docs `npm run build`: the production site, newcomer bake included. Served by
  `docs/scripts/serve-h2.mjs`: HTTP/2, gzip, `cache-control: max-age=600`, its certificate trusted by SPKI so Chromium's HTTP
  cache behaves as in production.
- **Browser and machine.** Chrome for Testing 158.0.8127.36 through Playwright, Node 22.23.5, a 4-vCPU cloud container
  (Intel Xeon, 2.1 GHz). Desktop: 1440×900, no throttling. Phone: 390×844, touch, 4× CPU slowdown, 80 ms latency, 6 Mbit/s
  each way. Every iteration starts in a fresh browser context.
- **Cases.** `reload`: a cold load with the service worker blocked, then, once the network has been quiet for 1.5 s, a reload
  in the same tab (the HTTP-cache warm visit), then the first input. `sw`: the same pair with the service worker allowed; a
  record says whether the worker controlled the document from its first byte.
- **Decks.** `welcome`: a first visit, nothing saved; the newcomer bake is adopted on every cold load. `saved40`: a 40-slide
  Cuoio light deck in five layouts (stats, cards-grid, split-compare, list-steps, plain), saved at slide 10, seeded into
  localStorage before the first load. Its headings are numbered, so slide 10 cannot pass for slide 1.
- **Runs.** 30 rounds per cell, the four (profile, deck) cells interleaved each round. Rounds 1–5 of the HTTP set overlapped
  three `git push` hook runs on the same machine (21:33, 21:36–21:39, 21:39–21:42 UTC) and were replaced by five appended
  rounds; the tables use rounds 6–35 (`SKIP_ROUNDS=0,1,2,3,4`).
- **Statistics.** Every attempt counts. A load that does not reach workspace in 60 s is kept: it counts the milestones it
  reached and is slower than every completed load at the rest. Medians carry a distribution-free 95% interval from order
  statistics. **p95 is not supported by 30 runs**: bounding the 95th percentile at 95% confidence takes at least 59. p90 is
  supported from 29, so it is shown; p95 and p99 are not claimed.
- **Bytes.** Encoded bytes of every request the page's CDP session saw finish before workspace. Requests a service worker
  makes on its own (its precache) happen in another target and are not counted; requests counts include cache hits.

## Results

Seconds from navigation start, median (95% interval) and p90; 30 attempts per row, every one completed. `correct` is the
right slide from the newest render; `clear` adds visible and uncovered; `workspace` adds a usable editor and controls.

| Profile · deck · visit | dom p50 | correct p50 | clear p50 (95% CI) | clear p90 | workspace p50 | workspace p90 |
|---|---:|---:|---:|---:|---:|---:|
| desktop · welcome · cold | 1.17 | 1.47 | 1.64 (1.59–1.70) | 1.76 | 1.66 | 1.82 |
| desktop · welcome · reload | 0.90 | 0.97 | 1.22 (1.18–1.25) | 1.32 | 1.34 | 1.45 |
| desktop · saved40 · cold | 1.49 | 1.53 | 1.82 (1.78–1.91) | 1.97 | 1.94 | 2.09 |
| desktop · saved40 · reload | 1.03 | 1.13 | 1.35 (1.30–1.40) | 1.48 | 1.48 | 1.61 |
| phone · welcome · cold | 4.90 | 5.72 | 5.75 (5.64–5.97) | 6.10 | 5.88 | 6.27 |
| phone · welcome · reload | 3.14 | 3.38 | 3.78 (3.65–3.93) | 4.50 | 3.90 | 4.67 |
| phone · saved40 · cold | 5.28 | 5.55 | 5.99 (5.86–6.15) | 6.36 | 6.19 | 6.67 |
| phone · saved40 · reload | 3.41 | 3.65 | 4.09 (3.94–4.20) | 4.41 | 4.15 | 4.49 |
| desktop · welcome · sw cold | 1.28 | 1.59 | 1.77 (1.74–1.82) | 1.89 | 1.82 | 1.94 |
| desktop · welcome · sw reload | 1.53 | 1.57 | 2.05 (1.95–2.17) | 2.25 | 2.14 | 2.38 |
| desktop · saved40 · sw cold | 1.58 | 1.69 | 1.99 (1.94–2.04) | 2.20 | 2.11 | 2.29 |
| desktop · saved40 · sw reload | 1.82 | 1.92 | 2.25 (2.20–2.32) | 2.40 | 2.39 | 2.56 |
| phone · welcome · sw cold | 4.96 | 5.77 | 5.81 (5.66–6.13) | 6.44 | 5.97 | 6.56 |
| phone · welcome · sw reload | 3.65 | 3.98 | 4.44 (4.30–4.51) | 4.62 | 4.60 | 5.00 |
| phone · saved40 · sw cold | 5.17 | 5.44 | 5.95 (5.79–6.18) | 6.37 | 6.11 | 6.58 |
| phone · saved40 · sw reload | 3.98 | 4.33 | 4.77 (4.61–4.89) | 5.09 | 4.93 | 5.62 |

Medians of the extras, HTTP set:

| Profile · visit | long tasks before workspace | longest task in the second after | wire before workspace | first input → next slide clear | input delay |
|---|---:|---:|---:|---:|---:|
| desktop · cold | 750–950 ms | 0–70 ms | 2.5–2.7 MiB | | |
| desktop · reload | 440–560 ms | 0–55 ms | 56 KiB | 0.08 s | 4 ms |
| phone · cold | 2.98–3.15 s | 465–670 ms | 2.1–2.2 MiB | | |
| phone · reload | 2.29–2.35 s | 290–525 ms | 56 KiB | 0.45–0.49 s | 8 ms |

What the numbers say:

- **The service worker makes warm starts slower, not faster.** Every `sw reload` was served by the worker from its first
  byte, and every one was slower than the HTTP-cache reload of the same cell: desktop welcome 2.05 s against 1.22 s, phone
  welcome 4.44 s against 3.78 s. The worker saves bytes (2–3 KiB on the wire against 56 KiB) and costs time, starting
  with the host itself (0.67 s against 0.44 s on desktop).
- **The phone is CPU-bound.** About 3 s of long tasks before workspace on a cold load, and still 2.3 s on reload with 56
  KiB on the wire. Network is not what holds the phone's warm start.
- **The welcome bake shows the slide early, but not the correct render.** On phone cold, `dom` lands at 4.90 s and
  `correct` at 5.72 s: the baked slide is in the frame 0.8 s before the newest render finishes and stamps it.
- **A saved deck pays for its frame.** saved40 has no bake, so `iframe` comes 0.6 s (desktop) and 1.8 s (phone) after
  `host` on a cold load; welcome's bake arrives with the host.
- **Fastest single loads**, to `clear`: desktop 1.51 s cold and 1.12 s on reload; phone 5.28 s cold and 3.39 s on reload.

## Against #3644's §6 targets

§6 measures intent to correct, unobstructed, current-generation content: this note's `clear`. Its targets are p50 / p95 /
p99; 30 runs support p50 and p90 only, so p95 and p99 are compared through what bounds them from below.

| §6 journey | Target p50 / p95 / p99 | Measured p50 (clear) | Verdict |
|---|---|---|---|
| Cold Studio startup | 500 / 800 / 1000 ms | desktop 1.64–1.99 s · phone 5.75–5.99 s | Missed at every percentile: the fastest of 240 cold loads (1.51 s) is past the p99 target |
| Warm Studio startup | 150 / 400 / 750 ms | HTTP reload: desktop 1.22–1.35 s · phone 3.78–4.09 s; worker reload: desktop 2.05–2.25 s · phone 4.44–4.77 s | Missed at every percentile: the fastest warm load (1.12 s) is past the p99 target |
| Normal edit / slide navigation | 16 / 50 / 100 ms | first Next slide click: desktop 0.08 s · phone 0.45–0.49 s | Missed at p50 by 5× (desktop) and 28× (phone) |
| Open saved deck | 100 / 300 / 500 ms | not measured: `saved40` measures a startup that lands on a saved deck, not opening one from a running Studio | — |
| Palette / view change, Present, Return to Studio | | not measured | — |

The gap is not a tail problem. Cold desktop needs a 3.3× cut at the median, the phone 11.5×; warm desktop 8×, the phone
25×. On the phone, 3 s of main-thread work before workspace alone exceeds every startup target.

## What this does not cover

- **One browser.** Chromium only. Gecko, WebKit and a physical iPhone are not measured: UNVERIFIED.
- **Tails.** p95 and p99 need 59 and 299+ runs per cell; this baseline has 30. Not claimed.
- **One machine.** A 4-vCPU cloud container, not a phone. The phone profile is CPU and network throttling of a fast core.
- **Corpus.** Two decks. Math, charts, Mermaid, media, plugins and very large decks are not in it.
- **Offline, failure and supersession paths** are not measured. The probe's oracle test covers stale and covered frames on a
  constructed host, not a live supersession in the Studio.
- **The workflow** has not run on GitHub yet: a manual-only workflow can run only once its file is on `main`. UNVERIFIED
  until its first run after merge.
