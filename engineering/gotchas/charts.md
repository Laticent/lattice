# Gotchas — Charts

One topic of the gotchas. Find a symptom in the generated index, `dist/engineering/gotchas.md`;
this file is the detail. Entry shape and the rule for adding one are in the [guide](../gotchas.md).

## Pie wedge borders off-by-one (`nth-child` vs `<defs>`)

- **Symptom:** A pie wedge's border doesn't match its fill — most
  visibly, the small teal slice rendered a rose/red border, drawing a
  stray red line at the 12-o'clock seam. Every wedge border was actually
  one slot ahead of its fill (blue wedge → orange border, etc.).
- **Cause:** The piechart SVG is `<svg><defs>…gradients…</defs><path
  class="wedge"/>…</svg>`. The `<defs>` block is the SVG's **first
  child**, so the wedge paths are children 2…N+1. Wedge fills are set
  inline per slice (correct), but wedge *borders* were assigned by
  `.wedge:nth-child(6n+k)` — and `nth-child` counts `<defs>` as #1, so
  every wedge picked up the *next* slot's `--catN-ink`. The 5th wedge
  landed on `nth-child(6)` → `--cat6` (rose).
- **Mitigation:** Wedge borders count by `nth-of-type` instead, which
  considers only `<path>` siblings and ignores `<defs>`
  (`lib/plugins/chart-family/kinds/piechart/piechart.styles.css`). Legend swatches
  keep `nth-child` — their flex container has no leading non-swatch
  sibling.
- **Triggered by:** Any piechart render (the `<defs>` is always emitted
  for the per-wedge radial gradients).
- **Removable when:** Never, while the gradients live in an in-SVG
  `<defs>`. (Moving wedges into a `<g>` wrapper would also fix it.)
- **Commits:** the per-color-mode audit fix.

---

## `chart-anima`: a gradient-filled chart animates as bare OUTLINES (duplicate `<defs>` ids)

- **Symptom:** an opted-in pie/quadrant/radar (`chart-anima`) animates on the
  live surfaces with its wedges/areas rendered as **unfilled outlines** — the
  `fill:url(#pie-wedge-N)` gradient paints nothing — while the still poster and
  the legend swatches look correct.
- **Cause:** the host animates by mounting a **copy** of the chart's svg beside
  the original, which it merely hides (`display:none`), so BOTH carry the
  renderer's identical `<defs>` ids (`pie-wedge-N`). `url(#pie-wedge-N)` resolves
  to the *first* match in the document — the `display:none` poster's def — which
  a hidden subtree does not serve as a paint server. → empty fill. The funnel
  never hit this (CSS fills, no gradient defs).
- **Fix:** `chartToScene` (`docs/src/lib/anima/chart.ts` `namespaceInternalRefs`)
  prefixes the copy's `<defs>` ids + their `url(#…)`/`href` refs with a unique
  per-hydration token, so the animated svg is self-contained.
- **Boundary (host property):** the hazard is really a property of the shared
  host mount (`anima/hydrate.ts` hides + copies identical markup), NOT of charts.
  A baked `data-scene-spec` **svg scene** carrying gradient/clip/mask defs would
  inherit the same bug — today's spec scenes are Vivus line-art (no such defs),
  so they're unaffected. If that changes, the host mount needs the same
  namespacing (or `poster.remove()` instead of `display:none`).

---

## Chart renders as a thumbnail after an ancestor gains `container-type` (cqh re-basing)

- **Symptom:** A chart that used to fill its slide renders tiny — correct
  proportions, correct chrome, just a fraction of its intended size. Every
  automated gate stays green (the regression goldens were blessed *with* the
  shrunken render, so nothing drifts). Hit the common quadrant
  (default/magic/bubble/trail/threshold): it shrank to ~a third of its size
  and shipped that way in the blessed gallery PDFs.
