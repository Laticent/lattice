---
name: chart-kind
description: "Use when adding a new chart kind to the chart family: manifest, pure SVG kernel, palette-blind chart CSS and the contrast contract."
kind: make
studio: false
---

# Skill — Create a chart kind

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.

> Add a data visualization to the chart family: a manifest, a pure SVG kernel that
> turns a bullet list into a chart sized to the shared frame, and palette-blind CSS
> that consumes chart tokens — never hex.

**Read this when** you need a new chart kind (a Cartesian plot, a new
distribution, a new comparison encoding) that the existing chart components (the
live roster is `LAYOUTS` in `lib/plugins/chart-family/shared/chart-registry.generated.js`) don't cover. **You'll produce** a kind folder under `lib/plugins/chart-family/kinds/`
whose kernel emits SVG through the shared `.chart-frame` dispatcher.

> **Changing how an EXISTING chart looks is a different job** — read
> `engineering/chart-styling.md` instead. It owns the structure/colour split, the
> SVG coordinate-space trap, the three finishes, and the verification order.

> Read the **`dataviz` skill first** for the medium-agnostic method (form
> heuristic, color formula, mark specs). This skill is how that method is realized
> in Lattice: its "swap the placeholder palette" step becomes the theme's
> `--cat-N` override hooks; its "runnable validator" becomes
> `test/unit/palette/chart-contrast.test.js`.

---

## The 10/10 bar

- **The chart matches the data shape**: parts-of-a-whole → `piechart`; a narrowing
  pipeline where the drop-off is the story → `funnel`; precise comparison of
  independent metrics → `progress` bars; two-axis scoring → `quadrant`;
  multi-attribute per-entity → `radar`.
- **≤ 6 categories.** Past six, perceptual distinction collapses (Wong 2011) — the
  categorical palette is capped at slot 6; consolidate a long tail into "Other."
- **Labels and values sit on the canvas, not on the colored mark** — so contrast is
  never at the mercy of a narrow band or a fill ramp.
- **The `## ` heading names the takeaway** ("Where the pipeline leaks", not
  "Funnel").
- **Color is theme tokens, never hex in the kernel.** Fill and mark always share
  the hue; neither canvas is louder than the other.
- **Contrast gated on both canvases**: text-on-fill ≥ 4.5:1 (AA), marks-vs-canvas
  ≥ 3:1 (WCAG 1.4.11), adjacent categories distinct.

---

## Mental model

A chart component is a component (`chart-kind` builds on `layout.md`) with
three distinguishing traits:

1. **It renders into the shared `.chart-frame` skeleton.** The dispatcher
   (`lib/plugins/chart-family/chart-family.dispatch.js`) recognizes your layout class, wraps the
   content in `.chart-frame > .chart-header / .chart-body / .chart-caption`, and
   calls your kernel to rewrite the inner list into chart markup. The eyebrow,
   title, subtitle, and caption bind positionally — you only build the body.
2. **The body is SVG, sized to the frame.** Your kernel emits
   `<svg viewBox preserveAspectRatio="xMidYMid meet" role="img">` with
   `<polygon>` / `<path>` / `<text>` marks. Each mark carries a `--i` index or a
   `data-ramp` step (1–9); **the kernel emits no color** — palette lives in CSS.
