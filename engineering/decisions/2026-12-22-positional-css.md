---
status: in-progress
summary: A slide a deck's own CSS picks by its place (`section:nth-of-type(3)`, `:first-child`, `:last-of-type`) gets the rule in every format. On main it worked only in the HTML export (never in PNG; wrong in PDF and HTML once a slide was hidden; lost in a lens, #2053). Each such pseudo-class becomes a class named after the rule, which the engine stamps on the slides that earn it, counted in the deck as written. S1 ships the kernel and every export route; S2 carries the full deck's places into a lens, so a lens with such a rule exports instead of refusing; S3 lints what the rewrite refuses. Replaces the approval binding #4461 first built.
---

# Positional CSS lands on the authored slide (2026-12-22)

Plan: the 🗺️ card on #4461, approved by the owner 2026-12-22. Line: lente-code-complete. This note covers S1; S2 and
S3 add their sections.

## 1. The problem, measured

A deck's own CSS may pick a slide by its place. The browser answers from the slides that are siblings in the page it
renders, and the formats render different pages:

| Deck | Format | `section:nth-of-type(3)` on main | `section[id="3"]` on main |
|---|---|---|---|
| 4 plain slides | HTML | slide 3 | slide 3 |
| 4 plain slides | PNG | no slide (each slide renders alone, so each is the first section) | slide 3 |
| 4 plain slides | PDF | slide 3 | slide 3 |
| slide 2 hidden | HTML, PDF | "Four" (hidden slides leave the page, so the slides after move up) | "Three" |
| board lens, slides 2–3 dropped | all | the rule is lost | (ids renumbered) |

Measured in the spike with the CLI on `main` (red heading checked per page; PDF rasterized). The engine's section `id`
is each slide's authored place (lib/engine/slides.js, over `splitOnHr`), and it held in every format.

## 2. Options weighed with the owner

