---
status: proposed
summary: Profiles the CLI's vector PDF export by phase on a 9-slide and a 125-page deck, cold and warm. Fit grace's trial renders take 73% of the large export; capture takes most of the rest, and writing the PDF takes under 1 s. Ranks four part-2 fixes.
---

# Where the CLI's vector PDF export spends its time (2026-12-22)

**Date:** 2026-12-22 · **Status:** PROPOSED (part 2 is a plan) · By picard (worker for the 🛰️ command center), on
`main` `c32df9c8`, after #4440 moved the vector PDF step into `lib/export/cli-pdf.js`. This is part 1 of item 8 in
[the #4277 refactor plan](2026-12-21-refactor-4277-plan.md): profile, no product code. It replaces the numbers in
`followups.d/2988-p2-pdf-writer-dominates-export.md`.

## 1. Bottom line

- **On the large deck, 73% of the export is fit grace, not the PDF.** `lib/components/legal/legal.gallery.md --size
  square` now renders 125 pages from 40 slides. Its export takes 174 s warm. 127 s of that is 31 trial renders by fit
  grace (`lib/cli/fit-grace.js`), each a fresh `lattice.js` process with its own browser. 29 of them re-check, one at
  a time, a slide the engine split. All 31 produce one line of advice: "slide 32 still clips under every claim".
- **Writing the PDF bytes is under 1 s on both decks.** The follow-up's "PDF writer" was the whole compose step. Inside
  it, **capture** (the slide camera photographing each slide) is 80% to 90% of the time: 290 ms to 400 ms a slide.
- **Cold and warm differ by 6% to 8%.** The CLI keeps no cache of its own, so cold is only the OS page cache. Nothing
  in the profile is a cold-start cost worth fixing on its own.
- **Recommended part 2, in order:** batch fit grace's trial renders (saves about 110 s on the large deck, no PDF byte
  changes), then move the camera's PNG encode off the critical path (about 10 s, no byte changes). Two more fixes would
  change bytes, and each needs the owner's sign-off.

## 2. How it was measured

`node tools/pdf-profile.mjs <deck>` (added in this change) runs `lattice.js` as a user does, one fresh process per
run, with `tools/lib/pdf-profile-hook.cjs` loaded by `node -r`. The hook wraps what the CLI already calls and changes
no product code:

| Phase | Where it is measured |
|---|---|
| before compose | process start to `printVectorPdf` (node boot, browser launch, render, fit, auto-split, **fit grace**) |
| grace | each synchronous child process that fit grace starts (`spawnSync`, its `.fit-grace-*` trial deck) |
| compose setup | the compose's Node wall time minus the in-page time: bundle load, wasm, result transfer |
| read · fonts+images · capture · write | `composeDeckPdf`'s own `onProgress` phase changes, in the page: `fonts`, `photo`, `write` |
| close | the real `closeBrowser` |

**Cold** runs drop the page cache first (`sync; echo 3 > /proc/sys/vm/drop_caches`) and are followed by one unrecorded
run. **Warm** runs come after that. Medians of 3 cold and 5 warm runs; the grace-off rows are 3 warm runs with
`LATTICE_FIT_GRACE=off`. Machine: the cloud sandbox, 4 cores, Node 22, Chrome from puppeteer 26. Wall-clock numbers
are this machine's; the ratios are the finding.

The CPU profiles used `--cpu <file> --names`: a Chrome DevTools Protocol (CDP) profile of the page across the compose, with the writer
bundle built unminified (`tools/build-pdf-compose.js` `bundle({ minify: false })`) so functions keep their names.
Timings come from the shipped minified bundle.

## 3. The numbers

Seconds, median.