3. **It runs through the three-renderer dispatcher** (engine, CLI, VS Code
   runtime) — write-once, render-everywhere (HARD RULE #1). On a Marp render the
   chart is drawn by `lattice-runtime-min.js` with the same kernel, so in the VS
   Code preview it appears only at security level *Disable*.
4. **A trailing paragraph is the chart's caption.** It reaches the chart through
   the coda (`coda: { caption: true }`): the kernel takes it as the slide's
   paragraph beat and the chart draws it inside the figure. Declare the field;
   do not claim the paragraph.

**Substance is `series`** (a tabular DSL as bullets). Data is authored as a
markdown list where each `<li>` is one datapoint: **lead text = label**, **trailing
`` `inline-code` `` = the value**. Never front matter, never a data file, never an
HTML table (the sole exception is `roadmap`, whose body is a markdown table).

---

## Where it lives

```text
lib/plugins/chart-family/kinds/<name>/
  <name>.manifest.json     ← function evidence/progression · form canvas · substance series · bucket chart
  <name>.styles.css        ← interior only; consumes --chart-cat-N-* / --state-X-*
  <name>.transform.js      ← the pure kernel: parse<Name> → build<Name> SVG
  <name>.docs.md           ← GENERATED
  <name>.gallery.md        ← GENERATED
```

Shared engine: the chart family PLUGIN (`lib/plugins/chart-family/`) owns
`chart-family.dispatch.js` (the dispatcher and the chart frame) and
`chart-family.styles.css` (the frame chrome and the categorical/semantic color
token model); the kernels' shared helpers stay in `lib/plugins/chart-family/shared/`:
`svg-legend.js` (SVG-native legend), `mark-detail.js` (per-mark reveal substrate),
`transform-utils.js`.

- **Dispatch registers itself.** Declare a `kernel` block in your manifest and
  the dispatcher finds you; `chart-family.dispatch.js` is not edited. The block FILLS the
  chart family plugin's `kernel` slot (`lib/plugins/chart-family/`), which is why
  your manifest needs no `plugins` block: filling the slot is requiring the plugin. **Everything else
  still does not** — see step 9 for the rosters that are hand-maintained and
  fail silently.
- **Declare your data marks in the same block.** `kernel.marks` is required: one
  row per mark you paint, carrying how it takes paint (`fill` / `bg` / `none`),
  what its body encodes (`hue` / `ramp` / `presence` / `layered` / `none`) and
  whether it carries text. A chart finish is a stylesheet, so those three facts
  are the whole of what a finish may do to your member — and a mark you do not
  declare is one no finish can reach. Get `paint: "none"` right in particular:
  it is the gate that stops a finish stepping a stroke that IS the mark. Verify
  with `node tools/chart-language-census.js <your.gallery.md> --check`, which
  measures `bears` off a real render rather than trusting the row.
  `engineering/decisions/2026-09-07-chart-design-language/mark-declaration.md`
- **Validate**: `test/unit/palette/chart-contrast.test.js`, `npm run scorecard`.

---

## The color story — this is the part that makes or breaks it

Charts own **their own two spectrums**, decoupled from the engine-wide `--cat-*`
palette:

- **Categorical — `--cat-1..8` (8 slots, cap 6 in practice).** Each slot has
  THREE levels derived from one hue, and a kernel consumes a level rather than
  building one: `--chart-cat-N-fill` is a restrained tint, `--chart-cat-N-body`
  the vivid 82% solid most marks paint, `--chart-cat-N-ink` the saturated
  mark/border. All three `color-mix` the hue toward the canvas on light and
  toward black on dark — **never into `--bg`, which muddies warm hues to brown.**
  **Every level shares the hue.** A theme overrides by setting `--cat-N` at
  `:root`; untuned themes inherit the Apple-inspired master set.
  **`-body` exists because this rule was already written here and five of ten
  call sites broke it anyway.** The 82% level had no token, so the recipe was
  retyped per site and drifted onto `var(--bg)` — invisible on light, where the
  two spellings agree, and on dark it painted a pie's legend swatch a different
  colour from the wedge it labelled. A rule with nothing to point at is a rule
  that gets retyped wrong.
- **Semantic / status — `--state-{pass,warn,fail,info,mute}-*`**, seeded from the
  base status fills `--pass-mark` … `--mute-mark` (the hue) and inks `--pass` … `--mute`
  (a status drawn as a line or text) that every theme curates. Text on a category fill reads
  `--chart-on-mark`, which is `--on-cat`: one ink (`engineering/chart-styling.md` §3). Text on a STATUS fill reads that
  status's own ink, `--status-on-ink` (set per `[data-s]` member, the theme's `--on-X-mark`), and a status shape's border
  reads `--state-X-edge`: the theme's status triplet (`engineering/decisions/2026-11-16-status-triplets.md`). A status is told apart by its drawn mark
  (`lib/core/status-marks.js`) and, for at risk and blocked, the signal ring; draw the mark on any new status shape.
  Encodes meaning: green=good, amber=caution, red=stop, blue=info/pilot,
  gray=deferred. Used by gantt bars, progress fills, status pills.
