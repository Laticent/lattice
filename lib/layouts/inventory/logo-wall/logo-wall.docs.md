# logo-wall

> A grid of customer, partner, or funder logos as social proof.

**Purpose** inventory · **Frame** grid · **Content** prose

**Tags** `visual` · `showcase` · `pitch`

Use for the credibility slide — the 'trusted by' / 'our funders' / 'participating agencies' wall. Each logo keeps its own colors and stands in the middle of a tile. Every tile on the wall has the same size. The tile's ground comes from the deck's card color, light or deep, whichever the logo stands out from. `bare` draws one-color silhouettes without tiles; `color` gives each silhouette its own palette hue.

## Agent contract

**By venue** (`venue:`, ~6 words each) it holds laptop ~8 · huddle ~8 · conference ~4 · hall ~4 items. With `dense` (~6 words): 12 · 12 · 12 · 6. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `feybon lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `eyebrow` | a line of `inline code` | no | Optional kicker above the headline — wrap a short label in backticks, e.g. `Trusted by`. |
| `title` | a `## ` heading | no | Optional headline above the wall. A claim earns its place (‘400+ teams run board prep on Feybon’); a bare label (‘Customers’) does not. |
| `logos` | a list | yes | One list item per mark, authored as `- ![Brand name](brand.svg)`. The alt text is the accessible label, not a rendered caption. SVG is preferred so marks stay crisp at projector scale. To try the layout before you have the marks, use Feybon's sample logos: `![Acme](sample:logo-acme.svg)` (the full set is in `lib/samples/README.md`). |
| `caption` | a list nested 1 level under an item | no | Optional name + pill stacked below a mark, centered. Nest a list under the image: plain text is the name, a `{…}` token in backticks (`{Series B}`) is the pill. Either or both, per mark. A captioned wall whose captions run past their columns, or whose rows run off the slide, drops to the columns its captions need, measured as it renders (on a phone, mostly). |

### Variant decision rule

- **default (no modifier).** The logos should look like themselves: each in its own colors, on equal tiles that follow the deck's palette.
- **`bare`.** The wall should be one quiet texture: every logo a silhouette in one palette color, with no tiles.
- **`color`.** The wall should be silhouettes in the deck's own palette, a different hue for each.
- **`dense`.** The roster is long (12-18+ marks) and captions aren't needed — packs more columns, captions off.

### Common mistakes

- **Writing a caption's pill as plain nested text instead of `{…}` in backticks.** Under a mark's nested caption list, plain text becomes the NAME line; only a `{…}` token in backticks (e.g. `` `{Series B}` ``) becomes the pill — writing the round label without backticks renders it as a second name line instead of a pill.
- **Placing the eyebrow paragraph after the headline instead of before it.** The eyebrow matches `p > code:only-child` as the section's kicker, positioned before the `## headline` — placed after, the masthead lift re-seats it as the italic, secondary-color subtitle instead of the intended eyebrow kicker.
- **An SVG on a `bare` or `color` wall whose viewBox carries empty margin around the logo.** Those two size a logo by its box, so the margin counts and the logo draws smaller than its neighbors. Crop the `viewBox` to the logo. A tile measures what is drawn and needs no crop.
- **Packing more marks than the slide can hold at a readable size.** A wall that would fit only with logos too small to read runs past the slide, and the export flags its overflow. Split the roster across two slides, or drop the captions.

## When to use

- **The proof is the logos.** Customers, partners, funders, accreditations, participating agencies — anywhere a set of recognizable marks carries more weight than a sentence. The audience scans the wall and concludes 'serious company keeps this company.'
- **Real logos, one calm grid.** Equal tiles and equal visual weight keep a loud logo from outshouting a quiet one. The tiles follow the palette in light and dark mode, and the logos keep the colors people know them by. For one quiet texture, use `bare`.
- **Eight to eighteen marks.** Enough to signal breadth, few enough that each is legible. Fewer than six looks thin; past eighteen the marks shrink below recognition — curate to the most recognizable names or split across two slides.
- **Marks of mixed shapes.** A wide name, a square badge and a tall crest get the same visual weight, measured on the part of the file that is drawn, so empty margins in a file do not shrink a logo or push it off center. Up to four tiles stand in one row, five or six in rows of three, more in rows of four (`dense`: six); a short last row is centered. SVG, PNG, WebP and JPEG all work. A file with its own background keeps it, and the tile takes that color.

## When NOT to use

- **Names that need a sentence.** If each entity needs a role, a quote, or a metric beside it, this is the wrong layout. Use `actors` (who owns what), `cards-grid` (a short body per item), or `quote` (a single testimonial).
- **Logos nobody recognizes.** A wall of unknown marks proves nothing and asks the audience to squint. If the names don't carry on sight, state the count as a `big-number` ('400+ teams') instead.
- **A flat photo of a logo on `bare` or `color`.** Those two draw a silhouette from the file's clear background. A JPEG, or a logo on a white fill, has none, so it keeps its own colors and stands out from the silhouettes. Use an SVG, PNG or WebP with a clear background.

## Authoring

```markdown
<!-- @meta{logo-wall} -->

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

## Variants (layout-specific)

### `bare` — bare

Silhouettes in one palette color, without tiles.

```markdown
<!-- @meta{logo-wall, class=bare} -->

`logo-wall bare`

## bare draws the wall in one quiet ink.

- ![Acme](sample:logo-acme.svg)
- ![Globex](sample:logo-globex.svg)
- ![Initech](sample:logo-initech.svg)
- ![Umbra](sample:logo-umbra.svg)
- ![Vantage](sample:logo-vantage.svg)
- ![Meridian](sample:logo-meridian.svg)
- ![Helios](sample:logo-helios.svg)
- ![Northwind](sample:logo-northwind.svg)
```

### `color` — color

Silhouettes without tiles, each in a palette hue.

```markdown
<!-- @meta{logo-wall, class=color} -->

`logo-wall color`

## color gives each mark a palette hue.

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
<!-- @meta{logo-wall, class=dense} -->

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

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this layout's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related layouts

- [`actors`](../../inventory/actors/actors.docs.md) — each named entity owns a responsibility, not just lends its logo
- [`cards-grid`](../../inventory/cards-grid/cards-grid.docs.md) — each item needs a line of body text, not just a mark
- [`big-number`](../../statement/big-number/big-number.docs.md) — the proof is a count ('400+ teams'), not the individual marks
- [`quote`](../../statement/quote/quote.docs.md) — one customer's testimonial carries the slide
- [`image`](../../imagery/image/image.docs.md) — a single visual, not a grid of marks, is the evidence

## Demo deck

See [logo-wall.gallery.light.pdf](./logo-wall.gallery.light.pdf) for rendered examples of every variant.
