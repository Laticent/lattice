---
status: proposed
summary: >
  Lattice's stylesheet makes its selectors do two jobs, finding the element and deciding which rule wins, and that second job
  is where its weight and its speed go. 52% of lattice-min.css is selector text, much of it precedence logic (`:where()` to
  lower specificity, `:is()` and extra classes to raise it, `:not(lat-pane)` and `figure` twins to fence rules apart), and
  413 of its 920 `!important` are our chart finishes overriding our own chart paint. Proposed model - selectors only target;
  values replace through custom properties set on an ancestor (a component's slots); every package is scoped to one root, so
  its rules cannot match outside it; the base is defined by rule, not by how often decks match it; a chart finish is a theme
  for charts (token values), not a set of paint rules. Prime directive (owner, 2026-12-05) - every slide looks the same,
  measured by the computed-style gate and the goldens, and renders faster, measured against the S0 baseline in this note.
---

# CSS architecture: selectors target, values replace, packages scope

css-architecture line, session A, 2026-12-05. Draft PR #3817. 🗺️ plan approved by the owner (event `a01f4b70`).
**Docs and measurements only in this PR: no CSS bytes change.**

## 1. The ask, in the owner's words

> "We need to clean up, optimize and refactor our CSS. The prime directive is everything still looks the same but we are
> more efficient, scalable and sustainable. And we become a bunch faster at rendering a slide and entire decks."

> "This type of absolute jank and other jank like it needs to go away." (on the chart finishes' `!important` paint)

The owner's framing of the problem, which this note adopts: **it is a style placement and replacement problem.** A
property should be placed once and replaced by changing a value, never by stacking a stronger rule on top.

## 2. What the sheet is today (measured on main `138bb2a1f`, after `npm run build`)

### 2.1 Shape

| | Value |
|---|---|
| `dist/lattice-min.css` | 1,201 KB minified · 149 KB gzip · 106 KB brotli |
| Rules · selector arms · declarations | 5,793 · 9,318 · 18,442 (6,487 distinct) |
| Selector text · declaration text | 609 KB · 550 KB |
| `:where(…)` · `:not(…)` · `:is(…)` | 2,508 uses, 127 KB · 4,638 uses, 95 KB · 2,179 uses, 80 KB |
| `figure …` twin arms | 1,382 uses, 58 KB |
| Custom-property declarations | 3,836, 155 KB |
| Rules repeating another rule's exact declaration block | 1,554, 74 KB |
| `:has()` rules | 562 |

Compression hides the repetition on the wire (11:1 with brotli). It does not hide it from the browser, which parses,
indexes and matches every rule.

### 2.2 `!important`, by source

| Source | Count | Why |
|---|---|---|
| `lib/plugins/chart-family/chart-family.styles.generated.css` | 413 | a deck's chart finish repaints every mark over the chart kind's own paint (`engineering/chart-styling.md` §Specificity) |
| `lib/plugins/mermaid/mermaid.styles.css` | 412 | overrides the inline styles Mermaid writes: the legitimate case |
| `lib/base/base.print-textures.css` | 50 | accessibility textures that must beat the finish |
| `lib/plugins/function-plot/function-plot.styles.css` | 15 | external library inline styles |
| base modifiers, fluid view, focus, chart-family styles, image, callout, KaTeX | 30 | internal |
| **Total** | **920** | |

`engineering/cascade.md` §The `!important` inventory says 426 and calls the internal block "essentially gone". Both are
stale: the chart finishes alone are 413 internal `!important`.

### 2.3 Why the chart finishes paint with `!important`

`engineering/decisions/2026-09-07-chart-design-language/slot-contract.md` (revision 2, after the adversarial trio) designed
mark slots (`--mark-hue`, `--mark-ink`, `--mark-fill`) and found three constraints:

1. **Our chart kernels write inline styles and SVG presentation attributes** (a pie wedge is
   `style="fill:url(#pie-wedge-11-1)"`). Only `!important` beats an inline style.
2. **A gradient's `<stop>` is not a descendant of the mark,** so a variable set on the mark cannot reach it (9 of 21
   members paint this way).
3. **Bundle order:** chart-family CSS is bundled after every component, so at equal specificity it silently wins.

All three are self-inflicted. The kernels are ours and can write `var(--mark-fill, <default>)` instead of a literal. A
variable set on the **chart frame**, which contains both the marks and their `<defs>`, reaches every `<stop>` by
inheritance. And bundle order only matters when two rules set the same property; with one placing rule there is no
contest. This is a hypothesis until slice S4 proves it on a pie and a bar.

### 2.4 The base is chosen by frequency

`tools/style-needs-common.json` puts a module in the loader's floor when the token scan names it on at least 95% of example
decks. Today that floor is 44 modules, 166 KB, and it carries Mermaid's styles (59 KB, 36% of it) onto decks with no
diagram, because Mermaid selectors such as `section [class$=TitleText]` and `section svg[aria-roledescription] …` cannot be
ruled out by a token scan. The `head:` modules every slide needs (tokens, typography, elements, scaffold) are 49 KB.
#3722 already stopped the index over-matching chart finishes, table reflow and KaTeX; the model below removes the cause.

### 2.5 Co-usage

Across the 46 realistic decks in `exemplars/`, components are popular independently, not together: the strongest pair
(kpi + big-number) co-occurs only 1.5× more than chance. Where modules do travel together, it is one feature split across
files (KaTeX + the math layout, flowchart + state-chart, split-panel + its two modifiers). So the seam is the **package**,
not a usage cluster.

### 2.6 Speed baseline (S0)

`npm run bench:css -- --runs 5` (and `--cpu 4`) on `d19dd11d9`, 4-core sandbox, median of 5, ms. *css* is parse +
style recalc: the cost the stylesheet itself puts on a render. *ready* is load to settled.

| Deck | 1x parse | 1x recalc | 1x css | 1x ready | 4x css | 4x ready |
|---|---|---|---|---|---|---|
| `test/integration/baseline-decks/gallery.md` (120 slides) | 50 | 393 | 445 | 1,986 | 2,335 | 8,313 |
| `examples/data-viz-gallery.md` | 43 | 133 | 177 | 861 | 1,399 | 3,547 |
| `examples/portrait-roadmap.md` | 45 | 45 | 92 | 256 | 506 | 1,334 |
| `examples/focus.md` | 46 | 35 | 82 | 338 | 484 | 1,643 |
| `exemplars/corporate/board-update.md` | 42 | 27 | 70 | 253 | 499 | 1,277 |

What it says:

- **Parse is a flat tax of about 45 ms (220 ms at 4x) on every deck,** however small: it is the whole sheet, paid even
  by a 6-slide board update. Only a smaller sheet (§4.3, §4.4) removes it.
- **Recalc grows with the deck** and is 8× parse on the gallery: on big decks, matching is the cost (§3, §4.2).
- At 4x, a phone-class CPU, a small deck spends about 500 ms, 40% of its time to ready, on CSS alone.

Still to run for the slices that touch them: `npm run bench`, `tools/bench-pdf-export.mjs` and the Studio benches
(`docs/scripts/startup-bench.mjs`, `frame-bench.mjs`). Load average was 2 to 3 during the run, so a later slice compares
against a fresh baseline taken on the same machine in the same session, not against this table alone.

An earlier trace taken while the census loaded the machine put `examples/focus.md` recalc at 28× parse; the quieter run
above puts it below parse, so that figure is withdrawn. The same trace named the most expensive selector:
`section:where(:not(section *)) ::highlight(lat-said)`, tested against every element. `bench:css --selectors` re-ranks
selectors on the heavy decks in S1's second pass.

### 2.7 Never-matched rules (S1)

`tools/css-census/run.sh` runs two passes over 668 decks (examples, exemplars, the gallery, every component gallery and
fixture, the test decks):

1. **Engine pass, in jsdom:** each deck in 8 variants (as authored; square, portrait, story, mobile, standard and card
   shapes; dark): 5,344 renders, 0 failures.
2. **Browser pass, in Chrome:** each deck's CLI export, loaded until the runtime settles; then the gallery in all 33
   palettes, in print mode and as the HTML player: 703 loads, 0 failures. It sees what the runtime adds after load and
   what the CLI stamps from files.

Each selector arm that neither pass matched is classified by what could produce its missing classes. Mermaid and KaTeX are
set aside: their markup comes from their libraries.

**Our own CSS is 5,293 rules. 1,088 of them (21%) never matched in either pass, 218 KB of the 1,381 KB reading copy.** A
further 230 KB are dead arms inside rules that do match. The engine pass alone said 1,422 rules (27%): the browser pass
moved 334 rules to live: mostly the CLI's image stamps and what the runtime adds to roadmaps, flowcharts and state
charts, then the HTML player. So "never
matched" overstated dead CSS by a quarter, and it still does wherever a host neither pass runs is involved.

| Why nothing matched | Rules | KB | What it means |
|---|---|---|---|
| Combination: every class exists, never together | 628 | 141 | a variant crossed with a shape or mode no deck uses; live in principle, untested in fact |
| Code-produced: the classes come only from code or the runtime | 446 | 73 | set by code on a path no deck reached, or by a host neither pass ran |
| Both of the above | 11 | 3 | |
| No producer anywhere | 3 | 0.4 | orphans, below |

Largest by source (dead rules out of all the source's rules):

| Source | Dead / all | KB |
|---|---|---|
| `chart-family.styles.generated.css` | 88 / 245 | 46.4 |
| `base.modifiers.css` | 106 / 278 | 21.8 |
| `base.table-reflow.css` | 29 / 162 | 12.4 |
| `base.treatments.css` · `base.sketch.css` | 18 / 32 · 25 / 52 | 9.1 · 8.4 |
| `roadmap` · `base.finish.css` · `base.print-textures.css` | 19 / 111 · 23 / 72 · 32 / 57 | 6.9 · 6.8 · 6.6 |
| `flowchart` · `split-panel` · `state-chart` | 66 / 146 · 29 / 189 · 56 / 135 | 6.4 · 6.3 · 6.2 |
| `base.fluid-view.css` | 24 / 24 | 6.1 |
| 77 other sources | 573 | 74.7 |

The chart finishes lead again: 88 dead rules, the paint rules of §2.3 for kinds and finishes no deck combines.

**What neither pass sees,** so a rule there is unproven, not dead: Studio; the fluid viewer (`base.fluid-view.css` reads
24 of 24); print on decks other than the gallery; accessibility textures (`base.print-textures.css`: the 33 palettes
matched none of its rules, so whatever turns them on is not a palette alone); Mermaid and KaTeX markup.

**Orphan histories** (git log on the CSS and on every producer the classes ever had):

| Classes | Added | Producer | Verdict |
|---|---|---|---|
| `cards-grid-inner`, `cards-stack-inner` | first commit `82d22e2a7`, 2026-05-03 | the old emulator (`lattice.js`, renamed `lattice-emulator.js` on 05-07); lost when the engine replaced it. Only `-inner--ordered` survives, as a query in `lib/core/card-tag-equalize.js` | dead since May. The 11-19 audit (#3308) lists `cards-grid-inner` as "engine-stamped": it is not |
| `.is-hot` (collage) | #2635, 2026-10-12 | never produced; #2788 added `[data-host-hover]` for the same job | dead |
| `inv-pairs` | #1220, 2026-07-28 | none; only a test uses the name as an example string | dead |
| `topic-lede` | | the carousel's lede-page split (`lib/core/carousel.js`) builds it from a template | live; the classifier missed the template |
| `lat-never` | | none, on purpose: a selector that never matches, used to raise specificity | a guard pattern §3 retires |
| `inherited__` | | highlight.js | external, keep |

So even the no-producer list mixes truly dead rules with live, external and deliberate ones. Nothing gets deleted on the census alone:
slice S9 gives each never-matched rule an owner, a demo deck that exercises it, or removal behind the computed-style gate.
Before S9, a second census pass covers the CLI path, every palette and the runtime-added classes in a browser, which
moves most of the code-produced and blind-spot rules out of the list.

### 2.8 Which selectors cost the most (S1)

`npm run bench:css -- <deck> --selectors 20` on the gallery, `data-viz-gallery` and `focus`, summed over one traced load
each. Selector stats slow Chrome, so read the ranking, not the absolute times.

| µs | Attempts | Matches | Selector (shortened) | What it is |
|---|---|---|---|---|
| 94,299 | 38,384 | 36,745 | `section… ::highlight(lat-said)` | a highlight tested on every element: 4× the next |
| 25,357 | 38,384 | 18,545 | `:where(section:not(section *)) :where(*)` | a universal descendant rule |
| 16,744 | 38,384 | 3,130 | `section….chart-frame svg :is(.bar-mark, …)` | a chart rule tested on every element |
| 14,936 | 76,768 | 8 | `:where(section.contact, section.wifi, …)` | 76,768 tries for 8 matches |
| 14,750 | 38,384 | 238 | `section…:is(.chart-finish-pigment, …) :where(:is([data-hue=…` | a chart finish (§2.3) |
| 13,619 | 38,384 | 0 | `section… :where(:is(pre, marp-pre):not(…):h…` | code guard, matched nothing |
| 11,995 | 38,384 | 36 | `section….chart-finish-pigment :where(.flowchart-figure…` | a chart finish |
| 11,816 | 38,384 | 0 | `section…:not(.math) :is(.katex, mjx-container)` | a math guard, matched nothing |
| 11,807 | 23,433 | 1 | `section… [class$="TitleText"]` | Mermaid, unscoped (§2.4) |
| 11,724 | 38,384 | 0 | `section… :where(section) :where(*)` | matched nothing |

Of the 20 costliest selectors, 7 matched nothing and 8 belong to chart finishes, Mermaid or KaTeX on slides that may not
use them. Each is tested against every element of every slide because nothing scopes it to its package. That is the
measured case for §4.2: under a package root, the browser rejects these at the root instead of at each element.

## 3. The cause

**Selectors carry precedence.** A selector should say *where*. In this sheet it also says *who wins*, so it grows weapons:
`:where()` to lose, `:is()` and extra classes to win, `:not(lat-pane)` and `figure` twins to stay out of places it would win
wrongly, and `!important` when specificity runs out. Each weapon is a cost the browser pays on every element it matches,
and a trap for the next author, who must know every competing rule to change one.

Three habits feed it:

1. **Rules place literal values that others must beat,** instead of reading a value others can set.
2. **Packages are not scoped.** A rule can match anywhere, so it carries guards against everywhere.
3. **The base is decided by frequency,** so a loose selector is "needed everywhere" and nobody notices.

## 4. The model

### 4.1 Selectors target; values replace

- **One placing rule per property per element kind.** `.bar { fill: var(--mark-fill, var(--chart-cat-1-fill)); }` is the
  only rule in the sheet that sets a bar's `fill`.
- **Everything else sets values, never properties.** A component's default, a deck's theme, a chart finish, a slide
  modifier and an accessibility palette each set custom properties on an ancestor. Inheritance decides: the nearest
  ancestor wins.
- **Precedence is written as where a value is set, not as selector weight:** component default → deck theme → chart finish
  (on the chart frame) → slide modifier → accessibility palette.
- **A component declares its slots:** the custom properties it reads, in its manifest. A finish, theme or modifier may set
  only declared slots.
- **`!important` is for external markup only:** Mermaid, KaTeX and function-plot write inline styles we do not control.
  Internal `!important` goes to zero.

### 4.2 Every package is scoped to one root

A package is a component, a plugin, a base part or a finish, with its own folder. All its rules sit under one root
selector: the component's slide class, `.chart-frame` for chart kinds, the diagram container for Mermaid. A rule cannot
match outside its package. That makes the guard patterns (`:not(lat-pane)`, `figure` twins, `:where([data-family=…])`
fences) unnecessary: they exist to keep rules out of places scoping already excludes.

### 4.3 The base is defined by rule

Base is what every slide needs to render correctly with no layout at all: tokens, typography, elements, the frame, the
cell stage, meta, pagination and the universal modifiers (dark, light, silent, divider, fit and clip marks). Target about
120 KB minified, all of it matched by every deck. Frequency decides only what to prefetch.

### 4.4 One bundle per package; heavy packages split along their own seams

| Package | Seams |
|---|---|
| Charts | core + one file per kind (28 kinds already have their own folders) + one token set per finish |
| Mermaid | core + one file per diagram type |
| Table reflow | by slide shape (half its rules serve `square` and `strip`) |
| `base.modifiers` | universal parts to the base; feature-owned parts (split-compare, deck-logo, collage) to their owners |

Source order stays the master sheet's order (no `@layer`, HARD RULE #26). Marp export keeps one whole sheet.

### 4.5 A chart finish is a theme for charts

Chart kinds become finish-blind, the way layouts are palette-blind. A finish (pigment, tone, etch) is a set of token values
on the chart frame. No finish paint rules, no `!important`, no finish class stamped on every slide. The slide *finish*
(the backdrop) is a different thing with the same name; the rename is a question for the owner when S6 starts.

## 5. The prime directive, as gates

Every slice on this line must pass all of these, or it does not merge:

| Promise | Gate |
|---|---|
| Looks the same | computed style of every element and `::before`/`::after`, every deck, screen and print, light and dark, every palette: 0 differences (the harness `tools/style-loader-gate.mjs` and `tools/style-needs-audit.mjs` already use); goldens pixel-identical |
| Faster | `npm run bench:css` on its five decks at 1x and 4x, better than §2.6; plus the bench the slice's path touches (`npm run bench`, `bench-pdf-export`, the Studio benches) |
| Export bytes | a change to exported CSS ships dark and light renders of a demo deck to the owner first (Quality Bar) |
| Sustainable | the slice leaves the gate in §6 that stops its pattern from coming back |

## 6. Gates to add (slice S5; the gate design goes to the owner first, because it touches lint and CI)

- **Scoped roots:** every rule in a package's sheet starts with that package's root.
- **Internal `!important` ratchet:** the count outside the external-markup sheets may only fall.
- **Guard ratchet:** `:not(lat-pane)`, `figure` twin arms and `:where([data-family=…])` fences may only fall.
- **Slot check:** a finish, theme or modifier sets only slots a component declares.

## 7. Risks

- Some kernels may need to change to emit `var()` instead of literal colors (S4 finds out on a pie and a bar first).
- `packSelector` (`lib/engine/css.js`) rewrites selectors for the live hosts; a scoped root must survive it (the
  slot-contract note §3a records one root that did not).
- `lib/export/player-core.mjs` depends on the card's exact specificity (11-19 note, guard G5).
- Speed claims need the quiet-machine baseline; the census and the commit hooks share this sandbox's CPU and memory.

## 8. Related

- `engineering/decisions/2026-11-19-bundle-legibility-and-slimming.md`: the slimming plan this line absorbs (phases 2–4, 6).
- `engineering/decisions/2026-12-01-studio-styles-per-deck.md`: the loader plan; §4.3 here replaces its slice 1.
- `engineering/decisions/2026-10-18-on-demand-styles.md`: the module manifest and the scanner.
- `engineering/decisions/2026-09-07-chart-design-language/slot-contract.md`: the mark slots this note completes.
- `engineering/cascade.md`: the cascade contract; its `!important` inventory is stale (§2.2).