- **Sequential and diverging** — the theme's nine-step ramps `--seq-1..9` and `--div-1..9`, each
  step with its own ink `--on-seq-N` / `--on-div-N` (THEME 1.0 §4.1). A magnitude mark carries a
  `data-ramp` step and the stylesheet paints `var(--seq-N)`; the kernel classes, CSS paints, and no
  component mixes a ramp color. The map classes into all nine steps; the heatmap paints 1, 3, 5, 7, 9.
  A SIGNED mark carries a `data-div` step and paints `var(--div-N)` (`--div-1` the negative end, `--div-9` the
  positive): class it with `lib/plugins/chart-family/shared/diverging.js` (`divStep`, symmetric around zero), never
  your own cut. `heatmap diverging` and `map diverging` use all nine steps; `bar diverging` paints 2 and 8.
  "No data" is never a step and never color alone: an empty cell or region paints its ramp's `--seq-empty` /
  `--div-empty` AND carries a non-color mark (the heatmap's and the map's dotted edge in `--muted-mark`).

Your kernel consumes **only** `--chart-cat-N-fill` / `-body` / `-ink` (or
`--state-X-*`) and stays palette-blind. If you find yourself writing
`color-mix(… var(--chart-cat-N-hue) …)` in a kernel, you are rebuilding a level
that already exists — take the token. Cycle categorical marks with `nth-of-type(<path>)` — the
first SVG child is `<defs>`, so `nth-child` is off by one.

**Contrast targets** (authoring goal / gated floor): text-on-fill AA (≥4.5:1);
marks-vs-canvas ≥3:1; adjacent-slot distinctness ≥0.15 OKLab (authoring) / ≥0.06
(regression floor), first 6 slots only. **Assess the dark canvas hardest** — warm-hue
mud and value-collapse hide there.

---

## Recipe

1. **Pick coordinates**: `purpose: evidence` (or `progression`), `frame: canvas`,
   `content: series`, `stage: canvas`, `bucket: chart`. Confirm it's in the §4
   matrix.
2. **Write the manifest** (`funnel.manifest.json` is the template): `slots`,
   `skeleton`, `sample`, `stressDoc`, `whenToUse` (its first entry is the lead line: a `body`
   with no `title`), `antiPatterns`, `related`.
