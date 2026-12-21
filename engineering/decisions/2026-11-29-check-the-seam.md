---
status: proposed
summary: Visual correctness is one promise, the reader gets all the content, readable, laid out as designed, the same everywhere, checked as five invariants. Check each side of the palette-blind contract and the seam between them, never every combination. Themes are checked by token arithmetic; the seam statically; each component × variant by rendering it against a few worst-case profiles of the settings that actually change geometry. Coverage is generated from the registries, so it reaches the whole catalog, not only existing decks. Pixels survive only to show "looks worse but breaks no rule". The audit found the contract is not yet one table, 9 components ink outside it, a latent legend style is sub-AA on 31 theme × mode canvases, one theme family leaks into geometry, and 20 deck settings do. Revised after the adversarial trio (§9).
---

# Check the seam, not the combinations

**Date:** 2026-11-29 · **Desk:** 🖼️ Goldens · **Status:** frame approved; profiles decided (owner, 2026-11-29: "Reference + max room + slot movers", option A). Session T starts after the workflow PRs #3647 and #3650 land. Storage and attribution (the kernel note) await the owner's final approval once T's plan is posted. This note lands with T's first PR.
**Frame:** the owner's, sent through the command center on 2026-11-29. **Carries over** from
`2026-11-29-golden-kernel.md` the hash-keyed render store, PDFs out of git (no history rewrite) and
attribution after each landing. It **replaces** that note's per-golden pixel baseline as the thing
that decides.

## 1. What we check

**One promise.** The reader gets all the content, readable, laid out as designed, the same
everywhere. It is checked as five invariants:

| # | Invariant | Means | Measured today by |
|---|---|---|---|
| 1 | **Complete** | nothing dropped, clipped, overflowing or hidden | the engine's `Content clipped` stamp, `check:chart-fit`, `check:family-tiers`, the overflow nightly |
| 2 | **Legible** | contrast ≥ AA, type ≥ the minimum, no overlaps | `contrast-audit`, `checkCatContrast`, `composed-contrast`, `check-slide-contrast`, the palette tests |
| 3 | **Geometry** | page count and size; elements stay in their slots | `pageShapeChanged`, `check:edge-shift`, `check:jank`, `fit:harness` |
| 4 | **Faithful** | preview, PDF and PPTX agree; deterministic | render-identity, byte identity on one machine |
| 5 | **On-system** | tokens, the `--fs-*` scale, no margin | HARD RULES #3, #4, #20 (gated) |

**Why the explosion collapses.** Layouts are palette-blind. If a theme defines every token and meets
every promised pair, and a component uses only promised pairs, then every theme × component is safe
by construction. Only the settings that change **geometry** need combinations, and only at their
worst case.

## 2. Audit (a): does every component use only contract pairs?

**The contract is not one table yet.** The promised pairs live in six places: `PAIRS` in
`tools/contrast-audit.js`, the accent-container table in `design/theming.md`, `checkCatContrast`,
`chart-contrast.test.js`, `syntax-contrast.test.js`, and `composed-contrast.js`'s hand-written
`SURFACES` (4,686 pairs, 10 frozen below their bar). A component can use a pair none of them names,
and nothing fails.

**Static census.** I scanned all 98 component and plugin stylesheets (71 directories) for each rule's
text ink and its background in the same rule
(scratchpad `audit/pairs.mjs`, `audit/pairs.txt`):

| Finding | Components | Severity |
|---|---|---|
| **Legend labels inked in `--cat-N-mark`** (promised only at the 3:1 graphical bar) on the canvas. Scored with `composed-contrast`'s own resolver, **204 of 792 canvas pairs are below 4.5:1** (142 light, 62 dark), on 31 theme × mode combinations; on the card, worst 1.28:1. **Latent:** only `legendHtml` (`lib/core/legend-html.js`) emits this markup, and it has no caller ("Wave 0 has no caller"). | `plugins/legend` | **fix before its first caller**; fixture-tested |
| A pair the contract never promises: `text-heading` on `spectrum-structure` | `comparison/table` (split-cards title) | check |
| `on-accent` on `actor-color` (on-accent is promised only on `accent`) | `chart-family/journey` | check |
| `text-body` on `fail` (only `bg` on `fail` is promised) | `plugins/mermaid` (error box) | check |
| `code-bg` ink on a `code-text` fill (an inverted pair) | `plugins/code` (copy button) | check |
| `qr-ink` on `qr-paper` (3 sites): tokens explained in `check-ownership.js:14885`, contrast not scored | `_qr-card`, `imagery/video`, `plugins/video` | check |
| `pass` on `pass-bg`, `fail` on `fail-bg` | `comparison/redline` | known: frozen in `composed-contrast` (#1698) |
| Text inked with a **component-local token** (`--tier-ink`, `--row-ink`, `--spark-ink`, …), so the contract can't be checked statically | 14: agenda, logo-wall, authority-chain, policy-recommendation, statute-stack, list-steps, premise, split-panel, chart-family (3 sheets), icons, pills, sparks | unknown until resolved |
| Families outside `theming.md`'s contract but gated by their own tests: `cat-N-ink`, `chart-cat-N-ink`, `syntax-*`, `state-*` (regulatory-update's tiers are `composed-contrast` surfaces) | many | covered, but not by the contract |
| Section A's other text inks with no disposition yet (e.g. citation-card's hero quote glyph in `accent-soft`, kpi and function-plot text in `warn`) | about 12 | disposition in T |