| Deck | Run | Total | Grace | Before compose | Compose setup | Read | Fonts + images | **Capture** | Write | Close |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| small, 9 pages | cold | 6.62 | 0 | 2.34 | 0.34 | 0.14 | 0.14 | **3.03** | 0.09 | 0.08 |
| small, 9 pages | warm | 6.21 | 0 | 1.85 | 0.37 | 0.14 | 0.14 | **3.29** | 0.12 | 0.10 |
| large, 125 pages | cold | 188.74 | ≈127 | 141.10 | 0.51 | 3.28 | 0.44 | **41.89** | 0.67 | 0.11 |
| large, 125 pages | warm | 174.09 | 127.4 | 128.54 | 0.46 | 3.29 | 0.34 | **37.58** | 0.46 | 0.11 |
| large, grace off | warm | 47.15 | 0 | 5.56 | 0.40 | 3.49 | 0.34 | **36.59** | 0.41 | 0.09 |

Small is `examples/read-along-captions.md`; large is `lib/components/legal/legal.gallery.md --size square`. Spread:
small warm 5.39 s to 6.43 s, large warm 166 s to 179 s. The grace column for the cold rows was not timed per run; it
is the warm run's figure, and the difference sits in "before compose".

**Fit grace on the large deck**, one timed run: 31 trials, 127.4 s in all, 4.0 s median each:

| Trial | Count | Seconds |
|---|---:|---:|
| the deck at `fit: report`, to find candidates (the engine split slides, so pages no longer map to slides) | 1 | 6.0 |
| each candidate alone, at the deck's own `fit:` level | 29 | 117.7 |
| the remaining clipping slides under `claim-quiet` and `claim-hero`, joined into one deck | 1 | 3.6 |

**Inside capture**, from the large deck's CPU profile (49.3 s sampled across the compose):

| Bucket | Seconds | Share | Per slide |
|---|---:|---:|---:|
| `(program)`: native work the profiler cannot name, mostly Blink decoding and drawing the slide's SVG `foreignObject` | 18.9 | 38% | 151 ms |
| the PNG row filter in lastra's `encodePng` (`docs/src/lib/lastra/dist/index.mjs`) | 9.8 | 20% | 79 ms |
| the camera's own JavaScript (`lib/core/slide-camera.mjs`: `captureSlideCanvas`, serializing, `pseudoElementFamilies`) | 9.2 | 19% | 73 ms |
| `elementsFromPoint`, the reader's paint-over checks (the read phase, not capture) | 2.5 | 5% | 20 ms |
| idle (CDP round trips and waits) | 3.5 | 7% | |

On the small deck the same buckets read 35% native, 16% camera JavaScript and 10% PNG filter. The large deck's
square slides are 1080 by 1080 px, which costs the filter more per slide.

**Small costs worth noting, not worth a PR alone:** `loadPuppeteer` runs `npm root -g` on every export, about 65 ms
(`lattice.js` `loadPuppeteer`), even when the project's own puppeteer resolves first. Browser launch is 0.17 s to
0.26 s; each page load is 0.3 s to 0.5 s (5 on the large deck, 1 on the small).

## 4. What the old follow-up got wrong

`followups.d/2988-p2-pdf-writer-dominates-export.md` measured 54.5 s of 64 s in "the PDF writer" on the same gallery
at 40 pages. The writer then meant all of `composePdfInPage`. Today that step is 41 s of the large deck's 47 s with
grace off, so the compose still dominates when grace is off. But the time goes to capture, not to writing: the write
phase is 0.4 s for 125 pages. A fix aimed at the writer's PDF code would find nothing to save. The follow-up is retired
in this change; part 2 below replaces it.

## 5. Part 2: the plan

