# Theming

How to author a new palette for Feybon. Covers the CSS variable contract
and the categorical-token taxonomy.

> **Who owns what?** This file is the *how*. For the boundary — what the engine
> owns versus a palette, a deck, and a consumer like the docs site or the Studio —
> see `engineering/decisions/2026-08-09-color-theme-ownership.md`.

> **First time here?** Start with `palettes/README.md` — it's the
> one-screen mental model and a five-minute scaffolded path. This file
> is the deep reference you graduate to when the README points you here.
> The lightness contract that governs every fill choice is at the end
> of this file under **The lightness contract**.

## Anatomy of a palette

A palette is one CSS file plus one small manifest. `palettes/<name>/<name>.manifest.json`
declares the palette's **identity and role** — which picker group it belongs to,
which canvases it has a real face for, which palette it extends — and carries no
token names or values at all; those live in the CSS, and every gate proves the
declaration against it. Field reference: `palettes/theme.schema.json`. The rest of
this section is the CSS.

Every palette extends
the Feybon engine via `@import 'feybon'` at the top of the file, then
contains:

1. A `@theme <name>` directive (registration; e.g. `@theme indaco`), and — for a
   dark/derived variant — an `@import '<parent>'`. Both are **Marp's copy**: Marp
   has no manifest, so it learns identity and the parent edge from the stylesheet.
   Feybon DISCOVERS neither from the CSS — identity and the chain come from
   `palettes/<name>/<name>.manifest.json` (`name`, `extends`), resolved by
   `lib/palette/chain.mjs`, and `check:ownership` fails if the CSS and the manifest
   disagree. The `@import` is still what splices the parent into the composed
   stylesheet at render time, so keep it accurate: it is not decoration. See `engineering/decisions/2026-08-16-manifest-is-the-theme-contract.md`.
   The manifest **owns the name** — the
   filename and this directive are projections of `manifest.json`'s `name`, and
   `check:ownership` fails if the three disagree. The directive stays in the CSS
   (rather than being stamped into `dist/` like `@size`) because the file is
   published as-is (`@laticent/feybon/palettes/<name>.palette.css`, and in the Marp
   kit and the Export-to-Marp bundle), and the engine and Marp both read it. A palette does **not** declare
   `@size` — the page box belongs to the engine's registry
   (`lib/core/sizes.js`), and the build stamps those directives into `dist/`.
   See `engineering/decisions/2026-08-16-size-registry-ownership.md` and
   `2026-08-16-theme-identity-ownership.md`.
2. An `@import 'feybon'` line (pulls in layouts, structural tokens, and
   the universal semantic palette + diagram overrides).
3. A `:root` block defining color tokens used by `feybon.css` (surfaces,
   ink, accents, semantic signals).
4. The ramps (`--seq-1..9`, `--div-1..9` with their `--on-` inks, and `--seq-text-1..4`), built by
   `node tools/curate-chart-solids.js --ramps`, never typed (spec/PALETTE-1.0.md §4.1).
5. A `:root` block defining `--syntax-*` tokens for code-block syntax colors.
6. A `:root` block defining `--c-*` tokens — the categorical palette
   (12-slot paired light/dark cycle, paired ink, structural stroke/line,
   plus optional overrides of the universal semantic palette).

Palettes are token-only. The per-diagram CSS overrides (`section .section-N
rect { fill: var(--cat-3-pale) }` and the rest) live in `feybon.css`'s
**DIAGRAM OVERRIDES** section at the bottom of the file — palette-blind,
loaded by every render path, applied to the inline SVG via the host page
cascade. Authoring a new palette is purely a token-declaration job; no
per-palette CSS rules are needed.

See `engineering/decisions/2026-05-12-diagram-tokens.md` for the architectural
rationale (why no `themeCSS` init parameter, why role-named tokens, why
contrast is asserted in the palette contract, `lib/palette/contract.js`).

## The variable contract

Every palette must define every variable below. A missing variable falls
through to the cascade root (typically unstyled), which makes gaps easy
to spot during palette development.

### Surfaces and ink (slide layouts)