**Blind spots of the census, stated.** It reads only `color` and background declared in the **same rule**: 84 of 585 `color: var()` rules. The other 501 inherit their ground from markup, 123 SVG text rules ink with `fill` over a sibling shape, and inline or JS-set inks (journey `--actor-color`, KaTeX's `--warn`, code-copy, reveal, Mermaid theme variables) never appear in CSS. So a static gate can prove a pair, but not the absence of one; every pair it cannot resolve has to be rendered.

**Contract fix.**
- One machine-readable contract (`lib/palette/contract.js`): every promised (ink, ground, bar)
  triple. The four token gates read it.
- Every local ink token declares which promised pair it derives from.
- The seam gate fails on any rule whose (ink, ground) is not in the contract.

## 3. Audit (b): what leaks into layout

**Themes are clean, except one family.**
- `a11y-base` and the four a11y themes that import it add glyph text (`content:`) and
  `font-weight: 700` to every `.chart-status::before` (`palettes/a11y-base/a11y-base.css:347-355`),
  which widens every status chip.
- Every other theme property is a color.
- Light and dark mode are legibility only; finishes paint an absolute `.finish-layer` and are
  legibility only.
- **Not moved (revised, §8).** The glyphs are sanctioned under HARD RULE #29
  (`SANCTIONED_GLYPH_CHROME`), and a11y-base also paints 41 texture fills and stroke patterns into
  components. So a11y becomes the matrix's second reference theme, and there is no
  "tokens only" theme gate.

**20 deck settings change geometry**, all as classes on `section` (scout pass, CSS-derived, not
rendered):

| Axis | Worst case (from CSS or docs) | Monotone? |
|---|---|---|
| `venue` | `hall`, 1.5× type (labels about 1.95×) | yes |
| `size` | 16:9 is the tightest landscape; square and portrait have their own type scales | per family |
| `typography` (4 sets) | `classic` widest, `poster` tallest (arithmetic on recorded metrics) | **no**: widest ≠ tallest |
| `mode: sketch` | Caveat and Shantell Sans (Shantell not measured) | separate faces |
| `card-tag`, `card-lift`, `eyebrow`, `heading-rule`, `image-card`, `spark`, `callout`, `inline-code`, `progress-track`, `agenda` | `large`+`band`, `on`, `arrow`, `short`, `lg`, `framed`, `on`, `rich`, `center`, `pages` | yes: each only adds room |
| `align`, `headline-align`, `cover-layout` | `fill`/`spread`, `center`/`right`, `stage`/`poster` | **no**: they move slots |
| `fit`, `split` | `report` (no split), `rule` | deck-level page count |
| `preset` | a bundle of the above (`brand`) | covered by its parts |
| `chart-finish` | one leak: `pigment` kanban, a hairline | trivial |

**Legibility-only axes** still need a seam check, not a geometry one: finishes under text
(`finish-ink-matrix` already covers finish × mode × theme), `stamp-shape`, the spectrum keys, and
mode.

**The registries exist.**
- Settings: `DECK_SETTINGS` (`lib/core/deck-settings.js:80-201`, 114 rows) plus the plugin registers.
- Catalog: **52 component manifests, 196 variants; 28 chart kinds, 64 variants: 260 declared variants, plus about 80 base forms of components and kinds that declare no variants: about 340 cells per profile.**
- Coverage can be generated, not hand-written. No tool crosses components with settings today.

## 4. Audit (c): criticality tiers, from defects that escaped

This is the documented set I read, not an exhaustive census:

| Escape | Invariant | What caught it | Tier |
|---|---|---|---|
| `gallery-jargon` slide 15 shipped clipped (#2059's meta cap) | Complete | the engine's own clip stamp, found during a golden refresh | **block** |
| #3131 roadmap card taller than a portrait page | Complete (size axis) | the bless queue, then decided by the owner | **block** |
| #1207: 44 sub-AA runs while the token audit was green at 704 pairs | Legible (seam) | a new render-based check | **block** |
| #1640: redline and word-cloud sub-threshold on 5+ palettes, every gate green | Legible (composed seam) | analysis of a proposal | **block** |
| One palette's `--accent` ink: 79 sub-threshold runs, analytic gates clean | Legible (a role never asserted) | rendered gallery scan | **block** |
| `--on-accent-secondary` sub-AA on 7 of 14 palettes | Legible (seam) | an audit | **block** |
| The legend (this audit) | Legible (seam) | the static census | latent: no caller yet |
| onyx split-panel top edge at 1.00:1 | Legible, graphical 3:1 | a `SURFACES` addition, **before merge** (not an escape) | **flag** |
| #2149 logo invisible on a light divider (keyed on layout, not canvas) | Legible, decoration | defect report | **flag** |
| `spectrum-canvas-ownership` page shape held for 8 nights | Geometry | the bless hold | **flag**, a decision |
| `image-pane-story` 99.91% page drift on `main` (#3599) | unexplained | `regress` | **flag** until classified |
| `social-grid` eyebrow and pill: a stale golden, not a defect | none | pixels | **track** |
| Cross-machine band 0.1–0.3%; 4K under load | Faithful | pixels | **track** |

**What the evidence says:**
1. **Every legibility escape was a seam failure.** A component paired tokens no theme promised, and
   all token gates stayed green. This is the frame's seam check, and today it doesn't exist as a
   gate.
2. **Every completeness escape came from a geometry axis** (venue, content length, a width cap),
   never from a theme.
3. **Pixels found the defects only by accident.** The one real clip was flagged by the engine's own
   invariant stamp. Pixels mostly surfaced stale baselines and machine noise.

**The tiers:**
- **block:** Complete, Legible text (AA, minimum type, overlap), Geometry page count.
- **flag for review:** graphical contrast (3:1), slot moves, unexplained pixel changes.
- **track only:** sub-floor pixel noise, same-key byte changes go to the 🧪 desk, and
  cross-machine differences.

## 5. The design

| Layer | Per | How | Cost |
|---|---|---|---|
| **Theme alone** | theme × mode (33 themes × 2) | every contract token defined; every contract triple meets its bar. Token arithmetic over `contract.js`, folding the four token gates into one | ms, no render |
| **Seam** | component (all 98 sheets) | every (ink, ground) a component writes is in the contract; local ink tokens declare their derivation; composed surfaces are **generated** from the CSS, not hand-listed | seconds, no render |
| **Component alone** | variant (260) × profile × size family | render one slide per cell, then read the invariants from the DOM (clip stamp, overflow, page shape, type floor, overlap, rendered contrast). Profiles: the **reference** (defaults, indaco, plus one a11y theme), **max-room** (every add-room axis at its worst, `hall`, the widest type), each non-monotone value on both of those, and a **capacity** profile at the manifest's `venueCapacity` limit and limit + 1. Generated from manifests × `DECK_SETTINGS` | renders, sharded |
| **Faithful** | a sample of decks | preview vs PDF vs PPTX parity; same key gives same bytes | renders |
| **Pixels** | changed cells only | before and after montage, attributed to the merge, shown to the owner on a "looks worse" review, never gating | from the store |

- **Decks stop being the test corpus.** They are consumers. The 465 deck goldens shrink to the
  Faithful sample and the human-facing PDFs.
- **Depth follows blast radius (the owner's rule), through the ⚡ graph:**
  - a component-local change runs that component's cells on the PR;
  - a shared change runs its whole affected set in the merge queue, split across runners so it
    fits inside the queue's longest job today (a unit shard ran 12–14 min on one sampled PR run; the merge-queue figure is **UNVERIFIED** and is C3's first measure).
- **Export sign-off stays with the owner.**

**Matrix size: measured in C2, not estimated.** The first draft's 5,200 cells and 6 min were wrong twice: profile A is about 10 profiles, not 5, and the 272 ms/page figure is rasterizing an existing PDF, not rendering a cell (`golden-diff.mjs:88-92`). C1 prunes each profile to the components its setting reaches and publishes the count. C2 batches cells into one deck per (profile × size), as `conformance-render` already does, and measures one bucket.

## 6. Plan, revised after the trio (one commit per item; 🚦 = owner's call)

The first plan delivered the owner's relief last, behind four waits, and asked for sign-offs before
removing anything. That is the shape in which the 08-18, 10-06 and 11-16 plans stalled. Every item
below says what it **deletes**.

**Now, in parallel with everything (small, one PR each)**
- **N1 🚦 a held golden is a digest line, not a red night.** `golden-bless.mjs` stops turning the
  run red for a page-shape hold that is already named in the digest, and names it once, not
  nightly. This deletes the 8-red-nights pattern (11-20 to 11-27, one golden). It changes a
  workflow's outcome, so it is the owner's call.

**Session T, PR A: contract and seam, no visual change, no export sign-off**
1. **T1 `lib/palette/contract.js` + the theme-alone gate** over all 33 themes × 2 modes.
   - It deletes the duplicated pair tables in `contrast-audit` and the palette tests.
   - Exit: the same pass and fail set as today, with the diff attached. **As built (2026-11-29):**
     `lib/palette/contract.js` (a commented module, so the rationale moved with the table), and
     contrast-audit's output byte-identical. The new gate also scores the dark face contrast-audit
     never scored. That found 45 a11y dark-face misses, frozen as a ratchet baseline
     (`followups.d/3655-p2-a11y-dark-cat-marks.md`; retired 2026-12-12, when the a11y palettes got a dark side).
2. **T2 🚦 seam gate, blocking from day one as a ratchet** (a frozen baseline; new violations and
   stale entries fail).
   - The bar comes from **how a token is used**: text means 4.5:1, never the contract row's
     graphical 3:1.
   - Every text node is classed as resolved or **ground unknown**, SVG `fill` included. Ground
     unknown goes to C as a rendered-contrast cell; it is never a pass.
   - The hand-written `SURFACES` list stays until a test proves the generated list contains every
     entry in it.
   - **Exit (failing arms):** each recorded escape (#1207, #1640, mustard's 79 accent runs,
     `--on-accent-secondary` on 7 palettes) fails on its pre-fix commit, or is named as reachable
     only by rendering.
   - The owner approves the gate mode and the `build:check` step once, on PR A's card. This deletes
     the old T4.
   - **As built (2026-11-29):** `tools/check-seam.js` (`npm run check:seam`), 0.3 s over 96 sheets.
     It reads `color`, and SVG `fill` on a text subject: a `text` element, or any class lib/ JS puts
     on SVG text (a literal `<text class>`, a label helper's `className`, a `text.x` selector). It
     counts **rows**, one per ink token per declaration: 931 today. 26 resolve to a contract pair on a
     ground no other rule repaints. 673 are ground-unknown: 637 inherited, 33 on a ground that
     changes by variant or state, 3 translucent. 232 violations are frozen in `seam.baseline.json`
     with a count per key: 152 unpromised inks, 25 graphic inks used as text, 41 derived, 11 local and
     3 out-of-contract pairs. A copied violation is new, and fixing one copy of two is stale.
     `--cells` lists the ground-unknown rows for the matrix; session C has no reader yet.
   - **Gate mode, for the owner (🚦 on PR A's card):** blocking in the unit tier
     (`test/unit/palette/seam.test.js`) as a ratchet, with no `build:check` step. Four families that
     other gates already enforce (categorical inks on both canvases, code text and the syntax colors,
     the containment tier) joined `contract.js`, since all 33 themes clear them in both modes.
   - **Failing arms, as built.** These fail on their pre-fix CSS:
     - #1207's mark used as eyebrow text: `--panel-mark` set to `--cat-N-mark`, in the shape at
       `a0d9c7719`, because the squash erased the pre-fix commit;
     - #1640's redline insertion (`91913c5ff^`, verbatim);
     - `--on-accent-secondary` (`48b378dae^`).

     #1640's word-cloud words are now read as SVG text and are violations (derived inks). These are
     rendered cells, named and never passed:
     - #1207's secondary lede (its ground sits on the parent);
     - #1640's redline deletion (`opacity: 0.85`);
     - mustard's `--accent` (`glossary.styles.css:25`, an inherited canvas).
   - **What the census found beyond §2** (PR B gives each a disposition): the bare SVG legend text
     that `chart-family/shared/legend-svg.js` emits is filled with `--cat-N-mark` in
     `callout.styles.css` (the legend's shape, with a caller), and split-panel's `steps` numeral is
     inked in `--border`, a rung the contract never promises as text (it is decorative, so it may be
     declared rather than changed).
3. **T3 fence:** `contract.js`, the seam baseline, the profile data and the setting
   classifications join the 16 Nov fence (§7 of that note).
   - **As built (2026-11-29):** the 16 Nov fence had never been built, so there was nothing to
     join. `tools/lib/fence.js` is now the one list: that note's paths, any edit inside a
     `SANCTIONED_*` list, `contract.js`, both contract baselines, and the fence itself. `npm run card`
     reads it from git and refuses a pre-merge card that edits a fenced path without a `fence_ask`
     line for the owner (`engineering/workflow/pre-merge-card.md` §Fence). The profile data and the setting
     classifications join the list in C1, when those files exist. The CI check that §7 asks for is
     the owner's call (it adds a CI step), and is put to them on PR A's card.
   - **Owner's answer (2026-11-30): no CI check.** CI does not flag edits to fenced paths; the
     pre-merge card's FENCE section and its `fence_ask` line stay the only check. This narrows the
     16 Nov approval of "the fence (§7)" as a CI check.

**Session T, PR B: the fixes, one batched export sign-off**
- The out-of-contract pairs: table split-cards, journey, mermaid-error, code copy, `qr-ink`.
  - **As built (2026-11-30), redline and code copy:** `contract.js` gains `TINT_PAIRS`, an ink on a
    translucent tint scored composited over each opaque ground it can sit on (`bg`, `bg-alt`), the
    worst counting. `pass` on `pass-bg` clears every theme and mode (6.40:1 worst), so an insertion
    keeps its green words. `fail` on `fail-bg` was 3.91:1 on concrete, and the tint moves with the
    ink, so a deletion's words take `text-heading` (8.16:1 worst); the strike and the tint stay
    `fail`. That also clears 8 of composed-contrast's 10 frozen redline misses (`redline/del`,
    `redline/del-on-old-card`) and lifts the floor that blocked re-solving concrete's status trio.
    The copy tooltip's inverted pair (`code-bg` on `code-text`, 7.87:1 worst) joins `FAMILIES`. That
    adds no theme coverage (contrast is symmetric, so it scores the body pair again); its effect is to
    make `code-bg` a contract ink. The tooltip rule fades in from `opacity: 0`, so the seam reads it as
    ground-unknown, a rendered cell.
    Seam baseline: 208 → 205. Journey moves to the declarations item: its ground is set inline.
- A disposition for each of section A's text inks.
- Declarations for the 14 local inks (no bytes change). *(As built, journey's actor initial also moved
  to `--cat-on-mark`; it changes no rendered bytes either, see below.)*
  - **As built (2026-11-30): declarations.** `check-seam` reads a `/* seam: … */` comment inside a rule.
    `seam: ground <token>` names a ground the sheet cannot see (an inline style, a JS value; `{n}` names a
    slot family) and classes each ink against it, so an unpromised pair still fails. `seam: decorative`
    and `seam: graphic` set a rule aside as ornament or as color that feeds shapes. Every declaration is
    frozen in `seam.baseline.json` `declared`, so a new one edits a fenced file and needs the owner's line.
    Declared: journey's actor dot (its initial now takes `--cat-on-mark`, promised on every
    `--cat-N-mark`; it was `--on-accent`, worst 1.55:1 and now 4.55:1 as the seam scores the rule alone),
    split-panel's open-quote glyph and
    watermark letter (decorative), the three QR tiles (graphic: the code's shapes take currentColor)
    and three Mermaid node-shape rules whose class merely contains `label` (graphic).
    **Correction (2026-11-30, rendered):** the journey initial's rule never wins on a slide. A chart
    finish is always on (`pigment` by default), and every finish sets the dot's ink with `!important`
    (`lib/plugins/chart-family/` finish rules list `.journey-actor-dot`). Renders before and after are
    pixel-identical on concrete, indaco-dark and a11y-base dark, so the 1.55:1 was the rule scored alone,
    never a Chromium slide. The change stays as the fallback ink, which WebKit 17.x does paint (see below).
  - **As built (2026-11-30): finish overrides.** The gate reads every chart-finish rule that sets a text ink
    with `!important` (one finish-scope compound, then the mark; no `:not()`). A component row such a rule can
    reach lists it in `finish: [{ at, when, finishes, needs }]`: every covering rule, its at-rule, the finishes
    it names, and the attributes a mark must carry for it to land. A rule whose attribute values contradict
    the row's is left out, and finish rules are not annotated by each other. `--cells` prints it.
    - **No condition, no paint.** A rule that names all three finishes, sits under no at-rule, scopes both
      `section` and `figure` with a plain descendant combinator, and whose subject is bare tags and classes
      (no attribute, pseudo-class or nested compound) overrides the mark on every slide in every browser. A row
      it covers, under no at-rule and on no pseudo-element, is `finish-overridden`: listed, never a violation.
      A checker's third pass found seven looser shapes (an OR of two attributes, `:first-child`, `>`, a
      section-only scope, a nested `:where`, a row on `::before`, a bare attribute against a valued one); each
      now keeps the row scored, with a test. Two rows qualify, both radar ticks (`generated.css:774`); the frozen derived-ink
      violation on the claim-hero tick was a failure no slide shows and leaves the baseline.
    - **Any condition, still scored.** 73 other rows stay classed on their own ink, because that ink still
      paints: on marks JS does not stamp with `data-hue`, `data-encodes` and `data-paint`, and in browsers
      that fail the relative-color `@supports` guard most finish inks sit behind. WebKit 17.x and older
      Chrome fail it on purpose and fall back to the component's ink (`tools/build-chart-finish-css.js`,
      `SUPPORTS`). A first cut that set every overridden rule aside was refuted by a checker on that guard:
      it would have stopped scoring the journey initial Safari 17.5 shows. The journey dot keeps its 12 `ok`
      rows, each naming `generated.css:433` and `:1369` under the guard.
    Seam baseline: 144 → 143.
  - **Status on-mark inks join the contract.** `pass`, `warn`, `fail` and `info` `-on-mark` on each
    status's mark and vivid mark clear all 33 themes in both modes (worst 4.60:1), so 52 rows stop
    being unpromised. All 52 become ground-unknown (750, from 698 on main after PR A's fixes; PR A
    shipped 673), the matrix's rendered cells.
    `chart-cat-N-ink`, `chart-on-mark` and `runhead-ink` are defined per component, not by the theme,
    so the theme gate cannot score them; they stay frozen.
  - **Left frozen, with a disposition.** The 11 local inks: image's spotlight and statement card inks
    (a white literal over a photo scrim: rendered cells, never static), quadrant's label ink and
    sparks' body ink (component-local, set by variant), journey's face and mood inks (an ordinal
    scale, not a contract family). The 40 derived inks are `color-mix` or `light-dark` arithmetic in
    the component; each is a rendered cell for the matrix. `text-display` (9 rows) stays out of the
    contract: no single ground resolves for it (T1). split-panel's `steps` phase number is NOT
    ornament: it is the author's only phase number, inked in `--border`; a checker refuted the first
    "decorative" declaration, so its 2 rows stay frozen (`followups.d/3672-p2-split-panel-steps-phase-number-ink.md`).
    A ground declaration is honored only where the rule paints no contract ground itself and is opaque;
    a declaration's key names the inks it covers. Seam baseline: 205 → 144: 9 rows by declaration,
    52 by promising the on-mark inks (those move to ground-unknown, not to ok).
- **The first rendered seam fails (2026-11-30, PR C).** Session C's `conformance-render --seam` scored
  the 673 ground-unknown rows on rendered cells in all 33 palettes and found 7 fails, all small words on a
  tinted card: redline's OLD label (`--fail` on its own 4% card, 4.43:1 on concrete's dark face), journey's
  heatmap chips (`--text-body` on a 30% mood tint, 3.68:1) and keyline kanban cards (`--text-body` on the
  dark card, 4.25:1 on onyx). Fixed by moving the ground or the ink, never the palette: both redline cards
  go to 2% (OLD label 4.54:1 worst), the heatmap and weighted chips take `--text-heading` (5.66:1 worst;
  weighted's 3.81:1 surfaced only once the heatmap row cleared), and the keyline card's dark arm mixes 20%
  toward `--border` instead of 28% (5.12:1 worst). The render then reads 19 pass, 0 fail on the three
  components, and composed-contrast's frozen list is empty (2 → 0).
- The latent legend, fixed with a fixture before its first caller (no shipped bytes change).
  - **As built (2026-11-30):** both bare colored labels (`plugins/legend`, the HTML key, and
    `plugins/callout`'s `text.legend-text--bare`) ink with `--cat-N-ink`, the slot's text-grade member
    (4.5:1 on `bg` and `bg-alt`), not `--cat-N-mark`. Neither has an emitter that writes a color slot
    on a bare label yet, so no shipped bytes change. `test/unit/core/legend.test.js` pins the markup to a
    contract text pair for all 12 slots and fails on the old CSS. Seam baseline: 232 → 208.
- One demo deck, one dark-and-light render pair, **one sign-off**.
- **a11y-base is not moved.** Its glyphs are sanctioned under HARD RULE #29
  (`SANCTIONED_GLYPH_CHROME`), and it also paints 41 texture fills and stroke patterns into
  components. The "themes set only tokens" gate is dropped. Instead, one a11y theme becomes the
  matrix's second reference theme.

**Session C: the component matrix (C1–C2 need no ⚡ graph; C3 does)**
1. **C1 generator, extending `conformance-render.js`, not beside it** (#15). It covers about 340
   cells per profile (260 declared variants plus the base forms).
   - Profile A, pruned to the components each setting reaches; the pruned count is published
     before C2.
   - Each slot-moving or non-monotone value runs on **both** the reference and max-room.
   - A **capacity profile** per variant from `venueCapacity`: content at the limit, and at the limit
     plus one. The expected result is a lint finding or a split, never a silent clip.
   - A second reference theme (a11y).
   - Plugin registers are classified too.
   - Every classification is **verified by rendering each value alone** on a probe slide:
     "legibility only" leaves geometry unchanged, and "adds room" moves no slot.
2. **C2 batched runner** (one deck per profile × size).
   - Exits: the cost of one bucket measured; #2059 and #3131 fail on their pre-fix commits; every
     cell is stable on 3 runs and under load.

   **As built (#3674, 2026-11-30).** C1 and C2 live in `tools/conformance-render.js` and
   `tools/lib/matrix-settings.js`, with the reach record in `test/conformance/matrix-reach.json`
   (fenced).
   - **Cells:** 340 (80 base forms and 260 variants), plus the six galleries' 758 slides, because
     #3131's escape was on a gallery slide.
   - **Classes:** all 393 register values are classed. `--settings` rendered each value alone (469
     renders, 63 min): 226 of 296 values held their class and 70 did not. venue, card-lift,
     eyebrow, progress-track and spectrum move slots; color-mode=print, stamp-shape and the image
     filters grow. The record keeps each contradiction, and the plan trusts the render over the
     table.
   - **Profiles:** 54 values move slots, so profile A is 110 profiles, not the 10 §5 guessed.
     Each mover is probed on the reference and on max-room, and each profile runs only the
     components its value changes against its own base (owner, 2026-11-30, event 0f006eff). Pruned:
     **38,653 cells in 330 decks**, from 149,600 unpruned (681 probe renders, 145 min under load).
     A reach the probe did not record runs its profile unpruned. (It read 44,597 before `0bc3c82a`,
     when cells after a panes cell were credited with their neighbour's reach, and 38,621 before
     `4a5deed3`, when only a panes cell's first slide was compared: 16 reach lists now add
     `columns`.)
   - **Cost of one bucket** (the reference profile, 340 cells, indaco): 49 ms per cell at 16:9,
     299 at mobile, 525 at portrait and 751 at square. Splitting is what costs. The pruned plan is
     about 4.3 CPU hours per run (about 1.1 h on 4 cores; scaled from 5 h at 44,597 cells).
   - **Exits:** #2059 fails on its pre-fix gallery (`silent-clip`, "Confidence delta"). #3131 fails
     on 1c115ac0e by page count, not by a clip: 6 roadmap cells split into more pages than
     `main` records (`split-grew`; mobile p2 and p8–p11 take 4 pages against 1, portrait p11 takes 4
     against 3), the same on 3 runs, and `main` passes all 20. A clip check could not see it: read
     correctly, those cells clip nothing. An earlier read failed them on their own `_footer:` text,
     because that engine predates the fit report and its CONTENT CLIPPED line counts footer-only
     cuts; the runner now runs the old engine's own probe and counts body cuts only. So the runner
     checks page count too (owner's pick, 2026-11-30): at the reference profile, a cell that takes
     more pages than `test/conformance/matrix-pages.json` records fails `split-grew`. The baseline
     is fenced and compared on any engine, like a golden. The reference bucket is stable on 3 runs
     (1,360 cells, 0 unstable) and under 4-core CPU load (same verdicts). The adversarial trio
     reviewed the runner (fixes in `fd574477`), and a fourth checker reviewed the changes after it
     (`fd574477..fcb40817`).
   - **A runner bug, fixed (`0bc3c82a`):** on a square, portrait or mobile deck a panes slide
     splits into one slide per pane, and each takes the next slide number, so the runner read
     every cell after a panes cell as its neighbour. A `columns` or `rows` class splits its `###`
     panes with no `pane=` marker too, so the boundary follows the engine's own `mayHavePanes`
     (`4a5deed3`). The reach record, the reference findings and the page baseline were measured
     again after both fixes.
   - **First findings:** 24 manifest samples fail at the reference with lint silent
     (`followups.d/3674-p3-manifest-samples-clip-at-reference.md`), and `map grouped` crashes the
     engine at square, portrait and mobile (with the flake desk).
3. **C3 🚦 wiring by blast radius** through the ⚡ graph, measuring the merge queue's longest job
   first.
   - **Measured first (2026-12-01).**
     - **The queue:** a merge-queue run takes 14.7 / 19.2 / 20.6 min (min / median / max over 30
       green runs), and its slowest job ends 14.3–20.5 min in. Runners waited 2 s median, 102 s max.
     - **The matrix:** the reference profile plus the galleries at 4 sizes is 4,392 cells in 204 s
       on a 4-core sandbox. One component on every profile is about 2,240 cells in 444 decks,
       576 s; about 1.2 s per deck is the cost.
     - **Pruning is unusable in CI.** The reach record hashes all of `lib/`, so any merge touching
       `lib/` voids it. It was already stale on main, probed 143 input files behind.
     - **Main is not clean:** 61 distinct reference cells fail today.
   - **The owner's decision (2026-12-01, command center event c5090ba1): option D, "D, ok, ok".**
     - **After the merge, not in the queue.** The matrix runs once per squash commit on main, so it
       adds no time to any merge. It reports only the cells the merge made fail, against its
       parent, on the merged PR. Report-only.
     - **Plus a nightly full run,** in its own workflow.
     - **A typed OK for the two new workflow files;** `ci.yml` is not edited.
     - **Three departures from this note, approved:** (a) local cells run after the merge, not on
       the PR; (b) a shared change runs the reference profile, not its whole affected set (about
       17 CPU-h; the nightly covers it); (c) path rules stand in for the ⚡ graph until it ships.
     - **Gating is a later, separate ask.** It needs main clean or frozen, a fresh page baseline,
       and stable cells proven under #34.
   - **As built.**
     - **`tools/matrix-scope.js`:** reads a push's diff, `before..HEAD` with `--no-renames`,
       through `matrixScope` in `lib/conformance/changed-paths.js`. The result is `none`, `local`
       (component folders only: those components on every profile) or `shared` (anything else, a
       reference theme, the matrix's baselines, its judge `tools/check-venue-conformance.js`, or
       the engine's workspace libraries under `docs/src/lib/`, which `classifyPath` now calls
       render for every caller: the reference profile and the galleries). The queue can land up to 3 merges in one push, so the whole push is the unit,
       and its report goes to each of its PRs.
     - **The commit before is its own tree** (`tools/lib/base-tree.mjs` `renderTree`, through
       `matrix-scope.js --tree`): its own `@laticent/*` workspaces and its render builds, checked.
       A tree that borrowed the merge's install would render the merge's libraries on both sides.
     - **Gallery cells are matched by content.** `deckCells` gives each slide a content key, so
       inserting a gallery slide renumbers nothing.
     - **`--delta=<head.json> --against=<before.json>`** in `tools/conformance-render.js` keeps a
       cell that fails now and passed, flagged or did not exist before.
     - **`.github/workflows/matrix-merge.yml`** renders the push and the commit before it, and
       comments on each merged PR when a cell is new or the push's own render did not finish. When
       the lockfile changed, the commit before installs its own; otherwise it borrows this install.
       Both sides launch the merge's browser (`CHROME_PATH`), so a browser change is not compared.
     - **`.github/workflows/matrix-nightly.yml`** runs every profile, unpruned, as four jobs by
       size. Each size compares with its own last finished night, so one size's crash costs the
       others nothing; a night whose render did not finish fails. Its delta goes to the job
       summary only.
     - **Measured on real runners (#3714, temporary branch triggers):**
       - a diff that moves no cell stops after the checkout: 31 s;
       - local (a planted redline defect): 27 min; 1,380 of the 2,240 cell results came back
         new, and redline's existing failure on main was not repeated;
       - shared (a planted kpi defect in a shared sheet): 10 min; 16 kpi cells came back new; a
         shared push with nothing new took 13 min;
       - nightly: square 53 min (38,158 cells), tall 46, strip 43, wide 21.
     - **After merge:** a "yes" is a required queue job that waits more than 30 s for a runner
       while a matrix job holds one. Today 1 queue run in 30 already waits that long without one,
       so 2 or more yes in the first 20 queue runs disables the workflow.
4. **C4 🚦 retire the bless, only when all of these hold:**
   - the Faithful layer is built (preview vs PDF vs PPTX parity, in its own item);
   - every 16 Nov invariant has a reader in the new design (a phone rule going inert, a component
     leaving the clipping roster, page count and size moved out of `golden-bless-verdict.mjs`);
   - the 465 decks are kept as an **invariants-only corpus** in the main sweep (clip stamp, page
     count, contrast; no pixels), because one-slide cells never exercise `fit`, `split`, agenda,
     progress-track, continuations or author images;
   - **a git tag on the last commit that carries the bless**, so a revert is one step.

   Then the new check ships in the bless's place: PDFs come out of git (the kernel note's S2 publish
   and S3 stop-tracking), and the bless and its PRs are deleted. Until then, minor improvements to
   the bless are fine. (Revised 2026-11-29 on the owner's word, through the command center, event
   d44bb111: the two-week shadow run is dropped; "we build, we tag old stuff just in case we need to
   revert and we ship the new".)

**Owner asks, in total:** N1, PR A's card, PR B's one sign-off, C3, C4. That is five, down from
nine.

## 7. Decisions (owner, 2026-11-29, through the command center)

- **Profiles: option A.** Reference + max room + one profile per slot-moving or non-monotone value,
  × 4 size families. Rejected: B (each axis alone, about 5× the cost) and C (max room only, which
  misses tallest-type and slot-move failures).
- **Session T waits for the workflow PRs** (#3647, #3650).
- **PDFs out of git and attribution after each landing:** pending final approval once T's plan is
  posted.

## 8. What the adversarial trio changed (2026-11-29)

The **red team** found that the seam gate as first written would pass the legend (a promised 3:1
pair used as text), that static analysis sees the ground for only 84 of 585 text rules, that
a11y-base paints 41 texture rules into components, that profile A had no content-length axis, that
old gates would retire before new ones were proven, and that the new data files sat outside the
fence.

**Inversion** found the plan delivered relief last and asked for sign-offs first, the shape in
which three earlier plans stalled. It also found the cell count was off by 2×, and that warn-only
would never turn blocking.

The **checker** found that:
- the legend is latent (no caller);
- regulatory-update is already gated;
- there are 33 themes, not 37;
- onyx was caught before merge;
- #2149 was on a light divider;
- #3131 was caught by the bless queue on the size axis;
- the 272 ms cost basis was wrong;
- moving the a11y glyphs collides with HARD RULE #29.

Every finding is folded into §2 to §6.

## 9. What this buys

- **Safety, from the evidence:** the seam gate closes the class behind every legibility escape on
  record, without a single render, for all 33 themes at once. The matrix reaches every variant and base form (about 340)
  instead of the subset existing decks happen to use, at the settings that actually break layout.
- **Efficiency:** the theme and seam layers cost seconds. The matrix grows with variants × 5 × 4,
  not with themes × variants × settings. The settings alone would be over 10^10 combinations
  (20 axes of 2–6 values, times 33 themes, times about 340 cells).
- **The rest is carried over:** zero PDF growth, no bless PRs, attribution after each landing.