Ranked by seconds saved on the large deck, then by risk. Each fix is its own PR (HARD RULE #17). Each proves its claim
with `node tools/pdf-profile.mjs` before and after, on both decks, and a new row in `npm run bench -- --cli` that is
blessed in the same PR (HARD RULE #19). The new row is the large deck: no current bench row splits a deck enough to
start fit grace.

| # | Fix | Saves (large · small) | Changes PDF bytes? | Where | Gate |
|---|---|---|---|---|---|
| A | **Batch fit grace's alone checks.** Join the 29 one-slide re-checks into one trial deck, the way the claim trials are already joined (`standalone()` gives each slide its running state as a spot record). One render, then split the verdict by page. | about 110 s · 0 | **No.** Grace only prints advice | `lib/cli/fit-grace.js` | one `checker`; the advice text identical on the legal gallery and in `test/unit/cli/fit-grace.test.js` and `test/integration/export/fit-grace.test.js`; a test that a joined trial names the same slide as the alone trial when one slide's split changes the page count |
| B | **Encode the CLI's photos off the critical path.** The Studio already sets `photoLookahead` and encodes in a worker pool (`docs/src/components/studio/export/deck-export.js`), so capture overlaps compression. The CLI sets neither. Give the CLI page the same lookahead with a worker encoder | up to 10 s · up to 0.4 s | **No**, if the encoder is the same code: same filter, same deflate | `lib/export/cli-camera.js`, `lib/core/canvas-encode.mjs` | the trio (`lib/core`); `tools/pdf-writer-parity.mjs` and a byte compare of both decks, light and dark |
| C | **A faster PNG row filter.** The filter closure is 79 ms a slide. Most photos are flat color (`pngIsFlat`); a filter chosen per image, or the browser's native encoder for flat photos, would cut most of it | about 8 s · 0.3 s | **Yes**: a different filter makes different PNG bytes, though the pixels stay the same | lastra `encodePng`, `lib/core/canvas-encode.mjs` | the trio; pixel-identical pages proven by `tools/pdf-writer-parity.mjs`; the owner's sign-off on dark and light renders |
| D | **Cut the camera's native draw.** 151 ms a slide goes to decoding and drawing the slide's SVG. Candidates: skip the second serialization when the slide holds no web fonts, or draw a slide with no photo content as a flat fill | unknown until a spike · unknown | **Yes** | `lib/core/slide-camera.mjs` | a spike first; then the trio and the owner's sign-off |

**Not recommended:** replacing the camera with Chrome's own screenshot in the CLI. It would be fast, but the camera
runs the same code in the Studio and the CLI so a slide is the same pixels from either host (`lib/export/cli-camera.js`
header). A native screenshot would break that.

**Fix A shipped (2026-12-22, branch `perf/fit-grace-batch`).** The candidates that carry no running state render as
one trial deck; the fit report gained an `authored` page-to-slide map so pages map back to trials. On the large deck,
grace went from 31 trial renders (127 s) to 3 (15.1 s), and the export from 174.9 s to 57.8 s, one run each. The advice
and the PDF bytes are identical to `main`'s. A slide that carries running state or brings its own `<style>` still
renders alone. **The owner's call (2026-12-22, question 34 on #4471, event `4b8cded5`): "Count test now".** A test that counts the
trial renders guards the path on any machine; the timed bench row is saved later, on a machine of the class that blessed
the baseline, because a bless restamps the whole baseline with the blessing machine (`engineering/workflow/performance.md`
§Performance). The same holds for fixes B to D until that row exists.

**Order and cost.** A first: it is the largest saving, the smallest change, and it changes no exported bytes, so it
needs no owner sign-off. B next, for the same reason. C and D wait until A and B have landed and been measured, because
both need the owner's sign-off on renders. A and B together take the large deck from about 174 s to about 50 s.

## 6. Reproduce

```sh
npm run build
node tools/pdf-profile.mjs examples/read-along-captions.md --cold 3 --runs 5
node tools/pdf-profile.mjs lib/components/legal/legal.gallery.md --cold 3 --runs 5 -- --size square
LATTICE_FIT_GRACE=off node tools/pdf-profile.mjs lib/components/legal/legal.gallery.md --runs 3 -- --size square
node tools/pdf-profile.mjs lib/components/legal/legal.gallery.md --runs 1 --cpu .scratch/large.cpuprofile --names -- --size square
```

Cold runs need root to write `/proc/sys/vm/drop_caches`; without it the tool skips them and says so.
