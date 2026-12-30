# Gotchas — CSS

One topic of the gotchas. Find a symptom in the generated index, `dist/engineering/gotchas.md`;
this file is the detail. Entry shape and the rule for adding one are in the [guide](../gotchas.md).

## An ink passes every contrast gate and still renders sub-AA (own-hue band · element opacity)

- **Symptom:** `node tools/contrast-audit.js` reports 0 failures,
  `tools/check-slide-contrast.js` reports the run comfortably above AA, `npm test`
  is green — and the rendered slide is hard to read. Most visible on `redline`'s
  struck clause and on `word-cloud gradient`'s mid-weight words.
- **Cause:** two blind spots, either sufficient on its own.
  1. **The background moves with the ink.** `contrast-audit` scores each ink
     against `--bg` / `--bg-alt`, the opaque canvases a palette declares. Several
     layouts paint the ink on a tint OF ITSELF instead — `--pass-bg` /
     `--fail-bg` are `color-mix(in srgb, var(--pass) 12%, transparent)`,
     `--stance-bg` is 9% of `--stance` (12% until #1830's swimlane; see below).
     Re-tuning the hue moves the band with it,
     so a value can be pushed a long way and gain almost nothing, and no
     canvas-based number describes what is on screen. Same class: an ink the BASE
     derives from a palette anchor (`--seq-700` is 45% of the way from `--seq-500`
     to `--seq-pole-high`, in OKLab) — `contrast-audit` skips the `feybon`
     @import, so it has never scored one at all. The derived stop is where a
     ramp anchor fails, not the anchor: an arm that reads beautifully itself can
     still land `--seq-700` under 3:1, or land it so close to `--seq-500` that
     the two tiers stop being two (#1697). (Retired by THEME 1.0's ramps: the
     word cloud reads curated `--seq-text-1..4` and the base derives no stops.)
     **The DEPTH of that tint is a weak lever, and cutting it has a floor.** Measured
     over all 32 palettes against `composed-contrast`'s own `evalSurface`: a uniform
     `--{pass,warn,fail}-bg` at 12% leaves 74 pairs below their bar, at 8% 56, and at
     2% — a wash that is not visibly a wash — still 35. The surfaces that fail hardest
     carry their own layout-local tint and never read the palette token at all. And
     the wash's own visibility against its host falls from a 1.22:1 median at 12% to
     1.08:1 at 5%, so past a point you are spending the signal to save it. The lever
     that DOES pay is making the ground opaque and independent of the tile — see
     `--kpi-{pass,warn}-pill-bg` — with one caveat: an opaque ground can then land on
     its tile's own color, so whatever carries the chip's edge (for kpi, its border)
     has to be modeled and floored rather than assumed.
     `engineering/decisions/2026-08-25-status-trio-joint-solve-model.md`.

     **A tier-named ink does not carry to a surface built to differ from the canvas.**
     `--text-secondary` / `--text-muted` have their AA contract against `--bg`. A kanban
     `[data-s]` card differs from it twice — the card fill sits lighter than the canvas in
     both modes, and the status wash then sits on that — and `.kanban-lane` was sub-AA on
     152 of 320 palette-modes there while every canvas-based number said it was a compliant
     secondary tier (#1788). When a layout moves an ink onto a surface it was not solved
     for, model that surface; the fix is usually a rung UP the ink scale, not a shallower
     ground.
- **Silent mis-scoring: a `color-mix()` nested inside another `color-mix()`'s argument.**
  `resolveTokenExpr` returns its input verbatim when it cannot reduce a value — that is the
  contract `tools/check-ownership.js` and `tools/composed-contrast.js` both rely on to tell
  "unresolved" from "resolved". It does NOT hold for a `color-mix()` sitting directly inside
  another `color-mix()`'s argument list: that reduces to a **plausible but wrong hex**, so a
  gate scores it confidently and incorrectly. Measured: the kanban status wash read `#897d7e`
  inlined and `#524647` — the pixel the page actually paints — with the inner mix hoisted to a
  token. Keep every surface expression one level deep, naming intermediates as tokens
  (`CHART_FAMILY_TOKENS` in `composed-contrast.js` is how). No shipped surface is written in
  the bad shape today; the risk is the next one.
  2. **`check-slide-contrast.js` cannot see `opacity`.** It reads computed `color`
     and the ancestor paints. A CSS opacity composites the whole subtree buffer —
     ink and background together — so the ink moves much further than its band.
     Its number for a run inside an opacity group is optimistic by construction:
     measured on indaco's `redline .stacked`, it reported ~5:1 where the rendered
     pixels were **3.21:1**, two nested washes deep (`del` at .85 inside a card at
     .78).
- **Fix / check:** score the surface, not the token —
  `node tools/composed-contrast.js [palette…]` composes the real stack (own-hue
  bands, nested cards, group opacity, base-derived stops) in both cascade orders,
  and is gated by `test/unit/palette/composed-surface-contrast.test.js`. For
  anything carrying an opacity, sample the rendered PIXELS; do not trust a
  computed-style reading. And prefer not to spend alpha at all —
  `base.tokens.css`'s own rule is "spend size or weight, not alpha."
- **Triggered by:** curating a status hue against the canvas; adding an `opacity`
  for de-emphasis on text; (before THEME 1.0's ramps) setting a `--seq-500` anchor
  without checking the STOPS the ramp derived from it.
- **Commits:** the surface gate + the redline/palette fixes it found (#1640); the
  canvas-relative ramp + the fifteen re-anchored dark arms (#1697).

## A contrast gate reports sub-AA for a run the rendered pixels show clearing (phantom underlay)

- **Symptom:** the rendered-DOM sweeps (`tools/check-slide-contrast.js`,
  `tools/palette-sweep.js`, and the gates over them) flag a text run well under its
  floor, while `tools/composed-contrast.js` scores the same pairing comfortably above
  it and the slide looks fine. Two runs of the SAME element type on the SAME slide can
  disagree — one at 4.90:1 and its neighbor at 4.18:1 — with identical markup,
  identical ancestors and identical computed colors.
- **Cause:** the prober decides which boxes paint *under* a run by geometric
  containment, and it used to test the run against each candidate's
  `getBoundingClientRect()`. For an **inline** box that wraps onto more than one line,
  that rectangle is the UNION of its line fragments — it spans the ragged gap at the end
  of every line, where the element paints nothing. A translucent inline neighbor is then
  counted as a background for the runs it sits *beside* rather than behind, and its tint is
  composited into their background a second time. Measured on `redline` at `cuoio-dark`: a
  two-line `<ins>` has a 3138x194 union box that swallows the whole paragraph, so the
  `<del>`s on those lines scored against a doubly-tinted `rgb(68,43,37)` while the
  screenshot shows `rgb(51,33,29)` behind all three.
- **Fix / check:** containment is per `getClientRects()` fragment now (`under()` in
  `tools/check-slide-contrast.js`); a block box has exactly one client rect and it IS
  its border box, so block underlays are unaffected. If a rendered number still looks
  wrong, **sample the pixels** — screenshot the run's rect and count colors — rather than
  re-deriving from the model that produced it. And treat the analytic gate agreeing with
  the rendered one as the check that a measurement fix was a fix: after this,
  `concrete-dark`'s `redline/del` reads 3.91 modeled and 3.89 rendered, where the two
  had differed by 0.7.
- **Triggered by:** any layout that puts translucent inline spans next to each other
  inside flowing text — `redline`'s `<ins>`/`<del>` pairs above all — especially once a
  palette's own darker ink is what paints there.
- **Commits:** the per-fragment containment fix and the ratcheted palette ceilings (#1789);
  the second, independent sighting on `cuoio-dark` that produced the pixel evidence above,
  and this entry (#1527). Two branches reached the same line of `under()` from different
  palettes in the same week, neither by reading the code — both were sent there by a rendered
  number that disagreed with a screenshot.

## `margin` corrupts measured layout (virtual lists, the Fit Spine) — HARD RULE #20

- **Symptom:** A measuring layout places boxes wrong — rows in a virtualised /
  windowed list overlap or leave gaps, the Fit Spine's collapse/shed/split fires at
  the wrong height, two stacked elements sit closer together than their declared
  spacing, or a measured slide's content height comes back short. The CSS "looks
  right," and a static screenshot can look fine, but anything that *reads* an
  element's box gets the wrong number.
- **Cause:** `margin` lives *outside* the border box. `getBoundingClientRect()` and
  `offsetHeight` report the border box, so they **do not include margin** — code that
  sums measured heights to position the next element silently loses every margin. On
  top of that, adjacent vertical margins **collapse** into one (the larger wins, not
  the sum), and a parent can collapse its child's margin through itself — so even the
  visual gap isn't the number you wrote. Both effects make `margin` un-measurable, and
  un-measurable spacing is poison to any layout that computes positions from sizes.
- **Mitigation:** Don't use `margin` for spacing in engine CSS. Put space *inside* a
  box with `padding`, and *between* flex/grid children with `gap` — both are part of
  the border box / the container's own geometry, so they measure cleanly and never
  collapse. `checkMarginDiscipline` in `tools/check-ownership.js` (HARD RULE #20)
  enforces a layout budget of **0** plus the enumerated `SANCTIONED_MARGINS` allowlist,
  hard-failing `build:check` on any unsanctioned margin (and on a *stale* sanction, so the
  list can't rot); a bare `margin: 0` reset is exempt (it adds no space).
- **Triggered by:** Any code path that measures an element to lay out another —
  virtual/windowed lists, the Fit Spine solver, fit-to-height scaling, export
  pagination.
- **Removable when:** Never — this is a property of the CSS box model, not a bug to
  be fixed upstream. The gate is the durable guard.
- **Commits:** HARD RULE #20 + the margin-discipline gate.

## A finish `::after` EDGE layer is clobbered by the pagination marker

- **Symptom:** A built-in finish's `edge` layer (the vignette in `halo`, the corner
  fold in `ledger`) renders in a standalone HTML mock but is **invisible in the real
  engine/emulator render** (PDF and on-page) whenever the deck shows page numbers.
  The wash/texture (section background) and the mark (`::before`) all paint normally;
  only the `::after` edge vanishes.
- **Cause:** `section.finish::after` (specificity 0,1,1) is the SAME pseudo-element as
  the engine's pagination marker, `article.feybon > section::after` (0,1,2), which sets
  `position:absolute; bottom/right: …` for the page number. The higher-specificity
  scaffold rule wins, so the finish edge pseudo collapses to the page-number box
  (top/left resolve to `auto`, width/height to `auto`) and its background never fills.
- **Mitigation (used by the `frame` edge / `gallery` preset):** Draw an edge that
  must survive the real render on the **section itself**, not the `::after` pseudo —
  e.g. the `gallery` keyline frame is stacked **solid, blur-free inset `box-shadow`s**
  on `section.finish` (`--fin-frame`), which paint reliably in the vector PDF and carry
  no alpha. (A *solid* opaque inset shadow is PDF-safe; only a *blurred / alpha* one
  grays — different from the vignette caveat above.) The frame rule is scoped
  `section.finish:not(.overflow)` so it **yields to the overflow-debug red ring**
  (`section.overflow { box-shadow: inset 0 0 0 4px … }`): both are `(0,1,1)` box-shadow
  and `base.finish` loads *after* `base.modifiers`, so an unscoped finish box-shadow
  would win on an overflowing finish slide and silently kill the red ring (a deck-wide
  finish would broadly defeat the overflow signal). With `:not(.overflow)` the finish
  rule stops matching once a slide overflows.
- **Off-path note (HARD RULE #18):** The pre-existing `--fin-edge` (`::after`) layer in
  `halo`/`ledger` is affected by this same collision and is logged here rather than
  reworked inside the nimbus/loom/savile/gallery preset change; relocating those edges
  off `::after` is a separate fix.

## A `section::after` `content` renders in the PDF and is BLANK in the browser (`numbered`)

- **Symptom:** `<!-- _class: divider numbered -->` stamps its `01` in the emulator/CLI
  PDF and stamps nothing in the docs Playground, the Studio or `lib/runtime`. Add
  `silent` — which every sample this repo ships does, `divider.docs.md`, the manifest
  and `divider.gallery.md` alike — and the stamp disappears on **both** paths, so the
  modifier reads as simply broken.
- **Cause:** two independent owners of the same `section…::after` pseudo, one per path.
  1. `packTheme` (`lib/engine/css.js`) mirrors Marpit's pagination plugin: on any rule
     whose selector matches `^section[^\s>+~]*::?after$` it COMMENTS OUT every `content`
     declaration that isn't `attr(data-feybon-pagination)`, so a palette cannot clobber the
     page number. That mask runs over the whole inlined base bundle, so
     `section.divider.numbered::after { content: counter(fey-divider, …) }` came out as
     `/* content: … */`. The emulator/CLI path does not pack, which is why one modifier
     rendered two different pictures.
  2. `silent` / `no-pagination` null the same pseudo with
     `section.silent.silent::after { content: none }` (`base.variants.css`) — deliberately
     doubled to (0,2,2) to beat the engine's pagination rule. `section.divider.numbered::after`
     is (0,2,2) too, and `base.variants.css` loads after `base.modifiers.css`, so the tie
     went to `content: none`.
- **The third surface, and the one a user is most likely to hit: marp-vscode.** The
  "Marp for VS Code" preview loads `feybon.css` as a Marp THEME, so marp-core runs its
  own copy of this mask — `@marp-team/marpit/lib/postcss/pagination.js`, whose selector
  test is byte-for-byte the shape ours mirrors:
  `/^section(?![\w-])[^\s>+~]*::?after$/`. Marp then MINIFIES the palette, which drops the
  comment the mask leaves behind, so the declaration is not commented in that output —
  it is simply absent. Measured through real marp-core on both bundles: the pre-fix
  `dist/feybon.css` yields **zero** occurrences of `counter(fey-…)` in the emitted CSS,
  the fixed one yields all three, live. Worth stating plainly because both natural
  guesses are wrong: this is not `feybon-runtime.js` failing to load and it is not the
  counter. `numbered` is a plain `_class:` token, so Marpit itself puts the class on the
  `<section>` (the probe reads `class="divider numbered"` in both builds), and
  `counter-reset` / `counter-increment` survive the mask untouched — the ONLY thing
  removed is the `content` declaration that reads the counter back out.
- **Mitigation:** the `numbered` numeral rides the slide HEADING's pseudo —
  `section.divider.numbered :is(h1, h2)::after` (`base.modifiers.css`). The descendant
  combinator puts a space in the selector, which the pagination regex cannot cross, and it
  shares no pseudo with `silent`. `position: absolute` still resolves against the section
  (`base.elements.css` sets `position: relative` on every slide), so the mark measures from
  the slide corner rather than from wherever the heading sits; being out of flow it does not
  disturb the heading's `text-wrap: balance` or `max-width`. The mark itself was later
  restyled as a MASTHEAD in the top band (numeral over a hairline, left margin) — the
  carrier is what this entry is about, not the geometry. A side effect worth knowing:
  `numbered` no longer EATS the page number, so a paginated `divider numbered` shows both.
- **The general lesson:** `section::after` belongs to pagination on every path. Anything
  that must survive a real render goes on the section itself (see the finish-edge entry
  above) or on a descendant's pseudo — never on the slide's own `::after`.
- **A THIRD thing the fix exposed, for the record:** the modifier's SCOPE was wrong in the
  same way its ink was. It ran three independent counters — `divider`, `divider light` and
  `closing` each restarting at 01 — so a deck that mixed dark and light breaks restarted
  mid-count and a closing announced itself as section 01. Nobody had seen it, because on
  every browser surface nothing rendered at all. It is now ONE `fey-divider` series shared
  by both dividers, `closing` does not take the modifier, and a numbered divider suppresses
  its running header AND its footer (the masthead owns the top band; the page number stays). Worth knowing as a class: **a feature
  that renders nowhere accumulates design defects silently**, and fixing the render is
  where you find them, not where you finish.
- **A FOURTH one, and it is the one no channel could see: an OVERLAP IS NOT AN OVERFLOW.**
  The masthead is `position: absolute` on the heading's pseudo; the divider's headline
  block is flex-CENTERED. The two lay out independently, so as the heading wrapped to more
  lines the block grew in both directions from the middle and its top edge climbed into the
  mark — at FOUR lines the numeral struck through the eyebrow and the hairline cut the copy.
  Nothing in the engine said so. `probeSectionOverflow` measures FLOWED children spilling
  PAST the section's rect, and neither box left the rect; they simply painted on top of each
  other. So the `⚠ OVERFLOW` line, the red ring, the "Content clipped" tag and autosplit were
  all quiet on a slide whose mark was struck through. **If two boxes on a slide can reach each
  other, no overflow channel is watching that — you have to make the collision impossible or
  turn it into a real overflow.** **The measurement is now a tool:** `npm run check:jank`
  sweeps a layout's content, reports the clearance per step, and reproduces this exact
  finding when the fix below is neutralized with `--style` (`engineering/jank.md`). Here, both: `section.divider.numbered` reserves the mark's
  band with SYMMETRIC padding (symmetric so the centered block's midpoint does not move — one-
  and two-line headings render byte-identically) and centers with `justify-content: safe
  center`, which falls back to `start` exactly when the block would overflow. Plain `center`
  is not enough on its own and this is the trap worth remembering: **a `center`ed flex line
  overflows in BOTH directions**, so a reserved band with plain centering still let the block
  spill straight back through `padding-top` into the band (measured: eyebrow at 172.4px
  against a painted mark bottom of 200.2). With `safe`, the top edge pins at the band and the growth
  goes downward — where a slide running long eventually leaves the FRAME, which every existing
  channel already knows how to report. Pinned by
  `test/integration/parity/numbered-bookend-stamp.test.js`, which asserts the geometric
  invariant on the real packed surface and fails if either declaration is removed.
  **Measure against the mark's PAINTED edge.** The numeral's pseudo is `content-box`, so
  `getComputedStyle(el,'::after').height` is the numeral alone — beneath it sit its
  `padding-bottom` and the `border-bottom` that IS the hairline, 21.48px at 1280x720. The
  first cut of both the clearance table and the test used the content box, which understated
  every clearance by that much and moved the reported first collision from four lines to
  five; a checker shrank the band and the test still passed on a render whose hairline
  struck through the eyebrow. Any pseudo you are treating as a keep-out zone has this
  trap — take `top + height + paddingBottom + borderBottomWidth`, not `top + height`.
- **A FIFTH, and it is the one only the REAL CLI could show: a CSS counter cannot count
  across Marp's slides.** The stamp was a `counter()`, and on marp-cli every divider in the
  deck rendered `01`. Two facts compose into it. Marpit **scopes a palette by prefixing its
  selectors**, so `body { counter-reset: fey-divider }` is rewritten to
  `div#\:\$p > svg > foreignObject > section body { … }` — a `<body>` inside a section,
  which never exists (measured: `querySelectorAll('section body')` returns 0), so the reset
  never lands. And Marpit **puts each slide in its own `<svg><foreignObject>`**, so the
  sections are not siblings — five sections, five distinct parents — and with no reset in
  scope CSS creates the counter implicitly *on the incrementing element*, whose scope is
  itself, its descendants and its following siblings. Each divider is alone in its subtree,
  so each starts again at 1. `inlineSVG: false` does not help. **This is why Marpit's own
  pagination is `attr(data-marpit-pagination)` and not a counter**, and the fix follows it:
  `lib/core/section-index.js` stamps `data-fey-section` from one kernel through an HTML
  adapter (the engine) and a DOM adapter (the runtime, the only producer that reaches Marp),
  and the stylesheet reads `attr()`. **Stamp at BOOT, not only at the end of a transform
  pass**: marp-cli's PDF conversion captures the page early, and a number that needs no
  transform to compute should not wait behind one. With the boot stamp, real marp-cli 4.5.0
  numbers BOTH its HTML and its PDF output correctly (measured, four dividers, 01-04). **Put the attribute on the element the pseudo belongs
  to** — `attr()` resolves against the ORIGINATING element, so a value stamped on the
  section while the numeral rides `:is(h1,h2)::after` resolves to the empty string and the
  mark silently does not draw. The general lesson is about the evidence, not the CSS: this
  survived a test asserting the packed stylesheet contained `counter(fey-divider,` — the
  declaration was present and correct on every surface, and resolved to the same wrong digit
  on one of them. **Assert what a rule PRODUCES, not that it is declared.**
- **A SECOND defect was hiding behind the first, and it is the more interesting one.**
  Once the numeral drew, it measured **1.4:1** — inked `--on-bg-inverse-watermark`, the 12%
  DECORATION rung of the on-dark ramp, under a CSS `opacity: 0.85`. It had been written
  that way as a watermark ghost, and it read as one; it was briefly sanctioned in
  `tools/contrast-exemptions.js` on that reading. That was wrong. The stamp is how a
  reader and a room tell WHICH SECTION THEY ARE IN — content, not texture — and content
  is not excused from a ratio for being large. The ramp's own rule had the answer:
  *text on a dark panel uses primary or secondary; ghost draws lines*
  (`base.tokens.css`, `engineering/decisions/2026-08-11-on-dark-ink-tiers.md`), and the
  `closing` eyebrow had already been moved off `ghost` for exactly this. Rebound to
  `--on-bg-inverse-secondary` / `--text-secondary` — verbatim what the eyebrow beside it
  takes — with the `opacity` dropped rather than re-tuned, it measures 5.05:1 (cuoio,
  light canvas) to 11.79:1 (onyx). **The reusable tell:** a run that is faint, oversized
  and resembles an ornament already on an exemption list is not thereby an ornament. Ask
  what it would cost a reader to miss it. And when the answer is "de-emphasize it", the
  lever is a role ink plus size and weight — never a CSS `opacity`, which composites ink
  and background together and steps each down in proportion to the headroom it already
  had (the `agenda` case, where that made the biggest, boldest element the least
  legible one).

## On a `finish:` deck the running header/footer/logo moved, and ate stage height

- **Symptom:** Anything on a slide carrying a `finish:` (deck-wide or per-slide
  `_class: finish finish-<name>`) that is supposed to be pinned to the slide FRAME turns
  up in the wrong place and shortens the stage. The running header sat 88px low and 64px
  right of its berth — far enough to collide with the `h1` — and `logo-x` / `logo-y`
  described a placement the render did not produce, with the y drifting slide to slide on
  a deck that declared one value. In the worst case the logo left the frame entirely and
  reported as slide overflow, which sent the diagnosis chasing a typography token.
- **Cause:** `base.finish.css` lifted content above the finish layer with
  `section.finish > *:not(.finish-layer) { position: relative; z-index: 2 }`. Only the
  z-index was the intent — `position: relative` is just how a STATIC child earns one. On a
  child that positions ITSELF it is destructive twice: `top`/`left` stop meaning "inset
  from the frame" and start meaning "offset from wherever I landed in flow", AND the
  element starts consuming flow height it was designed never to take. At (0,2,1) it beat
  `img.deck-logo`'s own `position: absolute` (0,1,1) outright, and tied-and-won on source
  order against `.illegible-tab` and `.fey-split-rail`.
- **Tell:** a coordinate that should be constant is different on different slides. An
  absolute placement cannot depend on how much copy sits above it, so if it does, the
  element is in flow.
- **Fixed 2026-08-04**, then **removed outright 2026-08-12.** The first fix withheld
  `position` from frame chrome via a gated `:where()` exclusion list. The slide plane model
  deleted the rule the list existed to hold back: every child of every section now names its
  own plane, so nothing has to be pushed off the finish layer and no rule reaches across a
  section's children to set `position` at all. The list and its gate went with it.
- **The "simplification" that used to be forbidden here is now what ships.**
  `.finish-layer { z-index: var(--z-canvas) }` — sinking the finish layer instead of lifting
  everything else — was built, rendered and rejected in 2026-08, because a Feybon `section`
  did not reliably form a stacking context (`isolation` computed `auto` on `math` and
  `title`), so the finish layer escaped behind the section's own opaque background. That note
  named the precondition for re-proposing it, and `section { isolation: isolate }`
  (base.elements.css) now meets it unconditionally. **Do not remove that line** — it is what
  holds the whole model up.
- **If you are adding out-of-flow chrome to a section:** add the rule, give it a `--z-*`
  plane token, and run `npm run build:check`. No exclusion list to update.
- **Commits:** `engineering/decisions/2026-08-04-finish-stacking-displaces-frame-chrome.md`,
  `engineering/decisions/2026-08-12-slide-plane-model.md`.

## Something decorative on a slide is painting on the wrong side of something else

- **Symptom:** A ghost numeral, a watermark, a scrim or a pale glyph turns up *behind* the
  surface it is supposed to sit on, or *in front of* the words it is supposed to sit behind.
  The tell is that it looks right on some decks and wrong on others — most often it breaks
  the moment a deck sets `finish:`, which is unrelated to the element in question.
- **Cause:** a `z-index` picked locally instead of a plane named globally. A slide is a
  stack of six named planes — `--z-canvas` (−2) and `--z-atmosphere` (−1) sink below the
  words, content rests at the natural flow, and `--z-chrome` (30), `--z-alarm` (90) and
  `--z-mark` (100) rise above (`lib/base/base.tokens.css` § depth axis). A raw integer is a
  plane assignment nobody else can read. The watermark Tile declared plane 1 (atmosphere) in
  its manifest and `z-index: -1` in its CSS, which put it *below* the finish layer; under
  `finish: savile` the pinstripes ruled straight across the numeral.
  `citation-card.styles.css` carries a comment recording the identical bug, found and
  patched independently.
- **Tell:** a hand-picked `z-index` on anything that can be a direct child of `section`.
  If you are reaching for `-1` to push something behind the words, you want
  `--z-atmosphere`; the plane is already negative, and it is negative for a reason.
- **The rule:** if the element **can be a direct child of `section`**, it sits on a plane
  and names it with a token. If it always renders **inside** an occupant (a layout's
  internals, a `.fey-focus` row inside the stage), it uses the local band `0–9`. That band
  sits BETWEEN `--z-atmosphere` (-1) and `--z-chrome` (30), so arithmetic orders it — nothing
  isolates it, and nothing should: isolating a container is a print-path hazard (below).
- **Gated** by `checkZPlanes` (`tools/check-ownership.js`, via `build:check`) for the part
  decidable from CSS text, and by
  `test/integration/invariants/slide-planes.test.js` for the part that needs a render:
  every real direct child of every section must land on a plane value or the content flow.
  **The render test cannot catch a plane written as its literal** — `--z-atmosphere` IS `-1`,
  and the test reads computed values — so the STATIC gates are what stop a bare `-1`
  (`checkZPlanes`, and §4.3 in `tools/build-forms.js` for a Form noun).
- **A "print-path wash" was diagnosed here for months. It does not exist — it is a bug in
  `pdftoppm`.** The symptom: a 1px `.below-note` gradient hairline renders in an exported
  PDF at ~22% strength, a crisp accent rule reduced to a barely-visible tint, while the
  screen is perfect. It was attributed in turn to isolating `.cell-stage`, to a blanket
  child `z-index`, and to a `z-index` on `img.deck-logo`, and each attribution produced a
  design rule. All of them were measured through poppler's splash backend, which leaks an
  earlier element's constant alpha into a later tiling-pattern fill. The alpha is `/ca .22`
  from `--code-inline-border` (`base.elements.css`), so **any slide carrying an inline-code
  chip can trigger it**, and `0.22 x accent + 0.78 x white` is the "washed" color to within
  a unit. The same PDF through `pdftocairo` or ghostscript is crisp, and the two files are
  byte-identical through the hairline.

  **So: if a mark looks washed in a PDF, rasterize it a second way before you change any
  CSS.** `pdftoppm out.pdf` and `pdftocairo out.pdf` disagreeing IS the diagnosis. Every
  visual tool in this repo (`tools/pixel-check.js`, `tools/rasterize-for-review.sh`,
  `tools/preview.js`) shells out to `pdftoppm` alone, so a second opinion from the tooling
  is not a second opinion.

  What it cost before anyone checked: an export flip that swapped the gradient for a solid
  bar and silently restyled 32 slides that were fine, blessed into goldens; the deck logo
  pulled off the plane scale; a gate built to keep it off; and guard rails in three CSS
  files telling authors not to isolate containers. All reverted.
  `2026-08-12-slide-plane-model.md` § The wash that was a rasterizer.
- **Commits:** `engineering/decisions/2026-08-12-slide-plane-model.md`.

## `white-space:nowrap` on `section code` collapsed code blocks + overflowed eyebrows

- **Symptom:** Every fenced code block (`code`, `compare-code`) rendered as a
  single clipped line instead of its authored multi-line source, and slides
  whose eyebrow was a long backtick label (e.g. `` `SECTION 02 EVALUATES …` ``)
  ran the eyebrow off the right edge and tripped the overflow ring.
- **Cause:** A `white-space:nowrap` was added to `section code` in
  base.elements.css to stop hyphenated identifier chips (`--bg-alt`, `var()`)
  from breaking at the hyphen under the wider hand font. But `section code`
  also matches `<code>` inside `<pre>` (block code) and the `<code>` of a
  backtick eyebrow/label — and `nowrap` collapses newline runs to spaces and
  forbids wrapping. So block code flattened and long inline code overflowed.
- **Mitigation:** The blanket nowrap is removed — inline code wraps normally;
  the `section :is(pre, marp-pre) code` reset pins `white-space:pre` so block
  code keeps newlines (`lib/base/base.elements.css`). Accept that a hyphenated
  chip may wrap at the hyphen under sketch — far cheaper than the two bugs the
  nowrap caused. The page-count gates never caught it (collapsed code is still
  one slide); only a visual spot-check does.
- **Triggered by:** Any deck with a `code`/`compare-code` slide, or a long
  eyebrow/label authored as inline code.
- **Removable when:** Never — do not re-add `white-space:nowrap` to
  `section code`; scope any chip-specific treatment so it cannot reach
  `pre code` or eyebrow code.
- **Commits:** introduced c5512e04, reverted in this change.

## `var(--fg)` is undefined — SVG `fill`/`stroke` silently falls back to black/none

- **Symptom:** An SVG element styled with `fill: var(--fg)` renders solid
  **black**; a `stroke` derived from a `--fg`-based token (e.g.
  `color-mix(in srgb, var(--fg) 15%, transparent)`) renders as if
  `stroke: none` — the shape, ring, or gridline disappears.
- **Cause:** `--fg` is **not defined anywhere in the repo** — not in
  `feybon.css`, not in any palette. It looks like a base ink token (and
  the journey CSS uses it heavily: `--journey-timeline`, `--journey-plumb`,
  `--journey-axis`, `--journey-task-fg`, `.journey-actor-name` color),
  but nothing declares it. A `var(--fg)` with no fallback is a
  guaranteed-invalid substitution: `fill` then takes its *initial* value
  (`black`), and `stroke`, being inherited, takes the inherited value
  (effectively `none`). On an HTML element with dark body text the black
  fallback is often invisible-by-luck; on SVG it is not.
- **Mitigation:** Use the real ink-ramp tokens that palettes actually
  define — `--text-heading`, `--text-body`, `--text-label`,
  `--text-muted`, `--border`, `--bg`. The radar chart was caught on this
  pre-merge and uses them ([feybon.css](../dist/feybon.css), the `RADAR`
  block). **The journey `--fg` references are still live and unaudited** —
  its low-opacity gridlines/plumb-lines likely render wrong.
- **Triggered by:** Any CSS — especially SVG `fill`/`stroke` — that
  references `var(--fg)`. Grep before copying color code out of the
  journey block.
- **Removable when:** Either a palette defines `--fg`, or the journey CSS
  is migrated off it. Until then, treat `--fg` as a dead token.
- **Commits:** Radar feature commit; see
  [engineering/decisions/2026-05-15-radar-chart.md](decisions/2026-05-15-radar-chart.md).

## State disc never paints — a recipe var that embeds `--state-color` was defined at `:root`/section

- **Symptom:** The state-token disc (checklist/verdict-grid/obligation-matrix)
  renders with **no fill and no ring** — only the knockout mark floats on the
  row. A knockout mark that should adapt to dark mode stays **frozen white** on
  a dark canvas.
- **Cause:** The disc recipe is driven by custom properties. If one of them
  *embeds* `var(--state-color)` (or `var(--bg)`) and is **declared on an
  ancestor** — `:root`, or a `.checks-*` section variant — the inner `var()`
  resolves **there**, where `--state-color` is undefined → the property
  computes to the *guaranteed-invalid value* and inherits down as invalid, so
  the disc's `background`/`box-shadow` paints nothing. A var that embeds the
  *defined-at-root* `--bg` instead freezes to root's light-mode value and never
  re-resolves in a dark scope (hence the white mark). Same family as the
  `var(--fg)` trap above — invalid substitution, silent fallback.
- **Mitigation:** Keep the variant/`:root` knobs **scalar-only** — numbers,
  lengths, percentages (`--state-fill-pct`, `--state-ring-outer-w`,
  `--state-mark-pct`, …). Do the `color-mix(... var(--state-color) ...,
  var(--bg))` **at the leaf** (the `.state` row / `.badge` / `td .state`),
  where `--state-color` and `--bg` are in scope and re-resolve per element and
  per canvas. See `base.tokens.css` (the "SCALAR KNOBS" block) and
  `base.modifiers.css` (the `.checks-*` variants).
- **Triggered by:** Putting `var(--state-color)`/`var(--bg)` inside any custom
  property set above the leaf. Caught during the checkbox redesign; a
  scratch prototype showed discs missing in light *and* a frozen-white mark in
  dark before the knob split.

## Chrome (`<body>`) tokens are the `PORTAL_TOKENS` families — a token outside them is `undefined` there (the `--pass`/`--warn`/`--fail` bug, fixed)

- **Symptom:** An element **portaled to `<body>`** (a diagnostics overlay, a badge, a
  status pill) that colors itself with `var(--<token>, #fallback)` looks **muddy /
  un-themed**, and (the tell) does **not** adapt between light and dark — the same dull
  hue in both. `getComputedStyle(document.documentElement).getPropertyValue('--<token>')`
  returns `""`.
- **Cause:** The docs-site **chrome** tokens on `html[data-palette][data-mode]` are
  GENERATED, not the full palette — `tools/build-docs-portal.js` `PORTAL_TOKENS` (and
  `PORTAL_OPTIONAL_TOKENS`), emitted into `docs/src/styles/feybon-tokens.generated.css`.
  Since 2026-11-28 the list is built from whole FAMILIES (five-kind status triplets, the
  12-slot categorical contract, the text tiers, the spectrum end), so most palette roles a
  chrome surface wants are there; only tokens on it resolve outside a slide
  (`engineering/decisions/2026-11-28-site-token-fidelity.md`). A token a palette defines but that **isn't in `PORTAL_TOKENS`**
  lives only inside the slide iframe's palette, so a `<body>` element referencing it gets
  the invalid-substitution fallback (same family as the `var(--fg)` / `--state-color`
  traps above — but here the fallback *paints*, just wrong, so it's easy to miss). This
  bit the status trio: `--pass`/`--warn`/`--fail` were slide-only, so the diagnostics
  verdict chips fell to a static dark hex that went muddy on the dark popover.
- **Fix / contract:** The trio is now in `PORTAL_TOKENS`, so it resolves on `<body>` per
  palette + mode. **If you need a themed color on `<body>` chrome and it comes up `""`,
  add the token to `PORTAL_TOKENS` and regen** — `npm run docs:landing-tokens && npm run
  docs:portal` — rather than hardcoding a hex. Caveat: `resolveToken` **throws** if any
  base palette is missing the token, so completing the trio also surfaced + fixed
  `carta`, which referenced `var(--fail)`/`var(--warn)` in its `-bg` vars without ever
  defining them.
- **Foreground token vs. filled pill — two different tiers.** `--pass`/`--warn`/`--fail`/
  `--info`/`--mute` are the INK, tuned for text / icon / underline, and go BRIGHT in dark mode
  (e.g. indaco `--pass` #6fcc4d). So a `bg-[var(--pass)] text-white` fill resolves to ~2:1 in
  dark. A filled status pill is the palette's own triplet: **`bg-[var(--X-mark)]` under
  `text-[var(--X-on-mark)]`** (2026-11-16-status-triplets.md), AA on every palette and mode
  (`tools/check-shadcn-bridge-contrast.js`), colorblind-safe on the a11y palettes; a dot is
  `--X-mark` alone. (A site-derived `--pass-fill`/`--warn-fill`/`--fail-fill` tier did this job
  until 2026-11-28; it is retired, so do not reach for it.) Same split applies to `bg-[var(--accent)]` fills — use `text-[var(--on-accent)]`,
  never `text-white` (`--accent` resolves *light* in dark mode for some palettes).
- **Thin palettes need the `@import` stripped before the block scan.** `parseThemeVars`
  keyed `:root` blocks by a regex whose selector captured everything up to `{` — so a
  `:root {…}` right after `@import 'a11y-base';` took the selector `@import '…'; :root`,
  failed the `:root` test, and was dropped. The a11y palettes override only their status
  trio in that post-import block, so they silently emitted **onyx's green/red** instead of
  their authored colorblind-safe values — the exact colors those palettes exist to avoid.
  Fixed by stripping `@import` before the scan.
- **A surface that loads a palette BY NAME must follow the `@import` chain, and the chain is
  deeper than it looks.** The bullet above is this one's mirror: there, an `@import` line
  broke a selector scan and the a11y palettes silently took onyx's status trio. Here, an
  embedder that did not follow `@import` at all lost onyx's contribution entirely. A review
  harness composed `dist/palettes-min/a11y-achromatopsia-min.css` with a hard-coded "a11y-* also
  needs a11y-base" special case — which is one level short, because **`a11y-base` itself
  `@import`s `onyx`**, and onyx is where the dark `--bg` (`#000000`) is declared. The a11y
  palettes declare no `--bg` of their own; they pin `color-scheme: light` and let the engine
  pair resolve. So a dark slide got the engine default's navy canvas instead of black:
  measured `rgb(0,29,51)` in the harness against `rgb(0,0,0)` from a real render — a whole
  palette's dark canvas wrong, from one missing link. Walk the chain recursively from the
  SOURCE `palettes/*.css` (or use `lib/palette/chain.mjs`), never a hand-written special case;
  `palettes/*.manifest.json` `extends` says the same thing if you would rather read data.
- **`PORTAL_TOKENS` is a coverage gate; `PORTAL_OPTIONAL_TOKENS` is not.** `resolveToken`
  throws if ANY base palette lacks a `PORTAL_TOKENS` entry, so a family joins only once all 18
  palettes declare it (the a11y palettes through onyx). A token only *some* palettes declare by
  design (`--spectrum-solid`, `--spectrum-vertical`) goes on `PORTAL_OPTIONAL_TOKENS`: emitted where
  a palette declares it, absent elsewhere, so the chrome read's own `var(--x, fallback)` is what its
  absence means. Optional tokens stay OUT of the generated first-paint fallback, or the default
  palette's value would leak into every palette that lacks one.
- **Foreground status text on chrome (RESOLVED in #1160).** The FILL tokens fix white-text
  backgrounds, not FOREGROUND status text; two palettes used to ship sub-AA foreground
  `--pass`/`--warn`/`--fail` (#1152, closed by #1160). (1) `carbone`: its `--bg` is a flat dark
  `#1A1A1C` (no `light-dark()`) but its status tokens ARE `light-dark(...)`, and the portal
  FLATTENS `light-dark` per mode — so the `[data-mode="light"]` chrome block used to pair the
  LIGHT-side `--fail #A02323` against the dark bg at 2.28:1. Fixed: `resolvePalettes` now
  resolves each block's tokens to the arg matching THAT block's canvas scheme (`isDarkSurface`
  of its `--bg`), not the mode toggle. carbone was the palette that motivated this — it WAS
  dark in both toggles, so it took the dark args in both, and its light-mode chrome status
  was 6.2–8.2:1. Carbone has since grown a real light face and flips like any other palette,
  so it is no longer an example of the shape; the RULE is unchanged and still the right one,
  because it keys on the canvas rather than on any palette's mode list. (The old `singleMode` flag, computed
  but never consumed, was the intended lever; it's removed in favor of this one rule, which
  also subsumes the a11y mode-invariant case.) (2) `a11y-achromatopsia`'s grayscale `--warn`
  was `#7a7a7a` (4.29:1) — darkened to `#6E6E6E`, which clears AA on its surface AND stays
  CVD-distinct. Achromatopsia is gated by a luminance contrast-ratio floor (1.25,
  `ACHROMAT_FLOOR` in `cvd-palette.test.js`) — NOT the 0.15 OKLab ΔE floor the three dichromacy
  palettes use, from which it's explicitly excluded (its trio is luminance-only grays whose
  distinction rides the glyphs, not a color ΔE the simulation measures); the ramp holds ~1.6:1
  pairwise and `cvd-audit` collapses are unchanged. A theme-wide contrast gate
  (`test/unit/palette/theme-surface-aa.test.js`) now catches any regression.
- **Triggered by:** Referencing any slide-palette token from chrome that lives outside a
  slide (a `<body>`-portaled overlay / popover / toast).
- **Commits:** status trio → `PORTAL_TOKENS` + `@import`-scan fix (a11y) + `carta` completion
  + white-text-fill pins (#1142); the derived `--*-fill` trio + `--on-accent` fills +
  `headline-align-catalog` fallback + `url()`-aware `@import` strip + cuoio `--warn` AA (#1149);
  the theme-wide foreground AA sweep + carbone scheme-derived resolution (#1160); the overlay
  dark-mode workaround it superseded (#1129).

## CSS custom properties return raw token stream via `getPropertyValue`

- **Symptom:** Reading `--bg` via `getComputedStyle(el).getPropertyValue('--bg')`
  returns `"light-dark(#FAF7F2, #15110D)"` instead of the resolved color.
- **Cause:** Per CSS spec, custom properties are inherited as their
  *tokenized text*, not their computed value. Resolution of any
  embedded function (`light-dark()`, `color-mix()`, `var()` chains)
  happens at the use site of the substitution, not at declaration time.
  `getPropertyValue('--name')` returns the declared value.
- **Mitigation:** When you need a resolved color out of JS, set a
  real color property (`element.style.color = 'var(--name)'`) and
  read `getComputedStyle(element).color`. The browser resolves
  everything for actual color properties. See `vc()` helper in
  [feybon-runtime.js:46-58](../dist/feybon-runtime.js#L46-L58).
- **Triggered by:** Any JS read of a custom property whose value
  contains a CSS function.
- **Removable when:** Never — this is by design.

## G-generation `--c-ink-dark: var(--text-heading)` breaks contrast in both canvas modes

- **Symptom:** Contrast test suite reports `--cN-dark / --c-ink-dark` AA
  failures in both light and dark mode for any palette whose G-generation
  block sets `--c-ink-dark: var(--text-heading)`.
- **Cause:** The contract is: `--c-ink-dark` must be *white-ish* on
  light canvas (for text on the dark `--cN-dark` fills) and *dark-ish*
  on dark canvas (for text on the pale `--cN-dark` flipped fills).
  `var(--text-heading)` resolves to dark ink on light canvas (dark-on-dark
  → fail) and, because the `parsePaletteVars` chain breaks at
  `--dark-text-heading` if that token isn't resolved yet, it falls back to
  the previously-set `#FFFFFF` — white-on-pale → also fail.
- **Fix:** Use an explicit `light-dark()` pair:
  `--c-ink-dark: light-dark(#FFFFFF, #0A1628)` (indaco),
  `--c-ink-dark: light-dark(#FFFFFF, #1E1A15)` (cuoio).
  The rule: light-canvas arm is WHITE; dark-canvas arm is the palette's
  primary dark ink.
- **Companion trap:** `--c-alarm` in the G-generation block must also
  be dark enough for white ink on light canvas (L ≤ 0.18) and bright
  enough for dark ink on dark canvas (L ≥ 0.25). The original indaco-G
  alarm `#D15A62` is too light (L≈0.22); use `#A91C2A` (L≈0.10).
- **Triggered by:** Merging a G-generation block into a base theme
  file when `--c-ink-dark` was left as `var(--text-heading)`.
- **Commits:** theme-cleanup commit.

## CSS `ul > li` matches nested sublists — chain `> ul > li` for top-level-only styling

- **Symptom:** A `border-left` (or any decoration) intended for top-level
  list items in a layout also appears on sub-items nested inside those
  items.
- **Cause:** `section.foo .container ul > li` uses a descendant combinator
  before `ul`. It matches any `ul > li` at any depth within `.container` —
  including `.container > ul > li > ul > li` (the nested items). The `> li`
  only constrains the item being a direct child of its own list; it says
  nothing about where that list sits in the tree.
- **Mitigation:** Chain the direct-child combinator from the container:
  `section.foo .container > ul > li`. This requires the `ul` to be a direct
  child of `.container` AND the `li` to be a direct child of that `ul`.
  Nested sublists live at `> ul > li > ul > li` and do not match.
- **Triggered by:** Any layout where top-level `li` items have nested
  `ul`/`ol` sublists and the container receives descendant-scoped styling.
  Hit on the `split-panel` right-panel border-left accent.
- **Removable when:** Never — this is correct CSS scoping; note it here to
  avoid the same mistake in future layouts.
- **Commits:** Split-panel feature commit.

## `:where(:root)` zero-specificity defaults

- **Symptom:** Palette defaults that should be overridable lose to
  user `style:` overrides only sometimes; appears specificity-related.
- **Cause:** Both `:root { color-scheme: … }` rules have specificity
  (0,0,1). Cascade order then decides — fragile.
- **Mitigation:** Wrap defaults in `:where(:root) { … }` to give them
  specificity (0,0,0), so any plain `:root` author override wins
  regardless of source order. Used in
  [palettes/cuoio/cuoio.css:64](../palettes/cuoio/cuoio.css#L64) and
  [palettes/indaco/indaco.css:58](../palettes/indaco/indaco.css#L58).
- **Triggered by:** Any author-overridable default.
- **Removable when:** Never — this is the correct CSS pattern.

## `font-size: 0` collapses `em` width/height on the same element

- **Symptom:** A state-token disc (or any size-from-em element) renders
  with zero dimensions and disappears entirely. Most visible in
  `obligation-matrix` cells where the `<span class="state …">` should
  be a 1.4em colored circle but is invisible.
- **Cause:** `em` resolves against the element's own computed
  `font-size`. Setting `font-size: 0` (a common trick to hide a
  trailing inline label like `[x] Applies fully`) drops the computed
  font-size to `0`, so `1.4em` becomes `0px` — the disc is sized to
  nothing and renders empty.
- **Mitigation:** Hide the label via `overflow: hidden; text-indent:
  200%; white-space: nowrap` and keep `font-size` inherited. The disc
  stays sized from the cell's font-size; any trailing label is pushed
  out of the box and clipped. Used in
  [feybon.css](../dist/feybon.css) (`section.obligation-matrix td
  .state`). See the UNIVERSAL STATE TOKEN block.
- **Triggered by:** Combining `font-size: 0` (label-hiding) with `em`
  width/height on the same element.
- **Removable when:** Never — `em` is the right unit for state tokens
  (scales with the layout's body font); `font-size: 0` is the wrong
  tool to hide inline text.

## A `::before`/`::after` on a padded inline element paints a stray sliver at the end of the previous line

- **Symptom:** you add a decorative or screen-reader-only pseudo-element to an
  inline element that carries horizontal `padding` and a `background` — `<ins>`
  and `<del>` in `redline`, or any inline chip. Wherever that element's text
  wraps to a new line, a small colored sliver appears hanging off the end of the
  line ABOVE it, and the continuation line loses the left inset it should have.
  Measured on the redline gallery: a 2.7px sliver, plainly visible at 4x, and
  28,135 changed pixels across the slide.
- **Cause:** the pseudo-element makes the inline box OPEN earlier. Chromium
  places the pseudo where it fits — at the end of the previous line, since it is
  zero-width — so the element gets an EMPTY first fragment there. With the
  default `box-decoration-break: slice` that empty fragment still paints the
  element's background across its horizontal padding, and it consumes the "first
  fragment" that would otherwise have given the real text its left inset.
- **Mitigation:** put the content in a SIBLING element instead of a pseudo, so it
  sits outside the padded box and has nothing to paint — measured at 0 changed
  pixels on the same gallery where the pseudo form cost 28,135. Measured on
  `<ins>`/`<del>` in `redline`, where the pseudo route was tried and abandoned
  (`engineering/decisions/2026-08-26-tracked-change-announcement.md`); the sibling
  needs a transform, so weigh that against what the content is worth.
- **Not a mitigation:** every way of hiding the pseudo produces the sliver
  identically — `position: absolute`, `position: fixed`, zero size, `float`, and
  `content: '' / 'alt text'` (the alt-text form renders nothing at all and still
  opens the fragment). The cause is the fragment, not the hiding.
  `box-decoration-break: clone` cuts it from 28,135 to 651 changed pixels — the
  continuation line keeps its inset — but the sliver survives, and `clone` is
  itself an 87,857-pixel redesign of the wash.
- **Triggered by:** any generated content on an inline element that has both
  horizontal padding and a painted background, where the element's text can wrap.
- **Removable when:** never, for a padded inline — this is how inline
  fragmentation works. Reach for a sibling.

## `100dvw`/`100vw` includes the scrollbar — a full-width child of a scroll container clips when centered

- **Symptom:** a full-width element sized `width: 100dvw` (or `100vw`) inside a
  vertically-scrolling container looks fine while it's left-aligned, but the
  moment it's centered (e.g. `align-items: center` on the scroll container) a
  sliver of **both** the left and right edges is clipped. Invisible on
  macOS/mobile overlay scrollbars (width 0); visible on Windows/Linux desktop or
  any pinned classic scrollbar.
- **Cause:** `100dvw`/`100vw` is the full **viewport** width — it **includes** the
  vertical scrollbar. The scroll container's **content box** is narrower by the
  scrollbar's width, so a `100dvw` child is ~scrollbar-width wider than its
  container's content box. Left-aligned, that overflow all falls on the right and
  is hidden by `overflow-x: hidden`; centered, it splits across both edges and
  clips symmetrically.
- **Fix:** size a child of a scroll container `100%` (the container's **content**
  width, which excludes its own scrollbar), not `100dvw`/`100vw`. Keep viewport
  units for elements with no scrolling ancestor. The fluid-box viewer's slide cap
  is `width: min(100%, 100dvh × var(--fill-max-aspect))` for exactly this reason
  (`lib/base/base.fluid-view.css`; caught by an adversarial review, not CI —
  `engineering/decisions/2026-07-20-adaptive-viewport-fill.md`).

## A CSS reset declaration silently does nothing — the value doesn't exist

- **Symptom:** a declaration written to OVERRIDE an inherited or lower-specificity
  one has no effect. The rule matches, specificity is right, the bundle builds, every
  golden renders pixel-identical, and the regression gate stays green. Found on
  `text-wrap: normal`, written to strip `text-wrap: balance` from a bookend eyebrow
  (#1309); both exclusions were dead and the eyebrows kept balancing. The first
  sweep for the class found two more, both `light-dark()` given something that is
  not a `<color>`: `box-shadow: light-dark(<shadow>, <shadow>)` on the kanban card
  (cards rendered with **no elevation at all**, in either mode) and
  `background: light-dark(transparent, linear-gradient(…))` on the chart glass
  pane. `light-dark()` resolves a `<color>` and nothing else — put it on the
  colors (a stop, a shadow's color) and keep the geometry outside it.
- **Cause:** the value is not in the property's grammar, so the declaration is
  **invalid at parse time and dropped**. `text-wrap` is a shorthand over
  `text-wrap-mode` (`wrap | nowrap`) and `text-wrap-style` (`auto | balance | stable
  | pretty`) — `normal` is in neither, and `CSS.supports('text-wrap','normal')` is
  `false`. Nothing in the toolchain objects: it is valid *syntax*, so `checkCssSyntax`
  passes, and a no-op override often changes no pixels, so no golden moves. The CSS
  reads as a working reset and the comment above it describes an empty declaration.
- **Fix:** prove an override by reading the **computed** value on a real render, not
  by observing that you wrote the property — and read it with
  `getComputedStyle(el).getPropertyValue('text-wrap')`, not the camel-cased
  `.textWrap`. Both work in the Chromium the render paths use, but the string form
  cannot silently return `undefined` on an engine whose IDL attribute for a newer
  property lags. For a **shorthand**, read the longhands instead — here
  `getPropertyValue('text-wrap-mode')` and `('text-wrap-style')` — which say *which
  half* actually applied rather than collapsing both into one token. And run
  `CSS.supports(prop, value)` for any value you have not used before. Here the
  correct reset is `text-wrap: wrap` (mode `wrap`, style `auto`).
  There is a gate for it: `npm run css:values` asks the rendering engine
  (`CSS.supports`) about every value in `lib/**` and `palettes/**` and fails on any
  it would drop, with a `SANCTIONED` allowlist for deliberate cross-engine pairs.
  It is **on-demand, not in `build:check`** — that gate is contractually
  render-free and its CI job has no browser — so run it when you touch CSS.
  **What it does not cover:** a custom property's own value (`--x: anything` is
  always valid CSS, by definition), and a value whose `var()` resolves to something
  bad in a way the two var() passes below cannot see. It is a good net, not a proof.
  See `engineering/decisions/2026-08-02-sovereign-bookend-measures.md`.

## The same declaration, but it dies at COMPUTED-VALUE time — and does NOT fall back

- **Symptom:** a `box-shadow` (or any value) built out of a token renders as if the
  rule were not there — and unlike the parse-time case above, `CSS.supports` on the
  literal text says it is **fine**. Two shipped instances: pricing's recommended tier
  wrote `box-shadow: inset 0 0 0 1px var(--accent), var(--elevation-card)` and had no
  accent ring on any deck without `card-lift: on`; a `tone-* no-finish overflow` slide
  lost its tone rail from `box-shadow: var(--tone-rail, …), var(--fin-frame, …)`.
- **Cause:** the token held `none`, and **`none` is legal only as box-shadow's SOLE
  value** — so once substituted, the value is invalid. The trap is what happens next.
  A declaration containing `var()` is valid at PARSE time whatever the token turns
  out to hold, so it **wins the cascade**; the failure happens at computed-value
  time, where CSS says an invalid-at-computed-value declaration resolves to the
  property's **initial value**. It does *not* fall back to the lower-specificity rule
  it overrode. So the shadow does not merely lose one layer — it loses everything,
  including the parts that had nothing to do with the token.
- **Fix:** never turn a composable slot off with `none`. Use a **no-op value of the
  right type** — `0 0 transparent` for a shadow slot — which paints nothing and
  composes anywhere. `--tone-rail` had the idiom right from the start; the register
  tokens now match it (`base.tokens.css --elevation-card`, `base.finish.css
  --fin-frame`). Note that a `var(--x, fallback)` fallback does **not** save you: the
  fallback fires only when the token is *undefined*, not when it is defined as `none`.
  `npm run css:values` catches this class by substituting the values our own CSS
  actually declares for each token — see its DECLARED pass.

## Scrollbars are thin on the page and thick in every panel — `scrollbar-width` is not inherited

- **Symptom:** the page's own scrollbar is thin and palette-tinted, but the Studio's Compose pane, its
  filmstrip and other inner panels draw a thick OS scrollbar, tinted correctly. Invisible on macOS and
  phones (overlay scrollbars); obvious on Windows, worst in Firefox, and on any desktop with classic
  scrollbars pinned on.
- **Cause:** `scrollbar-color` is an inherited property and `scrollbar-width` is not (CSS Scrollbars
  Level 1). A `:root { scrollbar-color: …; scrollbar-width: thin }` rule therefore tints every scroller on
  the page but thins only the document's own. Measured in Chromium with classic scrollbars: an inner panel
  under the `:root`-only rule computed `auto` and reserved 15px; with `thin` it reserves 10px.
- **Mitigation:** `docs/src/styles/native-widgets.css` sets `* { scrollbar-width: thin }` beside the
  `:root` color. It is unlayered with zero specificity, so a scroller that states its own width keeps it,
  but only if that rule is unlayered too (unlayered beats layered at any specificity,
  `engineering/cascade.md`). A preview frame is its own document and gets its thin bar from `docStyleText`
  (`docs/src/playground/deck-preview.js`). The Playground editor used to state its own width with a comment
  blaming "an ancestor reset"; the real cause was this one, and the per-scroller copy is gone.
- **Triggered by:** any `overflow: auto` panel on the docs site, viewed with classic scrollbars.
- **Removable when:** never; it is the property's specified behavior.

## A `visibility: hidden` measuring element makes its scroll container scroll SIDEWAYS

- **Symptom:** a panel that has no business scrolling horizontally does. (Two causes wear
  this symptom, and they are worth telling apart before you reach for a clip: an out-of-flow
  measuring element, below — or an ordinary in-flow control whose `min-content` exceeds the
  column, which a clip would only hide. Attribute it first by setting the suspect subtree
  `display: none` and re-reading `scrollWidth`.) One two-finger
  trackpad swipe (or shift+wheel) over it slides every control off-screen and leaves a
  blank column. Nothing visible is too wide, `overflow-x` is nowhere in the CSS, and the
  repo's own `npm run check:overflow` passes — it measures the page and the header, not
  this scroller. Measured instance (Chrome 131 and WebKit 26; Playwright's Chromium 141 reads
  3-6px wider, worth knowing before quoting one of these at another build): the Studio's
  settings panel gained a 259px horizontal
  scroll region at the docked desktop width (336px in the slide scope), 272px in the 820px
  tablet drawer (349px slide), and 128px on a 390px phone (205px slide).
- **Cause:** two rules meeting. (1) A `visibility: hidden` box is still LAID OUT and still
  contributes **scrollable overflow** — only `display: none` removes it, and a measuring
  ghost cannot use `display: none` because then it has nothing to measure. (2) CSS Overflow
  3: when one axis is not `visible`, the other computes to `auto`. So a panel body declared
  `overflow-y-auto` — the ordinary way to make a settings list scroll — is *already* an
  `overflow-x: auto` box, and an absolutely-positioned `width: max-content` ghost 500px wide
  inside a 231px row hands it the whole difference.
- **Fix: clip the HIDDEN ELEMENT in a zero-size box — do not clip the row it sits in.**
  Wrap the measuring ghost in an `absolute`, `size-0`, `overflow: clip` div. That box paints
  nothing and holds nothing focusable, so there is nothing for the clip to damage, and the
  ghost inside keeps its intrinsic `max-content` width because intrinsic sizing ignores the
  parent's width — which is the only property the measurement needs. `clip` rather than
  `hidden`, because `hidden` would make that box a scroll container in its own right. A
  Radix/portal dropdown in the row is unaffected either way; its menu renders in a portal.
- **Clipping the ROW is the obvious fix and it is wrong.** A child flush against the content
  edge loses whatever paints outside its box — in this repo that is the app focus ring
  (`outline: 2px` at `outline-offset: 2px`, so 4px beyond). Measured on the strip's focused
  first pill: a bare clip on the row cuts 552 pixels at 390 and 486 at 1440. You have then
  traded a scroll regression for a keyboard and low-vision one.
- **`overflow-clip-margin` looks like the escape and is a trap twice over.** First, it
  applies only when the element clips on BOTH axes — `overflow-x: clip` beside
  `overflow-y: visible` silently ignores it, and 0px and 6px render pixel-identical. Second,
  and fatally, **WebKit does not implement it at all** (`CSS.supports('overflow-clip-margin',
  '6px')` is `false` in WebKit 26). On Safari and iOS a row written this way is a bare clip
  and the ring is sheared regardless — measured at 374px of paint cut, against 0px in
  Chromium 141 on the same page. A fix that depends on this property is a fix for one engine.
- **And the margin has a ceiling anyway, so raising it "for safety" fails too** — it is part
  of the ancestor's scrollable overflow. Measured on this panel's DECK scope, `16px` returns
  +2px of horizontal scroll, `24px` +10, `48px` +34 (the slide scope, whose row is 4px
  narrower, holds out until 24px). The usable band was 6–12px.
- **Test it by asking the SCROLLER, not the children.** The first e2e written for this
  measured `row.querySelectorAll('button')` and asserted "zero overflow at every width" — the
  ghost's children are `<span>`s, so the assertion could not see the thing that overflowed.
  Assert `scroller.scrollWidth === scroller.clientWidth`, and drive a real sideways wheel —
  **and in Playwright, `page.mouse.move` onto the scroller first.** `page.mouse.wheel` is
  dispatched at the cursor's current position, which starts at (0, 0); without the move the
  wheel lands outside the panel, nothing scrolls, and the test passes against the defect. One
  was written and deleted here on the false conclusion that Playwright's wheel could not
  reach a nested scroller. It can. **And assert on the SETTLED value:** the replacement arm
  used `expect.poll(…).toBe(0)`, which matches its first sample — taken before the
  compositor applied the scroll — so it too passed against the defect. Poll until two
  consecutive reads agree, then assert.
  **Prove the wheel is being delivered, and prefer the probe that works everywhere.**
  Scrolling the axis that IS supposed to move is the natural probe and it fails silently on a
  panel whose content happens to fit — the measured instance reads a vertical range of 0 at
  the viewport and section its spec runs (1440x900, deck, Look), though 180px one section
  over, so "the content fits" is a property of where you looked, not of the panel. Attach a
  `wheel` listener to the scroller and assert on the `deltaX` it actually saw: that binds
  wherever you point it.
  See `engineering/decisions/2026-09-13-settings-find-and-list-view.md` §12.

## A `finish:` shows on every slide except the split ones, and their header vanishes halfway across

- **Symptom:** on a deck with a `finish:` (strata, atrium, …), every slide carries its texture
  and corner mark except `split-panel` / `split-compare`, which render a flat dark panel and a
  flat canvas. On the same slides a long running header or footer fades out partway across,
  and on `split-compare` it prints over the option cards.
- **Cause:** two different things that share one surface. (1) The finish is painted on a
  `.finish-layer` child at a NEGATIVE z-index (base.finish.css), so any in-flow box with a
  background paints over it. A full-slide inverse field (`title`, `divider`, `closing`,
  `topic`) is handled by re-pointing `--fin-canvas`, which repaints the finish on that color.
  A HALF field cannot use that trick, because one finish layer has one canvas. (2) `section header`
  / `section footer` are absolute across the whole slide, and the split frames ink them for
  the panel they START on, so the part past the seam is panel ink on canvas.
- **Fix, as shipped:** the finish shows on BOTH sides (owner). The supporting side (the cards)
  has no fill, so the slide's `.finish-layer` shows under it, and the feature panel is finished like
  an anchor slide: it keeps its solid field and paints its OWN copy of the finish. The generators
  re-declare every finish on the split panels too (`finish-generate.js` `FINISH_SURFACES`), so
  the panel's `--fin-canvas` re-mixes each layer for its field, and the panel paints
  `--fin-surface-image` (base.finish.css § FINISH SURFACES) as its background. The `clear` mask (`finish: atrium clear`)
  clears behind the content on both sides: the slide's layer on the supporting zone's content box
  (`--_clear-box`, since a split section has no padding to size it), the panel's on its own
  blurred `::before`. (A frosted veil, a finish on the panel only, and a 90% pane over one
  continuous finish shipped first; the owner turned them down. The pane lifted carbone's
  near-black to charcoal and showed a tenth of the finish.) The chrome is budgeted to the field
  it starts on, one ellipsized line each, with a constant band the field keeps clear
  (split-panel.styles.css, the blocks at the foot of the file).
  `test/integration/invariants/split-chrome-budget.test.js` measures every variant;
  `split-finish-pane.test.js` and `split-finish-surface.test.js` measure the finish and clear.
- **Two traps in that fix, both found by review, not by a gate.** `no-finish`
  and `print` slides KEEP the bare `finish` class while base.finish.css zeroes
  every layer, so "is there a painted finish?" is `.finish:not(.no-finish, .print)`, not `.finish`. And the overflow probe skipped every `position: absolute` text bearer, so a
  cut in split chrome was never measured at all until `skipped()` learned the one exception.
- **The trap in the both-sides fix: a panel cannot re-mix an inherited finish.** A custom
  property's `var()` is substituted on the element that DECLARES it. A finish declared on the
  section reaches the panel already mixed for the light deck canvas; the opaque export face ends
  on solid canvas, so the dark panel would print light. The finish is re-declared on the panel
  instead. A finish whose CSS predates that (a deck's own `<style>`) emits no
  `--fin-surface-layers`, so its panel keeps the plain field, and its baked mask and clearance
  are reset on the panel at zero-class specificity so they cannot paint it white.
- **The panel's clear layer and the PDF writer.** The writer counts an ancestor's absolute fill
  pseudo-element as covering text and moves those words into the page image. The panel's clear
  layer is band 0 under the panel's text at band 1, so `read-slide.mjs` `stackedBelow` now lets
  a pseudo that is provably below the text through. Without it every panel word on a `clear`
  slide was rasterized.

## A render wedges at "load fonts" on one palette only — `max()` in a relative color over `light-dark()`

- **Symptom:** the CLI prints `render watchdog: "load fonts" exceeded 90000ms — Chrome
  appears wedged`, retries, and dies with `Target closed`. Every other palette renders.
  Seen on carbone (and carbone-dark, which imports it) the first time the `topic` shelf
  floored its lift with `oklch(from color-mix(… var(--text-display)) max(l, 0.34) c h)`.
- **Cause:** a Chromium 131 bug — the build the export pipeline pins. A math function
  like `max()` in a relative color's channel, over an origin that still holds
  `light-dark()`, never finishes computing style. Measured on a two-line page:
  `oklch(from light-dark(#111, #222) max(l, 0.34) c h)` hangs, while `calc(l + 0.1)` over
  the same origin and `max()` over a plain `#111` both resolve in under 10ms. carbone was
  the only palette whose tokens put a `light-dark()` into that origin.
- **Fix:** compute the origin into a REGISTERED `<color>` custom property first
  (`@property --x { syntax: "<color>"; … }`). A registered color resolves `light-dark()`
  to one color at computed time, so `max()` reads a plain color. `topic.styles.css`
  (THE LIFT'S FLOOR, `--_shelf-lift`) is the shipped instance. Never inline the origin
  back into the `oklch(from …)`.

## An `accent` or `tone-edge` slide shows the spectrum bar after a Vite build — `border-image: none` minified to nothing

- **Symptom:** in a page whose stylesheet a consumer built with Vite 8, an `accent` slide's top
  bar shows the multi-color spectrum gradient instead of the solid accent line. The CLI and the
  same CSS loaded unbundled draw it correctly. `tone-edge` slides carried the same declaration
  (reasoned from it; only `accent` was measured failing).
- **Cause:** lightningcss 1.32.0, Vite 8's default CSS minifier, rewrites a `border-image`
  shorthand whose values are all defaults (`none`, or `none 100% / 1 / 0 stretch`) to
  `border-image:` with no value. The browser drops that invalid declaration, so the base rule's
  `border-image-source: var(--spectrum-bar)` survives. esbuild (`build.cssMinify: 'esbuild'`)
  and an unminified build keep `none`. Measured 2026-10-07 on the packed palette candidate: 4 of
  51 gallery slides per palette, all of them `accent`.
- **Fix:** reset the longhand, `border-image-source: none`. With no image source, the other
  border-image longhands draw nothing, so it renders the same, and lightningcss keeps it. Do not
  "complete" the reset with all five longhands in one rule: lightningcss merges those back into
  the same empty shorthand.
  `test/unit/css/border-image-none-shorthand.test.js` fails on an all-default shorthand (or a
  five-longhand rule) in `lib/` or `palettes/`. `tools/palette-slide-parity.js --bundled` measures a bundler's output
  against the CLI when a new minifier is suspected.

## A CSS or HTML scanner calls a stylesheet clean, and the browser fetches a URL from it

- **Symptom:** a web-reference gate (`remoteCssRefs`, `blockWebCss`, `blockWebImages`, the
  code-package door's `cssRefTargets`) reports nothing, or rewrites nothing, and the page still
  requests the URL. Found 2026-10-20 to 2026-10-23 in 30 spellings, all now in
  `test/fixtures/web-ref-beacons.js`: a CSS string a form feed or a carriage return ends
  (`"x<FF>}p{background:url(…)}"`), an escaped `u\72l(`, a URL in `image-set("…")` or
  `@import "…"`, a `)` inside `url("…")`, `url&lpar;…` in a style attribute, `<p/style=…>` and
  `<p title="x"style=…>`, `</style >`, a `<style>` never closed, and, inside `<svg>`, a `<style>`
  whose `url(` is spelled with a character reference or split by a comment. Seven never
  reached a scanner at all: an SVG paint attribute (`fill="url(…)"`, `mask`, `clip-path`,
  `marker-start`), `<feImage href>`, and `background` on a table or a cell, which the sanitizer
  keeps and `blockWebImages` read only on the five media tags.
- **Cause:** each scanner was a regex or a hand loop that disagreed with the CSS or HTML
  tokenizer at one point. CSS reads `\r`, `\f` and CRLF as newlines and decodes escapes before it
  reads a function name; HTML decodes every named reference in an attribute, takes `/` (or
  nothing, after a quote) as an attribute separator, and parses an SVG `<style>` as markup. Four
  copies of the same CSS loop carried the same newline bug. The attribute rows are a third cause:
  the rewrite read a fixed list of elements, where the browser fetches by attribute.
- **Fix:** read CSS with `cssRefSpans` and HTML tags with `scanHtml` (lib/core/remote-ref.js),
  one tokenizer each, and never with a regex. The regexes were also slow: their nested
  quantifiers took 25-50 s on `'<style"'.repeat(1000)`, where the scanner is linear.
  `scanHtml` follows the HTML tokenizer for tags, attributes, comments and raw text, and tracks
  `<svg>`/`<math>`; where foreign content holds something it does not model (a `<style>` inside
  `<svg>`, a tag that leaves foreign content), `blockWebImages` asks the page's `DOMParser`,
  which no shipped deck needs. With `{ fonts: true }`, the host with no content-security policy
  (the Reading view), `blockWebImages` reads every attribute: one that loads on render
  (`RENDER_FETCH_ATTRS`) loses a refused address, and a paint attribute (`URL_PAINT_ATTRS`) is
  rewritten as CSS, like `style`. A host with a policy leaves those to it, because `blocked` feeds
  the policy and the "Load images" offer. `npm run test:integration` loads every
  payload in Chromium, as written (each must fetch, or the probe cannot see) and rewritten (none
  may). A new spelling goes in the fixture first.
- **Found by the seeded fuzz (2026-10-26):** `npm run fuzz:web-refs` generates inputs from the
  tokenizer rules instead of from known bypasses (`test/fixtures/web-ref-fuzz.js`), and in its first
  runs found spellings nobody had written down. A `<base href>` naming a web address re-points every
  relative address on the page at it, and a refresh `<meta>` navigates the page to its address; both
  are now removed, and a refresh to a `data:` or `blob:` page too. `http:host` and `http:/host`
  (no `//`) are absolute to the URL parser on a page of another scheme (a `file://` export, an
  https site), so `webOrigin` reads any run of slashes after `http:` as `//`. A `<select>` now makes
  `scanHtml` ask the page's parser, because newer browsers let it hold a table or style that older
  ones drop. With `{ fonts: true }`, an `<iframe srcdoc>`, a `data:`/`blob:`/`javascript:` page in an
  iframe, object or embed, and an SMIL `<set attributeName="href">` lose the attribute too. When a
  fuzz run reports a request, the log names the input (`f<seed>-<index>`); replay it with
  `--seed S --from I --count 1`, add the spelling to the fixture table, then fix the scanner. A
  request that appears only in one engine is real: the engines disagree, and the page's visitor
  has one of them.

## A fallback declaration before a `round()` (or any new function) never takes over

- **Symptom:** a rule writes a plain declaration first and a newer form second, expecting a renderer
  without the new function to keep the first. In a renderer without it the property renders as its
  initial value (`background-image: none`), not as the first declaration.
- **Cause:** a value that holds `var()` is not checked when the stylesheet parses, so both
  declarations parse and the second wins the cascade. The renderer finds the function unknown only at
  computed-value time, and an invalid-at-computed-time value falls back to the property's initial
  value, never to an earlier declaration. Measured 2026-12-19 in headless Chromium with an unknown
  function in place of `round()` (#4376's checker): computed `background-image` was `none`.
- **Fix:** guard the newer form with `@supports (width: round(down, 1px, 1px))` and keep the plain one
  outside it, or accept that an old renderer draws nothing and say so. The agenda's lit dot
  (`lib/layouts/inventory/agenda/agenda.styles.css`) takes the second path.

## Every letter restyles and lays out the whole page — `:root:has(…)`

- **Symptom:** typing is slow on a page where nothing visibly changes. In a trace each key has one `UpdateLayoutTree` and
  one `Layout` that cover the whole document (`totalObjects` in the thousands). It is worst in Compose, because ProseMirror
  measures the caret at each key and so waits for that layout.
- **Cause:** a rule such as `:root:has(.x) .y` makes the browser re-check the page root whenever a node `.x` might match
  comes or goes, and then restyle much or all of what is under it. ProseMirror swaps an icon at every letter and CodeMirror redraws its line, so every letter pays. The
  rule does not have to match, and the `.x` node does not have to exist. Six of them from #4601 cost each letter in Compose about 120 ms on 40
  slides and 340 ms or more on 120, in Chromium with the CPU slowed 4x. Firefox and WebKit showed no slowdown.
- **Find it:** trace with `disabled-by-default-devtools.timeline.invalidationTracking` and look for
  `ScheduleStyleInvalidationTracking` on `HTML` with `pseudo`. Removing the rules later does not help: Chromium keeps the
  root marked, so Compose stayed as slow after the `<style>` had left the page. Serve the page without them to compare.
- **Fix:** set an attribute from the code that knows, in the task that changes it, and let a plain rule read it (the preview's
  failure rules in `studio.astro`). Hanging the rule on a lower element, `#shell:has(~ * .x)`, stops the typing cost but is
  not free: WebKit re-checks it while the app builds beside the shell, and the first slide came about 0.3 s later at phone
  size (#4782). `docs/e2e/typing-page-restyle.spec.ts` counts the elements per letter.