- **Cause:** `cqi`/`cqh` resolve against the **nearest** `container-type`
  ancestor, so giving any intermediate box size containment silently
  re-bases every container unit below it. The quadrant SVG carried
  `max-height: 50cqh` written when the slide `section` was the only query
  container ("cap at half the slide"). The Form work later made
  `.chart-body` a size container (`chart-family.styles.css` §IN-FORM — needed so
  in-form SVGs can size off the real available area), and the same `50cqh`
  became "half the chart-body" ≈ a sixth of the slide. The cohort variant
  was already on the Form-aware `100cqh` pattern and never shrank — the
  discrepancy between variants is the tell.
- **Mitigation:** The common quadrant now mirrors the pie's in-form pattern
  (`piechart.styles.css` §IN-FORM, `2026-06-15-form-chart-clip.md`): figure
  collapsed with `display:contents`, SVG `height:100cqh` off the chart-body
  (`quadrant.styles.css`). When adding a `container-type` to any wrapper,
  grep the subtree for `cq*` units first — each one's basis just changed.
- **Triggered by:** Adding `container-type` to an element whose descendants
  already use container units sized against a higher container; blessing
  goldens without eyeballing the pages (HARD RULE #23 — a bless is a claim
  you looked).
- **Removable when:** Never — it's how container units scope. The guard is
  the grep habit plus actually looking at re-blessed goldens.
- **Commits:** the quadrant in-form fill fix.

---

## Chart caption swallowed when `_footer` is set

- **Symptom:** A trailing caption paragraph on a chart-frame slide
  (piechart, gantt, radar, timeline-list, …) renders as a raw,
  full-width, body-size `<p>` flush against the slide's **left edge**
  instead of the centered, mono, meta-size `.chart-caption` with its
  hairline. Looks like content "overflowing" the chart. Reproduced on
  the `gallery-jargon.md` donut slide; the per-layout galleries
  never tripped it because none pairs a trailing caption with a footer
  on a non-`cover` chart.
- **Cause:** `wrapChartFrame` lifts the caption from the last `<p>` in
  the post-body region with an **end-of-string** anchor
  (`/<p…>(…)<\/p>\s*$/`). A `_footer:` directive makes Marpit append
  `<footer>…</footer>` after the user's paragraph, so the section ends
  `…</p><footer>…</footer>` — the `$` never matches, the caption is
  never lifted into `.chart-caption`, and it survives as a bare
  `<section>`-level paragraph (full content width, left-aligned).
- **Mitigation:** `wrapChartFrame`
  (`lib/plugins/chart-family/chart-family.dispatch.js`) peels a
  trailing `<footer>…</footer>` off before matching the caption, then
  re-appends it so footer order is preserved. The fix is single-source
  — the emulator and runtime bundle the same kernel, so all three
  render paths and all 13 chart-frame layouts are covered by the one
  change.
- **Triggered by:** Any chart-frame slide that has BOTH a trailing
  caption paragraph AND a `_footer` (or deck-level `footer:`) — i.e.
  essentially every real deck slide that wants a caption.
- **Removable when:** Never, while a `_footer` directive can follow the
  caption in the section body.
- **Commits:** the chart caption + footer fix.

## Charts export black/unstyled from the Studio image PDF or PPTX

