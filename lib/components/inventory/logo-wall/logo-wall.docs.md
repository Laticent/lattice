# logo-wall

> A grid of customer, partner, or funder logos as social proof.

**Function** inventory · **Form** grid · **Substance** prose

**Tags** `visual` · `showcase` · `pitch`

Use for the credibility slide — the 'trusted by' / 'our funders' / 'participating agencies' wall. Marks render as token-colored silhouettes (a CSS mask filled with `var(--logo-ink)`), so the wall is one cohesive texture that re-tones per theme and color-mode and stays AA on any ground; the `color` variant gives each mark its own categorical palette hue.

## Agent contract

**By venue** (`venue:`, ~6 words each) it holds laptop ~8 · huddle ~8 · conference ~4 · hall ~4 items. With `dense` (~6 words): 12 · 12 · 12 · 6. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `eyebrow` | a line of `inline code` | no | Optional kicker above the headline — wrap a short label in backticks, e.g. `Trusted by`. |
| `title` | a `## ` heading | no | Optional headline above the wall. A claim earns its place (‘400+ teams run board prep on Lattice’); a bare label (‘Customers’) does not. |
| `logos` | a list | yes | One list item per mark, authored as `- ![Brand name](brand.svg)`. The alt text is the accessible label, not a rendered caption. SVG is preferred so marks stay crisp at projector scale. To try the layout before you have the marks, use Lattice's sample logos: `![Acme](sample:logo-acme.svg)` (the full set is in `lib/samples/README.md`). |
| `caption` | a list nested 1 level under an item | no | Optional name + pill stacked below a mark, centered. Nest a list under the image: plain text is the name, a `{…}` token in backticks (`{Series B}`) is the pill. Either or both, per mark. A captioned wall whose captions run past their columns, or whose rows run off the slide, drops to the columns its captions need, measured as it renders (on a phone, mostly). |

### Variant decision rule

- **default (no modifier).** The default token-recolored silhouette treatment — one cohesive texture, theme-safe.
- **`color`.** The individual brand colors are themselves part of the credibility signal — a recognizable, colorful set of household names worth preserving.
- **`dense`.** The roster is long (12-18+ marks) and captions aren't needed — packs more columns, captions off.

### Common mistakes

- **Writing a caption's pill as plain nested text instead of `{…}` in backticks.** Under a mark's nested caption list, plain text becomes the NAME line; only a `{…}` token in backticks (e.g. `` `{Series B}` ``) becomes the pill — writing the round label without backticks renders it as a second name line instead of a pill.
- **Placing the eyebrow paragraph after the headline instead of before it.** The eyebrow matches `p > code:only-child` as the section's kicker, positioned before the `## headline` — placed after, the masthead lift re-seats it as the italic, secondary-color subtitle instead of the intended eyebrow kicker.
- **An SVG mark whose viewBox carries empty margin around the logo.** Equal weight is measured on the mark's box, not its ink, so the margin counts as mark and the logo draws smaller than its neighbors. Crop each SVG's `viewBox` to its ink.
- **Packing more marks than the slide can hold at a readable size.** A wall that would fit only with marks too small to read keeps the equal-cell grid, and the export flags its overflow. Split the roster across two slides, or drop the captions.

## When to use

- **The proof is the logos.** Customers, partners, funders, accreditations, participating agencies — anywhere a set of recognizable marks carries more weight than a sentence. The audience scans the wall and concludes 'serious company keeps this company.'
- **Marks read as one texture.** Every mark is filled with the same palette token, so a loud red logo can't outshout a quiet one — the wall reads as a single credential, not a ransom note of competing brand colors. Because the fill is a token, it re-tones for theme + dark mode and stays AA on any ground.
- **Eight to eighteen marks.** Enough to signal breadth, few enough that each is legible. Fewer than six looks thin; past eighteen the marks shrink below recognition — curate to the most recognizable names or split across two slides.
- **Marks of mixed shapes.** Marks share one area, kept between the smallest and largest of their old areas, and no mark stands taller than the old row: beside a 1:2 crest, wordmarks come down to a square badge's area and the crest keeps its own, 2× apart (a 4:1 wordmark used to get 2.7× the crest's area, a 3:1 wordmark 3.6×). A wall that fit before still fits; rows are balanced and centered (ten marks break 4/3/3). A wall of one shape keeps its old size. The wall sizes from SVG marks (a local file, `sample:` or a `data:` SVG); a raster or remote mark keeps the equal-cell grid. Demo deck: `examples/logo-wall-equal-weight.md`.

