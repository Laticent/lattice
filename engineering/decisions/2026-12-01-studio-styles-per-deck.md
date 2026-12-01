---
status: proposed
summary: The whole stylesheet costs a phone about 0.8 s on a first Studio visit (measured with the #3644 harness). The October style loader does not get that back - on a phone CPU it is level on typical decks and 0.5 to 1.8 s slower on heavy ones, even when handed the deck's exact modules - because its floor is 342 KB (46 modules, two thirds of it charts, table reflow and KaTeX that few decks use) and heavy decks fall back to floor-then-whole. Recommended - keep the October model (one manifest, the rendered-HTML scan, the loader), shrink the floor to a true base by splitting the generated chart styles per kind and gating table reflow and KaTeX on their own markers, start the deck's set from its source before the first render, restore the restyle hook, and then adopt the loader in the Studio, newcomer bake included. Four PRs, plan-gated.
---

# Per-deck styles in the Studio, measured on a phone CPU

⚡ optimization desk, 2026-12-01. Asked by the owner through the command center (events `4c49e41e`, and the note that the
October work comes first). **Docs and measurements only: no product code.** The one tooling change is `--cpu N` on
`docs/scripts/style-loader-bench.mjs`.

## 1. The answer

**Yes, the stylesheet matters for startup, on a phone.** Served a stylesheet cut to what the welcome deck uses, the
Studio's first slide is clear **0.80 s sooner on a phone profile** and 0.21 s sooner on desktop (§3.1).

**The October loader cannot collect that today.** It is the right model, and the owner's sustainable design is what it already
is: one finite manifest, a scan of the rendered HTML, a base plus the deck's modules (§2). But its base, the "floor", is 342 KB
of the sheet's 1,213 KB. Heavy decks cross its 55% line and fetch the floor and then the whole sheet. And on a slow CPU the
second render costs more than the saved parsing (§3.3). The fix is to shrink the base, not to build a new system.

**What changed since October** (`2026-10-18-on-demand-styles.md` §11):

| | October | Now |
|---|---|---|
| `lattice-min.css` | 936 KiB, 116 KB gzip | 1,213 KiB, 153 KB gzip |
| Style modules | 187 | 204 |
| CPU in the timing runs | unthrottled only | **4× slowdown added** (phone profile) |
| The loader on the Studio | not wired | still not wired: `/studio/?styles=modules` loads the whole sheet (measured, §3.1) |
| The newcomer bake | carries the whole sheet | still does: `studio-newcomer/light.json`'s `write.css` is 1.43 MB |

## 2. The model, and what already exists

The owner asked for a finite, cache-forever module set, a base everyone gets, the deck's own set before first paint, and the
rest on demand. **That is the October design** (rulings of 2026-10-18), and most of it is built:

| Piece | Where | State |
|---|---|---|
| One ordered manifest of modules (the cascade stays `lattice.css` order, no `@layer`, #26) | `dist/styles-min/manifest.json`, 204 modules | built |
| Which modules a rendered document needs | `lib/core/style-needs-scan.mjs` (one copy, shared with the audit) | built; audit 296/296 decks, 0 misses |
| A guess from the Markdown before rendering | `lib/core/style-markdown-scan.mjs`, `&predict=source` | built, opt-in; 49% of decks exact with `implies` |
| The browser loader: floor, then the scan, then grow | `docs/src/lib/style-loader.ts` (`?styles=modules|floor|bundle`) | built, Playground only, opt-in |
| The always-needed set | `needs.json` `floor` (46 modules) and `floor.css` (427 KB raw) | built, **too big** (§3.4) |
| A per-file prune for frozen exports | `lib/export/player-prune.js` | shipping (the HTML player) |
| The live-frame gate | `tools/style-loader-gate.mjs` | built; 0 static diffs on 296 decks |
| A hook to recompose the sheet without re-rendering | `render().restyle()`, 30 to 70 ms | built, then removed for byte room (followup 2794-p5) |

**Why the Studio does not use the loader:** the bridge turns it on only for `?styles=` on the Playground route, and the Studio
never passes it. Followup 2794-p2 deferred adoption until the Playground default was settled (2794-p3), and the inversion
review found the bake carries the whole sheet, so newcomers never benefit. Both still hold.

**Tiers, as the owner described them, mapped onto the pieces:**

1. **Base:** what every deck needs (tokens, scaffold, elements). Today's floor is that plus 95%-common modules; §3.4 shows it
   should be the base alone.
2. **Deck set:** the deck's modules, named from its source (`scanMarkdown` plus front matter) and fetched in parallel with the
   engine, before the first render. The rendered-HTML scan stays as the correctness check: a miss grows the sheet through
   `restyle()`, not a second render.
3. **On demand:** a layout the author adds mid-edit loads its module on insert (picker and hover can preload it).
4. **Idle:** the 4 s backstop that loads the whole sheet stays, so an offline or long-lived tab is always complete. A
   most-used list for idle preload is not needed once the whole sheet arrives at idle.

## 3. Measurements

All runs: this repository's `npm run build` and docs build at main `0db2a0ac` (2026-11-30), Chromium (Playwright's build),
loopback over HTTP/2 with TLS and brotli. **Phone** = 390×844 touch, 4× CPU slowdown, cable (5 Mbit/s, 28 ms). **Desktop**
= 1440×900, no throttling. Medians. Linux engines only; no real iPhone (followup 2780-p7).

### 3.1 The Studio, full sheet vs a deck-cut sheet (the #3644 harness)

`docs/scripts/startup-bench.mjs`, two copies of one build served side by side, arms alternated, welcome deck, cold, 12 runs
each. The second copy's `themes/lattice.css` and newcomer bake (`write.css`, light and dark) were cut with the shipped kernel
(`player-prune.js`) against the live preview frame: 91 of 5,805 rules, 64 KB. The first screen is pixel-identical. This is an
**upper bound**: one deck's exact rules, no loader overhead.

| p50 seconds (95% CI) | full | deck-cut | change |
|---|---|---|---|
| Phone: dom | 4.64 (4.34–4.81) | 3.91 (3.71–3.98) | −0.73 |
| Phone: slide clear | 5.52 (5.22–5.70) | 4.72 (4.54–4.84) | **−0.80 (−14%)** |
| Phone: workspace usable | 5.58 (5.45–5.79) | 4.78 (4.60–4.95) | −0.80 |
| Phone: long tasks before ready | 2,752 ms | 2,088 ms | −664 ms |
| Desktop: slide clear | 1.57 (1.52–1.66) | 1.36 (1.27–1.42) | −0.21 |
| Desktop: workspace usable | 1.60 | 1.44 | −0.16 |

### 3.2 Where it goes: one page, traced

Chromium trace of the CLI's plain HTML export, full layout sheet vs the same page with that sheet cut by the shipped kernel (the
font sheet is identical in both arms), 15 alternating runs per arm:

| ms, full → cut | CSS parse | style recalc | layout | first paint |
|---|---|---|---|---|
| `portrait-roadmap` (226 of 5,816 rules), phone | 210 → 42 | 99 → 72 | 282 → 182 | 884 → 408 |
| `portrait-roadmap`, desktop | 44 → 9 | 21 → 14 | 53 → 37 | 200 → 108 |
| `data-viz-gallery` (700 of 5,815 rules), phone | 221 → 55 | 568 → 241 | 894 → 818 | 952 → 608 |
| `data-viz-gallery`, desktop | 45 → 12 | 59 → 41 | 376 → 277 | 464 → 204 |

On top of the browser's own parse, the engine scales with the sheet: October's profile found stylesheet composition at 112 ms
and the `remoteCssRefs` tokenizer at 127 ms on desktop (§11 there). Those are CPU work, so a phone pays them four times.
That is why October's unthrottled runs showed the loader level, and why the phone shows the gap.

### 3.3 The October loader on a phone CPU

`style-loader-bench.mjs --cpu 4 --throttle cable` (phone) and unthrottled (desktop), 5 runs, first slide styled, cold / warm.
`+oracle` hands the loader the deck's exact modules before the first render: the ceiling for any guess from the source.

| Phone, cold ms (warm) | full | modules | floor | bundle | floor+oracle | bundle+oracle |
|---|---|---|---|---|---|---|
| `focus` (14 slides) | 6128 (3491) | 5906 (3168) | 5900 (3103) | 5925 (3147) | 5954 (3365) | 6042 (3343) |
| `portrait-roadmap` | 6384 (3561) | 6551 (4233) | 6230 (3355) | 6276 (3410) | 6472 (3601) | 6365 (3381) |
| `data-viz-gallery` | 7924 (4473) | 8462 (5159) | 8524 (4995) | 8483 (5138) | 9253 (5869) | 8929 (5642) |
| `gallery` (120 slides) | 9736 (5899) | 11029 (7362) | 10874 (7128) | 11574 (7576) | 11234 (7637) | 11196 (7207) |

The `+oracle` columns ran in a second session with its own `full` arm (6311, 6680, 7918 and 10183 ms cold), so compare each
oracle cell with that run's `full`: `focus` −270 to −360 ms, `portrait-roadmap` −210 to −320, `data-viz-gallery` +1,010 to
+1,340, `gallery` +1,010 to +1,050.

| Desktop, cold ms (warm) | full | modules | floor | bundle |
|---|---|---|---|---|
| `focus` | 1311 (1046) | 1181 (956) | 1155 (1022) | 1186 (1001) |
| `portrait-roadmap` | 1231 (1190) | 1237 (1147) | 1185 (1139) | 1169 (1058) |
| `data-viz-gallery` | 1575 (1264) | 1788 (1448) | 1822 (1510) | 1828 (1595) |
| `gallery` | 2096 (1588) | 2311 (1882) | 2276 (1941) | 2310 (1941) |

