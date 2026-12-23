---
status: shipped
summary: A stylesheet cut to the deck makes a phone's first Studio visit about 0.8 s faster (the #3644 harness; an upper bound). The October style loader does not get that back on a phone CPU - level on typical decks, 0.5 to 1.8 s slower on heavy ones - for two reasons. Its second render is paid four times over on a slow CPU, and its floor is 335 KB, two thirds of it chart, table-reflow and KaTeX styles that the scan over-matches on every deck (a chart-finish class on every section, a cell-stage class, a body rule in KaTeX). Recommended - keep the October model; restore the restyle hook; re-key those three so the floor becomes a base of about 110 KB; start the deck's set from its source; then adopt the loader in the Studio, newcomer bake included. Four PRs, plan-gated. Outcome (2026-12-07, §7): slices 1 and 2 shipped; slice 3, built as a first-visit cut of the sheet, cleared the slide 0.12 s sooner (bar 0.3 s) and slowed the first tap 0.6 s, so the slices stopped and the loader stays opt-in.
---

# Per-deck styles in the Studio, measured on a phone CPU

⚡ optimization desk, 2026-12-01. Asked by the owner through the command center (events `4c49e41e`, and the note that the
October work comes first). **Docs and measurements only: no product code.** The one tooling change is `--cpu N` on
`docs/scripts/style-loader-bench.mjs`.

> **Owner's ruling (2026-12-01, command center event `686bfaac`): "A".** Go with the four-slice plan in §6 and the −0.3 s bar
> on the phone profile after slice 3; if it misses, the loader stays opt-in and the slices stop. Not covered: raising
> `getting-started`'s engine ceiling for `restyle()` (its own question when slice 2 starts), and the real-iPhone check before
> default-on stays required. One PR per slice, each carded.

## 1. The answer

**Yes, the stylesheet matters for startup, on a phone.** Served a stylesheet cut to what the welcome deck uses, the
Studio's first slide is clear **0.80 s sooner on a phone profile** and 0.21 s sooner on desktop (§3.1).

**The October loader cannot collect that today.** It is the right model, and the owner's sustainable design is what it already
is: one finite manifest, a scan of the rendered HTML, a base plus the deck's modules (§2). Two things stop it on a phone (§3.3).
**The second render:** a grown sheet costs a full re-render, and a slow CPU pays it four times over. On `gallery` the
per-module arm never fetched the whole sheet and was still 1.3 s slower. **The floor:** 335 KB of the sheet's 1,213 KB,
because the scan names three big modules for every deck (§3.4). Heavy decks then cross the loader's 55% line and fetch the
floor and the whole sheet. The fix is to restore the restyle hook and re-key those three modules, not to build a new system.

**What changed since October** (`2026-10-18-on-demand-styles.md` §11):

| | October | Now |
|---|---|---|
| `lattice-min.css` | 936 KiB, 116 KB gzip | 1,213 KiB, 153 KB gzip |
| Style modules | 187 | 204 |
| CPU in the timing runs | unthrottled only | **4× slowdown added** (phone profile) |
| The loader on the Studio | not wired | still not wired: `/studio/?styles=modules` loads the whole sheet and fetches no module (a request probe of the built Studio, both URLs: one 1,241 KB `palettes/lattice.css`, 0 module requests) |
| The newcomer bake | carries the whole sheet | still does: `studio-newcomer/light.json`'s `write.css` is 1.43 MB |

## 2. The model, and what already exists

The owner asked for a finite, cache-forever module set, a base everyone gets, the deck's own set before first paint, and the
rest on demand. **That is the October design** (rulings of 2026-10-18), and most of it is built:

| Piece | Where | State |
|---|---|---|
| One ordered manifest of modules (the cascade stays `lattice.css` order, no `@layer`, #26) | `dist/styles-min/manifest.json`, 204 modules | built |
| Which modules a rendered document needs | `lib/core/style-needs-scan.mjs` (one copy, shared with the audit) | built; audit 296/296 decks, 0 misses |
| A guess from the Markdown before rendering | `lib/core/style-markdown-scan.mjs`, `&predict=source` | built, opt-in; 145 of 295 decks (49%) exact when class words imply their modules (October §11) |
| The browser loader: floor, then the scan, then grow | `docs/src/lib/style-loader.ts` (`?styles=modules|floor|bundle`) | built, Playground only, opt-in |
| The always-needed set | `needs.json` `floor` (45 modules) and `floor.css` (427 KB raw) | built, **too big** (§3.4) |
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

All runs: this repository's `npm run build` and docs build at main `0db2a0ac` (2026-11-30), Chromium (Playwright's build).
§3.1 and §3.3 are served on loopback over HTTP/2 with TLS (and brotli for §3.3); §3.2 loads files directly. **Phone** = 390×844 touch, 4× CPU slowdown; its network differs by section: §3.1 is the #3644 harness profile (80 ms latency, 6 Mbit/s each way, `docs/scripts/startup-bench.mjs`), §3.3 is the loader bench's cable profile (5 Mbit/s, 28 ms), §3.2 is CPU only. **Desktop**
= 1440×900, no throttling. Medians. Linux engines only; no real iPhone (followup 2780-p7).

### 3.1 The Studio, full sheet vs a deck-cut sheet (the #3644 harness)

`docs/scripts/startup-bench.mjs`, two copies of one build served side by side, arms alternated, welcome deck, cold, 12 runs
each. The second copy's `palettes/lattice.css` and newcomer bake (`write.css`, light and dark) were cut with the shipped kernel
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

Chromium trace of the CLI's plain HTML export, loaded from `file://` (so no network and no throttling of it; the phone row
throttles CPU only), full layout sheet vs the same page with that sheet cut by the shipped kernel (the font sheet is identical
in both arms), 15 alternating runs per arm. `portrait-roadmap`'s first screen is pixel-identical between arms. `data-viz-gallery`'s
is not: 80 pixels differ on desktop and 230 on the phone, so its cut is near, not exact, like-for-like. A third deck was cut
wrongly by this quick prune (list markers lost) and is left out.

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
`+oracle` hands the loader the deck's exact modules before the first render. On typical decks that is the ceiling for any
guess from the source. **On the two heavy decks it is not:** the loader drops a guess when the floor plus the guess passes 55%
of the sheet (`style-loader.ts`, `wholeAbove`), so their `+oracle` arms fetched exactly the floor-then-whole bytes of the
`floor` arm.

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

Bytes on the wire: full 124 KB; `focus` 68 to 71 KB. On `data-viz-gallery` and `gallery` the `floor` and `bundle` arms fetched
**181 to 199 KB**, because past 55% of the sheet the loader takes the floor and then the whole file. The `modules` arm did not
(84 and 66 KB) and was still 0.5 and 1.3 s slower than `full`: on these decks the cost is the second render more than the bytes.

**Read:** on a phone the loader is level on typical decks (−4% at best) and 7 to 19% slower on heavy ones, and a perfect guess
moves typical decks by only 0.2 to 0.4 s. The 0.8 s of §3.1 is out of reach while a grow costs a full render and the floor is
335 KB.

### 3.4 Why the floor is big

`needs.json`'s floor is 45 modules, 335 KB (343,051 bytes) of the 1,213 KB sheet (1,241,945 bytes), plus 16 always-needed modules (83 KB) that load with it (`floor.css`, 427 KB raw with the palette). Three modules are
two thirds of it:

The floor is `tools/style-needs-common.json`: every module the scan names on at least 95% of the example decks. So these
three are not in it because decks use them. They are in it because the scan matches them on almost every deck. The trigger
for each, read from `needs.json`'s index:

| Module | KB | What makes the scan name it |
|---|---|---|
| `tail:chart-family.styles.generated` | 129 | keyed on `section.chart-finish-{pigment,tone,etch}`, and `lib/core/resolve-chart-finish.js` stamps a finish class on every `<section>` ("there is no unstamped state") |
| `tail:base.table-reflow` | 74 | keyed on `section.cell-stage`, a class the stage stamps widely |
| `katex` | 22 | the module ends with a bare `body{counter-reset:katexEqnNo mmlEqnNo}`, which matches every document |
| the other 42 | 110 | tokens, scaffold, elements, treatments, focus, stage |

**Splitting the chart styles per kind does nothing while every section carries a finish class.** Slice 1 must re-key those
rules onto chart markup (or stamp the finish only where a chart is), key table reflow on what really reflows, and move KaTeX's
`body` rule into the base. A base of the other 42 modules is about 110 KB (112,629 bytes). That is still nearly twice the 64 KB
rule-level cut §3.1 used, so slice 1 alone will not reach §3.1's number.

**Reproduce §3.4** (KB here is 1,024 bytes). At this PR's base (`773cd42`), after `npm run build`: `buildLatticeIndex()` from
`tools/style-needs-lattice.js`, then sum `modules[i].bytes` over `floor`, over the `always` modules, and over `floor` minus the
three modules above. Output, recomputed 2026-12-01 for the card: floor 45 modules, 343,051 bytes; always 16 modules, 83 KB;
chart-family 132,359, table reflow 75,483, KaTeX 22,580; the other 42, 112,629; the sheet 1,241,945. An earlier draft said
46 modules, 342 KB and 117 KB; those came from an unrecorded run and did not reproduce.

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

- **Palettes and tokens:** tokens live in the base modules (`head:base.tokens-*`); the palette's own rules must stay whole.
  How a palette reaches the Studio frame was not re-checked for this note.
- **Finishes and charts:** the split must keep every finish's rules reachable from the chart markup; the gate (296 decks,
  screen, print, dark) is the check, and it must run on the split.
- **Mermaid and math:** Mermaid styles its own SVG. KaTeX is keyed on `.katex` except for its `body` counter rule, which
  matches everything today (§3.4) and moves to the base in slice 1.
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
| 1. Re-key the base | chart-finish rules keyed on chart markup (or the finish stamped only on chart slides); table reflow keyed on what reflows; KaTeX's `body` rule into the base; floor regenerated | style-needs audit and the live-frame gate, 296 decks | floor 335 → ~110 KB |
| 2. `restyle()` back | the hook from 2794-p5; needs ~70 bytes of engine JS under `getting-started`'s ceiling (owner's call) | the restyle test, route budget | a grow costs 30–70 ms, not a render; on a phone this is at least as large a lever as slice 1 (§3.3) |
| 3. The Studio adopts the loader | deck set from the source before the first render; the newcomer bake carries base plus deck set; live-frame gate on the Studio frame | the gate on the Studio, harness phone and desktop, a mid-edit flash test | toward −0.8 s phone, −0.2 s desktop on a first visit |
| 4. Default on | the Playground and Studio default, 2794-p3's checks, a real iPhone | tier 2 | the same, for every visitor |

