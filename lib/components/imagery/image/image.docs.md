# image

> Image as the slide's anchor, with optional text alongside — composition adapts to the asset and the deck.

**Function** imagery · **Form** canvas · **Substance** prose

**Tags** `visual` · `showcase` · `pitch`

Use when a visual carries meaning on its own. You hand it any rectangle; the layout reads the asset's aspect at build time and, with the deck orientation, RESOLVES the composition for you — no modifier needed. The default is `clean` (a floated card shaped to the photo, ≈ zero crop); extreme aspects auto-pick `split` (shown whole) or `full-bleed` (full-bleed cover). Name a composition to override: `clean` · `split` · `full-bleed` · `gallery` (contain-on-matte, for diagrams) · `statement` (full-bleed + scrim + title). `mirror` flips the image side. On `full-bleed` and `statement`, the text card takes its own `image-card-*` classes: placement (`image-card-top-right` and six more), backing (`image-card-solid`/`soft`/`sheer`/`clear`, or any 5% step such as `image-card-65`), ink (`image-card-light`/`dark`), size (`image-card-sm`/`md`/`lg`), density (`image-card-compact`) and shape (`image-card-band` stretches the card across the top or bottom edge); the deck front-matter `image-card:` sets them for every image slide in one line. Legacy `full`/`contain`/`museum` still work (→ full-bleed/gallery/gallery).

## Agent contract

**By venue** (`venue:`) its body holds laptop ~72 · huddle ~60 · conference ~44 · hall ~30 words on a wide canvas. With `split`: laptop ~72 · huddle ~60 · conference ~44 · hall ~24. With `mirror`: laptop ~72 · huddle ~60 · conference ~44 · hall ~24. On a square canvas: laptop ~78 · huddle ~60 · conference ~40 · hall ~28 (each register has its own row in the manifest). On a tall canvas: laptop ~22 · huddle ~10 · conference ~9 · hall ~4 (each register has its own row in the manifest). On a strip canvas: laptop ~54 · huddle ~34 · conference ~25 · hall ~15 (each register has its own row in the manifest). A 0 means that register has no room for its prose at that venue. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured on the real slide by growing that slot until the page clips (`tools/calibrate-venue-prose.js`); `lattice lint` reads the same numbers.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `image` | an image (`![alt](src)`) or a `@image…` line | yes | The photo, as Markdown's picture alone on its line: `![A name](path "A longer description")`. The slide places it on its photo panel (`mirror` moves the panel to the left). To try a composition before you have the photo, use a sample: `![A lake at dusk](sample:photo-wide.svg)`, or `photo-tall`, `photo-pano` and `photo-square` (the full set is in `lib/samples/README.md`). The `@image{…}` record places the same way and takes a frame, a finish and a tone. |
| `heading` | a `## ` heading | no | Optional heading in the text slot. |
| `body` | a paragraph | no | Optional caption or body text. |

### Variant decision rule