Bytes on the wire: full 124 KB; `focus` 68 to 71 KB; `data-viz-gallery` and `gallery` **181 to 199 KB**, because past 55% of
the sheet the loader fetches the floor and then the whole file.

**Read:** on a phone the loader is level on typical decks (−4% at best) and 7 to 19% slower on heavy ones, and a perfect guess
moves typical decks by only 0.2 to 0.4 s. The 0.8 s of §3.1 is out of reach while the floor itself is 342 KB.

### 3.4 Why the floor is big

`needs.json`'s floor is 46 modules, 342 KB of the 1,213 KB sheet (`floor.css`, 427 KB raw with the palette). Three modules are
two thirds of it:

| Module | KB | Why it is in the floor |
|---|---|---|
| `tail:chart-family.styles.generated` | 129 | one module for every chart kind and finish; the scan names it for almost every deck |
| `tail:base.table-reflow` | 74 | keyed on markup most decks carry |
| `katex` | 22 | in the 95%-common list |
| the other 43 | 117 | tokens, scaffold, elements, treatments, focus, stage |

A base of the other 43 modules is about 117 KB, and the welcome deck's real need was 64 KB. **Splitting the chart styles per
kind (and finish), and keying table reflow and KaTeX on their own markers, is what turns the loader's floor into a base.**
That is the command center's item B, and it is the first slice below.

### 3.5 Not measured here

- Chunked assembly (modules clustered by co-usage). The floor result says the base, not the request count, is the cost
  (October: request strategies differ by under 5%), so clustering waits until the base is small.
- A mid-edit "add a layout" flash test, and warm runs on the harness. Both belong to slice 3, where the Studio runs the loader.
- The returning-author deck (`saved40`), WebKit timing, a real iPhone (2780-p7).

## 4. Tools, and what we reuse instead (#15)

| Tool | What it would buy | Instead |
|---|---|---|
| Lightning CSS | a faster minifier and transforms | `tools/minify-css.js` already minifies; parse cost is rules, not bytes |
| Vite / Rollup CSS code-splitting | CSS per JS import | our CSS follows deck content, not imports; the manifest is the split |
| PurgeCSS / UnCSS | unused-rule removal per page at build time | `player-prune.js` already does this from the real DOM, for frozen exports |
| beasties (critical CSS) | inline the above-the-fold rules of a static page | the deck set is per document and known from its source; the bake is where to inline it |

None of them knows which modules a slide deck needs. That is our scanner's job, and it is built and gated.

## 5. Risks

- **Palettes and tokens:** a palette sheet is separate today and stays whole; tokens live in the base.
- **Finishes and charts:** the split must keep every finish's rules reachable from the chart markup; the gate (296 decks,
  screen, print, dark) is the check, and it must run on the split.
- **Mermaid and math:** Mermaid styles its own SVG; KaTeX keys on `.katex`, which the scan sees.
- **Exports:** unchanged. The CLI, PDF, PPTX and player keep the whole sheet or their own prune (October ruling: one manifest,
  two modes).
- **Plugins:** plugin styles join the manifest as modules (bundle note Phase 6, owner D6 = yes).
- **Offline and the service worker:** the 4 s backstop loads the whole sheet, and the worker caches it, so an offline or
  long-lived tab is always complete.
- **A miss:** a module the source scan does not name costs a grow. With `restyle()` that is 30 to 70 ms; without it, a second render.

## 6. Recommendation and slice plan

Keep the October design; fix its base; then adopt it in the Studio. Four PRs, so this goes through the 🗺️ plan gate:

| Slice | What | Gate | Expected |
|---|---|---|---|
| 1. Split the base | chart-family styles per kind and finish; table reflow and KaTeX keyed on their markers; floor regenerated | style-needs audit and the live-frame gate, 296 decks | floor 342 → ~117 KB |
| 2. `restyle()` back | the hook from 2794-p5; needs ~70 bytes of engine JS under `getting-started`'s ceiling (owner's call) | the restyle test, route budget | a miss costs 30–70 ms, not a render |
| 3. The Studio adopts the loader | deck set from the source before the first render; the newcomer bake carries base plus deck set; live-frame gate on the Studio frame | the gate on the Studio, harness phone and desktop, a mid-edit flash test | toward −0.8 s phone, −0.2 s desktop on a first visit |
| 4. Default on | the Playground and Studio default, 2794-p3's checks, a real iPhone | tier 2 | the same, for every visitor |

**Expected gain:** up to 0.8 s on a phone's first Studio visit and 0.2 s on desktop, which is the measured upper bound of §3.1.
Slice 1 alone helps every surface that loads the floor; slice 3 is where the Studio collects it.