## When NOT to use

- **Names that need a sentence.** If each entity needs a role, a quote, or a metric beside it, this is the wrong layout. Use `actors` (who owns what), `cards-grid` (a short body per item), or `quote` (a single testimonial).
- **Logos nobody recognizes.** A wall of unknown marks proves nothing and asks the audience to squint. If the names don't carry on sight, state the count as a `big-number` ('400+ teams') instead.
- **Mismatched raster art.** The mark is rendered as a silhouette (a CSS mask / inline SVG), so it must be clean vector with real transparency — a raster PNG or a logo whose negative space is a white fill won't read. Source SVG marks drawn as filled shapes; color is supplied by the palette token, not the file.

## Authoring

```markdown
<!-- @meta{layout=logo-wall} -->

`Trusted by`

## The headline claim the logos back up.

- ![First brand](sample:logo-acme.svg)
  - First brand
  - `{Series B}`
- ![Second brand](sample:logo-globex.svg)
  - Second brand
- ![Third brand](sample:logo-vantage.svg)
- ![Fourth brand](sample:logo-umbra.svg)
- ![Fifth brand](sample:logo-meridian.svg)
- ![Sixth brand](sample:logo-helios.svg)
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│               TRUSTED BY                │
│        The teams that run on us.        │
│                                         │
│      [Acme]   [Globex]   [Initech]      │
│      Acme      Globex     Initech       │
│       (SeriesB) (Public)   (Seed)       │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `color` — color

Marks keep their brand hues.

```markdown
<!-- @meta{layout=logo-wall, class=color} -->

`logo-wall color`

## color lets the marks keep their brands.

- ![Acme](sample:logo-acme.svg)
- ![Globex](sample:logo-globex.svg)
- ![Initech](sample:logo-initech.svg)
- ![Umbra](sample:logo-umbra.svg)
- ![Vantage](sample:logo-vantage.svg)
- ![Meridian](sample:logo-meridian.svg)
- ![Helios](sample:logo-helios.svg)
- ![Northwind](sample:logo-northwind.svg)
```

### `dense` — dense

Six columns for the long roster.

```markdown
<!-- @meta{layout=logo-wall, class=dense} -->

`logo-wall dense`

## dense packs the long roster, captions off.

- ![Acme](sample:logo-acme.svg)
- ![Globex](sample:logo-globex.svg)
- ![Initech](sample:logo-initech.svg)
- ![Umbra](sample:logo-umbra.svg)
- ![Vantage](sample:logo-vantage.svg)
- ![Meridian](sample:logo-meridian.svg)
- ![Helios](sample:logo-helios.svg)
- ![Northwind](sample:logo-northwind.svg)
- ![Cobalt](sample:logo-cobalt.svg)
- ![Sable](sample:logo-sable.svg)
- ![Quanta](sample:logo-quanta.svg)
- ![Lumen](sample:logo-lumen.svg)
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`actors`](../../inventory/actors/actors.docs.md) — each named entity owns a responsibility, not just lends its logo
- [`cards-grid`](../../inventory/cards-grid/cards-grid.docs.md) — each item needs a line of body text, not just a mark
- [`big-number`](../../statement/big-number/big-number.docs.md) — the proof is a count ('400+ teams'), not the individual marks
- [`quote`](../../statement/quote/quote.docs.md) — one customer's testimonial carries the slide
- [`image`](../../imagery/image/image.docs.md) — a single visual, not a grid of marks, is the evidence

## Demo deck

See [logo-wall.gallery.light.pdf](./logo-wall.gallery.light.pdf) for rendered examples of every variant.