- **`clean`.** The photo has a moderate, unremarkable aspect — the safe default; leave the class off and let the resolver land here for near-zero crop.
- **`split`.** The photo has an extreme aspect — a tall portrait or a full panorama — and must be shown whole, uncropped, in its own column or band.
- **`full-bleed`.** The photo already matches the canvas's own aspect and can carry the whole slide full-bleed, with a solid text card guaranteeing legibility over it.
- **`gallery`.** The asset is a diagram or screenshot where whitespace and containment are the point — mats it whole on a matte with a placard, zero crop.
- **`statement`.** You want an editorial scrim-and-title hero treatment — a deliberate full-bleed gamble rather than the safe legible default.
- **`mirror`.** The composition is right but the deck's rhythm wants the image on the left instead of the right — flips the side without changing the composition.
- **`image-card-top-left`.** On `full-bleed` or `statement`, the photo's subject sits where the card would land — move the card to the quiet part of the frame with one of `image-card-top-left` · `image-card-top` · `image-card-top-right` · `image-card-center` · `image-card-bottom-left` · `image-card-bottom` · `image-card-bottom-right`.
- **`image-card-soft`.** On `full-bleed` or `statement`, the backing hides too much photo — thin it with `image-card-soft` (80%) or `image-card-sheer` (55%), set an exact level with a 5% step (`image-card-65` is 65%; the deck line writes `65%`), or drop it with `image-card-clear` when the photo is calm where the words land. A thin full-bleed card (under 60%) needs a matching `image-card-light` or `image-card-dark`, or the theme's own ink is read against the photo; lint warns (`thin-card-no-ink`), and in the Studio the Card backing slider picks one from the photo for you.
- **`image-card-dark`.** On `full-bleed` or `statement`, the photo is bright where the words land — `image-card-dark` sets dark words on a light backing; `image-card-light` sets white words on a dark one.
- **`image-card-sm`.** On `full-bleed` or `statement`, the card competes with the photo — `image-card-sm` shrinks the card and its type so the photo carries the slide; `image-card-lg` does the opposite. Add `image-card-compact` to tighten the card's padding and pull it closer to the slide edge at any size.
- **`image-card-band`.** On `full-bleed` or `statement`, the card covers something you want to see above or below it — add `image-card-band` to `image-card-top` or `image-card-bottom` to stretch the card across the slide in one short strip (heading left, text right) and leave the middle of the photo clear, with a hairline in the gap between the two columns. On a corner or center placement `image-card-band` does nothing; `image-card-float` steps one slide out of a deck-wide band.

### Common mistakes

- **Giving the photo a second lone picture, or putting Marp's side keywords in its alt (`![bg left](path)`).** The photo is the slide's ONE lone picture: `![A name](path "A longer description")` alone on its line, or `@image{path, title="…"}`. The slide places it on its panel, and `mirror` moves it to the left. A second lone picture, or a `![bg]` or record already on the slide, keeps the other picture in the text, and an `http:` address is not placed (use `https:`). `lattice lint --fix` rewrites an old `![bg …]` line into the picture and the slide's class.
- **Naming a composition class (`image full-bleed`, `image gallery`, …) reflexively instead of leaving it unset.** The composition RESOLVES from the photo's own aspect ratio plus the deck orientation — an explicit class always wins over the resolver, so naming one out of habit can force a crop (e.g. `full-bleed`'s full-bleed cover) that the auto-picked `clean`/`split` composition would have avoided.
- **Adding a card control (`image-card-*`) to a `clean`, `split` or `gallery` slide.** Those compositions set the text beside the photo, not over it, so there is no card to move. The card controls act only on `full-bleed` and `statement` — name one of those first: `image full-bleed image-card-top-right image-card-sm`.

## When to use

- **The visual carries meaning.** Product screenshots, architectural photographs, plots, satellite imagery — anywhere the image makes the argument and the prose is annotation. If the visual is decorative, drop it and use `content` instead.
- **Let the layout resolve it — override only with intent.** Drop in any aspect and the layout reads it: a moderate photo gets the `clean` floated card, a tall/wide one gets `split` (shown whole), a canvas-matching one gets `full-bleed` (full-bleed). Override only when you mean it: `image gallery` to contain a diagram zero-crop, `image statement` for a scrim-and-title hero, `image full-bleed` to force a full-bleed cover (accepting the crop).
- **Caption earns its line.** If the prose alongside the image just describes what the image shows, drop it — the audience can see the picture. The text slot is for the so-what: what the audience should take away from the visual.

## When NOT to use

- **Decorative stock photo.** A generic photograph of 'people in a meeting' next to a content slide is filler. Use `content` and trust the prose; reserve image for visuals that argue for themselves.
- **Image too small to read.** A diagram or screenshot small enough to fit inside a half-canvas text slot is unreadable from the back of the room. Reach for `image gallery` (contains it whole) or `image full-bleed`, or move the diagram to its own `diagram` slide.
- **Image with five paragraphs of caption.** If the prose dominates and the image is a sidebar, you have a `content` slide that happens to have a photo. Either trust the image (drop the prose) or trust the prose (drop the image).

## Authoring