| Token | Role |
|---|---|
| `--bg` | Slide canvas |
| `--bg-alt` | Card fill, alternate row, secondary surface |
| `--bg-inverse` | Dark panel canvas (title, divider, closing) |
| `--on-bg-inverse-muted` | *Optional.* Chrome ink (header, footer, page number) on the `--bg-inverse` panel. Omit it and the chrome takes the dark-scheme `--text-muted`, which is right wherever the panel is near-black. Name it when your panel is light enough that `--text-muted` falls under 4.5:1 there (indaco's brand-navy panel does). Gated in `test/unit/palette/contrast.test.js`. |
| `--border` | Hairline rule on light surfaces |
| `--text-display` | Text on dark surfaces |
| `--text-heading` | Primary text on light surfaces |
| `--text-body` | Body prose |
| `--text-secondary` | Secondary **content** text — subtitle, caption, eyebrow, table header, sub-label, attribution. AA (≥4.5:1) on both canvases. |
| `--text-label` | Accent-hued labels / kickers. AA on both canvases. |
| `--text-muted` | **De-emphasized TEXT** — chrome (pagination/header/footer), captions, table headers, code comments, quote glyphs. AA (≥4.5:1) on both canvases, like every other `text-*` token. Still quieter than `--text-secondary`; it is de-emphasis with a floor, not an exemption. |
| `--muted-mark` | **De-emphasized DECORATION** — rules, hairlines, empty-cell & skipped-state marks, struck "dropped" options, low-alpha cell washes, chart grid lines. The 3:1 WCAG 1.4.11 graphical floor; **never for text**. |
| `--accent` | Saturated brand color used for emphasis text and borders |
| `--accent-soft` | Pale brand-tinted panel fill |
| `--on-accent` | Ink for text/icons placed ON an `--accent` fill (`-secondary` / `-ghost` / `-watermark` tiers derive from it) |
| `--on-accent-soft` | Ink/border (emphasis) for the `--accent-soft` fill |
| `--accent-soft-body` | Body prose on the `--accent-soft` fill (derives from `--text-body`) |
| `--code-text` | Code text on dark code surface |
| `--link` | A link on a slide. Hand-picked per palette for light and dark: on brand (within ±15° OKLCH of the accent's hue, in each mode; where the accent is achromatic, of `--cat-1`'s), AA (≥4.5:1) on `--bg`, `--bg-alt`, `--accent-soft` and the dark `--bg-inverse` panel, and at least ΔE(OKLab) 0.045 from `--pass`, `--warn`, `--fail`, `--info` and `--mute`, so a link never reads as a status. A palette with no brand hue (the accessibility palettes) is exempt from the hue band only. Default: `--code-inline`. Gated in `test/unit/palette/link-ink-aa.test.js`. |
| `--link-visited` | A link the reader has opened. The same rules as `--link`, and lighter or darker than it (OKLab lightness differs by ≥ 0.06), never only another hue. Default: `--link` mixed toward `--text-body`. Hover thickens the underline and keyboard focus draws a ring in the link's own color, so neither needs a token. |

### Accent containers

Accent comes in two **containers**, and the rule is the same as everywhere
else: a fill never carries text in a fixed color — it carries text in its
*paired* ink, so both adapt when a palette flips its accent light or dark.

| Container | Fill | Ink / border | Use |
|---|---|---|---|
| **Bold** | `--accent` | `--on-accent` (**all text**, including eyebrows and labels), `--on-accent-secondary` (muted chrome only — running header/footer), `--on-accent-ghost` (chrome / divider), `--on-accent-watermark` (background glyph) | Loud, attention-pulling — verdict bar, corner tags, timeline nodes, the split-panel rail |
| **Soft** | `--accent-soft` | `--on-accent-soft` (emphasis + border); `--accent-soft-body` (body prose, = canvas `--text-body`) | Quiet, recommended-option surfaces — verdict-grid winner, compare-prose transition & matrix outcome cells |

The **bold** ink is the single curated value `--on-accent`: each palette tunes it
for AAA contrast against *its* `--accent` in both modes, and the three muted
tiers derive from it by opacity (so overriding `--on-accent` alone re-tunes the
whole rail).

> **No derived tier carries text on the bold container.** The derivation spends the
> very margin the curation buys, and on several palettes `--on-accent` clears AA by
> little enough that there is nowhere to descend to: measured across all 14, the 70%
> `--on-accent-secondary` is **sub-AA on seven** (mustard 3.34:1 … carta 4.40:1). Text
> — eyebrows and captions included — names `--on-accent`, and hierarchy comes from
> size and weight. See
> [`engineering/decisions/2026-08-11-on-dark-ink-tiers.md`](../engineering/decisions/2026-08-11-on-dark-ink-tiers.md). The **soft** ink `--on-accent-soft` is `--accent` itself — it reads
AAA on the pale tint and is exactly what soft cards already used; naming it gives
consumers a first-class pair and one override seam, with no new curated color.

> **Never paint text on `var(--accent)` with `--on-dark*` or a bare `#fff`.**
> That assumes the accent is always dark; it collapses to light-on-light on
> every pale-accent palette (all dark modes; concrete/atelier/ardesia outright).
> The `accent-container ink contract` test
> (`test/unit/components/accent-contract.test.js`) enforces this across the
> engine and the docs site.

Custom-logo authors point `logo:` in front matter at an image file.
A build-stage rewriter injects `<img class="deck-logo">` as the
first child of each section; CSS desaturates the img to a faint
grayscale watermark via `filter`, inverting the brightness on a dark
CANVAS — not on a list of layouts, which is a distinction that cost a
defect (#2149) — so the mark stays legible without a theme-specific asset.
Retune the inverted treatment with `:root { --deck-logo-filter-inverse: … }`. See [lib/base/base.docs.md § Custom logo](../lib/base/base.docs.md)
for the authoring contract.

### Semantic signals

| Token | Use |
|---|---|
| `--pass` | Success indicator (badges, checkmarks) |
| `--fail` | Failure indicator |
| `--warn` | Warning indicator |
| `--pass-bg`, `--fail-bg`, `--warn-bg` | Tinted backgrounds for badges. An ALPHA tint (`color-mix(… N%, transparent)`), so the ground follows whatever surface it lands on — a layout that needs a ground independent of its tile mixes its own opaque one instead (see `--kpi-{pass,warn}-pill-bg`) |

### Dark variant (slide reskin)

There are no separate dark tokens. Every surface and ink token is a `light-dark()` pair that carries its dark value
inside it, so a `dark` slide (or a `-dark` palette, which flips `color-scheme`) resolves every pair to its dark side
(spec/PALETTE-1.0.md §4.2). The `--scheme-dark-*` inputs that used to feed the pairs left with THEME 1.0.

### Authoring paths

There are four ways to get a dark canvas:

| Goal | Front-matter / source |
|---|---|
| Whole deck dark (or light) | `color-mode: dark` (or `color-mode: light`) — the first-class key; pins the canvas on every surface (`section.dark { color-scheme: dark }` on every slide). |
| Follow the viewer's OS preference | `color-mode: system` — `section.color-system { color-scheme: light dark }`, so `light-dark()` resolves per `prefers-color-scheme`. |
| Adopt the host (site toggle / reader's OS) | `color-mode: inherited` — `section.color-inherited { color-scheme: inherit }` takes the host's mode. |
| Whole deck dark, simplest palette swap | `palette: cuoio-dark` (or `indaco-dark`) — a 3-line wrapper pinning `:root{color-scheme:dark}`. |
| Single slide on an otherwise-light deck | `<!-- @meta{class=dark} -->` on that slide — flips just that section. |

`color-mode:` is the deck-wide color setting, typo-checked, and the only one offering `system` /
`inherited`. A color word in the deck-wide `class:` sets nothing.

Default is light. With no directive, `:where(:root) { color-scheme: light }`
applies at zero specificity, so any author override wins the cascade
automatically (no `!important` needed).

### How it resolves

Each palette declares surface tokens like
`--bg: light-dark(<light>, <dark>)`. The browser resolves the function
at every use site based on the computed `color-scheme` of the element:

- At `:root` scope, the deck-wide author override (`style:` directive or
  variant palette) sets the scheme; every section inherits.
- At section scope, `section.dark { color-scheme: dark }` overrides
  inheritance for that one element and its descendants.
- Inside Mermaid SVGs, `light-dark()` doesn't propagate cleanly because
  Mermaid renders the SVG in an isolated context. The Feybon emulator's
  palette parser collapses `light-dark()` to the side that matches the
  palette's declared color-scheme before passing colors to Mermaid's
  themeVariables, so dark variants render dark diagrams and light decks
  render light diagrams. Author-flipped decks via `style:` still need the
  matching palette variant if they care about diagram color (the variant
  is the only signal the palette parser sees).

### Syntax roles (code highlighting)

A palette colors code through **role** tokens, never highlight.js class names: the code plugin's
stylesheet (`lib/plugins/code/code.styles.css`) maps each `.hljs-*` class onto a role. The ten
required roles are `--syntax-comment`, `--syntax-keyword`, `--syntax-builtin`, `--syntax-number`,
`--syntax-constant`, `--syntax-string`, `--syntax-entity`, `--syntax-type`, `--syntax-variable`
and `--syntax-punctuation`; four more are optional, with engine defaults: `--syntax-parameter`,
`--syntax-markup`, and the diff pair `--syntax-inserted` / `--syntax-deleted`. The full class map
is the table in `lib/plugins/code/code.docs.md` § The syntax roles; it is not repeated here, so
the two cannot disagree.

Every role paints on the code panel (`--code-bg`, with `--code-text` for unhighlighted text), on
every slide, and is held to 4.5:1 there (`checkSyntaxContrast`). The a11y palettes also hold their
roles apart under the condition they are named for (`checkSyntaxSeparation`).

### Categorical tokens (`--c-*`)

Role-named, palette-blind tokens consumed by `feybon.css`'s DIAGRAM
OVERRIDES section and by the renderer bridges (`feybon-runtime.js`,
`feybon.js`). Slide layouts also consume them directly for
nth-child cycles (decision list, roadmap horizons, actor pills, kpi
trajectory).

**Categorical cycle** (12 paired slots, each a flipping `light-dark()` tier of ONE hue).

> **Which tier carries the category depends on the canvas, and the two SWAP.** On a light ground
> `--cat-N-edge` is the saturated tier (chroma max ~0.150 at L ~0.45) and `--cat-N-pale` is the
> pale wash (~0.056 at L ~0.86). **On a dark ground they trade places** — the fill carries the
> chroma (~0.243) and the mark becomes the pale tint (~0.053). That is deliberate, for the same
> reason the `--on-cat-*` inks flip: on a dark ground the pale tier is the one that reads. The
> consequence for anyone measuring the ramp is that **naming a token measures the wash in one mode
> and the code in the other** — on `indaco` the fill reads ΔE 0.013 between adjacent slots and the
> mark reads 0.1549. Derive the tier by chroma, never by name
> (`engineering/decisions/2026-08-31-categorical-adjacency-tier-swap.md`).

**What the cycle guarantees, and what it does not.** Each slot is guaranteed *against its own
ground* — the mark clears 3:1 on `--bg`, the label ink clears 4.5:1 on the fill, both gated by
`checkCatContrast`. **Mutual distinctness between slots is a ratchet, not a floor that is met.**
`test/unit/palette/cat-adjacency-floor.test.js` holds adjacent slots among the first 6 against
what `indaco` and `cuoio` already reach (0.1050 saturated, 0.0295 wash) and freezes every palette
so none erodes — but 75 readings sit below those floors today. Author for **six** categories, not
twelve: `chart-family` itself cycles at 6 on several consumers, and past ~6 hue distinction
collapses regardless of palette (Wong 2011). Past that, reach for a palette carrying
`--cat-N-texture` (`onyx`, `concrete`, the `a11y-*` family) — but note it is an SVG paint server,
so it reaches diagrams and charts and not a CSS `background`.

- `--cat-1-pale`..`--cat-12-pale` — the leaf/area fill,
  `light-dark(<pale chromatic>, <jewel tone>)`. The canonical
  categorical surface: timeline periods, kanban columns, mindmap
  levels, journey sections, c4 layers, pie slices, treemap leaves,
  gitgraph label pills. Slot 1 doubles as the primary fill for any
  single-band diagram (flowchart node, sequence actor).
- `--cat-1-edge`..`--cat-12-edge` — the stroke / border,
  `light-dark(<deep edge>, <pale tint>)` — the OPPOSITE tier of the same
  hue. Saturated marks: sankey nodes, kpi trajectory borders, Mermaid
  outlines and cScale feeds. **A stroke, never a solid
  fill**: on a dark canvas this tier is a pale tint, so a band filled from it
  washes to a near-white pastel.

Fill and mark are opposite tiers that **swap when the canvas flips** (pale
fill ↔ jewel fill; deep mark ↔ pale mark). Each slot honors the **layered
contrast contract** (#1022,
`engineering/decisions/2026-07-15-categorical-token-contract.md`):

1. **① edge/border** — `--cat-N-edge` vs `--bg` ≥ 3:1 (WCAG 1.4.11 graphical).
2. **② leaf fill** — `--cat-N-pale` vs `--bg` *intentionally low*; the ① border delineates it.
3. **③ label ink** — `--on-cat-pale` vs `--cat-N-pale` ≥ 4.5:1 (WCAG AA).
4. **④ on-canvas ink** — `--cat-N-text` vs `--bg` **and** `--bg-alt` ≥ 4.5:1 (WCAG AA),
   on all three canvases: light, dark, and the print band.
5. **anti-collapse** — fill ≠ mark (equal fill/mark was the collapse bug).
6. **one hue** — a category's pale (`--cat-N-pale`), text (`--cat-N-edge`, `--cat-N-text`) and strong
   (`--cat-N`, `--chart-catN-ink`) tiers are ONE hue, the hue of its strong solid, within 12° on both
   faces. A gray tier has no hue to disagree with. `tools/curate-chart-solids.js` re-hues a tier that strays
   (keeping its lightness and chroma, moving lightness only as far as its contrast needs), and
   `test/unit/palette/cat-ramps.test.js` gates it.

`checkCatContrast` in `tools/check-ownership.js` gates **four of these** — ① (mark
vs `--bg`), ③ (ink vs fill), ④ (on-canvas ink vs both slide surfaces), and the
anti-collapse floor. Layers ①, ③ and anti-collapse are the *hue* contract and run
over every hue-based palette, both modes, with a11y-* exempt (they separate by
luminance + texture, not hue). Layer ④ is about legibility rather than hue, so **no
palette is exempt** — it runs over all 32, a11y included. Layer ② (fill vs `--bg`)
is a *design intention* the ① border makes safe, not a machine-checked number.
The shipped values are regenerated per
palette by a deterministic recipe from each palette's own hues — not copied from a
proposal deck. To start a new palette, copy a shipped fill/mark block (indaco / cuoio)
and re-hue it (the `new:theme` scaffold does this for you).

**Paired ink** (flips with the fill tier):

- `--on-cat-pale` — the label ink on every `--cat-N-pale`. Because the fill
  goes pale→jewel across modes, this **must flip**: `var(--text-heading)`
  (dark ink on the pale light fill, light ink on the jewel dark fill). A
  fixed dark hex fails `checkCatContrast` in dark mode.
- `--on-cat-edge` — the ink on every `--cat-N-edge`. Also flips:
  `light-dark(#FFFFFF, <dark>)` (white on the deep light mark, dark on the
  pale dark mark). Warm palettes can use a cream off-white for the
  light-mode value. A palette that pins its categorical tier to one scheme must
  pin this ink to a fixed hex too — an inherited `light-dark()` pair flips under a
  per-slide `@meta{class=dark}` while the pinned chips stay put, which is how the
  gitgraph branch labels reached 1.55:1. (The a11y family did this until
  2026-12-12; it now flips its chips and both inks like every other palette.)

**A solid categorical fill is the chart's pair** (no separate token):

- A band, card tag, pill, badge or bar in a category's color paints `--cat-N`
  with `--on-cat` ink: the strong solid every chart bar and slice of category N
  paints, in both modes, so a `decision` tag and the matching bar are one color.
  The palette gate (`test/unit/palette/theme-gate.test.js`, PALETTE-1.0 §4.3) holds
  `--on-cat` on every `--cat-N` at 4.5:1 and every `--cat-N` at 3:1 off the slide.
  Consumers: `decision` tags and bands, `list-steps capsule` pills, `roadmap`
  pills. Keep `-edge` for the border
  around it; `test/unit/palette/cat-solid-fill.test.js` fails a fill that reads
  `-edge`, which is a pastel on dark (mean OKLCH chroma 0.034 against the solid's
  0.082).
- Print remaps `--cat-N` to the printed chart grays (`section.print`).
- **Mermaid never paints `--cat-N`.** It keeps its own design language, apart
  from our charts (owner, 2026-12-07: "cat-n are reserved for our charts"). A
  Mermaid shape fills from `--cat-N-pale` with `--on-cat-pale` ink and is
  outlined or lined in `--cat-N-edge`: xychart bars are pale fills with a mark
  outline and their line series stroke in the mark; radar areas and swatches
  likewise. A gitGraph branch line is wide and is the branch's identity, so it
  reads `light-dark(var(--cat-N-edge), var(--cat-N-pale))`: deep on light, the
  jewel of its own label pill on dark. Held by
  `test/unit/palette/cat-solid-fill.test.js`.

**On-canvas ink** (derived, not authored):

- `--cat-N-text` — the category's hue **as text on the slide**, one per slot.
  Reach for this — never the raw `--cat-N-edge` — whenever a categorical hue has
  to carry **small text** on `--bg` / `--bg-alt`; the mark carries only the 3:1
  non-text guarantee its stroke role is scoped to. Read it **with its fallback** —
  `var(--cat-N-text, var(--cat-N-edge))` — at every consumer. That spelling is the
  contract, not a decoration: `lib/base/base.tokens.css` declares **no** `:root`
  default for this tier. The original reason was an ordering hazard — the emulator's
  export bundle concatenated the palette *before* the base (`feybon.js`,
  `paletteCSS + layoutCSS`), so a base default won on equal specificity and silently
  reverted every curated ink to its mark on the PDF path; measured in Chromium, the
  curated `#006D70` became the mark `#008386`. **#1527 flipped that concat**, so the
  hazard is gone and a `:root` default could now be declared safely. It still is not:
  `var()`'s own fallback expresses the rule exactly — it applies only when the token
  is genuinely absent, which is
  what keeps a **third-party** palette on twelve distinct categorical marks rather
  than collapsing to one accent. The fallback is the floor, not the plan: it lands
  on a mark curated to the 3:1 *graphical* floor. Sampling 200 essential sets per ramp
  strategy, 23-34 of 200 then carry at least one sub-AA categorical label under the four
  hue-spread ramps and **176 of 200** under `brand-mono` (worst 2.99:1); with the tier,
  0 of 200 on every strategy. So the
  Studio's `deriveTheme` emits this tier itself, from the shared solve in
  `lib/palette/cat-ink.js` — the same recipe `tools/derive-cat-ink.js` writes into the
  hand-authored palettes (#1457). The tier still reads *the ink is the mark, unless the mark fails*
  — most slots are generated byte-identical to their mark. A
  palette declares all twelve at `:root`, like every other categorical slot — but
  does not hand-pick them: `node tools/derive-cat-ink.js` generates the block from
  that palette's own mark cycle, holding hue and chroma and solving only lightness
  until the ink clears AA on both surfaces. Most slots come out **identical to their
  mark**, because the mark already cleared; only the ones that fail move, by the
  least distance that works. `derive-cat-ink --check` runs in the build, so a
  hand-edit or a re-hued mark cannot leave the two out of step.

**Texture adoption (optional).** A monochrome (onyx) or CVD-safe palette that
can't separate categories by hue declares 12 `--cat-N-texture:
url(#fey-<set>-N)` tokens, and every categorical diagram fills with a
repeating pattern instead of flat color. Undeclared = flat color,
byte-identical. See `engineering/textures.md`.

**Diagram colors: none.** A palette declares no Mermaid color. The Mermaid
plugin names the colors it uses as plain aliases of the core roles above
(`--mermaid-stroke` is `--muted-mark`, `--mermaid-line` is `--text-heading`,
the containment boxes are a 5% wash of `--text-heading` over what is under them; the full
table is in `engineering/mermaid.md` §Colors). A palette MAY declare a
`--mermaid-*` token to tune its diagrams; its `:root` wins over the plugin's.

**Quadrant chart** is now a native chart-family layout, not a mermaid
diagram — it draws from the chart-family's own `--catN-*` spectrum (tunable
per palette via `--cat-N`) and no longer uses theme-defined
`--c-quadrant-*` slot tokens. See `lib/plugins/chart-family/kinds/quadrant/`.

### Chart-family palette (`--cat-N`, the status solids)

The chart bucket (pie, quadrant, radar, gantt, kanban, progress,
state-chart, timeline-list, word-cloud) draws from its **own** two
spectrums, defined in
`lib/plugins/chart-family/chart-family.styles.css` and decoupled from
the engine-wide `--cN` accents:

- **Categorical** — `--catN-*` (N = 1–8), the well-spaced hue set pie
  wedges / radar curves / kanban lanes cycle through.
- **Semantic** — `--state-{pass,warn,fail,info,mute}-*`, the status
  colors progress fills / status pills use to encode meaning. (A Mermaid
  gantt bar is categorical, its section's color; its status is the
  outline, `engineering/mermaid.md`.)

Both ship a canvas-aware Apple-hue **default**, so an untuned palette gets a
working chart palette for free. A palette **curates** charts to its own
character by setting the override hooks at `:root`, each a
`light-dark(lightCanvasVivid, darkCanvasVivid)` pair:

| Hook | Overrides |
|---|---|
| `--cat-1` … `--cat-12` | the 12 STRONG category solids: a bar, a line, a box under white `--on-cat` (7:1 light, 4.5:1 dark), 3:1 off the slide. Slots 9–12 were seeded once by `tools/curate-chart-solids.js` and are curated like 1–8 |
| `--cat-neutral` | the solid for a mark with no category or status (a deferred node, a neutral bar) |
| `--pass` / `--warn` / `--fail` / `--info` / `--mute` | the 5 status INKS — base tokens every palette curates, not chart-only hooks; `--info` and `--mute` are also their own fills |
| `--pass-mark` / `--warn-mark` / `--fail-mark` | the light-face status FILLS (the dark face uses the ink); see `base.tokens.css` § STATUS, IN TWO JOBS |
| `--on-cat` | the ink on a CATEGORY fill and the neutral: white (near-black on an `a11y-*` dark face) |
| `--on-mark` | the ink on a STATUS fill where a palette curates no triplet: the same white as `--on-cat` in every shipped palette |
| `--on-pass-mark` … `--on-mute-mark`, `--pass-edge` … `--mute-edge`, `--pass-vivid-edge` … `--info-vivid-edge` | THE STATUS TRIPLET: the ink on each status fill and its border. A brand palette sets them: on light its paper and the fill itself, on dark the one ink `--on-mark` and the status ink `--X`; unset, they default to `--on-mark` and the status ink `--X` (engineering/decisions/2026-11-16-status-triplets.md; solve with `node tools/curate-status-triplets.js`) |

The `var()` indirection means a palette always wins, and it need only set the
slots it wants to flavor.

### The two ramps (`--seq-N`, `--div-N`)

Every base palette declares two nine-step ramps, each step a real color and the ink that reads on it, a "no data"
fill for each, and four text tiers, so nothing mixes at render time (spec/PALETTE-1.0.md §4.1; token note §9.12):

| Tokens | What it is |
|---|---|
| `--seq-1` … `--seq-9`, `--on-seq-1` … `--on-seq-9` | the sequential ramp, near the page to deep, and the ink solved for each step; the heatmap paints 1, 3, 5, 7, 9 |
| `--div-1` … `--div-9`, `--on-div-1` … `--on-div-9` | the diverging ramp: 1 the negative end, 9 the positive end, 5 the neutral middle. The ends are two real hues of the palette's own (two categories, else its fail and pass marks), never a gray, at one chroma; mirrored steps stand apart. A palette with no two hues (the grayscale a11y set, the print band) gets the lightness ramp: light below the middle, dark above it |
| `--seq-empty`, `--div-empty` | each ramp's "no data" fill: a map's land and a heatmap's empty cell. Every step clears its ramp's empty fill by 1.25:1; `--div-empty` clears the page by 1.15:1. A layout never signals "no data" by color alone: the map and the heatmap draw a dotted edge on it |
| `--seq-text-1` … `--seq-text-4` | the ramp's hue as words on the page (a word cloud's weights), 4.5:1 on `--bg` and `--bg-alt` |

One algorithm builds them all (`lib/palette/ramps.js`), and `node tools/curate-chart-solids.js --ramps` commits the hex
into a marked `RAMPS` block (the print band: `tools/derive-chart-cat-ink.js`). Never hand-edit a step:
`test/unit/palette/ramps.test.js` holds every property and that the block is what the algorithm builds.

**The per-palette curation rationale — the shared "port categoricals, reuse
status" recipe, and how each curated palette expresses it on its own
hue-or-value axis (cuoio by warm hue, onyx by *value* not hue, indaco by cool
hue + a curated crimson `fail`) — lives in
`design/chart-palette.md`.** This section is
the mechanical contract; the style doc carries the "different yet similar"
design principles.

**Curate assessment-first.** Score candidate `--cat-*` / status-solid
values *before* committing to them — resolve the full token chain (incl. each
chart's gradient deep stop) and check, on **both** canvases: text-on-fill WCAG
(AA on labels), marks vs canvas (≥3:1, WCAG 1.4.11), and adjacent-slot OKLab
distinctness (≥0.15). It catches what the eye misses — a light-gray category
that vanishes on white, or five status colors that collapse to one value at
the bar's deep stop. The audit's score is text-contrast only; it does not
prove categories are distinguishable, so a passing audit score is a starting
point, not the answer.

### Gantt and note colors

Mermaid's gantt states and sequence notes read core roles through the
plugin's aliases: a task in progress `--warn-mark` edged `--warn`, a
finished task `--mute-mark` edged `--mute`, a critical task `--fail-mark`
edged `--fail`, each with `--on-mark` text, the today line `--warn`, a note `--bg-alt`. Mermaid's
parse-error box draws from `--fail` over `--bg-alt`. No palette declares them.


## Color-vision-deficiency (a11y) palettes

Four shipped palettes re-tune the **categorical** hues (`--c-*` / `--cat-*`) so
adjacent series stay distinguishable under the common color-vision deficiencies,
selectable the same way as any palette (`palette: a11y-deuteranopia`) and offered in the
docs-site palette picker:

| Palette | Targets |
|---|---|
| `a11y-deuteranopia` | red-green (most common; weak/absent M-cones) |
| `a11y-protanopia` | red-green (weak/absent L-cones) |
| `a11y-tritanopia` | blue-yellow (weak/absent S-cones) |
| `a11y-achromatopsia` | full color-blindness — separates series by **luminance** |

They only re-map the categorical ramp; the surface/ink/semantic contract (and its WCAG
AA guarantee) is unchanged, so any deck renders in an a11y palette without edits. Color
is never the *sole* channel regardless — charts/diagrams pair hue with shape/label
(redundant encoding). Derivation and the audit method live in
`engineering/decisions/2026-06-16-colour-blindness-accessibility.md` and
`2026-06-16-cvd-redundant-encoding.md`.

## The card-on-band rule (scope: kanban only)

> **A `--bg-alt` inner card on a `--cat-N-pale` parent surface.**
> Applies only when the inner item physically sits on top of a
> band-tinted parent surface.

Kanban is the one Mermaid diagram type that has this structure:

- Lane = `<g class="cluster section-N"><rect/></g>` painted with
  `--cat-N-pale`. A large tinted rectangle.
- Ticket = `<g class="node">` inside `.items`, painted with `--bg-alt`.
  A small near-white card on top of the lane.

The contrast between `--bg-alt` (#F2F5FA in indaco) and a pale c-light
tint (e.g. #DCE9F5) gives the reading "card lifted off the lane."

**Timeline and journey are NOT card-on-band**, even though their syntax
suggests a parent-child relationship between period/section and
event/task. The period header is a small `--cat-N-pale` rect at the *top*
of a column; tasks and events stack *below* it on the slide canvas
(`--bg` white). There is no band underneath each card. `--bg-alt` on
`--bg` is virtually invisible, so the rule collapses. These diagrams
follow the **tile-per-element** pattern — events inherit their period's
`--cat-N-pale` fill via the `.section-N` rule, with `--mermaid-stroke` (the
palette's `--muted-mark`) providing the card outline against the white canvas.

| Diagram | Structure | Pattern |
|---|---|---|
| **kanban** | lane (cat-N-pale rect) → ticket on top | card-on-band ✓ |
| **timeline** | period header (cat-N-pale) → events stack below on canvas | tile-per-element (each event = its period's cat-N-pale) |
| **journey** | section header (cat-N-pale) → tasks stack below on canvas | tile-per-element (each task = its section's cat-N-pale) |
| **treemap / gitgraph / quadrant** | no outer grouping | tile-per-element (each tile = its own cat-N-pale) |
| **mindmap** | no outer grouping; the root on `--accent` | tile-per-branch (every node and line of a branch = that branch's cat-N-pale) |

Audit and design rationale: `engineering/decisions/2026-05-12-diagram-elevation.md`.

## The categorical contrast contract

The `indaco` palette gives the categorical cycle two **flipping** tiers of
each hue, plus a small universal semantic palette for status signals:

- **Fill tier.** `--cat-1-pale`..`--cat-12-pale` — `light-dark(<pale chromatic>,
  <jewel tone>)`: the leaf/area behind a category, sequence actor backgrounds, pie
  slices. Pale on the light canvas, a jewel tone on the dark canvas.
- **Mark tier.** `--cat-1-edge`..`--cat-12-edge` — `light-dark(<deep edge>, <pale
  tint>)`: the stroke/border, the *opposite* tier of the same hue. Deep on light,
  pale on dark. Strokes, borders, rules and dots: Mermaid outlines (xychart
  bars and lines, radar areas), sankey nodes, Mermaid's cScale feed. Never a
  solid fill.

The tiers **swap** when the canvas flips, so the paired inks flip too:
`--on-cat-pale` = `var(--text-heading)`, `--on-cat-edge` = `light-dark(#FFFFFF,
<dark>)`. A new palette must respect the **three-layer contrast contract** —
`--cat-N-edge` vs `--bg` ≥ 3:1, `--cat-N-pale` vs `--bg` intentionally low,
`--on-cat-pale` vs `--cat-N-pale` ≥ 4.5:1, and fill ≠ mark — measured in both modes
by `checkCatContrast`. Copy a shipped block (indaco / cuoio) and re-hue it rather
than hand-deriving the tiers.

A **fourth** layer rides on top: `--cat-N-text`, the hue as small text on the slide.
It is generated per palette by `tools/derive-cat-ink.js` from that palette's own
marks — hue and chroma held, lightness solved — and gated against `--bg`, `--bg-alt`
and the print band. Re-hue a mark, re-run the generator, commit the block. The
solve itself lives in `lib/palette/cat-ink.js`, shared with the Studio's generator so
a derived palette carries the tier too; the tool owns the FILE half (which palettes
get a block, how it is spliced in) and runs the solve in strict mode.

Colors that ignore the tier split:

- **Diagram strokes and lines** (`--mermaid-stroke`, `--mermaid-line`): the
  Mermaid plugin's aliases of `--muted-mark` and `--text-heading`, so a palette
  tunes them through those roles.

Every text-bearing token must clear WCAG AA (4.5:1) against the surface
it appears on, in both light and dark mode. The promised pairs live in
one list, the palette contract (`lib/palette/contract.js`), and
`test/unit/palette/theme-contract.test.js` scores all of it on every shipped
palette; new palettes inherit the assertion automatically. Decorative tokens (borders, hairlines, muted chrome,
spectrum gradient) are WCAG-exempt.

## The per-diagram Mermaid theming surface

Mermaid exposes a `themeVariables` API for theming most diagram types,
but several diagrams hardcode their internal palettes or expose no
configuration at all. `feybon.css`'s DIAGRAM OVERRIDES section ships
per-diagram CSS overrides for the gaps. The rules are palette-blind
(they consume `var(--c-*)`), so a new palette gets them automatically
by defining the token contract — no per-palette CSS rules are needed.

The current overrides cover:

- **Journey** — Mermaid hardcodes X11 named colors for sections. Override
  forces section bars and task tiles to pale fills with dark text.
- **Mindmap** — reads `cScale*` verbatim with no transformation. The
  deep-tone inputs render too saturated. Override paints each BRANCH one
  category: every node of `section-N`, whatever its shape, fills with
  `--cat-(N+1)-pale`, and its branch lines take the same fill's hue (darker on
  a light slide, lighter on a dark one; never `--cat-N-edge`, which is a
  different hue). The root node has both `.section-root` and `.section--1`
  classes with conflicting hardcoded fills; both are overridden to `--accent`
  with `--on-accent` ink, so the root never shares the first branch's color.
- **Kanban** — applies its own lighten step. With our deep-tier inputs
  this lands on the pale band, but the column section colors need
  explicit overrides to stay distinct per column.
- **C4** — uses hardcoded C4-Plant colors. The override repaints person,
  system, container, layout fills to pale brand tints. Note: C4 emits
  some elements with inline `fill=` attributes that CSS selectors can
  reach but only with `!important` and high specificity.
- **Radar** — no per-curve palette variables. Override forces saturated
  blue + saturated orange curves with semi-transparent fills, plus
  pale-blue concentric grid (the default is gray).
- **Venn** — no per-set palette variables. Override forces three pale
  fills at full opacity, navy borders, and dark text on labels (which
  Mermaid otherwise tints with the set color).
- **Ishikawa** — internal palette baked in. Override forces pale branch
  heads with dark text.
- **Treemap** — applies its own lighten cycle. Override forces six
  per-cycle pale hues so the tree reads as categorical (matching
  quadrant's approach).
- **Flowchart** — node shape paths bypass `.node rect` selectors in some
  cases. Override targets `.node .label-container` to ensure all shape
  types pick up the pale fill.
- **Gitgraph** — branch label boxes (`.branchLabelBkg.label0..7`) need
  pale fills with dark text. The branch dots and lines use
  `light-dark(var(--cat-N-edge), var(--cat-N-pale))`: deep on light, the
  label's own jewel on dark, so a branch keeps its hue on both canvases. Arrow paths default to black fill (drawing
  wedges between branches); override forces `fill: none`.
- **Gantt** — `taskTextOutsideLeft/Right` ignores `taskTextOutsideColor`
  in some renderer paths. Override forces dark text in the outside-bar
  margin. Documented Mermaid bug.
- **Diagram titles (all types)** — Mermaid renders its own `title`
  directive (or YAML frontmatter `title:`) inside the SVG, doubling up
  with the slide's `## heading`. The palette suppresses the in-SVG title
  for every diagram type with a CSS class on the title element:
  `.titleText` (gantt), `.pieTitleText` (pie), `.radarTitle` (radar),
  `.packetTitle` (packet), and the `[class$="TitleText"]` safety net
  (flowchart, class, ER, requirement, gitgraph). Six types render bare
  `<text>` titles with no class (sequence, journey, C4, quadrant,
  timeline, xy-chart) and remain visible — see engineering/mermaid.md
  §5.4 for the full convention and the diagnostic recipe.

## Avoid in diagram CSS

One Chromium quirk in the Marp preview is worth knowing about even though
we no longer route through Mermaid's themeCSS init parameter:

**Avoid `:not(:has(...))` and `:is(:has(...), :has(...))` in the DIAGRAM
OVERRIDES section.** Silently broken in the marp-vscode preview Chromium
build (it ignores the rule rather than failing loudly). Plain `:has()` is
fine; nested `:has()` inside `:not()` / `:is()` isn't. See
`engineering/gotchas.md`.

## Authoring a new palette

The scaffolder is the fastest path. It copies `palettes/indaco/indaco.css`,
rewrites the `@theme` directive, stamps `TODO(palette):` markers on
every value you're expected to change, and creates the matching
`<name>-dark.css` wrapper so the dark variant works on day one.

```sh
npm run new:theme verdigris
# → palettes/verdigris/verdigris.css       (starter palette, TODOs at every author-edit point)
# → palettes/verdigris-dark/verdigris-dark.css  (3-line wrapper flipping color-scheme to dark)
```

Then, in order of impact:

1. **Brand axis** (`--brand-<hue>-deep`, `-mid`, `<hue>`). Pick three to
   five shades along a single hue; everything else hangs off them.
   `--bg-inverse`, `--accent`, `--text-label`, and the spectrum gradient
   all derive from these.
2. **Surfaces** (`--bg`, `--bg-alt`, `--border`). Use `light-dark(…)`
   pairs so the dark variant works automatically.
3. **Ink ramp** (`--text-heading`, `-body`, `-secondary`, `-label`,
   `-muted`, `--text-display`) **plus `--muted-mark`**. Every `text-*`
   token must clear WCAG AA (4.5:1) against the surface it appears on —
   `--text-secondary`, `--text-label` **and `--text-muted`** included.
   There is no exception: `--text-muted` used to be documented as
   "chrome-only and WCAG-exempt" while 53 engine-CSS sites painted real text with it
   and it sat below AA on 44 of 72 palette-mode-surface pairs (#1715). The
   decorative half now has its own token, `--muted-mark`, at the 3:1
   graphical floor — so a rule, hairline or empty mark reads `--muted-mark`
   and anything with glyphs in it reads `--text-muted`. Author both as
   `light-dark()` pairs, each carrying its dark value, so the dark variant
   resolves automatically. `checkMutedTierFloors` gates both floors; run
   `node tools/contrast-audit.js` to verify. It also gates a CEILING on the two
   quiet TEXT tiers — `--text-muted` and `--text-secondary` must each sit at
   least OKLab 0.030 from `--text-body`. A floor cannot say this: an ink that
   clears 4.5:1 against the canvas clears it just as well sitting on top of the
   body ink, which is what "quieter than body" has to rule out.
4. **Accent** (`--accent`, `--accent-soft`, `--on-accent`). Most-seen
   color after ink. Must clear contrast against `--bg` *and* against
   `--accent-soft`.
5. **Categorical cycle** (`--cat-1-pale` / `--cat-1-edge` through
   `--cat-12-pale` / `--cat-12-edge`, plus the flipping `--on-cat-pale` /
   `--on-cat-edge` inks). Copy a shipped three-layer block (indaco / cuoio) and
   re-hue it — the tiers flip with the canvas, so keep the `light-dark()` pairs.
   The three-layer contrast contract (mark-vs-`--bg` ≥ 3:1, `--on-cat-pale`-vs-fill
   ≥ 4.5:1, fill ≠ mark) is enforced in both modes by `checkCatContrast`.
6. **Diagram colors**: nothing to declare. Mermaid aliases the core roles
   (`engineering/mermaid.md` §Colors); override a `--mermaid-*` token only to
   tune your diagrams.
7. **Ramps** (`--seq-N`, `--div-N`, `--seq-text-N`): run
   `node tools/curate-chart-solids.js --ramps`; never type them.
8. **Semantic signals** (`--pass`, `--fail`, `--warn`). Usually the same
   green/red/amber across palettes; override if your brand specifies.

You don't write per-diagram CSS overrides. They live in `feybon.css`'s
DIAGRAM OVERRIDES section and read your core roles through the plugin's `--mermaid-*` aliases, so your
new color values flow through unchanged.

When the values look right:

```sh
# Build the regression gallery decks with your palette and inspect each PDF.
npx @laticent/feybon test/integration/baseline-decks/gallery.md /tmp/<name>.pdf        -p <name>
npx @laticent/feybon examples/gallery-jargon.md                 /tmp/<name>-jargon.pdf -p <name>
```

Then register the palette in `.vscode/settings.json` under
`markdown.marp.themes` so the Marp VS Code extension picks it up
for live preview.

### Authoring it by hand

If you prefer not to run the scaffolder:

1. Copy `palettes/indaco/indaco.css` to `palettes/<name>/<name>.css`.
2. Update the `@theme <name>` directive at the top of the file to match
   the filename (this is the value authors will type in front matter).
3. Edit the hex values in each `:root` block. Keep the variable names —
   the renderer's variable map references them by name.
4. Copy `palettes/indaco-dark/indaco-dark.css` to `palettes/<name>-dark/<name>-dark.css` and change
   the `@theme` directive and `@import` target to match.
5. Register both palettes in `.vscode/settings.json` under
   `markdown.marp.themes` so the Marp VS Code extension picks them up.
6. Build a deck: `npx @laticent/feybon deck.md out.pdf -p <name>`.
7. Re-render `examples/mermaid-gallery.md` with your palette to verify
   every diagram type renders correctly.
8. Run `node --test test/unit/*.test.js` — the contrast assertions will
   catch any pair that slips below AA.

## Verifying a palette

Two checks worth running:

**Contrast** is gated in layers — know which one covers your new palette:

- **The palette contract** (`lib/palette/contract.js`) is the one list of pairs a
  palette owes: the slide-surface pairs (heading, body, status ink, accent-soft
  on the canvas and card), the categorical slots, and the card-tag pairs, each
  with its bar. `test/unit/palette/theme-contract.test.js` scores every pair on
  **every** shipped palette, in **both** modes, as a ratchet: the misses that
  ship today are frozen in `theme-contract.baseline.json`, and any new one fails.
  It also carries the families other gates enforce in depth: the categorical
  inks on both canvases, code text and the syntax colors on the code panel, and
  the containment tier.
- **The seam gate** (`npm run check:seam`, `tools/check-seam.js`) checks the
  other side: every text ink a layout writes must be a pair the contract
  promises *as text*. A pair promised only as a graphic (a `--cat-N-edge` at
  3:1) fails when it inks text. A rule whose ground the CSS cannot show is a
  rendered cell, never a pass. `test/unit/palette/seam.test.js` runs it as a
  ratchet over `seam.baseline.json`. So a layout that needs a new pair
  extends the contract, and every palette then owes it.
- `test/unit/palette/theme-surface-aa.test.js` drives `tools/contrast-audit.js`
  (the same surface pairs, each palette's default side) across all palettes.
- Your palette's categorical tokens are also gated in depth by
  `checkCatContrast` (`tools/check-ownership.js`, via `npm run build:check`):
  both modes, fail-closed, with a coverage backstop.

If a pair fails, lift the text (darker on light, lighter on dark) or lift the
surface; don't lower the bar.

**Mermaid render**: re-render the diagram gallery and visually inspect
each slide. The likely failure modes are:

1. `--cat-N-edge` slot too saturated → mindmap text becomes unreadable.
2. Strokes too pale → flowchart/sequence/class boxes don't read against
   the canvas.
3. A `--c-*` token your palette didn't define — `feybon.css`'s DIAGRAM
   OVERRIDES rules will fall through to Mermaid's defaults. Run
   `test/unit/palette.test.js` to catch missing tokens.
4. Build-time "Palette missing CSS variable" warning — the emulator's
   `parsePaletteVars` must read `layoutCSS + paletteCSS` so universal
   semantic defaults from feybon.css are visible. This is the
   engine's responsibility; report as a bug if it ever surfaces.
