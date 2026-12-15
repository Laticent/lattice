---
status: in-progress
summary: >
  A measured damage assessment of duplication, complexity, coupling and cycles on main 116ac37, after the owner
  asked for one (command center event 5c1dbf2a). Duplicate clones grew 93 → 470 because the code grew 8.8x;
  the share of duplicated lines fell from 2.77% to 1.57%. Complexity did get worse: functions at 15 or more went
  from 4.4% to 6.7% of all functions, 66 → 943. Nothing caught it because no gate ever ran these checks:
  quality:check started as an advisory report, and only dead code got a hook. The Studio and the docs site
  (269k lines) are outside every scan, and they hold 12 import cycles. Removing the duplication saves about 1%
  of bundle bytes and heap. It is a maintenance and correctness lever, not the main lever on load time.
---

# DRY damage assessment (2026-12-13)

The owner, via the command center (event 5c1dbf2a): "i need a desk to do damage assessment. craft a plan to
consolidate and create utilities and shared spine and shared components, etc to minimize duplication. We want
to be 100% DRY [...] i want to also understand potential savings in terms of bundle size, memory footprint and
performance [...] i also want guards in place to ensure we continue to hold the line on DRY and prevent things
like circular dependencies, tight coupling and low cohesion."

This note is Phase 1, the assessment. Phase 2, the plan, is the 🗺️ card on this PR.