```markdown
<!-- @meta{image} -->

## Text leads; the image earns its place.

Swap the picture below for your own photo, and name it — any aspect. The layout reads its shape and resolves the composition for you (a floated card, a full-height column, a full-bleed cover). Name a composition (`image full-bleed`, `image gallery`, …) only to override.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│                                         │
│  Text slot on     ┌──────────────────┐  │
│  the left, with   │                  │  │
│  optional         │   [image area]   │  │
│  caption.         │                  │  │
│                   └──────────────────┘  │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `clean` — clean

Drops the caption chrome.

```markdown
<!-- @meta{image, class=clean} -->

## clean drops the caption chrome.

Two-thirds of trials that reach the first generated report convert; the ones that stall almost never do.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `split` — split

A portrait gets its full column.

```markdown
<!-- @meta{image, class=split} -->

## split gives a portrait its full column.

A portrait photo wants its full height. We give it a column and let the argument run alongside.

![A figure before violet hills and a pale sun](sample:photo-tall.svg)
```

### `full-bleed` — full-bleed

A panorama owns the frame.

```markdown
<!-- @meta{image, class=full-bleed} -->

## full-bleed lets a panorama own the frame.

When the photo already matches the canvas, let it carry the slide — the message rides in a solid card so it never fights the image.

![A lone figure on a wide shore at dusk](sample:photo-pano.svg)
```

### `gallery` — gallery

The exhibit on a matte with a placard.

```markdown
<!-- @meta{image, class=gallery} -->

## gallery mats the exhibit with a placard.

The whole asset on a matte with a placard. For diagrams and screenshots where the whitespace is the point.

![A figure on a green shore under a pale sun](sample:photo-square.svg)
```

### `statement` — statement

The title rides the photo on a scrim.

```markdown
<!-- @meta{image, class=statement} -->

## statement rides the title on a scrim.

The title rides the photo on a scrim — a deliberate, editorial choice.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `mirror` — mirror

The image lands on the left.

```markdown
<!-- @meta{image, class=mirror} -->

## mirror lands the image on the left.

Text leads from the right; image anchors from the left.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-top-left` — Top left

The text card sits in the top-left corner.

```markdown
<!-- @meta{image, class=full-bleed image-card-top-left} -->

## image-card-top-left lifts the card to the top left.

Move the card to wherever the photo is quiet, so the subject keeps the frame.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-top` — Top center

The text card sits centered along the top.

```markdown
<!-- @meta{image, class=statement image-card-top} -->

## Top center lifts the title up high.

The scrim follows the words to the top edge.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-top-right` — Top right

The text card sits in the top-right corner.

```markdown
<!-- @meta{image, class=full-bleed image-card-top-right} -->

## image-card-top-right parks the card top right.

The subject sits low and left, so the words take the open sky.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-center` — Center

The text card sits in the middle of the slide.

```markdown
<!-- @meta{image, class=statement image-card-center} -->

## The center placement puts the title dead center.

A radial scrim darkens only the middle.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-bottom-left` — Bottom left

The text card sits in the bottom-left corner — the default.

```markdown
<!-- @meta{image, class=full-bleed image-card-bottom-left} -->

## Bottom left is the default corner.

Name it to return a slide to bottom left inside a deck that moved it.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-bottom` — Bottom center

The text card sits centered along the bottom.

```markdown
<!-- @meta{image, class=full-bleed image-card-bottom} -->

## image-card-bottom centers the card low.

A caption band under the subject, centered on the slide.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-bottom-right` — Bottom right

The text card sits in the bottom-right corner.

```markdown
<!-- @meta{image, class=statement image-card-bottom-right} -->

## Bottom right anchors the title in the corner.

The scrim flips to darken the right side.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-solid` — Solid backing

The card or scrim at full strength — the default.

```markdown
<!-- @meta{image, class=full-bleed image-card-solid} -->

## image-card-solid keeps the card opaque.

Full legibility over any photo. This is the default.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-soft` — Soft backing

The card or scrim at 80%, so the photo glows through.

```markdown
<!-- @meta{image, class=full-bleed image-card-soft} -->

## image-card-soft lets the photo glow through.

The panel drops to 80% and loses its lift shadow.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-sheer` — Sheer backing

The card or scrim at 55%, a tint more than a panel.

```markdown
<!-- @meta{image, class=full-bleed image-card-sheer image-card-light} -->