**Expected gain:** at most 0.8 s on a phone's first Studio visit and 0.2 s on desktop: §3.1's upper bound, measured with a
64 KB rule-level cut. The loader's real base will be about twice that and adds its own scan, so the real number is lower and
unmeasured. Slice 3 measures it on the harness before slice 4 asks to make it the default. If it does not clear a set bar
(−0.3 s on the phone profile, the owner's bar), the loader stays opt-in and the slices stop.

## 7. Slice 3, measured: it misses the bar, so the slices stop (2026-12-07)

🎨 CSS + Render Speed Desk. Slices 1 (#3722) and 2 (#3907) had landed. All runs: `docs/scripts/startup-bench.mjs`, HTTP/2
(`serve-h2.mjs`), welcome deck, cold, arms alternated, on main `975d5322e`'s docs build. Raw records were kept with the run, not
in git.

**The ceiling sat at the bar, and the owner picked a smaller design.** Copies of the build served side by side, with the first
screen pixel-identical at 1440 and 390 px (0 pixels differ). Three runs, 15 per arm; the third column is each run's own main
arm, since the runs drifted against each other:

| Phone, slide clear p50 s | arm | main in the same run |
|---|---|---|
| exact cut: the 91 rules the first screen matches (65 KB), every sheet | 3.72 (−0.56) | 4.28 |
| the loader's set: the 167 KB base plus the deck's modules (58 of 204), every sheet | 3.97 (−0.30; 95% interval −0.64 to −0.03) | 4.27 |
| exact cut, same run | 3.94 (−0.33) | 4.27 |
| the bake's sheet only, cut exactly | 3.91 (−0.24) | 4.15 |
| exact cut, same run | 3.73 (−0.42) | 4.15 |

Both arms cut every sheet the Studio loads: the prepared preview sheet, the newcomer bake and `palettes/lattice.css`. And
**neither ever loaded the whole sheet afterwards** (8 s after load the frame still held 216 rules under the exact cut and 988 under the loader's set, against 5,776). So both are
ceilings that leave out the cost of getting the rest of the sheet in. The newcomer bake and the prepared sheet serve one known
slide, so the owner chose to cut those two at build time instead of building the runtime loader ("Option A. First impressions
are best done well.", 2026-12-07, via the command center).

**Built and measured with the swap, it does not clear the bar.** The build cut the prepared sheet to the welcome slide's
modules (the shipped scanner, 57 of 204 modules, 270 of 1,430 KB) and the bake carried it. A first visit rendered under it, and
after the first slide and a pause the whole sheet loaded and the frame restyled in the same document. Any other render used
the whole sheet at once. Unit and e2e tests covered the upgrade and the cache, and the first screen matched main at both
widths. Measured against main (phone 15 runs per arm, the rest 8):

| p50 | main | cut + swap | change |
|---|---|---|---|
| Phone, welcome: first slide drawn | 3.37 s | 3.03 s | −0.34 |
| Phone, welcome: **slide clear** | 4.27 s | 4.15 s | **−0.12** (bar −0.30; 95% interval −0.31 to +0.09, not significant) |
| Phone, welcome: workspace usable | 4.37 s | 4.22 s | −0.15 |
| Phone, welcome: long tasks before ready | 1,785 ms | 1,238 ms | −547 ms |
| Phone, welcome: **first "Next slide" tap** to the next slide clear | 0.37 s | 0.96 s | **+0.59** |
| Phone, saved 40-slide deck: slide clear | 4.86 s | 4.95 s | +0.09 (inside the noise) |
| Desktop, welcome: slide clear | 1.09 s | 0.98 s | −0.11 |
| Desktop, saved 40-slide deck: slide clear | 1.17 s | 1.20 s | +0.03 (inside the noise) |

**Why the ceiling did not carry over.** The cut moves the whole sheet's parse out of start-up; it does not remove it. The
first navigation then pays it: 0.6 s on a phone's first tap. The ceilings also cut `palettes/lattice.css`, which the slide
thumbnails parse during start-up, and a first-visit cut of the focused preview cannot reach those frames. That likely explains
the rest of the gap (the first slide drew about 0.8 s sooner under the ceilings and 0.34 s sooner here), but no arm isolated it. Only a per-deck sheet in
every frame removes the work rather than moving it, and that is the runtime loader this note's §3.3 already measured as level
or slower on a phone.

**Outcome, by the owner's 2026-12-01 ruling:** the slide clears 0.12 s sooner, under the 0.3 s bar, and the first tap is 0.6 s
slower. So the loader stays opt-in, slice 3 does not ship, and slice 4 (default on) does not start. The cut-and-swap code is
kept on the branch `perf/studio-newcomer-sheet-parked` (commit `180a935c2`) as a record, not as a plan. What would reopen
this line: a measured way to make every frame's sheet per-deck without a second render (the slide thumbnails included), or a
first-slide win that does not slow the first tap.
