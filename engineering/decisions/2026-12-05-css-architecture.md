---
status: proposed
summary: >
  Feybon's stylesheet makes its selectors do two jobs, finding the element and deciding which rule wins. Half of
  feybon-min.css is selector text, much of it precedence logic, and 413 of its 920 `!important` are our chart finishes
  overriding our own chart paint. Proposed model - one rule places each property and reads its value through a `var()`
  fallback chain whose order IS the precedence (accessibility, then modifier, then finish, then palette, then the layout
  default), so no layer needs selector weight or `!important`; a chart finish is a set of token values, not paint rules.
  Measured (interleaved A/B, thread time, §2.9) - CSS work is about a fifth of a deck's time to ready, and the CSS levers
  buy little of it (the export's scope prefix 2-7% of CSS time, identical rendering; others smaller or unproven); layout
  is about half, and deferring off-screen slides' layout (`content-visibility`) cut time to ready by 8-41% with identical
  computed styles on screen. So the refactor is for upkeep and the `!important` jank, and the speed comes from layout.
---

# CSS architecture: one placing rule, values by fallback chain; speed from layout

css-architecture line, session A, 2026-12-05. Draft PR #3817. The 🗺️ plan was approved by the owner (event `a01f4b70`);
revision 2 of this note, after the adversarial trio, changes the slice order and adds a slice (§9), so it goes back to the
owner before any CSS byte changes. **Docs, tools and measurements only in this PR: no CSS bytes change.**

## 1. The ask, in the owner's words

> "We need to clean up, optimize and refactor our CSS. The prime directive is everything still looks the same but we are
> more efficient, scalable and sustainable. And we become a bunch faster at rendering a slide and entire decks."

> "This type of absolute jank and other jank like it needs to go away." (on the chart finishes' `!important` paint)

The owner's framing, which this note adopts: **it is a style placement and replacement problem.** A property is placed
once and replaced by changing a value, never by stacking a stronger rule on top.

## 2. What the sheet is today (main `138bb2a1f`, after `npm run build`)

Sizes are KiB (1,024 bytes) throughout. Counts come from postcss over `dist/feybon-min.css`; a selector *arm* is one
comma-separated selector of a rule.

### 2.1 Shape

| | Value |
|---|---|
| `dist/feybon-min.css` | 1,201 KiB minified · 149 KiB gzip · 106 KiB brotli |
| Rules · selector arms · declarations | 5,793 · 9,190 · 18,442 (about 6,450 distinct) |
| Selector text · declaration text | 605 KiB · 550 KiB: half the file is selectors |
| `:where(…)` · `:not(…)` · `:is(…)` | about 2,600 uses, 130 KiB · 4,700 uses, 97 KiB · 2,180 uses, 80 KiB |
| `figure …` twin arms | 1,382, 58 KiB |
| Custom-property declarations | 3,836, 155 KiB |
| Rules repeating another rule's exact declaration block | 1,554, 74 KiB |
| `:has()` rules | 562 |

The `:where`/`:not` counts vary by about 5% with the counting method (nested uses, `:not` inside `:where`).
Compression hides the repetition on the wire (11:1 with brotli). It does not hide it from the browser, which parses,
indexes and matches every rule.

### 2.2 `!important`, by source

| Source | Count | Why |
|---|---|---|
| `lib/plugins/chart-family/chart-family.styles.generated.css` | 413 | a deck's chart finish repaints every mark over the chart kind's own paint (`engineering/chart-styling.md` §Specificity); 128 of them are `fill:` |
| `lib/plugins/mermaid/mermaid.styles.css` | 412 | overrides the inline styles Mermaid writes: the legitimate case |
| `lib/base/base.print-textures.css` | 50 | accessibility textures that must beat the finish |
| `lib/plugins/function-plot/function-plot.styles.css` | 15 | external library inline styles |
| base modifiers, fluid view, focus, chart-family styles, image, callout, KaTeX | 30 | internal |
| **Total** | **920** | |

Internal `!important` (493: chart finishes, print textures and the 30 others) outnumbers the external-markup overrides
(428). `engineering/cascade.md` §The `!important` inventory said 426 and called the internal block "essentially gone";
this PR updates it.

### 2.3 Why the chart finishes paint with `!important`

`engineering/decisions/2026-09-07-chart-design-language/slot-contract.md` (revision 2) designed mark slots
(`--mark-hue`, `--mark-ink`, `--mark-fill`). Reading it with the kernels and the generated sheet, three things force
`!important` today:

1. **Kernels write the paint inline.** A pie wedge is `style="fill:url(#pie-wedge-11-1)"`
   (`lib/plugins/chart-family/kinds/piechart/piechart.transform.js:131`). Its gradient stops already read tokens
   (`stop-color:var(--chart-cat-N-hue)`, `:116`); what the finish must beat is the inline `fill`, and only `!important`
   beats an inline style.
2. **Values sit where nothing can outrank them by position.** The chart frame is a class on the slide's `<section>`
   (slot-contract §3a): the finish, the palette's `:root` (which a packed host turns into the section), slide modifiers and
   print palettes all set their values on that one element. The finish's per-category values sit on the mark itself.
   With every layer on one element, only selector weight, source order or `!important` can decide.
3. **Accessibility textures live outside every slide.** Their `<pattern>` defs are emitted once per page
   (`lib/core/accessibility-textures.js:8-11`, `:159-163`), so no value set on a slide reaches them.

### 2.4 The base is chosen by frequency

`tools/style-needs-common.json` puts a module in the loader's floor when the token scan names it on at least 95% of example
decks. Today that floor is 44 modules, 163 KiB, and it carries Mermaid's styles (59 KiB, 36% of it) onto decks with no
diagram, because Mermaid selectors such as `section [class$=TitleText]` cannot be ruled out by a token scan. The `head:`
modules every slide needs (tokens, typography, elements, scaffold) are 48 KiB. #3722 (`432be47a7`) already stopped the
index over-matching chart finishes, table reflow and KaTeX.

### 2.5 Co-usage

Across the 46 decks in `exemplars/`, layouts are popular independently, not together: the strongest pair (kpi +
big-number) co-occurs only 1.5× more than chance. Where modules do travel together, it is one feature split across files
(KaTeX + the math layout, flowchart + state-chart, split-panel + its two modifiers). So the seam is the **package**, not a
usage cluster.

### 2.6 Speed baseline (S0)

`npm run bench:css -- --runs 5` (and `--cpu 4`) on `d19dd11d9`, 4-core sandbox, median of 5, wall time, ms. It times the
CLI's HTML export, which inlines the whole `feybon-min.css`. *css* is parse + style recalc; *ready* is load to settled.

| Deck | 1x parse | 1x recalc | 1x layout | 1x ready | 4x css | 4x layout | 4x ready |
|---|---|---|---|---|---|---|---|
| `test/integration/baseline-decks/gallery.md` (120 slides) | 50 | 393 | 1,344 | 1,986 | 2,335 | 5,144 | 8,313 |
| `examples/data-viz-gallery.md` | 43 | 133 | 395 | 861 | 1,399 | 1,044 | 3,547 |
| `examples/portrait-roadmap.md` | 45 | 45 | 61 | 256 | 506 | 318 | 1,334 |
| `examples/focus.md` | 46 | 35 | 105 | 338 | 484 | 650 | 1,643 |
| `exemplars/corporate/board-update.md` (12 slides) | 42 | 27 | 61 | 253 | 499 | 353 | 1,277 |

What it says:

- **Parse is a flat tax of about 45 ms (about 220 ms at 4x) on every deck,** however small, because the export inlines
  the whole sheet. Only a smaller sheet *on that surface* removes it (§4.4).
- **Recalc grows with the deck:** 8× parse on the gallery.
- **Layout is the largest stage on big decks:** 1,344 of 1,986 ms on the gallery. A throwaway probe
  (`section { content-visibility: auto }`) cut gallery layout from 1,273 to 592 ms (reported by the inversion review,
  median of 7; not reproduced here, and its script is not kept). It is not shippable as is (it changes computed style; print and fit are untested), but it shows where whole-deck time goes.
- At 4x, a phone-class CPU, a small deck spends about 500 ms, nearly 40% of its time to ready, on CSS.

**This table is a reference, not the bar.** Two runs minutes apart moved the gallery recalc median from 419 to 487 ms
(16%, reported by the inversion review), and the bench reads wall time, which CPU contention inflates. The bar is the interleaved A/B in §5.

### 2.7 Never-matched rules (S1)

`tools/css-census/run.sh` runs two passes over 668 decks (examples, exemplars, the gallery, every layout gallery and
fixture, the test decks):

1. **Engine pass, in jsdom:** each deck in 8 variants (as authored; square, portrait, story, mobile, standard and card
   shapes; dark): 5,344 renders, 0 failures.
2. **Browser pass, in Chrome:** each deck's CLI export, loaded until the runtime settles; then the gallery in all 33
   palettes, in print mode and as the HTML player: 703 loads, 0 failures. It sees what the runtime adds after load and
   what the CLI stamps from files.

Each selector arm that neither pass matched is classified by what could produce its missing classes. Mermaid and KaTeX are
set aside: their markup comes from their libraries. Sizes below are the census's byte sum per arm (a rule's declarations
counted once per arm), not file sizes.

**Our own CSS is 5,293 rules. 1,088 of them (21%) never matched in either pass: 218 KiB of 1,381 KiB counted this way.**
A further 230 KiB are dead arms inside rules that do match. The engine pass alone said 1,422 rules (27%); the browser
pass moved 334 to live, mostly the CLI's image stamps and what the runtime adds to roadmaps, flowcharts and state charts,
then the HTML player. So "never matched" overstated dead CSS by a quarter, and it still does wherever a host neither pass
runs is involved.

| Why nothing matched | Rules | KiB | What it means |
|---|---|---|---|
| Combination: every class exists, never together | 628 | 141 | a documented variant crossed with a shape or mode no deck uses; live in principle, untested in fact |
| Code-produced: the classes come only from code or the runtime | 446 | 73 | set by code on a path no deck reached, or by a host neither pass ran |
| Both of the above | 11 | 3 | |
| No producer anywhere | 3 | 0.4 | orphans, below |

Largest by source (dead rules out of all the source's rules):

| Source | Dead / all | KiB |
|---|---|---|
| `chart-family.styles.generated.css` | 88 / 245 | 46.4 |
| `base.modifiers.css` | 106 / 278 | 21.8 |
| `base.table-reflow.css` | 29 / 162 | 12.4 |
| `base.treatments.css` · `base.sketch.css` | 18 / 32 · 25 / 52 | 9.1 · 8.4 |
| `roadmap` · `base.finish.css` · `base.print-textures.css` | 19 / 111 · 23 / 72 · 32 / 57 | 6.9 · 6.8 · 6.6 |
| `flowchart` · `split-panel` · `state-chart` | 66 / 146 · 29 / 189 · 56 / 135 | 6.4 · 6.3 · 6.2 |
| `base.fluid-view.css` | 24 / 24 | 6.1 |
| 77 other sources | 573 | 74.7 |

**What neither pass sees,** so a rule there is unproven, not dead: Studio; the fluid viewer (`base.fluid-view.css` reads
24 of 24); print on decks other than the gallery; accessibility textures (`base.print-textures.css`: the 33 palettes
matched none of its rules, so whatever turns them on is not a palette alone); author CSS; Mermaid and KaTeX markup.

**Orphan histories** (git log on the CSS and on every producer the classes ever had):

| Classes | Added | Producer | Verdict |
|---|---|---|---|
| `cards-grid-inner`, `cards-stack-inner` | `82d22e2a7`, 2026-05-03 | the emulator (`feybon.js`, renamed `feybon-emulator.js` in `a34c62434`, 05-07); removed in `1f060727e` (#213, 2026-06-12) when the emulator moved onto `lib/engine`. Only `-inner--ordered` survives, as a query in `lib/core/card-tag-equalize.js:48,50` | dead since June. `engineering/decisions/2026-11-19-deterministic-authoring-audit/d-modifier-inventory.md:85` (#3308) called `cards-grid-inner` "engine-stamped": it is not (corrected there) |
| `.is-hot` (collage) | #2635 (`1b119cf81`), 2026-10-12 | never produced; #2788 (`b54040db7`) added `[data-host-hover]` for the same job | dead |
| `inv-pairs` | #1220 (`acf9070c4`), 2026-07-28 | none; only `test/unit/tools/family-conformance.test.js:148` uses the name, as an example string | dead |
| `topic-lede` | | `${layout}-lede` in the carousel's lede-page split (`lib/core/carousel.js:1664`) | live; the classifier missed the template |
| `fey-never` | | none, on purpose: an always-true `:where(:not(* > .fey-never))` that adds no specificity and escapes Marp's pagination plugin (`lib/base/base.variants.css:64-70`, pinned by `test/unit/export/marp-pagination-mask.test.js`) | load-bearing: keep |
| `inherited__` | | highlight.js (`lib/plugins/code/code.styles.css:70`) | external: keep |

So even the no-producer list mixes dead rules with live, external and load-bearing ones. Only the three dead orphans
above may be deleted on this evidence (§9, S9).

### 2.8 Which selectors cost the most (S1)

`npm run bench:css -- <deck> --selectors 20` on the gallery, `data-viz-gallery` and `focus`, summed over one traced load
each. Selector stats slow Chrome, so read the ranking, not the absolute times. These are the selectors *as the CLI export
ships them*: `lib/export/unwrap-flat-sheet.mjs:32-33` rewrites every slide-scoped rule to start with
`section:where(:not(section *))`, which is not in `dist/feybon-min.css`.

| µs | Attempts | Matches | Selector (shortened) | Rightmost part |
|---|---|---|---|---|
| 94,299 | 38,384 | 36,745 | `section:where(:not(section *)) ::highlight(fey-said)` | a pseudo-element on any element |
| 25,357 | 38,384 | 18,545 | `:where(section:not(section *)) :where(*)` | `*` |
| 16,744 | 38,384 | 3,130 | `section….chart-frame svg :is(.bar-mark, …)` | a multi-argument `:is()` |
| 14,936 | 76,768 | 8 | `:where(section.contact, section.wifi, …)` | a multi-argument `:where()` |
| 14,750 | 38,384 | 238 | `section…:is(.chart-finish-pigment, …) :where(:is([data-hue=…` | a multi-argument `:where()` |
| 13,619 | 38,384 | 0 | `section… :where(:is(pre, marp-pre):not(…):h…` | a multi-argument `:where()` |
| 12,054 | 38,384 | 38,026 | `::highlight(fey-said)` | the same source rule (`lib/base/base.focus.css:310`), unprefixed |
| 11,995 | 38,384 | 36 | `section….chart-finish-pigment :where(.flowchart-figure…` | a multi-argument `:where()` |
| 11,816 | 38,384 | 0 | `section…:not(.math) :is(.katex, mjx-container)` | a multi-argument `:is()` |
| 11,807 | 23,433 | 1 | `section… [class$="TitleText"]` | an attribute suffix |

38,384 is every element in the three decks. **Every costly rule is tried on every element, and most already start with a
root class.** Chrome files each rule under its rightmost part and checks ancestors afterwards, so a rule whose rightmost part is a
`*`, a pseudo-element, an attribute test or a multi-argument `:is()`/`:where()` is tried on every element that fits its rightmost part (all of them for `*` or a pseudo-element; every element with a
class attribute for `[class$=…]`, hence 23,433), whatever the root. The red-team
review reported the same on `focus.md`: 290 of the 400 costliest selectors were 100% rejected by Chrome's ancestor filter yet
still cost 69 of the 132 ms in that top 400; and a microbenchmark (2,000 rules, 1,805 elements) put recalc at 15–25 ms with
a scoped root and a rightmost `:is()`, against 3–4 ms with a scoped root and a rightmost class, the same as no rules. (Reported by the review, not reproduced here; S1.5's A/B
bench re-measures the mechanism before S2b relies on it.)

The same prefix costs twice: the top row is 94 ms prefixed against 12 ms bare (the trace above), and stripping the
prefix moved gallery parse from 53 to 44 ms and recalc from 419 to 390 ms (reported by the inversion review's A/B, not
reproduced here). And `focus.md` has no chart, yet every slide
carries a `chart-finish-pigment` class (11 of 11 sections, none with a chart frame), so the finish rules can never be
rejected early (159 fast rejects out of 3,196, reported by the red-team review).

### 2.9 What each speed lever buys (A/B, measured)

The owner asked whether the plan's speed claims have numbers. The reviews had reported probes but kept no artifacts, so
this section measures each lever on our real sheet. Method: each deck's CLI export, turned into one variant per lever by
`tools/css-ab/make-variants.cjs`; all variants timed by `node tools/css-render-bench.mjs --html … --clock thread`, 21
interleaved runs each (A, B, C, A, B, C…), CPU thread time on the renderer thread, median; `tools/css-ab/same-style.mjs`
checks every element's computed style against the baseline. An identical copy of the baseline (**control**) measures
the noise. Commit `44e8abd10`, 4-core sandbox, nothing else running.

Baselines, ms: `focus` (11 slides) css 58, layout 69, ready 251 · `data-viz-gallery` (29) css 127, layout 209, ready 653
· `gallery` (120) css 308, layout 708, ready 1,442. **CSS (parse + recalc) is 21–23% of time to ready; layout is 28–49%.**

| Lever (variant) | Renders the same? | focus | data-viz-gallery | gallery |
|---|---|---|---|---|
| control (identical copy) | 0 elements differ | css +2.0%, ready −0.5% | css −2.8%, ready −4.3% | css −2.5%, ready −4.2% |
| **prefix**: the export's `section:where(:not(section *))` → a `data-fey-top` marker, same specificity | **0 differ** | parse −4.8%, css −1.4 ms (−2.4%) | parse −7.7%, css −3.7 ms (−2.9%) | parse −5.3%, recalc −7.2%, css −20.9 ms (−6.8%) |
| **stamp**: `chart-finish-*` off slides with no svg | no: finish custom properties change on 348–4,030 elements | recalc −3.3% | recalc −0.6% | recalc −11.8% (−32 ms) |
| **shape**: the 50 costliest selectors on the deck deleted outright (an upper bound for reshaping them) | no: live rules, rendering changes | recalc −6.2% | recalc −12.0% | not readable: rendering changed (recalc +46%, layout −59%) |
| **layout**: `section { content-visibility: auto }` | **0 differ** on screen (the property itself aside) | layout −23%, **ready −8.3% (−21 ms)** | layout −36%, **ready −18.2% (−119 ms)** | layout −50%, **ready −41.0% (−591 ms)** |

What it says:

1. **The CSS levers are small.** Inside the noise band (control: up to ±4% on ready, ±3% on css), only `prefix` is both
   exact and clearly past noise, and mostly on parse and on the big deck: about 21 ms of the gallery's 1,442. Deleting
   the 50 costliest selectors outright, more than any reshape could do, cut recalc by at most 12% on the decks where it
   could be read. The chart-finish stamp is worth up to 12% of recalc on the gallery, if the properties it drops are
   proven unused.
2. **Parse is about 30 ms of thread time on every deck** (12% of `focus`'s time to ready). Only a smaller sheet removes
   it: that is §10's export question.
3. **Layout is the speed lever.** One rule cut time to ready by 8–41%, growing with deck size, with identical computed
   styles on screen. It is not shippable yet: print and PDF, the fit and overflow checks that measure slides, the
   player, scrolling cost and screenshots are unchecked (§9, slice L).
4. **So the refactor's case is upkeep, not speed.** §3–§4 stand on the `!important` jank and the cost of changing a rule;
   they no longer promise a faster deck.

The reviews' probes, checked against this: the prefix A/B (reported 53→44 ms parse, 419→390 ms recalc on the gallery)
holds in direction and size; the layout probe (reported 1,273→592 ms layout) holds; the microbenchmark that made
selector shape look like a 5× lever does not carry over to the real sheet.

**Slice L re-measured at 4× CPU (2026-12-07, the CSS desk).** The first re-measure overlapped other load, so it was run
again on a quiet 4-core container, main `975d5322e`, nothing else running: the same three exports
(`FEYBON_CSS_TRIM=off`), `make-variants.cjs`, then `css-render-bench.mjs --html A A-copy layout --cpu 4 --runs 15
--clock thread`, interleaved. Median change against `A`:

| Deck | control (identical copy), ready | `layout`, ready | `layout`, layout phase | `layout`, css |
|---|---|---|---|---|
| `focus` (11 slides) | −0.9% | **−7.4% (−84 ms)** | −27.5% | +11.7% (+36 ms) |
| `data-viz-gallery` (29) | +1.3% | −0.2% (−5 ms) | −12.9% | −1.5% |
| `gallery` (120) | +5.0% | **−26.8% (−1,600 ms)** | −47.3% (control +9.3%) | +5.0% |

The 1× result holds for the big deck and, more weakly, the small one. The middle deck's −18% does not reproduce at 4×:
its layout phase still drops 13%, but the ready time does not move. The control band is clean on `focus` and
`data-viz-gallery` (under 1.5%) and wider on `gallery` (5% on ready, 9% on layout), which still leaves its −27% well
clear. So slice L is worth it for long decks in the CLI HTML export (§10 item 1), and only there.

**A skip that stays on is the wrong rule (2026-12-27).** Both tables above measure `content-visibility: auto` left on
every slide for good. Time to ready hid three costs, found on real exports before the slice was built:

- **One long freeze.** The export's overflow check measures every slide in one task, which makes each skipped slide lay
  out there and then. The gallery's longest freeze at 4× went from 0.5–0.9 s to 3.8 s, and `data-viz-gallery`'s from
  about 0.75 s to 1.7 s (one round each). That is also why `data-viz-gallery` showed no gain at 4×.
- **Hidden text read aloud.** Chrome's accessibility tree held text the CSS hides, speaker notes included.
- **Edge pixels.** 16 of the gallery's 120 slides changed by a few edge pixels, because the property implies
  `contain: paint`. Two loads of the same page differ on none. The computed-style comparison above could not see this.

So slice L skips far slides **only while the page opens** (`lib/export/offscreen-layout.js`). A slide is laid out when it
comes near the view, or in a step of about 50 ms once the page is parsed and its fonts are in; the overflow check then reads that one slide; and when the last
slide is out, the rule and its attributes are removed. The opened page is the page it was. Until its turn, a skipped
slide is `aria-hidden`: the browser has no styles for it, so a screen reader would hear what the CSS hides. (CSS cannot do
this: with `visibility: hidden` on a skipped slide, Chrome's accessibility tree still held its text.) **Only Chromium
skips; Firefox and WebKit open the page as before (2026-12-28).** In WebKit the first slide gained little or nothing, and
the last one came twice as late. Firefox was slower throughout on the 120-slide gallery: first slide 326 ms against 243,
last slide 548 against 328, page memory 136 MB against 121 (medians of 15 opens, 7 for memory). The script looks for
`performance.memory`, which only Chromium has, so a browser with another engine keeps the page it has today. **A phone, or a
tablet used by touch, keeps it too** (`pointer: coarse`), Android Chrome included, because nobody has seen the skip on a real one.

**The trade: the last slide of a shorter deck comes later on a slow computer, and so does the last slide of any deck opened
again in the same tab.** On the 41-slide deck opened again, ready is later as well. A step
runs for 50 ms, or until a tap or key is waiting; with 25 ms the last slide came later still, in all six cases below. Steps of
100 ms, timed apart, brought it 1–12% sooner than 50, but the 41-slide deck's longest freeze then grew (102 ms, against 79
and 92). Chrome, medians of 15 opens, `main` / shipped in ms; the last slide reads `main` / 25 ms / shipped. A dash: Chrome
reported no first paint. A freeze of 0: none reached 50 ms.

| Deck | How it is opened | First slide | Ready | Last slide | Longest freeze |
|---|---|---|---|---|---|
| 41 light slides | new tab, CPU slowed 4× | 328 / 280 | 555 / 450 | 555 / 632 / 618 | 64 / 67 |
| 29 charts | new tab, CPU slowed 4× | 512 / 428 | 2,226 / 1,617 | 2,226 / 2,534 / 2,493 | 465 / 426 |
| 120 slides | new tab, CPU slowed 4× | 724 / 400 | 5,981 / 1,673 | 5,981 / 6,163 / 5,551 | 750 / 379 |
| 41 light slides | same tab again, full speed | – / – | 80 / 91 | 80 / 113 / 93 | 0 / 0 |
| 29 charts | same tab again, full speed | – / 108 | 266 / 194 | 266 / 374 / 340 | 73 / 76 |
| 120 slides | same tab again, full speed | 428 / 140 | 517 / 287 | 517 / 827 / 750 | 0 / 54 |

An earlier run on a slower moment of the same machine had the last slide 0.5 s later on the 29 charts, and 0.4 s later on the
120 slides opened again.

### 2.10 The Studio (measured)

The Studio already mounts only the slides in view (the virtual filmstrip, `docs/src/playground/virtual-window.js`), so
§2.9's layout lever is already there, and stronger. `npm run perf:startup` on a fresh `docs` build (`45dec83c1`),
40-slide saved deck, 10 runs each, median seconds to the correct slide · to a usable workspace:

| Profile | Cold | Reload |
|---|---|---|
| Desktop | 0.99 · 1.34 | 0.74 · 1.19 |
| Phone (4x CPU, 80 ms, 6 Mbit/s) | 4.33 · 4.92 | 2.61 · 3.73 |

A cold phone load moves 2,096 KiB in 298 requests, and the host page alone takes 2.46 s before the slide frame starts.
One traced cold load at 4x CPU (`/studio/`, 390 px, 5 loads, median renderer main-thread CPU) spent about 543 ms in
script, 112 ms in style recalc, 31 ms parsing CSS and 42 ms in layout (script events may nest, so that figure is an upper
bound). **In the Studio, CSS is roughly a fifth of main-thread work and the network and script dominate a cold phone
load.** The edit-to-screen bench (`docs/scripts/frame-bench.mjs`) failed on main at the time, so typing speed went
unmeasured. Fixed 2026-12-06 by the CSS desk: a newcomer now opens in Compose, which never mounts the Source editor
the bench waited for, so the bench seeds `editMode: 'source'`. Its first run read restyle at 252 ms against a 38 ms
baseline, logged as a finding.

**First paint (LCP), profiled 2026-12-07 by the CSS desk.** The 2.5 s to 3.6 s "regression" does not reproduce as a
code change: the A/B below finds no significant difference, though main reads about 100 ms slower in every comparison and
the data cannot rule out up to about +400 ms. On
`/studio` at 4x CPU, LCP is the editor's first text: a CodeMirror `.cm-line` under the bench's Source seed, Compose's H1
for a newcomer. It paints once the island hydrates. The pre-paint shell paints first (first contentful paint 0.47 to 0.64 s) but is smaller, and the
slide sits in an iframe, which LCP never counts. The main thread is busy end to end until then, so LCP is the sum of
boot work, not one slow step. The 2026-11-20 baseline build (`a96bb67c`, which builds with its own `npm ci`) and main
(`7cc816fb`), alternated in `frame-bench.mjs`, 3 rounds of 5 runs on one container: median 2,612 vs 2,748 ms. That
difference is not significant (Mann-Whitney z = 1.18; bootstrap 95% interval of the median difference −296 to +436 ms).
A probe of the same two builds read main +84 ms in Source and +136 ms in Compose; pooled over all three, z = 1.80
(p ≈ 0.07). In the first 3 s the main thread is fully busy in both builds; its mix moved (the engine −224 ms, the editor's
chunks earlier).
Turning off studio-boot's early engine start moved nothing either (2,956 vs 3,052 ms). The 3.6 s came from a baseline
blessed on another machine and a 5-run median that swings about ±20%: six such medians across the two builds read
2,436 to 3,020 ms. That swing sits inside the check's 25% band (743 ms on today's baseline), which is the real limit for
LCP; the 300 ms floor never binds. So the bench now names the LCP element on every run, and the baseline is blessed from
15 runs. A ~100 ms drift is below what this bench can see; a startup-bench A/B with 30+ runs per arm would settle it.

## 3. The cause

**Selectors carry precedence.** A selector should say *where*. In this sheet it also says *who wins*: `:where()` to lose,
`:is()` and extra classes to win, and `!important` when specificity runs out. That has two costs:

1. **Upkeep.** To change one rule an author must know every competing rule. Values land on the same element (§2.3), so
   there is no position to win by, only weight.
2. **Some speed, less than it looks.** Precedence lists push `:is()`/`:where()` and broad guards into the rightmost part
   of a selector, which makes Chrome try the rule on every element (§2.8); §2.9 measures what that costs: little.

Not every selector device is a precedence weapon. Some guards encode real boundaries and stay (§4.2).

## 4. The model

### 4.1 One placing rule; precedence is a fallback chain

- **One placing rule per property per element kind.** It is the only rule in the sheet that sets that property on that
  element, and its value is a `var()` fallback chain whose order is the precedence:

  ```css
  .bar { fill: var(--a11y-mark-fill, var(--mod-mark-fill, var(--finish-mark-fill, var(--theme-mark-fill, var(--chart-cat-1-fill))))); }
  ```

- **Each layer sets only its own named slot.** An accessibility palette sets `--a11y-*`, a slide modifier `--mod-*`, a
  chart finish `--finish-*`, a palette `--theme-*`; the layout's default lives only in the last fallback. Layers can all
  sit on the same element (they do: §2.3) and still never contest, because no two layers write the same property.
  Inheritance carries a slot down; it never decides precedence.
- **Inside one layer, one setter per slot.** Two slide modifiers that set the same slot (say `dark` and another) are a
  conflict inside the `--mod-*` layer; the slot check (§6) refuses it, so selector weight never has to decide.
- **Inline paint goes.** A kernel stops writing `style="fill:…"` and writes a class. Where the default is a per-mark
  gradient, the kernel sets that default as the chain's last fallback on the mark itself (`--chart-cat-1-fill:
  url(#pie-wedge-1-1)`), so the placing rule is not outranked. `--mark-fill` in slot-contract.md is this chain's value,
  not another layer.
- **Attribute defaults may survive:** `fill: var(--x, revert-layer)` fell back to the SVG presentation attribute in a
  red-team probe in Chrome. WebKit and the Marp path are unchecked; S4 checks both before relying on it.
- **A layout declares its slots** in its manifest. A finish, palette or modifier may set only declared slots.
- **`!important` is for external markup only:** Mermaid, KaTeX and function-plot write inline styles we do not control.
  Internal `!important` goes to zero.
- **Accessibility textures are a separate channel.** Their page-level `<pattern>` defs are outside every slide (§2.3), so
  the texture slot points at a pattern id (`--a11y-mark-fill: url(#fey-a11y-chart-tex-1)`), not at values a pattern
  inherits.
- **`@supports` stays.** The finish paint sits in 35 `@supports (color: color(from light-dark(…)…))` blocks today; the
  finish's slot values stay inside the same blocks, so an engine without relative color keeps the unfinished paint instead
  of an invalid value (the HTML player targets WebKit older than 17.5, `lib/export/player-core.mjs:620-640`).

Custom properties should cost nothing measurable: in a red-team probe, 36k marks with 80 inherited and 7 per-mark
properties recalculated no slower than literal values (not reproduced here). S4 measures it on real kinds (§9).

### 4.2 Selectors are shaped for the matcher where it pays; guards are kept or removed by kind

- **Each rule's rightmost part is a single class, tag or id.** No rightmost `*`, multi-argument `:is()`/`:where()`, or
  attribute-suffix test. A list rule whose arms have the same specificity splits into one rule per arm, with its
  declarations shared through a custom property where that keeps the file small.
- **No class is stamped on every slide for a feature the slide may not use.** The `chart-finish-*` class moves from every
  section to the chart frames that use it; as an author-facing setting (`lib/core/deck-settings.prose.js:44`) it stays,
  and sets tokens.
- **The host's scope prefix is shaped too.** `section:where(:not(section *))` walks ancestors on every test. A marker on
  top-level sections (an attribute the export stamps) replaces it.
- **Guards are classified, not deleted wholesale.** Root scoping does not exclude what the guards exclude:

  | Guard kind | Example | Fate |
  |---|---|---|
  | Same-element collision | `section.stats` also matches `math stats` (`lib/layouts/evidence/stats/stats.styles.css:18-30`) | stays, or the classes are renamed apart |
  | Pane boundary | `:not(fey-pane)` keeps a slide rule out of a split-panel's panes (`timeline-list.styles.css:188-234`, `lib/core/pane-css.js`) | stays |
  | Second surface | `figure` twin arms re-host a chart in the player's Article view (`lib/transformers/prose-projection.mjs:599`) | stays |
  | Marp escape | `:where(:not(* > .fey-never))` (§2.7) | stays |
  | Exclusion list | rules containing `:not(`: 15 in `base.sketch.css`, 61 in `base.modifiers.css`, 10 in `base.finish.css` | shrinks where §4.1 slots replace the property contest |

- **A root, where one is used, is a literal `section.X` or a distributed `:is(section.X, figure.X)`.** `.chart-frame .x`
  dies in `packSelector` (the chart frame *is* the section), and `:where(section.X)` dies in Marp, which lacks the engine's
  `leadingWhereNamesSlide` (`lib/engine/css.js:412`, `lib/core/leading-is.js:40-45`). Both forms raise specificity, so
  scoping is a tidiness choice per package, never a speed claim.

### 4.3 The base is defined by rule

Base is what every slide needs to render correctly with no layout at all: tokens, typography, elements, the frame, the
cell stage, meta, pagination and the universal modifiers (dark, light, silent, divider, fit and clip marks). The size
target is an estimate (about 120 KiB) until S7 measures it. Frequency decides only what to prefetch.

### 4.4 One bundle per package, and where that helps

| Package | Seams |
|---|---|
| Charts | core + one file per kind (28 kinds already have their own folders) + one token set per finish |
| Mermaid | core + one file per diagram type |
| `base.modifiers` | universal parts to the base; feature-owned parts (split-compare, deck-logo, collage) to their owners |

`base.table-reflow.css` is keyed on `@container` width and style queries, not on slide shapes; its split waits for a seam
someone measures. Source order stays the master sheet's order (no `@layer`, HARD RULE #26).

Bundles help the hosts that load per deck: Studio and the Playground (`docs/src/lib/style-loader.ts`). The CLI's HTML and
PDF exports compose every deck sheet from the whole `feybon-min.css` (`lib/export/cli-deck-sheet.js:172-184`), so the
parse tax in §2.6 moves there only if those exports subset their sheet per deck with the scanner we already have. That is an
export-bytes change: the owner's call (§10). Export-to-Marp keeps one whole sheet, because its recipient may add slides.
Inserting a bundle mid-order makes Chrome rebuild its rule set; the Studio frame bench measures that before §4.4 ships
there.

### 4.5 A chart finish is a palette for charts

Chart kinds become finish-blind, the way layouts are palette-blind. A finish (pigment, tone, etch) is a set of `--finish-*`
slot values, inside the same `@supports` blocks as today. No finish paint rules, no `!important`, no finish class on
slides that have no chart. The slide *finish* (the backdrop) is a different thing with the same name; whether to rename
one is a question for the owner now (§10), not mid-line.

## 5. The prime directive, as gates

| Promise | Gate |
|---|---|
| Looks the same | **the cross-commit gate (S1.5, built first):** for each deck, the old commit's HTML and sheet against the new commit's, elements matched by DOM path; every element's computed style *including custom properties*, `::before`, `::after`, `::marker`, `::highlight` and `::selection`, and `:hover`/`:focus-visible` states; `@keyframes` text compared; every palette, `section.dark` and the `-dark` palettes, print, every shape, and every host pack mode (packed, flat, unwrapped, Marp). 0 differences, minus an allowlist of custom properties the slice adds. Plus the goldens within their existing tolerance (`tools/regression-gate.mjs:117`) |
| Rules no deck matches | the gate passes by construction for them (11-19 guard G4), so before a slice touches one, it either adds a fixture deck that matches it or proves the rewrite equivalent rule by rule (`tools/css-rule-equiv.js`) |
| Author CSS | before and after on the corpus decks that carry `<style>`, plus a synthetic deck that overrides layout styles |
| Standalone chart export | `tools/export-chart-svg.js` output before and after, for slices that touch chart paint |
| Faster | **interleaved A/B:** old and new builds alternating in one browser session, at least 15 runs per arm, thread time (`tdur`), raw runs kept. Every slice: no regression beyond the measured noise band. A slice that claims a gain shows it, and the line shows its total gain at its end. Surfaces: the CLI export (`bench:css`), PDF export (`tools/bench-pdf-export.mjs`), and Studio (`docs/scripts/startup-bench.mjs`, `frame-bench.mjs`) for slices that touch them |
| Export bytes | once for the line (owner, §10 item 3): every slice passes the gate with 0 differences; dark and light renders of a demo deck go to the owner before the final merge, and the export trim gets its own |
| Sustainable | each slice leaves the gate in §6 that stops its pattern from coming back |

**What the gate covers today (`tools/css-gate.mjs`, 2026-12-05).** It builds the base commit in a worktree, exports
each deck with both trees' CLI, and compares every element's computed style (custom properties, `::before`, `::after`,
`::marker`) on screen and in print, the gallery in every palette with `--palettes`, and full-page pixels with
`--pixels`. Proof: on a no-op (`--base HEAD --pixels`, focus, data-viz-gallery and the gallery, screen and print) it
reads 0 of 6 differ; with `section h1{letter-spacing:.01em}` appended to the sheet it flags both `h1` elements of focus
and the screenshot. Not yet covered, added by the first slice that needs it: `::highlight`, `::selection`,
`:hover`/`:focus-visible`, `@keyframes` text, and the packed, flat and Marp host modes. Slide shapes: `--shapes`.
A full run over the three decks above took 7½ minutes at 2 jobs, most of it the 120-slide gallery.
The HTML player: `--player` (2026-12-08) exports `PLAYER_DECKS` (the data-viz gallery, kanban-chart-redesign,
chart-finish-split, marks, diverging-marks, the jargon gallery, player-dark-component-tokens, which is authored dark,
and the gallery) as the player and compares them in light and dark. It reaches each scheme as a viewer does: the
system setting, then a click on the player's own toggle if the deck still shows the other scheme. The player's dark pass rewrites every `light-dark()` pair
into numbered `--lp-ld-*` slots and scoped copies, so a change can move dark paint that the static export never shows;
the slots themselves are left out of the comparison, because dropping a rule renumbers them. A full `--player` run takes about
35 minutes at 2 jobs, most of it the 120-slide gallery.

`tools/style-loader-gate.mjs` and `tools/style-needs-audit.mjs` compare two sheets from one build on one HTML, cover the
deck's own palette only and skip custom properties off the section (`tools/style-gate-lib.mjs:9-58`). They stay for the
loader; they cannot judge a refactor.

## 6. Gates to add (S5; the design goes to the owner first, because it touches lint and CI)

- **Rightmost shape:** no new rule with a rightmost `*`, multi-argument `:is()`/`:where()` or attribute-suffix test; the
  existing count may only fall. It is a hygiene rule; §2.9 shows it is not a speed lever.
- **Internal `!important`:** zero outside the external-markup sheets once S6 lands; a ratchet until then.
- **One placing rule:** per layout, a property is set by at most one rule per element kind.
- **Slot check:** a finish, palette or modifier sets only slots a layout declares.

## 7. Risks

- Kernels change what they write (inline paint to classes), so S4 proves the model on a pie and a bar, including speed,
  before any migration.
- A kind migrates atomically: its kernel, its finish slots and the removal of its generated `!important` rules
  (`tools/gen-chart-finish-css.py`, `tools/build-chart-finish-css.js`) land in one commit, so no kind runs two systems.
- `lib/export/player-core.mjs` depends on the card's exact specificity (G5 in
  `engineering/decisions/2026-11-19-bundle-legibility-and-slimming.md:147-149`).
- **Pre-existing defect:** the standalone chart export already drops the etch fill of a pie, because the kernel's inline
  style is appended last (`lib/plugins/chart-family/shared/standalone-svg.js:648-653`). Per-mark slots would make that
  structural (`collectTokens` resolves at the svg's parent, `:246-255`). Logged in `followups.d/`; S4 fixes it on its path.
- Speed claims are only as good as the A/B (§5); this sandbox drifts 16% between runs.

## 8. What this line does not claim

- That scoping packages under a root makes rendering faster (§2.8 shows it does not).
- That deleting never-matched rules makes rendering faster: they are a fifth of our rules by count, their share of the
  parse is unmeasured, and Chrome rejects most of them early. They are deleted for upkeep, under G4, or not at all.
- That selector shape makes decks meaningfully faster (§2.9: at most 12% of recalc, about 2–5% of time to ready).

## 9. Slices

Each slice is one branch and one PR (HARD RULE #17), and each passes §5.

| Slice | Scope | Exit | Hosts touched | Expected gain |
|---|---|---|---|---|
| S0 | speed baseline (§2.6) and `bench:css` | done | none | none |
| S1 | census and selector ranking (§2.7, §2.8) | done | none | none |
| **S1.5** | the cross-commit gate and the interleaved A/B bench (§5) | both run on a no-op change: 0 differences, gain within noise | none | none: it makes every later claim checkable |
| S2 | this note through the adversarial trio and the owner | owner confirms §4 and §9 | none | none |
| L | **layout:** the CLI's plain HTML export skips far slides while it opens, then drops the rule (§2.9: a skip that stays on is wrong), with print, PDF, fit checks, screenshots, screen readers and scrolling verified | gate 0 diffs; A/B gain | every host that scrolls slides | time to ready −8% to −41% (§2.9) |
| S2b | **the export's scope prefix** to a `data-fey-top` marker (exact, §2.9), and `::highlight(fey-said)` out of the slide pack | gate 0 diffs; A/B gain | CLI HTML and PDF (export bytes) | parse −5–8%; gallery css −7% |
| S3 | the CSS desk and a `css-architect` roster agent on Opus | desk listed in `engineering/fleet/desks.json` | none | none |
| S4 | spike: a pie and a bar on §4.1 (kernel classes, fallback chain, finish slots, textures, `@supports`), measured for looks and speed; fixes the standalone-export defect on its path | gate 0 diffs under every finish and an accessibility palette; A/B within noise or better | every host | none required |
| S5 | the §6 gates | gates green on main | lint and CI (owner's OK) | none |
| S6 | every chart kind to §4.1, kind by kind, atomically; `chart-finish-*` off slides without a chart | 0 internal `!important` in chart-family | every host | recalc on every deck (the finish stamp) |
| S7 | base by rule; one bundle per package; the remaining rightmost-shape cleanup | base measured; shape count 0 | Studio, Playground; export only if §10 says so | parse on loader hosts |
| S8 | Mermaid: core plus one file per diagram type, its selectors keyed to its container | Mermaid off decks without a diagram | loader hosts | 59 KiB off the loader floor |
| S9 | never-matched rules: an owner, a fixture, or deletion under G4; deleting a documented class is a **Breaking:** changeset and an owner decision | every census rule accounted for | every host | upkeep, not speed |

### 9.1 S4, the spike: pie and bar on the placing rule (design, 2026-12-07)

The owner approved the line's plan on 2026-12-07 ("start working on: the !important cleanup plan for charts"): four
slices, S4 then S6a-c, renders to the owner once before the last merge. What S4 builds, read from main `8cdea3cd4`:

**Why the force is there.** `tools/build-chart-finish-css.js` does not target kinds. Its shared rules paint any mark
that carries the mark contract (`data-hue`, `data-encodes`, `data-paint`) with `!important` on `fill`, `stroke`,
`stroke-width` and `vector-effect` (558 in all), at specificity (0,1,1) on purpose so an accessibility texture
(`!important`, (0,3,1) and up, in `palettes/a11y-base`) still wins. The force beats two things: a pie wedge's inline
`style="fill:url(#…)"` (`piechart.transform.js:146`, `:150`), and member rules that outrank (0,1,1), such as a bar's
`:is(section.bar, figure.chart-frame) .bar-mark--div[data-div="N"] { fill: var(--div-N) }`.

**The move, per kind.**
1. **The kernel writes paint as an attribute, never an inline style.** The wedge's `style="fill:url(#g)"` becomes
   `fill="url(#g)"`, the form the bar already used: any stylesheet rule outranks a presentation attribute, while an
   inline style outranks every rule but `!important`, which is what forced the finish sheet's force. The attribute
   still paints where no stylesheet runs (the standalone SVG). The placing rule's fallback is the mark's category hue
   (`--mark-hue`, the slot table in `chart-family.styles.css`), the color each kernel's one-stop gradient paints.
2. **One placing rule per property, in the member sheet,** reading the finish's slot values with the member's own
   paint as the fallback: `fill: light-dark(var(--finish-mark-light-fill, var(--mark-hue)),
   var(--finish-mark-dark-fill, var(--mark-hue)))`, `stroke: var(--finish-mark-edge, var(--mark-stroke))`,
   `stroke-width: calc(var(--chart-edge) * var(--finish-edge, 1))`, `vector-effect: non-scaling-stroke`. The
   `light-dark()` stays in the rule, never in a custom property: the HTML player hoists a `light-dark()` custom
   property to `:root`. The pie's per-slot rules stop setting `fill` and set `--mark-stroke`. The slot tokens were
   renamed from `--finish-mark-body-l/-d` to `--finish-mark-light-fill/-dark-fill`, because a token in a fallback
   chain must name its role (HARD RULE #11, `checkFallbackContracts`).
3. **The generator stops painting the kind.** `PLACED` in `tools/build-chart-finish-css.js` lists the kinds that
   carry a placing rule, and the shared HUE fill rule leaves them out. The finish's values already reach every hued
   mark through THE SLOT rules, which carry no `!important`.
4. **The texture keeps winning, unchanged.** The a11y rules keep their `fill: … !important`, which beats a normal
   placing rule. Moving them to an `--a11y-mark-fill` slot at the head of the chain is S6c, with the palettes budget.

**Checks before it lands.** `tools/css-gate.mjs --palettes --pixels` at 0 differences on
`examples/chart-finish-split.md`, `examples/marks.md`, `examples/marks-tone-source.md`, `examples/data-viz-gallery.md`
and the gallery, screen and print, plus an a11y palette deck; the standalone chart export (`tools/export-chart-svg.js`)
before and after; WebKit renders a `fill: var(--x, url(#g))` chain (Playwright WebKit, the pie and bar decks); a
15-run interleaved `bench:css` A/B on `data-viz-gallery` and the gallery at 4x CPU. The adversarial trio reviews
the slice. **The `!important` count does not fall in S4:** the shared rule still serves the other 26 kinds, and pie
and bar only leave it. What S4 shows is that no `!important` paint reaches a wedge or a category bar; the count, and
`IMPORTANT_BUDGET` (#36) with it, falls when the last kind leaves (S6c). `css-gate --allow-props` leaves the
custom properties a slice adds or renames out of the comparison (§5).

**The adversarial trio's review (2026-12-07), and what S4 still owes.** The first cut put `url(#…)` inside
`light-dark()` as the fallback; `light-dark()` accepts only colors, so with no finish class a wedge or bar painted
black (red team, reproduced by stripping the finish classes). Fixed: the fallback is `--mark-hue`, the kernels write no
custom property, and with every finish class stripped main and the branch differ by 699 of 26.7 million pixels on the
data-viz gallery, at mark edges, with no black mark. `css-gate` prints the properties it skipped. Before S4 is carded:

- **Finish the bar** (inversion): **done.** The diverging bar took 45 `!important` from the RAMP rules. Each step now
  names its fill (`--mark-step-fill`), one placing rule paints `var(--finish-mark-fill, var(--mark-step-fill))`, and a
  finish sets only the slot values (`--finish-mark-fill`, and `--finish-mark-edge` under etch). The generated sheet falls
  from 558 to 513. `css-gate` against f13cbd7a5 reads 0 differences in computed style and pixels, screen and print, on
  `examples/diverging-marks.md`, `examples/theme-1-0-ramps.md` and a probe of single and grouped diverging bars under
  every finish.
- **One HTML mark that carries text**: **done**, the journey actor disc (`PLACED_TEXT`). The finish sets five slot
  values on it, no `!important`: a light and a dark body (`--finish-text-light-fill`, `--finish-text-dark-fill`), its
  ring (`--finish-text-ring`), and a light and a dark initial (`--finish-text-light-ink`, `--finish-text-dark-ink`;
  tone sets its relative-color pick in the two halves, so no custom property holds a `light-dark()` for the player to
  hoist). The member's placing rule writes the `light-dark()`, after a plain line for an engine without it. It cuts no
  `!important`: the forced text rule still serves seven other classes. The count work is still RAMP 156, STATUS 91
  and the finish-only sections 267.
- **Keep the `@supports` guard for text levels** (inversion): **held.** The disc's slots are set only inside the
  relative-color `@supports`, so an engine that fails it sets none and the disc keeps its shipped body and initial.
  Measured by switching the guard off in the generator on both sides (`SUPPORTS`; editing the generated sheet alone is
  undone by the build): main and the branch both paint the disc its `--actor-color` with a white initial and no ring
  under every finish, and `css-gate` reads 0 differences. With the guard on, both wear each finish's paint, and
  `css-gate` reads 0 differences in light and dark, screen and print, pixels included, on a probe of plain and
  swimlane journeys under every finish and on `examples/callouts-journey-risk.md`.
- **A one-setter test**: **done**, `test/unit/components/chart-finish-placed.test.js`, until §6's slot check lands. The
  finish sheet sets only custom properties on a placed mark; every class-free fill rule keyed to an encoding a placed
  mark carries excludes it; each placed mark has one member rule that sets `fill`. Stroke width stays layered on
  purpose (the family hairline rule, then the member). Accessibility and print textures still paint with `!important`
  and win; `palettes/a11y-base`'s `section.piechart .wedge:nth-of-type(…)` ties the placing rule's specificity, so they
  are the line's exit debt, not a second setter.
- **The gallery in every palette**: **done.** `css-gate --palettes --pixels` against `f13cbd7a5`, all 35 checks
  (screen and print, then each palette on screen, the five a11y palettes included): full-page pixels the same on all
  35. Computed style differs on 5 of 6,053 elements per check, the five pie wedges, by one property: the slot
  `--mark-stroke` that S4 adds. With the renamed and added slots skipped (`--allow-props`), nothing else differs.
- **The HTML player's size** (red team): its dual-mode pass fans each placing rule into about 30 dark variants, +23 KB
  on the data-viz gallery player (2,573,771 → 2,597,118 bytes). Measure it per kind and keep it bounded.
- ~~**A dense-mark stress fixture** (about 2,000 marks) for the speed A/B, since this run's control band (±13%) cannot
  resolve a regression.~~ Done (S4): `test/fixtures/dense-marks.md`, 190 slides and 2,540 placed marks (row and
  diverging bars, donuts, journeys, across pigment, etch and tone). `css-render-bench --html --clock thread --runs 25`,
  `f13cbd7a5` against S4, two copies of each side, round-robin: the two S4 copies disagree with each other by about
  10% (layout +8.4% and −1.1%, recalc +1.2% and +11.7% against the base), so the band on this deck is about ±10%,
  and S4 shows no change above it. Parse is flat (7.1 to 7.3 ms; the pruned sheet keeps 246 rules against 245). S4
  claims no speed win: it is a correctness and upkeep slice, and not slower within what this machine resolves.
- **The line's exit** names the `!important` that exists only to beat a finish outside chart-family:
  `lib/base/base.focus.css` (#2905), `palettes/a11y-base`, `lib/base/base.print-textures.css`.

## 10. Owner decisions (2026-12-05)

1. **Direction: optimize the CSS.** The owner: "I want us to focus on optimizing the css and my hunch is speed will come
   with it even if it is minimal." The refactor goes ahead for upkeep and for the speed a smaller, simpler sheet brings
   (parse is about 30 ms of CPU on every deck, §2.9; the sheet is 149 KiB gzip on every cold phone load, §2.10). Layout
   (slice L) drops to a small optional slice for the CLI HTML export only: the Studio already virtualizes (§2.10).
2. **Export sheets: yes.** The CLI's HTML and PDF exports carry only the CSS their deck uses ("they are static content
   and not editable"). Export-to-Marp keeps the whole sheet.
3. **Export sign-off: once for the whole line** (owner, 2026-12-05, answering the re-ask). Each slice that changes
   exported bytes must pass `tools/css-gate.mjs` with 0 differences, pixels included, before it is committed; the
   owner sees dark and light renders of a demo deck once, before the line's final merge. The per-deck export trim,
   the one slice that can drop content, gets its own renders before it merges.
4. **The "finish" name: keep both.** Finish is the Feybon axis (palette, drawing, `finish:` layers); `chart-finish:` is
   its chart setting. No rename.

5. **Bundles: trim the export only (2026-12-05, after S1.5).** Per-deck loading already exists: 205 modules and a
   scanner (`2026-10-18-on-demand-styles.md`), used by the Playground, with the Studio rollout owned by the
   optimization desk's plan (`2026-12-01-studio-styles-per-deck.md`, slices 2-4). This line builds only that note's
   step E5, the per-deck trim of the CLI HTML and PDF export, with the existing scanner and `tools/css-gate.mjs`. No
   second bundling system (#15).

6. **Studio: no regression, one sheet first (2026-12-05).** The owner asked whether 200+ module requests would slow the
   Studio. The October bench says one request per module is slower on medium and large decks (gallery 1.71 s whole,
   1.98 s modules), a 3-request hybrid gains only on small decks, and on a phone the cost is the loader's second
   render, not the bytes. Agreed order: shrink the one sheet first (every surface gains, no requests added); coarse
   chunks (5-8, chosen from the source before the first render) only where the optimization desk's bar measures a win
   (−0.3 s on a phone); per-deck trim for exports. The Studio does not load modules today, so this line cannot slow it;
   each slice still runs `docs/scripts/startup-bench.mjs` before and after.

7. **A compact sheet for browsers: yes, everywhere (owner, 2026-12-05, option A).** About 370 KB of what browsers read
   exists only because Marp needs flat CSS: the per-rule slide prefix (~9,200 copies in an export), the
   section/figure twin rules (49 KB) and flattened nesting (47 KB). The Studio, the Playground and HTML exports get a
   compact sheet; Marp and the VS Code preview keep the flat one. Accepted cost: the browser floor rises to Chrome 120,
   Safari 17.2 and Firefox 117 (late 2023); older browsers see unstyled slides. Also recorded: PDF, PNG and PPTX
   never carry the sheet and the HTML player already prunes per deck (`2026-11-19-bundle-legibility-and-slimming.md`
   §1 row 5), so the export trim (item 5) covers the plain CLI HTML file only.

   **Measured after the ruling (2026-12-05): nesting is smaller but slower, so it is re-asked.** A prototype folded
   the export's per-rule prefix into nesting blocks (3,956 rules folded, 163 KB less per export, 0 of 6,053 elements
   differ on the gallery). Interleaved A/B on the 120-slide gallery at 4× CPU, 21 runs each, thread time, median:
   parse −6.6%, recalc +5.6%, css +4.5%, ready +2.2% (+127 ms); with an attribute wrapper instead of `:not(section *)`,
   parse −8.8%, recalc +5.2%, ready +2.0%. At 1× CPU the change sits inside the noise (one 15-run round read recalc
   +12%, the next +1.7%). Chrome matches nested rules through `:is()`, which costs more than it saves in parsing. The
   recommendation is now to drop option A, keep the flat sheet and the browser floor, and take the levers that
   measured faster: the attribute prefix (S2b, recalc −4.3% on the gallery), the CLI HTML trim, and reshaping the
   costliest selectors. Shorter CSS is taken only where a 4× CPU A/B shows no slowdown.

8. **Option A dropped; speed levers and source-side shortening adopted (owner, 2026-12-05, "i'm aligned").** The
   shipped sheet stays flat and the browser floor stays. Speed: (1) the slide check reads a stamp the engine sets
   (S2b), (2) the CLI HTML export carries only its deck's rules, (3) the costliest selectors are reshaped. Source
   length: more files written with nesting (the build lowers them, as `base.table-reflow.css` already is), and
   engine-set markers in place of long exclusion lists. `@layer` is out of this line: it changes who wins for author
   CSS too and needs its own proposal (HARD RULE #26). Each step: `tools/css-gate.mjs` at 0 differences and a 4× CPU
   A/B with no slowdown.

**The CLI HTML trim, measured (2026-12-05).** `feybon.js` `prunePlainHtml` runs the player's kernel
(`prunePlayerHtml`, HARD RULE #15) on the finished plain `.html` with a one-view connector (`root: 'body'`, one
state, no reset); its computed-style gate ships the full sheet on any difference. `--player` prunes in its own
assembly; `--fluid` and `--read` are left whole (runtime classes, article markup). Kept rules: focus 232 of 5,813,
data-viz-gallery 729, the 120-slide gallery 1,464. Sameness (`tools/style-gate-lib.mjs` full fingerprint, custom
properties and pseudo-elements, screen and print): 0 of 448, 2,819 and 6,053 elements differ. Interleaved A/B at
4× CPU, 15 runs, thread time, median: focus parse −82%, recalc −61%, layout −23%, ready −39% (−515 ms); gallery
parse −58%, recalc −47%, layout −21%, ready −21% (−1.46 s). File size: focus 2.5 → 0.9 MB, gallery 3.5 → 2.2 MB.
Cost: export wall time, focus 1.9 → 3.8 s, gallery 7.0 → 11.1 s (the prune launches its own browser).

**The slide-check stamp (S2b), measured and held (2026-12-05).** `section:where([data-feybon-slide])` in place of
`section:where(:not(section *))`: gallery at 4× CPU, 21 runs, parse −10.9%, recalc +1.1%, ready −2.1% (both inside
the noise); 0 of 6,053 elements differ. Two consumers break: the player's chart detail card copies a section without
the stamp on purpose (`lib/runtime/chart-reveal/detail.mjs:104,170-178`), and `tools/check-viz-render.js` renders
unstamped reference slides. Held behind the trim; it lands only with both fixed.

**Reshaping the costliest selector, measured and dropped (2026-12-06).** Chrome's selector stats put
`section:where(:not(section *)) ::highlight(fey-said)` first on the gallery (51 ms of the trace, 25,529 attempts,
next 14 ms). Removing that arm outright, the upper bound of any reshape: recalc +3.4%, ready −3.4%, both inside the
noise (4× CPU, 15 runs). The per-selector stats do not predict what a change saves: the trace's instrumentation
inflates each selector, and the matching cost is spread across thousands of rules, not held by a few. Lever (3) has
no proven target; the measured lever is fewer rules (the trim above). For the Studio, which loads the whole sheet,
that is the optimization desk's per-deck loader (`2026-12-01-studio-styles-per-deck.md`), and the trim's numbers
are evidence for it.

**Source shortening, first pass: "not wide", tried and reverted (2026-12-06).** The most repeated guard in the
source lists the three non-wide families, `:where([data-family="tall"], [data-family="square"],
[data-family="strip"])`, 353 times in 22 hand-written sheets (272 in `chart-family.styles.css`). Rewritten as
`:where([data-family]:not([data-family="wide"]))` it rendered the same (`tools/css-gate.mjs --shapes`, new: the gallery
and data-viz-gallery as square, portrait and story, plus three phone-shaped examples, 12 checks, 0 differ) and saved
9.9 KB of source. The unit suite refused it for good reasons: wide is the UNSTAMPED default, so `[data-family="wide"]`
never matches and a test forbids it; the honest short form is then `:where([data-family])`, which says less to a
reader than naming the three shapes; and three tests read the long list on purpose (the stats math reflow rule, the
table's `table-layout: auto` arm that must name `square`, the stage's handheld chrome rule). 10 KB of source does not
pay for four weakened guards, so it was reverted. `--shapes` stays in the gate.
The S2b slide stamp is dropped: after the trim an export carries a few hundred rules, so its parse gain is near zero.
Reshaping the export's prune for speed (it launches its own browser, 0.8 s, and loads the page again, 1.9 s on the
gallery) is left: the separate browser is there because sharing the render browser crashed small containers.

9. **Clean and correct is its own reward; source shortening stays open (owner, 2026-12-06).** Asked whether the
   line had judged everything by what it could measure, the owner agreed and added: "a clean and correct is its own
   reward". Rule from here: a source change that makes the CSS shorter and clearer, and renders the same
   (`tools/css-gate.mjs` at 0 differences, no 4× CPU slowdown), ships on that alone. It does not need a speed gain.
   Speed numbers can veto a change only by showing a slowdown. The "not wide" revert above stands on correctness
   (four guards got weaker), not on speed. Item 8's source-side shortening is therefore **open, not done**: this PR
   ships the export trim. The shortening is its own line (`followups.d/3817-p2-css-source-clean.md`), judged by
   reading cost: the lines a person or an agent reads to change one layout, and the repeated guards per file.
   The trade-offs this PR asks the owner to weigh: export time grows (focus 1.9 → 3.8 s, gallery 7.0 → 11.1 s), and
   the prune's gate probes one view (no hover, focus or print states). It falls back to the full sheet on any
   difference it sees, but it cannot see a state it does not probe.

Slice order (§9) for this direction: S1.5 (the cross-commit gate and A/B bench) → S2b (the exact prefix fix) → S4 (the
chart spike) → S5 (gates) → S6 (charts) → S7 (base by rule, bundles, and the export subset) → S8 (Mermaid) → S9
(never-matched rules) → L (optional).

## 11. Related

- `engineering/decisions/2026-11-19-bundle-legibility-and-slimming.md`: the slimming plan this line absorbs (phases 2–4,
  6); guards G4 and G5.
- `engineering/decisions/2026-11-19-deterministic-authoring-audit/d-modifier-inventory.md`: the "engine-stamped" claim
  §2.7 corrects.
- `engineering/decisions/2026-12-01-studio-styles-per-deck.md`: the loader plan; §4.3 here replaces its slice 1.
- `engineering/decisions/2026-10-18-on-demand-styles.md`: the module manifest and the scanner.
- `engineering/decisions/2026-09-07-chart-design-language/slot-contract.md`: the mark slots this note completes.
- `engineering/cascade.md`: the cascade contract; this PR updates its `!important` inventory (§2.2).