## image-card-sheer turns the card into a tint.

At 55% the photo reads through; pair it with an ink that suits the photo.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-clear` — Clear backing

No card and no scrim: the words ride the photo.

```markdown
<!-- @meta{image, class=statement image-card-clear} -->

## image-card-clear drops the scrim.

Only for a photo with a calm, dark patch where the words land.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-light` — Light ink

White words on a dark backing.

```markdown
<!-- @meta{image, class=full-bleed image-card-light} -->

## image-card-light sets white words on a dark card.

The card turns dark to match, whatever the deck palette.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-dark` — Dark ink

Near-black words on a light backing.

```markdown
<!-- @meta{image, class=statement image-card-dark} -->

## image-card-dark sets dark words on a light scrim.

For a bright photo: the scrim turns light and the title goes dark.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-sm` — Small card

A narrower card with smaller type, so the photo breathes.

```markdown
<!-- @meta{image, class=full-bleed image-card-sm image-card-top-right} -->

## image-card-sm keeps the card discreet.

Smaller type and a narrower card leave the photo the slide.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-md` — Medium card

The default card width and type.

```markdown
<!-- @meta{image, class=full-bleed image-card-md} -->

## image-card-md is the default size.

Name it to return a slide to the default inside a deck that resized it.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-lg` — Large card

A wider card with larger type, for a message that leads.

```markdown
<!-- @meta{image, class=full-bleed image-card-lg} -->

## image-card-lg lets the message lead.

Wider card, bigger heading, room for a longer line.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-regular` — Regular density

The default card spacing, so one slide can step out of a deck-wide compact.

```markdown
<!-- @meta{image, class=full-bleed image-card-regular} -->

## image-card-regular keeps the default spacing.

In a deck that sets `image-card: compact`, this slide keeps the roomier card.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-compact` — Compact card

Tightens the card's padding and pulls it closer to the slide edge, at any size.

```markdown
<!-- @meta{image, class=full-bleed image-card-compact} -->

## image-card-compact tightens the card.

Less padding and a smaller inset from the edge, so the photo keeps more of the frame.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-band` — Full-width band

Stretches the card across the slide along the top or bottom edge, so the middle of the photo stays clear.

```markdown
<!-- @meta{image, class=full-bleed image-card-bottom image-card-band} -->

## image-card-band keeps the middle of the photo clear.

The heading takes the left column and the text the right, in one short strip along the edge.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### `image-card-float` — Floating card

The default floating card, so one slide can step out of a deck-wide band.