3. **Write the kernel** `<name>.transform.js` — a **pure CommonJS module**
   (`module.exports = { parse<Name>, build<Name> }`, the repo is CommonJS, not
   ESM): `parse<Name>(ulInner)` extracts `{label, value}` per `<li>` (use the
   shared list helpers + `mark-detail.splitDetail` for optional per-mark detail)
   and returns `null` when there's nothing to draw; `build<Name>(model,
   orientation)` returns the SVG string. **No hard-coded color.**
4. **Declare the dispatch in your manifest** — this is the step that actually makes
   it render, and it is one block, in your own folder:
   ```jsonc
   "kernel": { "figureClass": "<name>-figure" }   // the class on your figure root
   ```
   One key: the kernel is found at `<name>/<name>.transform.js` and its entrypoint
   is `transformSection(html, ctx)`, both by convention. Export it — usually two
   lines around your parse+build (see `funnel.transform.js`) — then `npm run build`.
   The generator picks the block up and freezes it into
   `lib/plugins/chart-family/shared/chart-registry.generated.js`; `chart-family.dispatch.js` is not touched.
   `figureClass` is how the frame finds your body, so it must be the class your
   kernel actually writes: get it wrong and the figure renders unwrapped.
   `checkChartKernels` (`tools/check-ownership.js`) catches all three.
5. **Write CSS** `<name>.styles.css`: style only the interior; consume
   `--chart-cat-N-fill/-ink` or `--state-X-*`. The `.chart-frame` chrome is
   already styled. **Unlayered** — no `@layer` wrapper (inert here; a layered rule
   loses to unlayered base rules, cascade.md) — and anchor every selector on
   `:is(section.<name>, figure.chart-frame)` so the fills also resolve in the
   Read·Article figure re-host, not only inside the slide `section`.
6. **Choose the legend** per the three-way test: color/size-categorical → integrated
   SVG key via `svg-legend.js`; wide diagram → bottom-center key; self-labeling →
   no key.
7. **Demo deck** `examples/<name>.md` + galleries; wire all three paths.
8. **Validate contrast** on both canvases; `npm run build:check` + `npm test`.
9. **Add yourself to the rosters the manifest does NOT drive.** The `kernel`
   block registers your dispatch and framing, and the `projection` block now
   registers everything the SILENT half of this list used to cost. What remains
   is hand-maintained. A census of the tree (2026-09-06, while seven members
   landed at once) found **sixteen** such rosters, not the six this step used to
   name — and the six it named were all in the SILENT half, so following this
   list alone used to leave you with a red build, and following only the gates
   left you with a chart that has no prose projection, no vector export, no
   scorecard credit and no docs entry.

   **DECLARE, don't enumerate — `projection` replaced nine of them.** Your
   manifest carries one block:

   ```jsonc
   "projection": { "figure": "svg", "data": true }
   ```

   `figure` says how your rendered visual survives being lifted off the slide —
   `svg` (one self-contained `<svg>`), `flow` (HTML+CSS, `cqi`-sized),
   `spatial` (needs a bounded box), `placeholder` (cannot be statically
   re-hosted), `bare` (no chart-frame), or `none` (no re-host producer at all).
   That one declaration feeds the prose projection's five sets, both vector
   export paths and the scorecard, and `familyOf()` falls back to your bucket so
   the docs picker finds you. **You cannot forget it:**
   `checkProjectionCoverage` fails the build for a chart-bucket component with no
   `projection.figure`. See
   `engineering/decisions/2026-09-13-projected-rosters.md`.

   **GATED — the build or a test goes red without these:**
   - `lib/core/split-facts.js` `TREATMENTS` — every chart is `'graphic'` (it
     never splits; overflow rings). Then `npm run split:treatments` and
     `npm run oracle:bless`.
   - `tools/check-ownership.js` `SANCTIONED_DENSITY_EXEMPT` — a chart's
     substance is a series, so there is no prose axis to measure.
   - `test/unit/components/gallery-contract.test.js` `VOICE_EXEMPT` — same reason.
   - `test/unit/components/component-manifest.test.js` — pins the chart-bucket
     COUNT and the exact name list. It goes red the moment your folder exists.
   - `test/unit/forms/stage-catalog.test.js` `EXPECTED_CANVAS`.
   - `test/integration/invariants/component-invariants.layer3.js` `CHARTS` — its
     real job is `TRANSFORM` membership, which suppresses the layer-1 "required
     slot selector resolves" check. A chart's `ul > li` is consumed by its
     kernel, so without this the integration tier fails layer 1.

   **PROJECTED — these nine were hand-maintained until 2026-09-13 and are now
   derived from your `projection` block. Listed so you know what the one
   declaration buys, and so a reader of an older branch can find them:**
   `MEDIA_LAYOUTS`, `CHART_TOKEN_LAYOUTS`, `FLOW_CHART_LAYOUTS`,
   `SPATIAL_BOUNDED_LAYOUTS` and `SPATIAL_PLACEHOLDER_LAYOUTS`
   (`lib/transformers/prose-projection.mjs`); `KEYED_CHART_LAYOUTS`
   (`lib/export/image-set.js`) and its copy as a local `const KEYED` inside a
   `page.evaluate()` in `tools/export-chart-svg.js`; `CLEAN_SVG_LAYOUTS`
   (`docs/src/components/studio/export/deck-export.js`); and `DATA_LAYOUTS`
   (`lib/authoring/scorecard.js`). Four of those held the identical twelve names.
   `docs/src/lib/families.mjs` stays hand-curated — it is an editorial taxonomy —
   but `familyOf()` now falls back to your bucket, so a chart lands in "Charts &
   diagrams" without an edit; add yourself only if you want a different shape
   family.

   **SILENT — no gate, no red test, just a capability your chart quietly lacks:**
   - `docs/src/playground/single-slide-render.ts` — the Studio chart-count chip (a regex
     alternation, not an array).
   - `docs/src/playground/chart-interact.js` `CHART_SVG_SEL` — without it the
     Present-mode mark reveal and detail popovers never attach.
   - `docs/src/lib/compose/registers.ts` `TABLE_UNSUITED` — else Compose offers
     "add a table" on a slide whose figure owns the whole stage.
   - `palettes/a11y-base/a11y-base.css` and `lib/base/base.print-textures.css` — the CVD and
     print TEXTURE channels. Give every categorical filled mark `data-cat="N"`
     and every stroked series mark `data-series="N"` and both files are a few
     rules rather than a per-chart block.
   - `test/fixtures/chart-fit.md` — else `npm run check:chart-fit` never renders
     your chart and the stage-clip check silently skips it.
   - Optionally `tools/check-viz-render.js` `CANVAS_TEXT` (contrast floors for
     text your kernel paints on the canvas) and `lib/core/chart-narration.js`
     `NARRATORS` (spoken facts in Present, captions and the webpage export).

   Folding the rest into the manifest the way dispatch and projection now are
   would be the right follow-up; until then, this list is the map. The four that
   resisted projection each need their own declared fact rather than a reuse of
   `projection` — `CHART_SVG_SEL` wants a selector (`bar` declares the figure
   class `bar-figure` but the selector is `.bar-svg`), and `ROLE_LAYOUTS` is
   measured per component precisely because inferring it from `render` got two
   backwards. See `engineering/decisions/2026-09-13-projected-rosters.md`
   § "What this does NOT cover".

---

## The contract / skeleton

Authoring (what the deck author writes):

```markdown
<!-- @meta{funnel} -->