- **Symptom:** A deck exported through the browser's one-click image PDF (or PPTX) renders every CSS-only slide perfectly, but SVG **chart** slides come out corrupted: radar/pie shapes solid black, gradient fills gone, the chart drawn at the wrong scale, axis/label text huge and overlapping in default black. The same deck renders the charts perfectly in the live preview AND through the Feybon CLI.
- **Cause:** html-to-image (the export rasterizer's clone step) inlines computed styles onto **HTMLElements only** — nested `SVGElement`s keep just their classes/attributes. Chart styling lives in the stylesheet (`chart-family.styles.css`) and gradient `<stop>`s carry raw `var()` expressions, so the serialized clone loses all of it: unspecified `fill` paints SVG-default black, unresolvable `var()` stops go black, the CSS-sized root (viewBox, no width/height attributes) rescales, and label font-sizes vanish. Mermaid/function-plot survive because they embed their own `<style>` **inside** the svg, which `cloneNode` keeps.
- **Mitigation (retired 2026-11-12):** `flattenChartSvgs` (studio/export/deck-export.js `sectionsOf`) baked every stylesheet-styled chart `<svg>` in the capture frame with `flattenSvgStyles` before each shot. The capture exports now draw through the slide camera (`lib/core/slide-camera.mjs`, 2026-10-25), which lays each slide out WITH the page's stylesheet, so the html-to-image clone this worked around is gone and the bake was retired (owner's D2 on #3148). It cost a style pass over every chart: 11 s of a WebKit print of a nine-heatmap deck (Playwright WebKit; not measured on a device); all 28 chart kinds compared with and without it, in print, PDF, PowerPoint and images, Chromium and WebKit, light and dark, differ only in anti-aliased edges. If a capture path ever goes back to cloning a slide into a document without its stylesheet, this symptom returns. It did once: the Studio map's posters stayed on html-to-image when the exports moved, and every chart tile drew black with oversized labels until they moved to the camera too (2026-12-11, `docs/src/components/studio/pool-capture.ts`; guarded by the chart test in `docs/e2e/studio-map-posters.spec.ts`, which compares each chart poster with the live preview). The `chart-export` e2e journey pins the outcome: every exported slide picture must look like the same slide on screen. For any export-pipeline change, eyeball `test/fixtures/export-coverage-deck.md` through the real Share → PDF (see `engineering/visual-review.md` § The export surface).
- **Triggered by:** Any stylesheet-styled inline `<svg>` (the chart family) in a deck exported via the browser image pipeline. Found exporting the jargon gallery on an iPhone — masked until the export-crash fix (#709) let large decks finish; pre-existing all along.
- **Removable when:** removed: the capture pipeline was replaced by one that carries the document stylesheet (the slide camera).
- **Commits:** The chart-flatten branch (#715); retired by the PR that removed `flattenChartSvgs` (2026-11-12); the outcome is pinned by `docs/e2e/journeys/chart-export.spec.ts`. The poster recurrence: `fix/studio-chart-posters` (2026-12-11).

## Charts render black in the Studio Webpage player's Read · Article view

- **Symptom:** A deck exported from the Studio as a **Webpage (.html)** plays fine in Present and Read · Slides, but in **Read · Article** every chart is wrong: radar, pie, bar and heatmap marks solid black; kanban, progress, roadmap and timeline-list unstyled text. Dark mode also leaves the player's chrome and the article page white. The same deck exported with the CLI (`--player`) is correct everywhere.
- **Cause:** The Studio renders through the browser engine, which **packs** the palette for the live preview (`packTheme` in `lib/engine/css.js`): every rule is scoped to the inside of a slide, and `:root` moves onto the slide as `:where(section):not([\20 root])`. The export used to strip only the wrapper (`article.feybon > `). Read · Article lifts each chart's figure **out** of its slide, so it matched neither the chart's re-host rules (`figure.chart-frame …` had packed to `section figure.chart-frame …`, and `.chart-frame`'s palette block to `section .chart-frame`) nor any palette token. SVG's initial `fill` is black. The CLI never packs, so it never had the bug. A packed `section h2` cannot be told apart from a rule written `section h2`, and `feybon.css` writes 637 of those, so the pack's scoping cannot be undone after the fact.
- **Mitigation:** The export renders with `{ styles: 'flat' }` (the engine's named flat mode; it was `{ flatCss: true }` until 2026-09-25), and the engine returns `flatCss`: the same pack, with every arm it re-scoped ALSO emitted as written (`packSelector`'s `flat` mode). Inside a slide the packed arm still wins. Outside one, the written arm matches exactly what the CLI's copy of the rule matches. Two slide-side effects, both measured: (1) arms led by a section-level `:where([data-family=…])` filter can now match inside a slide, but every one is headed by a re-host `figure.<chart>` that no slide emits; (2) with `:root` present, `themeDualMode` now flattens the dark tokens exactly as it does for the CLI (it found no `:root` block before). Across 278 before/after slide captures (a 23-slide chart gallery and the 116-slide gallery, light and dark), no slide content changed. `css` stays the preview shape for the diagram bake's capture frame. Pinned in `test/unit/engine/css-scope.test.js` (the FLAT block), and gated on the rendered surface by `check:render`'s copy-parity pass, which compares every chart's Read · Article copy against its slide and fails on a lost paint (309 distinct losses with the old pack). A new render wrapper must carry `flatCss` through: `lib/playground/index.js` rebuilds the result object field by field, and it silently dropped the field on the first attempt.
- **Triggered by:** Any chart in a Studio Webpage export, viewed in Read · Article. Reported 2026-09-24 as "the radar renders black and white". It followed the earlier map/quadrant/radar black-tile bug in `gotchas/marp.md`, which fixed the SLIDE arm of the same selectors and left the figure arm packed under a slide.
- **Not this:** The Studio's own in-app **Reading view** (`ReadArticle.tsx`) showed the same black charts for a different reason: it shipped no deck stylesheet at all, because it renders in the app's top-level document. Since 2026-09-25 it ships the flat pack pruned and fenced to its figures (`scopeReHostedCss`); see `2026-09-24-one-style-delivery-spine.md` §8.1.

## A `::before` rule is pruned from a Studio sheet though its element is on the page

- **Symptom:** In a sheet the Studio prunes (the Reading view's deck sheet, the Webpage export's used-selector prune), every `::before`/`::after` decoration is missing: roadmap state markers, legend discs. The same deck from the CLI is fine.
- **Cause:** The Studio's engine bundle ships `feybon.css` minified, and the minifier writes `::before` in its CSS 2 form, `:before`. css-tree parses the one-colon form as a pseudo-CLASS, so `baseSelectorString` kept it in the base and asked `querySelector` for `.x:before`, which never matches. The CLI's sheet is unminified but not free of it: it still carries KaTeX's one-colon rules (`.katex .eqn-num:before` and others).
- **Mitigation:** `collectBaseSelectors` / `prunePlayerCss` take `legacyPseudoElements`, which treats `:before`, `:after`, `:first-line` and `:first-letter` as pseudo-elements, and the Reading view's `scopeReHostedCss` opts in. Pinned in `test/unit/export/rehost-scope.test.js` and on the real surface by `docs/e2e/studio-read-article-charts.spec.ts`, which fails on 15 of 15 roadmap markers without it. The PLAYER prune does not opt in yet: that changes export bytes, so it rides with the CLI convergence (`2026-09-24-one-style-delivery-spine.md` §8 step 4).
- **Triggered by:** A prune whose input came through the Studio's engine bundle, or any sheet carrying KaTeX. The Webpage export's prune likely escapes it by failing its computed-style gate and shipping the full sheet.

## A chart's code package renders differently from the in-repo render on a symmetric layout

- **Symptom:** `test/integration/export/code-package-parity.test.js` fails for one chart with "the package differs from the in-repo render" on a slide whose layout is left–right or top–bottom symmetric. The picture looks identical by eye; a diff shows one mark a fraction of a unit off center, or two mirror-image labels emitted in the opposite order.
- **Cause:** The package runs the transform in Chromium's V8, the in-repo render in Node's. `sin`/`cos`/`hypot` may differ between the two in the last bits, so any branch that compares two values which are equal only by symmetry (`cum.findIndex((c) => c >= want)` at exactly half an arc, or a `sort` on a key such as `|y|` that ties for mirror-image marks) can go different ways in the two engines. The engines are each deterministic, so every other gate passes.
- **Mitigation:** Never branch on an exact floating-point tie. Compare with a slack scaled to the quantity (`c >= want - T * 1e-9`), and sort on a quantized key (`Math.round(prio * 1e6)`) so a stable sort falls back to authored order. Trama's radial kernel carries both in `ellipseWing` and `placeLabels` (`docs/src/lib/trama/radial.ts`; they lived in `hub-spoke.transform.js` until #2512).
- **Triggered by:** Any chart transform whose layout search or label ordering branches on computed geometry. Found on hub-spoke (#2396) right after #2387 added the parity test: gallery slides 2 and 7 differed by 0.64 units and by label order.
- **Commits:** `dc7b174` on #2396.
