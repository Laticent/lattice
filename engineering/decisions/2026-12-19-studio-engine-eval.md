---
status: shipped
summary: >
  The engine's module evaluation at Studio boot (task 3 of the studio-lighthouse note), named with a source-mapped
  build. In the attribution run, 62 ms of the engine's 190 ms evaluation at 4x CPU was one line in the sparks plugin: an Intl.NumberFormat built
  at import, whose first construction loads locale data. Next came qrcode, evaluated at import through the wifi
  transform (about 8 ms). The rest is V8 compiling about 60 modules on first call. Both hot spots now run on first use.
  Engine evaluation drops from 293 to 217 ms (median of 5, alternated, the arms barely overlap). Lighthouse mobile
  /studio/ shows no regression and cannot resolve a cut this size. A new boot tier in the bench gates the work counts:
  modules loaded at import in Node, 540 to 482, and Intl formatters built at import, 1 to 0. The transformer registry was
  measured too (22 ms, about 8 ms of it transforms a deck may not use) and stays at import: deferring it moves the
  cost into the first slide, and loading each transform on demand needs a second copy of their selectors.
---

# The engine's module evaluation at Studio boot (2026-12-19)

The engine slice of the studio-lighthouse plan (`2026-12-19-studio-lighthouse.md`, PR #4374). That note's task 3 is a
279 ms long task at about 1.05 s on mobile `/studio/`, where 49% of the samples sit in `esm/chunk-PKNSHWOU.js`, a
1.1 KB esbuild shim. This note names what that time is and removes the part that should never have run at boot.

## How it was measured

- **Build:** this repo's `npm run build` and `cd docs && npm run build`, base `main` at `b8479a44`.
- **Names:** the ESM engine rebuilt with source maps (`ESM_OPTIONS` from `tools/build-playground.js`, plus
  `sourcemap: true`) and swapped into a copy of the docs build. Never committed.
- **Attribution:** Playwright, 390x844, 4x CPU (`Emulation.setCPUThrottlingRate`), a `longtask` observer, and a CPU
  profile at 200 µs sampling, split into busy runs and mapped through the source maps.
- **A/B:** `docs/scripts/serve-h2.mjs` for base and head, alternated with the order flipped each round, 5 runs each.
  The instrument is the CPU time under `esm/engine.js`'s top-level frame in the boot task.
- **Lighthouse:** 13.6 from `docs/node_modules`, the `docs/lighthouserc.mobile.cjs` settings, Chromium trusting the
  server's certificate, 5 runs each, alternated.

## What the time is

The shim's "self" time is not the shim. It is the `__commonJS` wrapper calling each bundled CommonJS module for the
first time, and V8 bills compiling that module to the caller's frame. That is about 85 ms, spread across about 60
modules, with no single module above a few milliseconds.

Two items stood out of that tail:

| Module | Cost at 4x CPU | Why it ran at boot |
|---|---|---|
| `lib/plugins/sparks/sparks.inline.js` | 62 ms (self time at its top level) | `new Intl.NumberFormat(...)` at import, for the spoken label of a spark whose values are below 1. The first construction loads locale data: about 35 ms at 4x on a fresh page |
| `qrcode`, through `lib/components/connect/_qr-card/qr.js` | about 8 ms | `require('qrcode')` at import; the wifi and contact transforms load `qr.js`, and the transformer registry loads them |

## What changed

- **`sparks.inline.js`** builds the format the first time a label needs it (`small ??= new Intl.NumberFormat(...)`).
  A deck with no fractional spark never builds one.
- **`qr.js`** requires `qrcode` the first time a code is encoded. A missing `qrcode` still degrades to an empty string.

Both changes keep each function's output the same; only the moment the work happens moves.

## Results

| Instrument | Base | Head |
|---|---|---|
| Engine evaluation at boot, CPU profile, 4x (median of 5) | 293 ms (250 to 318) | 217 ms (211 to 248) |
| Preview runtime evaluation in the frame (median of 5) | 206 ms | 194 ms |
| `npm run bench` boot tier: modules loaded at import, ESM and CommonJS (Node) | 540 | 482 |
| `npm run bench` boot tier: Intl formatters built at import | 1 | 0 |
| Node import time, before the load hook was added (median of 5, a noisy box) | 197 ms | 173 to 181 ms |
| Lighthouse mobile `/studio/` perf (median of 5) | 70 | 70 |
| Lighthouse TBT | 2,250 ms | 2,319 ms |
| Lighthouse FCP / LCP | 1.36 s | 1.36 s |
| Lighthouse Speed Index | 3.81 s | 3.77 s |

The 293 ms and 217 ms are the A/B on the shipped (minified) builds; the 190 ms in the table above is the single
source-mapped run used to name the modules. Node's module count includes `qrcode`'s server build and its `pngjs`
(58 = 35 `qrcode` + 22 `pngjs` + 1 `dijkstrajs`); the browser bundle maps `qrcode` to its browser build, which has no
`pngjs`, so a page drops fewer modules than Node does. The engine figure is the slice's own instrument, and its arms
barely overlap: every head run but one is below every
base run. Lighthouse cannot resolve it: 76 ms is about 3% of this machine's TBT, and the run-to-run spread is about
±7%. Lighthouse is the no-regression check here. The four slices of the plan together are what should move it.

## The bench row (HARD RULE #19)

The render tiers import the engine once, and the CLI tier's cold rows time node's boot plus a render. Neither sees
module evaluation on its own. `test/benchmark/engine-boot-timer.mjs` loads `lib/playground/index.js` in a fresh process,
and `bootTier` in `engine-bench.mjs` runs it 5 times. It gates on two counts that are the same on every machine:
modules loaded at import (a `module.registerHooks` load hook, so ES modules count too) and Intl formatters built at
import. More of either is a regression; the time is the cost
record. The baseline adds only this row: a full `bench:bless` on this box re-stamped unrelated render timings with
noise (the 348-slide stress row read 359.71 ms against its blessed 316.61 ms), so those rows keep `main`'s values.

On this sandbox `bench:check` exits 1 on `main` and on this branch alike, on Lente's `facts · all cold (p50) · 100 slides` row (6.7 to
7.8 ms against its 5.0 ms budget). That predates this change and is logged in `followups.d/`, filed with this PR. On
another sandbox the checker saw css-check sheet-count drift set the exit code instead (`169 sheets` missing, `171
sheets` new); this change touches no CSS.