`Pipeline · Q2 2026`

## Where the pipeline leaks.

- Visitors `12,000`
- Signups `4,200`
- Activated `1,800`
- Paid `620`
```

The kernel (pure CommonJS, color-free):

```js
// lib/plugins/chart-family/kinds/funnel/funnel.transform.js
function parseFunnel(ulInner) {          // the <li> HTML of the first list
  // → [{ label, value, num }]; return null/[] when there's nothing to draw
}
function buildFunnel(model, orientation) {
  // → '<svg viewBox … role="img">…</svg>'; marks carry --i / data-ramp, NO color
}
module.exports = { parseFunnel, buildFunnel };
```

The dispatch — recipe step 4 — in full. It is two things, both inside your own
component folder; nothing central is edited.

```js
// lib/plugins/chart-family/kinds/funnel/funnel.transform.js — the family's ratified entrypoint
const { spliceFirstList } = require('../_chart-family/transform-utils');

function transformSection(html, ctx) {
  return spliceFirstList(html, (ext) => {
    const model = parseFunnel(ext.inner);
    return model ? buildFunnel(model, ctx.orientation) : null;
  });
}
module.exports = { transformSection, parseFunnel, buildFunnel };
```

```jsonc
// lib/plugins/chart-family/kinds/funnel/funnel.manifest.json
"kernel": { "figureClass": "funnel-figure" }
// tools/build-chart-registry.js reads that into the frozen registry, and the
// shared transformChartSection(innerHtml, cls, orientation) dispatches on it.
// Proof: test/unit/components/chart-folder-drop.test.js drops a chart into a
// scratch copy of lib/ and renders it through the real engine.
```

`ctx` is `{ cls, classTokens, orientation, utils }`. A kernel written outside this
tree takes its helpers off `ctx.utils` rather than guessing a relative path;
in-tree kernels require `transform-utils` directly, as above.

The CSS — **unlayered** (no `@layer` wrapper: `@layer` is inert in the engine
bundle and a layered rule LOSES to an unlayered base rule regardless of
specificity — `engineering/cascade.md`; every shipped chart CSS is unlayered),
matched on `:is(section.<name>, figure.chart-frame)` so the colors resolve **both**
in the slide and in the Read·Article `<figure class="chart-frame">` re-host that
re-parents the chart SVG outside its `section`. Consumes tokens, cycles by hue:

```css
/* UNLAYERED — bare selectors, no @layer wrapper (cascade.md). This is the general
   CATEGORICAL idiom (as piechart's wedges do it): cycle distinct hues by index.
   Cycle only where hue has a JOB — a legend rail or leader line to BIND a mark to
   its name, or marks that touch and need SEPARATING. A member whose marks are
   directly labelled with clear space takes ONE hue, slot 1, and nothing else:
   funnel and timeline-list both do. See spend-rules.md §2 for the test. */