```markdown
<!-- @meta{image, class=full-bleed image-card-bottom image-card-float} -->

## image-card-float keeps the card a card.

In a deck that sets `image-card: bottom band`, this slide keeps the floating card.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

## Media inside

The `image` slide makes its one picture the photo panel and picks the composition from the photo's shape (`mirror` puts it on the left). A finish, a tone and `focus=` apply to the panel; it has no frame and no size of its own, because the panel runs to the composition's edges. A `@image{…}` record becomes the layout's picture panel.

| Setting | Here |
|---|---|
| size (`sm` `md` `lg`) | decided by the layout; the record's word is ignored |
| frame | decided by the layout; the record's word is ignored |
| finish | the record's word |
| tone | the record's word |
| `show=` (the words on the slide) | `show=none`, whatever the record says |

The words themselves (the address, `title`, `description`) are always the author's: a layout may hide or restyle them, never change them. Hidden words still reach a screen reader, the tooltip, the print notes and narration. Design: `engineering/decisions/2026-10-16-media-plugins.md` §4.7.

### Callouts on the picture

A `@callout{…}` line on the slide points into the picture. Each callout names its target in the house notation: a cell of an 8×8 grid (`for=C3`, columns `A`–`H` left to right, rows `1`–`8` top to bottom), a span of cells (`for=C3-E4`), one of nine named points (`for=top-left` … `for=bottom-right`, or `TL` … `BR`), or percentages of the width and height (`x=62, y=38`; a range draws a region, `x=48-99, y=28-74`). The crop keeps every target in view unless the slide sets `focus=`.

```markdown
`@callout{[{Present, x=83, y=3}, {"The live preview", x=49-99, y=29-73, detail="Every keystroke redraws the slide."}]}`
```

The labels sit beside the picture, each joined to its mark by a leader, where there is margin (`leader`); on a full-bleed picture, each label sits on the picture near its mark (`chip`); past five callouts, each mark carries a number and the labels form a key (`pin`). `style=leader`, `style=chip` or `style=pin` on the record chooses. `spotlight` on a callout dims the rest of the picture and leaves that callout's target lit; mark several and each is lit; `dim=slide` on the record dims the whole slide instead; `snap` fits a span's ring to its subject. Quote a label that holds a comma. Demo: `examples/image-callouts.md`. Design: `engineering/decisions/2026-12-09-image-callouts.md`.

#### Parts of a callout

One name for each part, used the same way here, in lint, in the demo deck and in the code (`examples/callout-marks.md` draws them on a slide):

| Part | What it is |
|---|---|
| **callout** | one annotation: one entry of `@callout{…}` |
| **target** | the spot on the picture it is about: a point or an area |
| **mark** | the shape drawn on the target: `box`, `ring`, `brackets`, `underline` or `dot` |
| **label** | the callout's words |
| **number** | the numbered circle beside a label, or on the picture in the pin style |
| **leader** | the line from the mark to its label |
| **key** | the numbered list of labels beside the picture, in the pin style |
| **plate** | the backing behind a label |
| **edge** | the thin outline of the opposite lightness under every stroke, so it reads on any picture |

Five more words go on one callout, or on the record as the default for every callout that names none; `dim=` goes on the record only, since a picture has one dim:

| Word | Values | Default |
|---|---|---|
| `mark=` | `box` a rounded frame just inside the region · `ring` a circle, or the ellipse inside a span, with no center dot · `brackets` four viewfinder corners · `underline` one stroke under the region · `dot` a small solid dot on the target | `box` on a span, `ring` on a point |
| `opacity=` | a whole percent, `10` to `100`: fades the mark and its leader, never the label | `100` |
| `color=` | `accent` (also `primary`), the theme's primary, or a categorical color, `cat-1` to `cat-12`: the mark, its leader and its number | `accent` |
| `weight=` | `fine`, `regular` or `bold`: every stroke of the mark, its edge and its leader at 0.7, 1 or 1.4 times the regular width, which is set against the slide, so a larger slide size draws the same weight | `regular` |
| `dim=` | `picture` a spotlight dims the photo alone, so the slide's words keep their strength · `slide` it dims the whole slide. On the record only | `picture` |
| `label=` | `plate` the label on a pill-shaped backing, its number inside and centered · `plain` the words alone, with an edge of the slide's background so they stay legible · `tag` the words on a pill in the callout's color, its number reversed out. For lane labels and the key; a chip keeps its plate, since it sits on the picture | `plain` |

Every mark but `dot` leaves its target in view: a small control stays readable inside its ring, frame or corners. A leader leaves the mark's outline, never from the side away from its label, never across the target, and runs into the label's number. Leaders that would cross, run along each other, or run through another mark or a label are routed around them, in square turns beside the picture; a slide where that cannot be done takes the pin style. Each stroke sits on an edge of its color's own ink, so a colored mark still reads on a busy photo. Lint names a word outside these sets. Demo: `examples/callout-marks.md`.

```markdown
`@callout{[{Present, x=80-86, y=1-5, mark=brackets}, {"The live preview", x=49-99, y=29-73, color=cat-2}], opacity=80}`
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

On this layout, modifiers that style the **heading** have no effect: measured by `npm run check:modifier-effects` (`lib/core/modifier-effects.generated.json`).

## Related components

- [`diagram`](../../diagram/diagram/diagram.docs.md) — the visual is a Mermaid graph, not a photo or screenshot
- [`content`](../../statement/content/content.docs.md) — the slide is mostly prose with one inline visual
- [`title`](../../anchor/title/title.docs.md) — the image is a bookend hero, not the body of a slide
- [`quote`](../../statement/quote/quote.docs.md) — the slide is a quotation, not an image

## Demo deck

See [image.gallery.light.pdf](./image.gallery.light.pdf) for rendered examples of every variant.