## Exported bytes

`dist/lattice-runtime-min.js`, which exports embed, changes: 1,654,611 to 1,654,667 bytes. What it draws does not.
`examples/inline-sparks.md` and `examples/qr-cards.md`, rendered light and dark on base and head: all 34 slide PNGs
and all 4 PDFs are byte-identical. The renders go to the owner for sign-off before the merge ask (CLAUDE.md, Export
changes STOP).

## The transformer registry: measured, not deferred

Plan v3 asked to put the transformer registry (`lib/transformers/registry.js`) on first use as well, if that design is
right for the engine. It is not, for two reasons, and the size is not one of them.

**What it costs.** With `qrcode` gone, the registry's subtree is 22 ms of the engine's boot evaluation (4x CPU,
source-mapped head build, mean of 3 runs). About 15 ms of that is transforms every deck needs: `chart-family` 5 ms,
`label-set-key` 2.9 ms, `inline-run` 1.2 ms, `coda`, `figure-caption`, the code fences, and compile. About 8 ms is
transforms a given deck may not use: `logo-marks`, `contact`, `image-adaptive`, `masthead-lift`, `premise`, `focus`,
`wifi`, `team-profile`, `scene`, `collage`, `compare-code`, `gift-card`, `video`, `qr-general`, `cycle` and
`topic-track`, each under 1 ms.

**Why the whole registry stays at import.** `applyAllToHtml` runs every transform on every render, and the Studio's
first render follows the engine's import at once. Loading the registry on first use moves its 22 ms into the first
slide's task (task 1 of the measurement note) and takes nothing off the boot path.

**Why each transform does not load on demand.** To load a transform only when the HTML holds its section, the
registry needs each transform's selector without loading the transform. Four of those selectors are computed from other
modules' lists (`engine.SPLIT_LAYOUTS`, `frame.CHART_LAYOUTS`, the `SERVED` lists of `label-set-key` and `inline-run`),
four apply to every section, and the runtime (`markPluginsOff`) and `tools/check-ownership.js` read the full list. A
copy of the selectors in the registry would be a second source of truth for which slides each transform owns, on every
render path (HARD RULE #1), and a generated copy would add a build step and a gate. Either way the ceiling is about
8 ms at 4x, about 2 ms on a desktop. If the transforms grow heavy at import, the right fix is inside each heavy
transform: build its tables on first use, as this change does for sparks and QR.

## Not measured

- A real phone, WebKit, the owner's machine.