:is(section.<name>, figure.chart-frame) .mark:nth-of-type(1) { fill: var(--chart-cat-1-fill); stroke: var(--chart-cat-1-ink); }
:is(section.<name>, figure.chart-frame) .mark:nth-of-type(2) { fill: var(--chart-cat-2-fill); stroke: var(--chart-cat-2-ink); }
/* … label text sits on the canvas, not on the mark … */
:is(section.<name>, figure.chart-frame) text { fill: var(--text-heading); }
```

---

## What good looks like

- A `donut` (not solid pie) for a board deck — the hole reads as *composed* rather
  than as a missing slice.
- 3–6 categories; a long tail consolidated into "Other."
- Conversion % between funnel stages auto-computed; the widest value sets full
  width.
- Optional per-mark detail authored as a nested sublist — it drives the
  Present-mode reveal AND folds into the speaker note, with the static pixels
  byte-identical when absent.

---

## What bad looks like

- A hardcoded `fill: #0A6CE0` in the kernel — palette can't follow the theme.
- A pie of unrelated metrics that don't sum to a whole; a 2-slice pie (a percentage
  with extra steps); two pies side-by-side (humans can't compare wedge angles
  across figures).
- A funnel of non-monotonic or non-subset values — the taper lies.
- 8+ categories cycling the palette past slot 6.
- Labels printed *on* a narrow colored band where contrast is unreliable.
- Assuming the dark canvas is fine because light looked good.

---

## Ship checklist

- [ ] Coordinates: `evidence`/`progression` · `canvas` · `series` · `chart`.
- [ ] Kernel is pure, returns `null` when empty, emits `viewBox` SVG with
      `--i`/`data-ramp` marks and **no color**.
- [ ] Manifest carries a `kernel` block whose `figureClass` is the class the
      kernel really emits; kernel exports `transformSection`. No edit to
      `chart-family.dispatch.js`. (`checkChartKernels` in `tools/check-ownership.js` ties
      the declaration to the kernel source, so a mismatch is caught.)
- [ ] Added to every hand-maintained roster in step 9 — none of them is gated.
- [ ] CSS consumes `--chart-cat-N-*` / `--state-X-*` only; cycles via
      `nth-of-type`; **unlayered** (no `@layer` wrapper, cascade.md) and anchored on
      `:is(section.<name>, figure.chart-frame)`.
- [ ] Contrast green on light AND dark (`chart-contrast.test.js`); dark checked
      hardest.
- [ ] Demo deck + galleries; wired in all three render paths.
- [ ] `npm run build:check` + `npm test` green.

---

## Common mistakes

1. **Hardcoded color in the kernel** — always theme tokens in CSS.
2. **Exceeding 6 categories** or cycling past slot 6.
3. **`nth-child` instead of `nth-of-type`** — off by one because of `<defs>`.
4. **Wrapping the CSS in an `@layer components` block** — inert here; the rule silently
   loses the cascade to unlayered base rules (cascade.md). Author unlayered, and match
   `:is(section.<name>, figure.chart-frame)` so it also styles the figure re-host.
5. **Mixing the fill toward `--bg`** on dark — muddies warm hues; mix toward black.
6. **Labels on the mark** instead of the canvas.
7. **Front-matter or data-file input** — series data is markdown list + inline-code
   pills (roadmap's table is the only exception).
8. **Skipping the dark-canvas contrast check.**

---

## Canonical sources

- `lib/plugins/chart-family/shared/README.md` — the frame, the
  dispatcher, the kernel contract, the legend placement test.
- `design/chart-palette.md` — the curation
  rationale (two spectrums, hue vs value differentiation).
- `lib/plugins/chart-family/chart-family.styles.css` — the categorical + semantic
  token model.
- `design/theming.md` §Chart-family palette + §CVD palettes.
- `design/design-system.md` §5 (the four substances), §8.4 (the series plugin
  point).
- `test/unit/palette/chart-contrast.test.js` — the runnable contrast validator.
- The `dataviz` skill — the medium-agnostic method this realizes in Lattice.
- `lib/plugins/chart-family/kinds/funnel/` — the reference kernel.