**Surface.** All numbers come from this repo's own `npm ci` and `npm run build` (both exit 0), plus
`cd docs && npm ci && npm run build` (exit 0) for the Studio and site bundles, on main `116ac37`. That
commit includes [#4143](https://github.com/Laticent/lattice/pull/4143), which skips the vendored bundles.
The method scripts are attached to this PR in a comment; slice S0 turns them into `npm run quality` rows.

## 1. The numbers on main

`npm run quality:check` reproduces the ⚡ Optimize Desk's numbers exactly: 1 cycle, 470 clones (1.57%),
943 functions at complexity 15 or more, worst 185. The gated scan only reads `.js` files in `lib/` and `tools/`.
To see the whole tree, I ran jscpd with the same thresholds (50 tokens, 5 lines) over JS, TS, TSX and CSS in
`lib/`, `tools/`, `test/`, `docs/src/`, `docs/scripts/`, `desktop/scripts/` and `lattice.js`. That finds
2,767 clones in 1.17M lines (2.28%).

| Area | Ships to users | Clones touching it | Duplicated lines | Lines | Dup % | Complexity ≥ 15 (worst) |
|---|---|---|---|---|---|---|
| `lib/plugins` | engine | 128 | 2,168 | 63,259 | 3.4 | 122 (185 `checkOneToOne`) |
| `lib/core` | engine | 90 | 1,661 | 81,789 | 2.0 | 241 (173 `readSlideInner`) |
| `lib/components` (JS + CSS) | engine | 116 | 1,638 | 22,946 | 7.1 | — |
| `lib/authoring` | engine | 26 | 403 | 20,627 | 2.0 | 56 (61) |
| `lib/export` | engine | 19 | 810 | 14,476 | 5.6 | 32 (58) |
| `lib/runtime` | engine | 9 | 194 | 7,631 | 2.5 | 24 (63) |
| `lib/engine` | engine | 3 | 25 | 3,871 | 0.7 | — |
| other `lib/` (incl. `lib/base` CSS) + `lattice.js` | engine, CLI | 131 | 2,210 | 57,490 | 3.8 | 123 |
| `docs/src` Studio | Studio | 112 | 2,044 | 120,280 | 1.7 | not scanned |
| `docs/src` site | docs site | 125 | 2,222 | 148,989 | 1.5 | not scanned |
| `tools/`, `docs/scripts/`, `desktop/scripts/` | no | 369 | 7,228 | 163,590 | 4.4 | 345 (105) |
| tests (`test/`, `*.test.*`) | no | 1,809 | 31,803 | 463,023 | 6.9 | not scanned |

What users load holds about 6,100 removable duplicated lines in 327 file pairs. Tests hold 65% of all clones.

**Coupling and cohesion** (dependency-cruiser's graph of `lib/` and `tools/`). Cohesion is the share of a
folder's imports that stay inside it. Instability is out / (in + out).

| Area | Modules | Cohesion | Instability | Reading |
|---|---|---|---|---|
| `lib/core` | 378 | 0.94 | 0.03 | healthy: stable and self-contained |
| `lib/plugins` | 308 | 0.91 | 0.55 | healthy |
| `lib/export` | 52 | 0.23 | 0.75 | low cohesion: mostly reaches into core |
| `lib/authoring` | 44 | 0.21 | 0.77 | low cohesion; `lint-core.js` imports 107 modules (a rule registry, #7) |
| `lib/runtime` | 34 | 0.34 | 0.99 | an entry point; `index.js` imports 104 modules |
| `lib/engine` | 17 | 0.19 | 0.68 | a facade over core, as designed (#1) |

Boundary violations are 0. 32 `lib/` modules import more than 20 others.

**Cycles.** `lib/` and `tools/` have one: `relationship.js` ↔ `split-envelope.js`, with a fix in flight
at ⚡ Optimize. `docs/src` has **12 runtime cycle edges** (type-only imports excluded) that no scan sees, in
`studio-store` ↔ `deck-shelf-io`, `download` ↔ `download-ios`, `share-export` ↔ `narration-projection`,
`strip-actions/` (3), `tours/`, `code-packages/` (4), `lente/`, and `preview-draw-host`.

## 2. How it drifted, and why nothing caught it

I scored seven main commits with today's tools and settings, so the measuring stick is the same throughout:

| Main at | Lines scanned | Clones | Dup % | Functions | Complexity ≥ 15 | Share | Worst |
|---|---|---|---|---|---|---|---|
| 2026-07-06 (baseline, #767) | 40,604 | 95 | 2.77 | 1,487 | 66 | 4.4% | 45 |
| 2026-08-01 | 68,839 | 148 | 2.92 | 2,446 | 120 | 4.9% | 67 |
| 2026-09-01 | 120,002 | 196 | 2.07 | 3,552 | 188 | 5.3% | 67 |
| 2026-10-01 | 204,059 | 269 | 2.06 | 6,427 | 356 | 5.5% | 146 |
| 2026-11-01 | 266,302 | 391 | 1.66 | 9,469 | 589 | 6.2% | 151 |
| 2026-12-01 | 337,944 | 459 | 1.65 | 13,128 | 879 | 6.7% | 173 |
| 2026-12-13 | 357,568 | 470 | 1.57 | 14,104 | 943 | 6.7% | 185 |

- **Duplication grew with the code, not faster.** Clones went up 4.9x while the code grew 8.8x; the share fell.
  The fixed `duplicateClones` ceiling of 93 was set for a codebase one ninth this size.
- **Complexity is the real regression.** The share of over-complex functions rose by half, and the worst
  function quadrupled.
- **No single PR caused it.** Blaming each clone and each over-complex function to the PR that wrote most of
  its lines finds 501 contributing PRs. The top ten wrote 21% of the clones and 10% of the over-complex functions.
  The largest: #2424 (state-chart v2: 14 clones, 8 functions), #2830 (live narration: 21 clones),
  #2404 (one PDF writer: 16 functions), #2988 (fluid reflow: 16 functions), #3088 (chart redraw: 15 functions).
  By scope: charts (46 clones, 51 functions), Segno (29, 23), export (7, 36).

**Why no gate caught it: these checks were never wired.** None was turned off.

- #760 (2026-07-05) built `npm run quality` as "an on-demand diagnostic with an optional drift check, NOT a
  blocking CI gate" (`tools/quality-assessment.js`, header). No CI job or hook ever ran `quality:check`.
- #3334 (2026-11-20) gated dead code alone, in lefthook pre-push. Cycles, boundaries, duplication and
  complexity stayed ungated. With `tolerancePct: 0` and a July baseline, turning on the full check would have
  failed every push.
- Scope gaps: the scans read `lib/` and `tools/` JS only. They skip the Studio and the docs site (269k lines),
  `desktop/`, all CSS and all tests. `.jscpd.json` ignores `*.generated.js` but not `*.generated.mjs` or `.ts`.
  Biome's `noExcessiveCognitiveComplexity` is off.
- A pre-push hook alone would not have held the line: a `--no-verify` push or a push from another tool skips it.
  Only CI sees every PR.

## 3. Savings

Each estimate names its method (HARD RULE #19). "Removable" means one copy of each clone pair.

| Target | Today | Saving from consolidation | Kind | Method |
|---|---|---|---|---|
| Engine runtime (`lattice-runtime-min.js`) | 1,654 KB raw, 584 KB gz | ≈ 19 KB raw (1.2%), at most 7 KB gz | estimated | esbuild metafile bytes per module × that module's removable duplicated-line share |
| Studio first load (route budget) | 608 KB eager JS gz + 690 KB engine gz | at least 10 KB gz eager from engine modules that also ship in Astro chunks; about 1.7% from in-source duplication | lower bound measured; rest estimated | string fingerprints of each engine module found in the route's 182 eager chunks; jscpd line share |
| Lazy Studio chunks | export cores (`player-core` 259 KB gz, `player-fonts` 552 KB gz, `read-along-core` 148 KB gz, `layout-core` 105 KB gz) | 17 modules ship in 2 to 7 chunks, about 200 KB raw of extra copies. Segno's reader alone is in 11 chunks. | lower bound measured | fingerprints across `_astro/` and the engine ESM; S0 replaces this with a sourcemap count |
| Docs site routes | 145 to 167 KB eager gz | about 1.5% | estimated | jscpd line share |
| Engine heap | 17.6 MB to load, 35.9 MB after rendering `gallery.md` | at most 0.2 MB (1.2% of the load heap) | estimated | `--expose-gc` probe, `heap.js` |
| Render time | 650 ms for `gallery.md` in process | none expected: duplicate code does not run twice | estimated | the clones are copies of logic, not repeated work |
| Studio load time | — | proportional to the eager bytes above, so 1 to 2% | estimated | not measured; S0 adds a Playwright timing |

**What this means.** Consolidation pays in correctness and speed of change: a fix lands once, and two render
paths cannot drift (#1). It pays little in bytes. Most of the bundle is first-party feature code and data:
the world basemaps are 138 KB raw in the runtime, generated grammars about 50 KB, and the Segno, Trama and
Mosaico builds 245 KB. The one real byte lever in this lane is cross-chunk duplication, where the export cores
each embed their own copy of shared modules. Bundle composition belongs to ⚡ Optimize.

## 4. Exceptions: duplication with a well-founded reason

- **Export cores** (`*-core.generated`, `player-*.generated`). An exported deck must work offline as one file,
  so each core inlines what it needs. That is justified inside the exported file. It is not justified in the
  Studio's download, where the cores could share chunks.
- **Workers** (`pdf-export-worker`, `pdf-write-worker`, `segno-playground-worker`). Each worker is its own
  bundle, so shared code is copied in. That is justified when the worker is classic, not when it is an ES module
  worker that could import a shared chunk.
- **Generated code** (`*.generated.*`, Segno grammars, `css-ref`, `html-ref`, `flowchart-row`). Written by a
  generator and checked by `build:check`, so the generator is the single source. Exclude it from the ratchet.
- **Vendored bundles** (`lib/plugins/mermaid/vendor`). Third-party code we ship but do not write. Excluded since #4143.
- **Per-component CSS that the style loader fetches alone.** Each component sheet must stand alone when loaded
  on demand. Shared rules can move to `lib/base` partials only where the loader always loads that partial too.
- **Tests that spell out their setup.** A test should read on its own. Copied setup with no logic is fine;
  copied fixtures and helpers are not.
- **`lint-core.js` and `runtime/index.js` fan-out.** A rule registry (#7) and an entry point import much by
  design. Limit their fan-out separately instead of failing them on a module-wide limit.
