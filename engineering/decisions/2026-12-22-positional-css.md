---
status: in-progress
summary: A slide a deck's own CSS picks by its place (`section:nth-of-type(3)`, `:first-child`, `:last-of-type`) gets the rule in every format. On main it worked only in the HTML export (never in PNG; wrong in PDF and HTML once a slide was hidden; lost in a lens, #2053). Each such pseudo-class becomes a class named after the rule, which the engine stamps on the slides that earn it, counted in the deck as written. S1 ships the kernel and every export route; S2 carries the full deck's places into a lens; S3 lints what the rewrite refuses. Replaces the approval binding #4461 first built.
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
- **What a place is**: the slide's position among the deck's rendered top-level sections, as the full deck's HTML
  counts them: hidden slides count, each heading-split and pane-split page counts, a pane (`<lat-pane>`) never does.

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

- A slide picked by its neighbor, or by `:nth-child(… of S)`, stays as written: right in HTML only. S3's lint names it.
- A tall deck whose panes split into slides in Lattice is one slide in the Marp bundle (Marp cannot carve panes). The
  bake counts the bundle's slides, so after such a slide a positional rule can land one slide off from Lattice there.
- A multi-line quoted `style:` value is not rewritten in the Marp bundle (a one-line quoted value and a `|` block are).
- Theme CSS is palette-only and is not rewritten. CSS that is not in the deck's source (an installed package's
  `<style>` the CLI embeds) is not rewritten either: as before, right in HTML only.
- A front-matter `style:` written as a plain or folded (`>`) scalar is not read by the export or the engine
  (lib/core/front-matter-style.js), so it is not rewritten anywhere; the Marp bake leaves it as written too.
- A pane renders as `<lat-pane>`, never a `section`, so positional rules never reached a pane and still do not.