1. **Approve the differences a lens shows** (what #4461 built). Lets an author approve a wrong result; held by the owner.
2. **Show and fix** (refuse until the CSS uses a class). A fix for one lens could break another; it leaves PNG and
   hidden slides broken.
3. **Placeholders** (keep an empty section where each dropped slide was). Cannot fix PNG, which renders each slide alone.
4. **Answer once, carry the answer** (this note). The owner's call: the lightest design, no settling, no jank.

## 3. The design

- **Kernel, `lib/core/positional-css.mjs`** (pure, isomorphic, on the Segno tokenizer via `cssRules`). In each style
  rule, the first compound whose type is `section` is the slide; its positional pseudo-classes (first, last, only,
  nth, nth-last, of `-child` or `-of-type`; bare or inside `:not`, `:is`, `:where`) become `.lattice-pos-…` classes
  named after the rule (`n0p3` = the third, `l0p1` = the last, `n2p1` = odd). Anything else is left alone. A shape it
  cannot answer exactly is refused and left as written: `section + section`, `~`, `:has(+ …)`, `:nth-*(… of S)`.
  Idempotent; a sheet with nothing positional comes back as is.
- **Engine, `lib/engine/positional.js`.** A core rule pushed after every class writer marks each slide section with its
  place (`lattice-pos-@NofT`), only when the source could hold a positional rule. After the render, the in-slide
  `<style>` blocks are rewritten (`mapStyleBlocks`, factored out of `widenStyleBlocks`, so every changed block goes
  back through `sanitizeStyleText`, #22), the front matter's `style:` is read for its rules, and each marker becomes the
  classes its slide earns. A deck with nothing positional renders the bytes it rendered before.
- **Front-matter route, `exportGlobalCss`** (CLI and Studio share export): the same kernel. Class names come from the
  rule, so this route needs no slide count and agrees with the engine's stamps.
- **The Studio's one-slide frame**: `supplyablePosition` gains `at` / `of` (every section counted, hidden and split
  pages too), so a slide rendered alone earns what it earns in its deck.
- **Export to Marp, `bakePositional`** (lib/core/bake-splits.js, after `bakeHidden` in the one pass list). marp-core
  renders each slide in its own `<svg>`, and the bundle drops hidden slides, so the bake writes the Marp `id`s of the
  slides each rule picks.
- **Loaded on demand in the browser.** The kernel is 2.3 KB gzip, and the engine bundle every docs page loads had less
  than that left under its ceiling. So the ESM playground build ships it as its own entry, `esm/positional.js`, the way
  the callout layer and the chart kernels ship (`lib/core/positional-load.js`, swapped for a stand-in by
  tools/build-playground.js). The host loads it before the synchronous render for a deck the gate says could hold a
  positional rule (`lib/core/positional-gate.js`, docs/src/lib/ensure-charts.ts `ensurePositional`); the Marp bundle,
  itself a lazy chunk, installs it. With it not loaded, every caller leaves the deck exactly as main did. Node and the
  CLI carry it as before. Measured: the engine went 696.8 → 695.3 KB gzip, under its 696.3 KB ceiling.
- **A lens, `lib/core/lente-cut.mjs` (S2).** A lens drops slides, so a rule written for the full deck's places would land
  on other slides in the lens's deck. When the cut drops or composes slides, it rewrites each rule to the places the
  slides it picked take in the cut: the full deck's page 4, the lens's second, becomes `section:is(:nth-of-type(2))`, and
  a rule whose pages the lens leaves out becomes `section:not(*)`. Pages are counted as the engine counts them, from
  Lente's `rendered` with the CLI's pane rule (hidden slides, heading-split and pane-split pages included). The engine
  then stamps the lens's deck as it stamps any deck. Every consumer of the cut gets it: `--lens`, `--player --lenses`, the
  Studio's Lenses panel. The style walk is shared with the Marp bake (`lib/core/deck-styles.js`). The #2053 check
  (lib/export/lens-guard.js) still compares every kept slide, and now pairs a slide whatever its stylesheet's text, since
  the cut rewrote it; what the sheet does is what it compares.
- **What a place is**: the slide's position among the deck's rendered top-level sections, as the full deck's HTML
  counts them: hidden slides count, each heading-split and pane-split page counts, a pane (`<lat-pane>`) never does.

## 3b. S4 — the Studio applies a deck's front-matter `style:` (plan reviewed 2026-12-23; built in #4485)

The owner's decision (2026-12-22, followups.d/2388-p2 and 2852-p3): the Studio applies a deck's front-matter `style:`
through `sanitizeStyleText`, as the CLI does, and never an in-slide `<style>` tag. Today only the HTML/player export
applies it (docs/src/components/studio/share-export.ts, `exportGlobalCss`).

**Design.** One sheet, one source: `exportGlobalCss` (lib/export/author-css.js), reached where the kernel already lives,
the playground bundle (`deckStyleCss(markdown)`) or, if its imports overflow the engine's ~1 KB headroom, a lazy entry
beside `ensurePositional`; never a second copy in the Studio's own bundle. Two funnels apply it: the one-slide renderer
(`renderInto`, docs/src/playground/single-slide-render.ts: preview, Present, tiles, lens views) into its author element,
and `buildDeckRender` (docs/src/components/studio/deck-render.ts: PDF, handout PDF, PPTX/ODP, Images, the Stage window,
print, the article). A lens view installs lib/core/lente-places.mjs on demand before it cuts (the docs build's
`lente-places-load` stand-in gains `install()`), so a lens keeps its places once deck CSS shows.

**What the plan review added** (checker, before code):
- Every cache that holds the sheet keys on the rewritten text or on whether the kernel has loaded: a render before
  `ensurePositional` resolves must not stick (renderInto's memo key, the restyle fast path). Test: render before and
  after the install.
- Every frame that measures (fit, overflow markers, tiles) gets the same sheet, or the plan says which skips it.
- Surfaces: handout PDF, notes and presenter view, the sorter and thumbnails, the share-link viewer, the desktop app's
  print and export, and docs pages and Vetrina tours that embed decks (screenshots at 1440, 820 and 390).
- Order as the CLI's: engine sheet, theme, `style:` (unlayered, `packAuthorCss`), then the Studio's saved finishes and
  local components; place theme-editor CSS explicitly. Claim: a deck with no finishes computes the same style in the
  Studio as in the CLI.
- Fetches: `@import`, `url()`, fonts and remote images in `style:` would load inside the Studio for any opened deck
  (a shared or vault deck): state what the sanitizer and the Studio's content policy let through, on the web and the
  desktop app.
- Every lens caller awaits the places install before it cuts (`previewLens`, `use-lens-view`, `use-lens-eligibility`);
  the install is idempotent and invalidates Lente's `cut:*` memos. Test: cut, install, cut again on one revision.
- Review tier: the adversarial trio (#25), because author CSS from any opened deck reaches the Studio's live preview
  for the first time.

**As built (#4485).**
- **One source.** The engine bundle's `deckStyleCss(markdown, html, { scoped })` (lib/playground/index.js) is
  `exportGlobalCss`; lib/export/author-css.js now reads `readGlobalStyle` from lib/core/front-matter-style.js, so the
  engine carries author-css.js and not the export scaffold. No lazy entry.
- **Scoped, measured.** The CLI writes `style:` after the FLAT sheet, whose rules keep their written specificity. The
  Studio's frames hold the SCOPED sheet, which raises every theme rule by `article.lattice > section`: the author's
  `section.lattice-pos-n0p3 h2` (0,1,2) lost to the theme's `article.lattice > section h2` (0,1,3) in the live frame
  (e2e probe, 2026-12-23). So a frame holding the scoped sheet takes `scoped: true`, which packs the author's sheet as
  the theme is packed (`packTheme`, as Marp does to a deck's own `style:`): both rise by the same amount and rank as
  they do in the CLI. The flat sheet (`buildDeckRender`'s `flatCss`) takes the text as written, the CLI's own shape.
- **The funnels.** `renderInto` writes it first in the author `<style id="lattice-theme">`, under one value
  (`authorCss`) that the web-reference check, the frame signature, the restyle path and the bake all read, so every
  cache keys on its text; a new name, not a write to `extraCss`, so the 4K re-render closures re-enter with the caller's
  own CSS. `buildDeckRender` reads it against the full render, before hidden slides leave, sanitizes it and puts it
  between the theme and the saved local-component CSS.
- **Lens places.** The docs build's stand-in (docs/src/lib/lente-places-load-stub.js) loads lib/core/lente-places.mjs on
  demand; `useLensPlaces` (docs/src/lib/lens-places.ts) gates the lens view's cut, and the Lenses panel's preview awaits
  the install. Present's reader gate and the v2 approval hash never cut, so they need no wait.
- **Retired:** followups.d/2388-p2 (in-slide `<style>` stays unapplied, the owner's call) and 2852-p3.

## 4. Cost (HARD RULE #19)

Every `<style>` block in the repo (22, 13.5 KB): 4.8 ms in all for the rewrite. A 57 KB sheet with 200 positional rules
on a 200-slide deck: 8.2 ms. The bench's positional tier records the rewrite and the gallery render with and without a
rule, gated on work counts.

## 5. Limits

- **The Studio does not render a deck's own CSS at all**, positional or not: not in its preview, not in its exports
  (followups.d/2388-p2-studio-drops-deck-embedded-finish-css.md, 2852-p3-studio-export-ignores-deck-style.md; whether it
  should is a HARD RULE #22 decision for the owner). Measured with a plain class rule in both routes: the CLI paints it,
  the Studio does not. The Studio's one-slide frame does stamp each slide with its full-deck place
  (docs/e2e/positional-css.spec.ts), so the rules land the day the Studio renders deck CSS.

- A slide picked by its neighbor, or by `:nth-child(… of S)`, stays as written: right in HTML only, and a lens that
  moves its neighbor still refuses to export (the #2053 check). The lint rule `positional-css-as-written` names each
  one at its line (S3; lib/authoring/lint-core.js `findPositionalAsWritten`). The CLI's lint always reports it. The
  Studio's live lint does not yet: its lint core reads the rewrite through the loader, and a Playwright probe on
  2026-12-22 found that loader empty there even for a deck whose positional rule the engine had loaded the rewrite for
  (followups.d/4483-p2-studio-lint-cannot-read-positional.md).
- A lens whose own `size:` or `split:` pages a kept slide differently from the full deck (two heading-split pages
  become one) keeps the deck's rules as written: which page a rule on the full deck's second page means there is not
  knowable. The #2053 check compares the result, as on main.
- **An approval made before S2 covers the new export.** A lens's approval hashes the deck's source and its stylesheets
  (`latticeCutAdapter.rules`), never the cut's output, so no stored approval changes. A lens approved before S2 whose
  deck holds a rule that picks a slide by its place now exports with the full deck's places, where main refused it. No
  approver saw a different look: main never exported such a lens, and the Studio renders no deck CSS
  (followups.d/2388-p2).
- A `<style>` block on a slide a lens leaves out goes with that slide, as before; the check refuses when the kept slides
  needed it. The front matter's `style:` reaches every lens.
- A tall deck whose panes split into slides in Lattice is one slide in the Marp bundle (Marp cannot carve panes). The
  bake counts the bundle's slides, so after such a slide a positional rule can land one slide off from Lattice there.
- A multi-line quoted `style:` value is not rewritten in the Marp bundle (a one-line quoted value and a `|` block are).
- Theme CSS is palette-only and is not rewritten. CSS that is not in the deck's source (an installed package's
  `<style>` the CLI embeds) is not rewritten either: as before, right in HTML only.
- A front-matter `style:` written as a plain or folded (`>`) scalar is not read by the export or the engine
  (lib/core/front-matter-style.js), so it is not rewritten anywhere; the Marp bake leaves it as written too.
- A pane renders as `<lat-pane>`, never a `section`, so positional rules never reached a pane and still do not.
