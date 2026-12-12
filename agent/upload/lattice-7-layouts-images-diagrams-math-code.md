# Lattice layouts — imagery, diagram, math, code

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.



> Visuals that carry meaning, graphs, equations, source code.



**Contents:** `collage` · `image` · `scene` · `video` · `diagram` · `math` · `code` · `compare-code`



## collage

> Four to six photos of any shape packed edge to edge into a mood board, with the usual eyebrow, title, subtitle and description beside them.

**Function** imagery · **Form** canvas · **Substance** structure

**Tags** `visual` · `showcase` · `pitch` · `masonry` · `mood-board`

Use when several photographs make the argument together: a product line, a site, a collection. You list the photos; the layout reads each photo's shape and packs them with no cropping, so a tall portrait, a square and a panorama share one frame. Every photo is a rectangle of its own shape with flush edges. The packer picks the order that fits best; add `ordered` to keep the order you wrote. Live surfaces add hover focus, and a click or tap (Enter or Space on a focused photo) enlarges a photo with its alt text as the caption; Arrow keys, Home, End, a swipe or the two arrow buttons step to the other photos, and a pinch, ctrl and wheel, or the plus and minus keys zoom the open photo; Escape, a click away or the close button puts it back. The exported HTML player enlarges photos too; a PDF is a clean static collage. Narration reads the description and then names each photo by its alt text, one sentence apiece, and the Present Guide's pointer lands on the photo as it is named. The article view lists every photo in written order.

### Agent contract

**By venue** (`venue:`) its description holds laptop ~52 · huddle ~36 · conference ~30 · hall ~20 words on a wide canvas. On a square canvas: laptop ~144 · huddle ~108 · conference ~80 · hall ~46. On a tall canvas: laptop ~54 · huddle ~38 · conference ~28 · hall ~15. On a strip canvas: laptop ~120 · huddle ~88 · conference ~68 · hall ~46. A 0 means that register has no room for its prose at that venue. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured on the real slide by growing that slot until the page clips (`tools/calibrate-venue-prose.js`); `lattice lint` reads the same numbers.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `eyebrow` | a line of `inline code` | no | Optional kicker above the title, a short label in backticks. |
| `title` | a `## ` heading | no | Optional title. A claim earns its place; a bare label does not. |
| `subtitle` | a line of `inline code` | no | Optional line under the title, in backticks. |
| `description` | a paragraph | no | Optional description paragraph, written after the title and subtitle and before the photos. It is the slide's only caption and prints in every export. |
| `photos` | an image (`![alt](src)`) | yes | One list item per photo, written as `- ![Alt text](path.jpg)`. Four to six photos. The alt text is the screen-reader label and the label in the enlarged view; it is not drawn on the tile. A trailing code span sets hints for that photo: `hero` (largest tile), one of `top` `bottom` `left` `right` `center` (which part stays in view if it is cropped), and a ratio such as `3:2` for a remote image the build cannot measure. Separate hints with commas. An unknown word voids the whole span: nothing in it applies, nothing is drawn for it, and lint names the word. |

#### Common mistakes

- **Writing the photos as `![bg](path)` background images.** `collage` reads inline photos in a list, one per bullet: `- ![Alt](path.jpg)`. Marp's `bg` keyword is retired: it draws an ordinary picture.
- **Nesting a caption under each photo.** A collage has no per-photo captions. Write one description paragraph after the title and subtitle.
- **Writing hints that are not on the hint list, such as `big` or `centre`.** An unknown word voids the whole span: nothing in it applies and nothing is drawn for it. Lint names the word. The words are `hero`, `top`, `bottom`, `left`, `right`, `center` and a ratio like `3:2`.

### When to use

- **Several photos argue together.** A product line, a site walk, a collection, a before-and-after set. If one photo carries the slide, use `image`.
- **Your photos come in mixed shapes.** Phone portraits, square product shots and wide landscapes can share one slide. The layout reads each shape and gives every photo a tile of its own shape, so nothing is cropped by default.
- **You want the order to be the packer's call, or yours.** The default lets the packer reorder photos for the tightest fit. Add `ordered` when the sequence matters, such as a process shot left to right.

### When NOT to use

- **More than six photos.** Past six, tiles get too small to read from the back of the room, and the layout falls back to a plain even grid. Split the photos across two collage slides.
- **Photos used as decoration.** A collage of generic stock images fills space and says nothing. Use photos the audience should look at.
- **Captions on every photo.** There are no per-photo captions. Say what the photos show once, in the description paragraph, and let the alt text carry the rest.

### Authoring

```markdown
<!-- @meta{collage} -->

`The atelier`

## Hand-lasted, one pair at a time.

`Five photographs from the autumn bench`

Each pair starts as a last carved to one foot. Leather is cut by hand and finished over fourteen weeks.

- ![Tall portrait](sample:photo-tall.svg) `hero`
- ![Wide landscape](sample:photo-wide.svg)
- ![Square](sample:photo-square.svg)
- ![Panorama](sample:photo-pano.svg)
- ![Narrow column](sample:photo-column.svg)
```

### Variants (component-specific)

#### `ordered` — ordered

Keep the photos in the order written.

```markdown
<!-- @meta{collage, class=ordered} -->

`The atelier`

## Hand-lasted, one pair at a time.

`Five photographs from the autumn bench`

Each pair starts as a last carved to one foot. Leather is cut by hand and finished over fourteen weeks.

- ![Tall portrait](sample:photo-tall.svg) `hero`
- ![Wide landscape](sample:photo-wide.svg)
- ![Square](sample:photo-square.svg)
- ![Panorama](sample:photo-pano.svg)
- ![Narrow column](sample:photo-column.svg)
```

#### `fill` — fill

Allow a small crop to close empty space.

```markdown
<!-- @meta{collage, class=fill} -->

`The atelier`

## Hand-lasted, one pair at a time.

`Five photographs from the autumn bench`

Each pair starts as a last carved to one foot. Leather is cut by hand and finished over fourteen weeks.

- ![Tall portrait](sample:photo-tall.svg) `hero`
- ![Wide landscape](sample:photo-wide.svg)
- ![Square](sample:photo-square.svg)
- ![Panorama](sample:photo-pano.svg)
- ![Narrow column](sample:photo-column.svg)
```

#### `above` — above

Text above the photos instead of beside them.

```markdown
<!-- @meta{collage, class=above} -->

`The atelier`

## Hand-lasted, one pair at a time.

`Five photographs from the autumn bench`

Each pair starts as a last carved to one foot. Leather is cut by hand and finished over fourteen weeks.

- ![Tall portrait](sample:photo-tall.svg) `hero`
- ![Wide landscape](sample:photo-wide.svg)
- ![Square](sample:photo-square.svg)
- ![Panorama](sample:photo-pano.svg)
- ![Narrow column](sample:photo-column.svg)
```

#### `bleed` — bleed

The collage runs edge to edge. Each photo loses a share of its edges to fill the slide: about 4% on average, up to a sixth for an awkward mix.

```markdown
<!-- @meta{collage, class=bleed} -->

`The atelier`

## Hand-lasted, one pair at a time.

`Five photographs from the autumn bench`

Each pair starts as a last carved to one foot. Leather is cut by hand and finished over fourteen weeks.

- ![Tall portrait](sample:photo-tall.svg) `hero`
- ![Wide landscape](sample:photo-wide.svg)
- ![Square](sample:photo-square.svg)
- ![Panorama](sample:photo-pano.svg)
- ![Narrow column](sample:photo-column.svg)
```

#### `mirror` — mirror

Text on the other side.

```markdown
<!-- @meta{collage, class=mirror} -->

`The atelier`

## Hand-lasted, one pair at a time.

`Five photographs from the autumn bench`

Each pair starts as a last carved to one foot. Leather is cut by hand and finished over fourteen weeks.

- ![Tall portrait](sample:photo-tall.svg) `hero`
- ![Wide landscape](sample:photo-wide.svg)
- ![Square](sample:photo-square.svg)
- ![Panorama](sample:photo-pano.svg)
- ![Narrow column](sample:photo-column.svg)
```

### Media inside

A collage packs each picture in its list as a flush tile of its own shape, with no frame and no visible words; narration names each tile by its title. A `@image{…}` record becomes one of the tiles the layout packs.

| Setting | Here |
|---|---|
| size (`sm` `md` `lg`) | decided by the layout; the record's word is ignored |
| frame | decided by the layout; the record's word is ignored |
| finish | decided by the layout; the record's word is ignored |
| tone | decided by the layout; the record's word is ignored |
| `show=` (the words on the slide) | `show=none`, whatever the record says |

The words themselves (the address, `title`, `description`) are always the author's: a layout may hide or restyle them, never change them. Hidden words still reach a screen reader, the tooltip, the print notes and narration. Design: `engineering/decisions/2026-10-16-media-plugins.md` §4.7.

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`image`](#image) — one photo carries the slide
- `logo-wall` — the pictures are brand marks, not photographs
- `content` — the slide is mostly prose with one inline visual

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/imagery/collage>


## image

> Image as the slide's anchor, with optional text alongside — composition adapts to the asset and the deck.

**Function** imagery · **Form** canvas · **Substance** prose

**Tags** `visual` · `showcase` · `pitch`

Use when a visual carries meaning on its own. You hand it any rectangle; the layout reads the asset's aspect at build time and, with the deck orientation, RESOLVES the composition for you — no modifier needed. The default is `clean` (a floated card shaped to the photo, ≈ zero crop); extreme aspects auto-pick `split` (shown whole) or `full-bleed` (full-bleed cover). Name a composition to override: `clean` · `split` · `full-bleed` · `gallery` (contain-on-matte, for diagrams) · `statement` (full-bleed + scrim + title). `mirror` flips the image side. On `full-bleed` and `statement`, the text card takes its own `image-card-*` classes: placement (`image-card-top-right` and six more), backing (`image-card-solid`/`soft`/`sheer`/`clear`, or any 5% step such as `image-card-65`), ink (`image-card-light`/`dark`), size (`image-card-sm`/`md`/`lg`), density (`image-card-compact`) and shape (`image-card-band` stretches the card across the top or bottom edge); the deck front-matter `image-card:` sets them for every image slide in one line. Legacy `full`/`contain`/`museum` still work (→ full-bleed/gallery/gallery).

### Agent contract

**By venue** (`venue:`) its body holds laptop ~72 · huddle ~60 · conference ~44 · hall ~30 words on a wide canvas. With `split`: laptop ~72 · huddle ~60 · conference ~44 · hall ~24. With `mirror`: laptop ~72 · huddle ~60 · conference ~44 · hall ~24. On a square canvas: laptop ~78 · huddle ~60 · conference ~40 · hall ~28 (each register has its own row in the manifest). On a tall canvas: laptop ~22 · huddle ~10 · conference ~9 · hall ~4 (each register has its own row in the manifest). On a strip canvas: laptop ~54 · huddle ~34 · conference ~25 · hall ~15 (each register has its own row in the manifest). A 0 means that register has no room for its prose at that venue. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured on the real slide by growing that slot until the page clips (`tools/calibrate-venue-prose.js`); `lattice lint` reads the same numbers.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `image` | an image (`![alt](src)`) or a `@image…` line | yes | The photo, as Markdown's picture alone on its line: `![A name](path "A longer description")`. The slide places it on its photo panel (`mirror` moves the panel to the left). To try a composition before you have the photo, use a sample: `![A lake at dusk](sample:photo-wide.svg)`, or `photo-tall`, `photo-pano` and `photo-square` (the full set is in `lib/samples/README.md`). The `@image{…}` record places the same way and takes a frame, a finish and a tone. |
| `heading` | a `## ` heading | no | Optional heading in the text slot. |
| `body` | a paragraph | no | Optional caption or body text. |

#### Variant decision rule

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

#### Common mistakes

- **Giving the photo a second lone picture, or putting Marp's side keywords in its alt (`![bg left](path)`).** The photo is the slide's ONE lone picture: `![A name](path "A longer description")` alone on its line, or `@image{path, title="…"}`. The slide places it on its panel, and `mirror` moves it to the left. A second lone picture, or a `![bg]` or record already on the slide, keeps the other picture in the text, and an `http:` address is not placed (use `https:`). `lattice lint --fix` rewrites an old `![bg …]` line into the picture and the slide's class.
- **Naming a composition class (`image full-bleed`, `image gallery`, …) reflexively instead of leaving it unset.** The composition RESOLVES from the photo's own aspect ratio plus the deck orientation — an explicit class always wins over the resolver, so naming one out of habit can force a crop (e.g. `full-bleed`'s full-bleed cover) that the auto-picked `clean`/`split` composition would have avoided.
- **Adding a card control (`image-card-*`) to a `clean`, `split` or `gallery` slide.** Those compositions set the text beside the photo, not over it, so there is no card to move. The card controls act only on `full-bleed` and `statement` — name one of those first: `image full-bleed image-card-top-right image-card-sm`.

### When to use

- **The visual carries meaning.** Product screenshots, architectural photographs, plots, satellite imagery — anywhere the image makes the argument and the prose is annotation. If the visual is decorative, drop it and use `content` instead.
- **Let the layout resolve it — override only with intent.** Drop in any aspect and the layout reads it: a moderate photo gets the `clean` floated card, a tall/wide one gets `split` (shown whole), a canvas-matching one gets `full-bleed` (full-bleed). Override only when you mean it: `image gallery` to contain a diagram zero-crop, `image statement` for a scrim-and-title hero, `image full-bleed` to force a full-bleed cover (accepting the crop).
- **Caption earns its line.** If the prose alongside the image just describes what the image shows, drop it — the audience can see the picture. The text slot is for the so-what: what the audience should take away from the visual.

### When NOT to use

- **Decorative stock photo.** A generic photograph of 'people in a meeting' next to a content slide is filler. Use `content` and trust the prose; reserve image for visuals that argue for themselves.
- **Image too small to read.** A diagram or screenshot small enough to fit inside a half-canvas text slot is unreadable from the back of the room. Reach for `image gallery` (contains it whole) or `image full-bleed`, or move the diagram to its own `diagram` slide.
- **Image with five paragraphs of caption.** If the prose dominates and the image is a sidebar, you have a `content` slide that happens to have a photo. Either trust the image (drop the prose) or trust the prose (drop the image).

### Authoring

```markdown
<!-- @meta{image} -->

## Text leads; the image earns its place.

Swap the picture below for your own photo, and name it — any aspect. The layout reads its shape and resolves the composition for you (a floated card, a full-height column, a full-bleed cover). Name a composition (`image full-bleed`, `image gallery`, …) only to override.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### Anatomy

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

### Variants (component-specific)

#### `clean` — clean

Drops the caption chrome.

```markdown
<!-- @meta{image, class=clean} -->

## clean drops the caption chrome.

Two-thirds of trials that reach the first generated report convert; the ones that stall almost never do.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `split` — split

A portrait gets its full column.

```markdown
<!-- @meta{image, class=split} -->

## split gives a portrait its full column.

A portrait photo wants its full height. We give it a column and let the argument run alongside.

![A figure before violet hills and a pale sun](sample:photo-tall.svg)
```

#### `full-bleed` — full-bleed

A panorama owns the frame.

```markdown
<!-- @meta{image, class=full-bleed} -->

## full-bleed lets a panorama own the frame.

When the photo already matches the canvas, let it carry the slide — the message rides in a solid card so it never fights the image.

![A lone figure on a wide shore at dusk](sample:photo-pano.svg)
```

#### `gallery` — gallery

The exhibit on a matte with a placard.

```markdown
<!-- @meta{image, class=gallery} -->

## gallery mats the exhibit with a placard.

The whole asset on a matte with a placard. For diagrams and screenshots where the whitespace is the point.

![A figure on a green shore under a pale sun](sample:photo-square.svg)
```

#### `statement` — statement

The title rides the photo on a scrim.

```markdown
<!-- @meta{image, class=statement} -->

## statement rides the title on a scrim.

The title rides the photo on a scrim — a deliberate, editorial choice.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `mirror` — mirror

The image lands on the left.

```markdown
<!-- @meta{image, class=mirror} -->

## mirror lands the image on the left.

Text leads from the right; image anchors from the left.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-top-left` — Top left

The text card sits in the top-left corner.

```markdown
<!-- @meta{image, class=full-bleed image-card-top-left} -->

## image-card-top-left lifts the card to the top left.

Move the card to wherever the photo is quiet, so the subject keeps the frame.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-top` — Top center

The text card sits centered along the top.

```markdown
<!-- @meta{image, class=statement image-card-top} -->

## Top center lifts the title up high.

The scrim follows the words to the top edge.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-top-right` — Top right

The text card sits in the top-right corner.

```markdown
<!-- @meta{image, class=full-bleed image-card-top-right} -->

## image-card-top-right parks the card top right.

The subject sits low and left, so the words take the open sky.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-center` — Center

The text card sits in the middle of the slide.

```markdown
<!-- @meta{image, class=statement image-card-center} -->

## The center placement puts the title dead center.

A radial scrim darkens only the middle.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-bottom-left` — Bottom left

The text card sits in the bottom-left corner — the default.

```markdown
<!-- @meta{image, class=full-bleed image-card-bottom-left} -->

## Bottom left is the default corner.

Name it to return a slide to bottom left inside a deck that moved it.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-bottom` — Bottom center

The text card sits centered along the bottom.

```markdown
<!-- @meta{image, class=full-bleed image-card-bottom} -->

## image-card-bottom centers the card low.

A caption band under the subject, centered on the slide.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-bottom-right` — Bottom right

The text card sits in the bottom-right corner.

```markdown
<!-- @meta{image, class=statement image-card-bottom-right} -->

## Bottom right anchors the title in the corner.

The scrim flips to darken the right side.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-solid` — Solid backing

The card or scrim at full strength — the default.

```markdown
<!-- @meta{image, class=full-bleed image-card-solid} -->

## image-card-solid keeps the card opaque.

Full legibility over any photo. This is the default.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-soft` — Soft backing

The card or scrim at 80%, so the photo glows through.

```markdown
<!-- @meta{image, class=full-bleed image-card-soft} -->

## image-card-soft lets the photo glow through.

The panel drops to 80% and loses its lift shadow.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-sheer` — Sheer backing

The card or scrim at 55%, a tint more than a panel.

```markdown
<!-- @meta{image, class=full-bleed image-card-sheer image-card-light} -->

## image-card-sheer turns the card into a tint.

At 55% the photo reads through; pair it with an ink that suits the photo.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-clear` — Clear backing

No card and no scrim: the words ride the photo.

```markdown
<!-- @meta{image, class=statement image-card-clear} -->

## image-card-clear drops the scrim.

Only for a photo with a calm, dark patch where the words land.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-light` — Light ink

White words on a dark backing.

```markdown
<!-- @meta{image, class=full-bleed image-card-light} -->

## image-card-light sets white words on a dark card.

The card turns dark to match, whatever the deck palette.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-dark` — Dark ink

Near-black words on a light backing.

```markdown
<!-- @meta{image, class=statement image-card-dark} -->

## image-card-dark sets dark words on a light scrim.

For a bright photo: the scrim turns light and the title goes dark.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-sm` — Small card

A narrower card with smaller type, so the photo breathes.

```markdown
<!-- @meta{image, class=full-bleed image-card-sm image-card-top-right} -->

## image-card-sm keeps the card discreet.

Smaller type and a narrower card leave the photo the slide.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-md` — Medium card

The default card width and type.

```markdown
<!-- @meta{image, class=full-bleed image-card-md} -->

## image-card-md is the default size.

Name it to return a slide to the default inside a deck that resized it.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-lg` — Large card

A wider card with larger type, for a message that leads.

```markdown
<!-- @meta{image, class=full-bleed image-card-lg} -->

## image-card-lg lets the message lead.

Wider card, bigger heading, room for a longer line.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-regular` — Regular density

The default card spacing, so one slide can step out of a deck-wide compact.

```markdown
<!-- @meta{image, class=full-bleed image-card-regular} -->

## image-card-regular keeps the default spacing.

In a deck that sets `image-card: compact`, this slide keeps the roomier card.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-compact` — Compact card

Tightens the card's padding and pulls it closer to the slide edge, at any size.

```markdown
<!-- @meta{image, class=full-bleed image-card-compact} -->

## image-card-compact tightens the card.

Less padding and a smaller inset from the edge, so the photo keeps more of the frame.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-band` — Full-width band

Stretches the card across the slide along the top or bottom edge, so the middle of the photo stays clear.

```markdown
<!-- @meta{image, class=full-bleed image-card-bottom image-card-band} -->

## image-card-band keeps the middle of the photo clear.

The heading takes the left column and the text the right, in one short strip along the edge.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

#### `image-card-float` — Floating card

The default floating card, so one slide can step out of a deck-wide band.

```markdown
<!-- @meta{image, class=full-bleed image-card-bottom image-card-float} -->

## image-card-float keeps the card a card.

In a deck that sets `image-card: bottom band`, this slide keeps the floating card.

![A figure by a lake under a low sun](sample:photo-wide.svg)
```

### Media inside

The `image` slide makes its one picture the photo panel and picks the composition from the photo's shape (`mirror` puts it on the left). A finish, a tone and `focus=` apply to the panel; it has no frame and no size of its own, because the panel runs to the composition's edges. A `@image{…}` record becomes the layout's picture panel.

| Setting | Here |
|---|---|
| size (`sm` `md` `lg`) | decided by the layout; the record's word is ignored |
| frame | decided by the layout; the record's word is ignored |
| finish | the record's word |
| tone | the record's word |
| `show=` (the words on the slide) | `show=none`, whatever the record says |

The words themselves (the address, `title`, `description`) are always the author's: a layout may hide or restyle them, never change them. Hidden words still reach a screen reader, the tooltip, the print notes and narration. Design: `engineering/decisions/2026-10-16-media-plugins.md` §4.7.

#### Callouts on the picture

A `@callout{…}` line on the slide points into the picture. Each callout names its target in the house notation: a cell of an 8×8 grid (`for=C3`, columns `A`–`H` left to right, rows `1`–`8` top to bottom), a span of cells (`for=C3-E4`), one of nine named points (`for=top-left` … `for=bottom-right`, or `TL` … `BR`), or percentages of the width and height (`x=62, y=38`; a range draws a region, `x=48-99, y=28-74`). The crop keeps every target in view unless the slide sets `focus=`.

```markdown
`@callout{[{Present, x=83, y=3}, {"The live preview", x=49-99, y=29-73, detail="Every keystroke redraws the slide."}]}`
```

The labels sit beside the picture, each joined to its mark by a leader, where there is margin (`leader`); on a full-bleed picture, each label sits on the picture near its mark (`chip`); past five callouts, each mark carries a number and the labels form a key (`pin`). `style=leader`, `style=chip` or `style=pin` on the record chooses. `spotlight` on a callout dims the rest of the picture and leaves that callout's target lit; mark several and each is lit; `dim=slide` on the record dims the whole slide instead; `snap` fits a span's ring to its subject. Quote a label that holds a comma. Demo: `examples/image-callouts.md`. Design: `engineering/decisions/2026-12-09-image-callouts.md`.

##### Parts of a callout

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

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

On this layout, modifiers that style the **heading** have no effect: measured by `npm run check:modifier-effects` (`lib/core/modifier-effects.generated.json`).

### Related components

- [`diagram`](#diagram) — the visual is a Mermaid graph, not a photo or screenshot
- `content` — the slide is mostly prose with one inline visual
- `title` — the image is a bookend hero, not the body of a slide
- `quote` — the slide is a quotation, not an image

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/imagery/image>


## scene

> An Anima motion scene as its poster still — an inline, palette-blind SVG that recolors with the theme and bakes crisp into the PDF; the live animation plays in the HTML/present surfaces.

**Function** imagery · **Form** canvas · **Substance** prose

**Tags** `visual` · `showcase` · `walkthrough`

Use to put an Anima scene (a 3D mechanism, a self-drawing process flow) on a slide as its hero still. Because the deck renders to a static PDF, a `scene` slide shows the POSTER — an INLINE `<svg>` (never a background-image), so its `var(--token)` fills recolor with the deck theme in light and dark. Author it by pasting the scene's poster SVG under the heading. Scene is a faithful mirror of `image`: the composition auto-RESOLVES from the poster's own aspect × the deck orientation (`clean` is the safe floor), and you name a variant only to override. The compositions: `clean` (a card shaped to the still), `split` (a tall scene gets its own full-height column), `full-bleed` (a wide scene owns the frame on a matte stage), `gallery` (opt-in — the whole still matted in a passe-partout frame with a placard below, the exhibit look for a diagram-like scene), `statement` (opt-in — the still on a matte stage with the title on an editorial band), and `mirror` (flips the side). For LIVE motion (Stage 6), add an ```anima fenced block — the scene's motion SPEC as JSON — beside the poster: the PDF still freezes the poster, and on the Studio Playground the poster comes alive (author the block by hand). Under `prefers-reduced-motion` the motion reduces to the poster.

### Agent contract

**By venue** no count budget. A motion scene's still fills its box and scales, so no element count marks where it stops fitting.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `## ` heading | no | Optional heading — the so-what of the scene, not 'Animation'. |
| `scene` | an inline `<svg>` or a fenced code block | yes | The scene's poster still, authored as an INLINE `<svg>` under the heading. Its `var(--token)` fills recolor with the theme (it must be inline, not a background-image). |
| `body` | a paragraph | no | Optional caption — one line on what the motion reveals that a still can't. |

#### Variant decision rule

- **`clean`.** The poster has a moderate, unremarkable aspect — the safe default; leave the class off and let the resolver land here.
- **`split`.** The poster has an extreme aspect — a tall rig or a wide mechanism — and needs its own full-height column or full-width band shown whole.
- **`full-bleed`.** The poster already matches the canvas's own aspect and can own the frame on a matte stage.
- **`gallery`.** The scene is diagram-like — the whole still matted like an exhibit with a placard is the point.
- **`statement`.** You want the still on a matte stage with the title riding an editorial band beneath it — a deliberate opt-in look.
- **`mirror`.** The composition is right but the deck's rhythm wants the scene on the left instead of the right — flips the side without changing the composition.

#### Common mistakes

- **Pasting a raster export (PNG/JPG) of the poster instead of the literal inline `<svg>…</svg>` markup.** The `scene` slot must be an INLINE `<svg>` so its `var(--token)` fills recolor with the theme in light and dark and bake crisp into the PDF — a raster image breaks the palette-blind contract and never recolors.
- **Naming a composition class (`scene full-bleed`, `scene gallery`, …) reflexively instead of leaving it unset.** scene is a faithful mirror of `image`: the composition RESOLVES from the poster's own aspect plus the deck orientation — an explicit class always wins over the resolver, so naming one out of habit can force a crop the auto-picked composition would have avoided.

### When to use

- **Motion carries the meaning.** A mechanism you must rotate to read, a process that assembles in order, a quantity bound to live data — anywhere a still can only imply the relationship. The poster captures the hero frame; the live surfaces animate it.
- **You have a fabricated scene.** You have an Anima scene's poster still and want it in the deck. Paste the poster under the heading; the slide recolors it to whichever theme frames it.
- **A diagram that earns its motion.** When a static `diagram` almost says it but the ORDER or the DEPTH is the point — a flow drawing itself node-by-node, a rig turning — reach for `scene` over `diagram`.

### When NOT to use

- **Motion as decoration.** If the animation doesn't carry information a still can't — a spinning logo, a bouncing shape — it's ornament. Drop it and use `image` or `diagram`. `scene` is for motion that argues.
- **Expecting the PDF to move.** A PDF is paper — it shows the poster still, not the animation. If the turning IS the point for a print hand-out, choose the hero frame that reads best on its own; the live motion is for the HTML/present surfaces.
- **A photo or screenshot.** If the visual is a raster still that never animates and never recolors, it's an `image`, not a `scene`. Reserve `scene` for the palette-blind, motion-bearing vector still.

### Authoring

```markdown
<!-- @meta{scene, class=gallery} -->

## What the mechanism does.

<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg"><ellipse cx="120" cy="80" rx="82" ry="30" fill="none" stroke="var(--cat-2-edge)" stroke-width="9"/><polygon points="120,42 152,96 88,96" fill="var(--accent)"/><circle cx="202" cy="80" r="11" fill="var(--cat-4-edge)"/><rect x="76" y="112" width="88" height="11" rx="3" fill="var(--text-muted)"/></svg>

The rotor spins inside its housing — a relationship a single still can only imply.

<!-- Live motion (HTML/present only) — author this `anima` block by hand; edit or delete it. -->

```anima
{
  "source": "built",
  "duration": 3000,
  "hero": 0.5,
  "camera": { "rotate": [-0.5, -0.6, 0] },
  "elements": [
    { "id": "rig", "shape": "group", "motion": [{ "verb": "spin", "axis": "y", "period": 3000 }], "children": [
      { "id": "ring", "shape": "ellipse", "color": "var(--cat-2-edge)", "props": { "diameter": 150, "stroke": 10 }, "transform": { "rotate": [1.5708, 0, 0] } },
      { "id": "rotor", "shape": "cone", "color": "var(--accent)", "props": { "diameter": 74, "length": 96 } }
    ] }
  ]
}
```
```

### Anatomy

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

### Variants (component-specific)

#### `clean` — clean

A card shaped to the still, beside its point.

```markdown
<!-- @meta{scene, class=clean} -->

## clean seats the scene beside its claim.

<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg"><ellipse cx="120" cy="80" rx="82" ry="30" fill="none" stroke="var(--cat-2-edge)" stroke-width="9"/><polygon points="120,42 152,96 88,96" fill="var(--accent)"/><circle cx="202" cy="80" r="11" fill="var(--cat-4-edge)"/><rect x="76" y="112" width="88" height="11" rx="3" fill="var(--text-muted)"/></svg>

The still floats in a card; the argument runs alongside.
```

#### `split` — split

A tall scene gets its own column.

```markdown
<!-- @meta{scene, class=split} -->

## split gives a tall scene its full column.

<svg viewBox="0 0 150 220" xmlns="http://www.w3.org/2000/svg"><rect x="48" y="20" width="54" height="54" rx="8" fill="none" stroke="var(--cat-2-edge)" stroke-width="7"/><path d="M75 74 V120 M64 110 L75 122 L86 110" fill="none" stroke="var(--text-muted)" stroke-width="6"/><rect x="48" y="122" width="54" height="54" rx="8" fill="var(--accent)"/></svg>

A portrait scene wants its height; the claim leads beside it.
```

#### `full-bleed` — full-bleed

A wide scene owns the frame.

```markdown
<!-- @meta{scene, class=full-bleed} -->

## full-bleed lets a wide scene carry the slide.

<svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg"><rect x="20" y="55" width="90" height="40" rx="9" fill="none" stroke="var(--cat-2-edge)" stroke-width="6"/><path d="M110 75 H150 M140 67 L152 75 L140 83" fill="none" stroke="var(--text-muted)" stroke-width="5"/><rect x="152" y="55" width="90" height="40" rx="9" fill="none" stroke="var(--accent)" stroke-width="6"/><path d="M242 75 H282 M272 67 L284 75 L272 83" fill="none" stroke="var(--text-muted)" stroke-width="5"/><rect x="284" y="55" width="56" height="40" rx="9" fill="var(--cat-6)"/></svg>

When the scene already matches the canvas, let it own the frame.
```

#### `gallery` — gallery

The whole still contained on a matte.

```markdown
<!-- @meta{scene, class=gallery} -->

## gallery mats the scene like an exhibit.

<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg"><ellipse cx="120" cy="80" rx="82" ry="30" fill="none" stroke="var(--cat-2-edge)" stroke-width="9"/><polygon points="120,42 152,96 88,96" fill="var(--accent)"/><circle cx="202" cy="80" r="11" fill="var(--cat-4-edge)"/><rect x="76" y="112" width="88" height="11" rx="3" fill="var(--text-muted)"/></svg>

The whole scene on a matte — the default when the shape is the point.
```

#### `statement` — statement

The title rides an editorial band below the scene.

```markdown
<!-- @meta{scene, class=statement} -->

## statement rides the title below the scene.

<svg viewBox="0 0 360 200" xmlns="http://www.w3.org/2000/svg"><ellipse cx="180" cy="100" rx="120" ry="46" fill="none" stroke="var(--cat-2-edge)" stroke-width="12"/><polygon points="180,42 224,128 136,128" fill="var(--accent)"/><circle cx="300" cy="100" r="15" fill="var(--cat-4-edge)"/></svg>

The still sits on a matte stage; the title rides an editorial band beneath it.
```

#### `mirror` — mirror

The scene lands on the left.

```markdown
<!-- @meta{scene, class=mirror} -->

## mirror lands the scene on the left.

<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg"><ellipse cx="120" cy="80" rx="82" ry="30" fill="none" stroke="var(--cat-2-edge)" stroke-width="9"/><polygon points="120,42 152,96 88,96" fill="var(--accent)"/><circle cx="202" cy="80" r="11" fill="var(--cat-4-edge)"/><rect x="76" y="112" width="88" height="11" rx="3" fill="var(--text-muted)"/></svg>

Scene anchors from the left; the text leads from the right.
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`image`](#image) — the visual is a still photo or screenshot, not an animated scene
- [`diagram`](#diagram) — a static Mermaid graph says it — no order or depth that needs motion
- [`video`](#video) — the motion is recorded footage with a provider, not a fabricated vector scene

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/imagery/scene>


## video

> A video as a static, PDF-safe embed: a poster that links to the clip, a play badge, the provider's name, and a scannable QR to the same URL — never a live iframe.

**Function** imagery · **Form** canvas · **Substance** prose

**Tags** `visual` · `showcase` · `pitch`

Use to put a YouTube / Vimeo / TikTok / Instagram video on a slide. Because the deck renders to a static PDF (and the engine bars iframes), a `video` slide shows a POSTER with a play badge + provider label — the poster is a clickable link in the HTML/PDF — and, when you add the `qr` modifier, a scannable code the room can scan to watch. Two compositions: `companion` (a claim leads on the left, the clip proves it on the right) and `gallery` (a contained, matted exhibit). Author the clip as one `@video{"https://…", title="…", poster=…}` record on a line of its own (the video plugin draws it); the provider is auto-detected.

### Agent contract

**By venue** no count budget. The poster fills its box and scales, so no element count marks where it stops fitting.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `## ` heading | no | Optional heading — the so-what of the clip, not 'Video'. |
| `video` | a `@video…` line | yes | The clip, written as a `@video{"https://…"}` record on a line of its own. The video plugin draws the poster, play badge and provider label from that record; the layout adds the QR on a `qr` slide. |
| `caption` | a paragraph | no | Optional: the record's `title="…"`, shown under the poster. |

#### Variant decision rule

- **default (no modifier).** A standalone video callout with no strong claim beside it — poster plus meta column, the simplest look.
- **`companion`.** A specific claim leads the slide and the clip proves it — text and poster split left/right.
- **`gallery`.** The video is more exhibit than pitch — contained on a matte the way a diagram or screenshot would be. The provider's badge sits on the matte's lower edge, so it stays with the frame when the poster is portrait or square (TikTok and Instagram thumbnails usually are).
- **`qr`.** The room should be able to open the clip on their own phones — combines with any other variant to add a scannable code beside the poster.

#### Common mistakes

- **The clip is still a bare bullet, with `caption` and `poster` bullets beside it.** The bullet form is gone: the address comes only from your own `@video{…}` record, never from slide text. `lattice lint --fix` rewrites the bullets into the record (`video-bullet`).
- **Writing a second `@video{…}` expecting a second clip or a contact-sheet grid.** The layout seats one clip; the first record on the slide is the one it lays out, and the second is drawn below it and runs off the slide. `lattice lint` says so (`video-extra-record`); give each clip its own slide.
- **Reaching for the `video` slide just to show a clip inside other content.** A `@video{…}` record draws its poster on any slide, with the same frames, finishes and sizes as a picture. Use the `video` slide when the clip IS the slide: it seats the clip beside its heading and adds the `qr` code.
- **The address holds `=` or `,` unquoted (`@video{https://youtu.be/x?t=90}`).** Quote it: `@video{"https://youtu.be/x?t=90"}`. Segno names the fix.

### When to use

- **A clip makes the point better than a screenshot.** A product walkthrough, a customer testimonial, a demo reel — anywhere motion carries the argument. The slide shows a clean poster; the room scans the QR (or clicks it in the HTML/PDF) to watch.
- **The URL is all you have to write.** Write the YouTube / Vimeo / TikTok / Instagram link in one `@video{…}` record; the provider is detected and the QR is generated for you. Add `poster=…` only when you want a specific still (required for Instagram, whose thumbnails aren't fetchable).
- **Closing / hand-off slides.** A 'watch the full demo' or 'see the launch film' send-off pairs a poster with a scannable code the audience takes with them — the same pattern as the QR closing/divider variants.

### When NOT to use

- **Expecting it to autoplay in the PDF.** A PDF is paper — it can't play video, and the engine bars iframes for security. `video` is a poster + scannable link by design. If you need in-app playback, that's a separate interactive surface, not a boardroom deck.
- **A wall of caption.** The caption is one line — 'Scan to watch', a title, a runtime. If you're writing a paragraph about the video, put it in a `content` slide and drop the clip in as a supporting `video`.
- **A key insight AND a caption on qr, gallery or companion qr.** The poster shrinks to make room for a caption, so on `video` and `companion` both beats fit. The QR column and the gallery placard cannot give: with both beats `qr` fits under `claim-quiet`, `gallery` under `claim-hero`, and `companion qr` does not fit at all. The export says so and names the claim. Keep one beat there.
- **Instagram with no poster.** Instagram's public thumbnails aren't fetchable, so an Instagram `video` with no `poster=` word falls back to a plain placeholder tile. Author a `poster` for a real still.

### Authoring

```markdown
<!-- @meta{video, class=companion} -->

## Watch the 90-second product tour.

One screen, one story — the fastest way to see the product work.

`@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ", title="A guided walkthrough"}`
```

### Variants (component-specific)

#### `companion` — companion

The player beside the claim it proves.

```markdown
<!-- @meta{video, class=companion} -->

## companion seats the player beside its pitch.

Ninety seconds, unscripted: signup to a published deck without touching support.

`@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ", title="Ree A., Head of Ops at Northwind", poster="sample:video-poster.svg"}`
```

#### `gallery` — gallery

A contained, matted exhibit.

```markdown
<!-- @meta{video, class=gallery} -->

## gallery mats the player like an exhibit.

`@video{"https://vimeo.com/1084537", title="The reference onboarding walkthrough, contained on its matte.", poster="sample:video-poster.svg"}`
```

#### `qr` — qr

Adds a scannable code; combines with any look.

```markdown
<!-- @meta{video, class=companion qr} -->

## qr hands the video to the room’s phones.

The full 90-second tour — scan to open it on your phone.

`@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ", title="Scan to watch", poster="sample:video-poster.svg"}`
```

### Media inside

The `video` slide seats one clip beside its heading (`companion`), under it (the default) or on a matte (`gallery`), and on a `qr` slide adds a code of the watch address beside it. The clip keeps its own size, frame, finish and tone. A `@video{…}` record sits in the layout's flow and sizes itself.

| Setting | Here |
|---|---|
| size (`sm` `md` `lg`) | the record's word, inside the box the layout gives it |
| frame | the record's word |
| finish | the record's word |
| tone | the record's word |
| `show=` (the words on the slide) | `show=title` unless the record says otherwise |

The words themselves (the address, `title`, `description`) are always the author's: a layout may hide or restyle them, never change them. Hidden words still reach a screen reader, the tooltip, the print notes and narration. Design: `engineering/decisions/2026-10-16-media-plugins.md` §4.7.

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

On this layout, modifiers that style the **heading** and **table** have no effect: measured by `npm run check:modifier-effects` (`lib/core/modifier-effects.generated.json`).

### Related components

- [`image`](#image) — the visual is a still photo or screenshot, not a video
- `closing` — the send-off is a call to action with a QR, not a specific clip
- [`diagram`](#diagram) — the motion you want is an animated process — a Mermaid diagram may say it statically

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/imagery/video>


## diagram

> Mermaid diagram as the slide's centerpiece.

**Function** evidence · **Form** canvas · **Substance** graph

**Drawn with** `svg` — The mermaid plugin draws the fenced block to `<svg>` downstream — its bake (a headless render worker) on the CLI, mermaid.js in a live preview — so the engine emits a code fence and the exported artifact carries a real drawing. Node labels ride inside `<foreignObject>`, so they wrap like HTML text and export with the figure. Deck `motion: on` animates the diagram like a chart: containers, then boxes, then the arrows between them, then the words (twelve families; `engineering/mermaid.md` § Motion).

**Tags** `flowchart` · `org-chart` · `sequence` · `process`

Use for relational or topological visuals — flowcharts, sequence diagrams, state machines, ER diagrams. The diagram should occupy at least half the slide.

### Agent contract

**By venue** no count budget. Mermaid scales the whole diagram to its box, so no node count marks where it stops fitting.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading framing what the diagram shows. |
| `subtitle` | a line of `inline code` | no | Optional eyebrow caption. |
| `mermaid` | a fenced code block tagged `mermaid` | yes | Fenced ```mermaid block, pre-rendered to SVG at build time. |

#### Common mistakes

- **Eyebrow written as plain or bold text instead of inline code.** The `subtitle` slot (an eyebrow caption despite its name) matches a `p > code` paragraph — wrap it in backticks; plain or bold text doesn't map to the slot and just renders as an unstyled stray line.
- **Expecting the paragraph after the diagram to sit under the slide as a note.** It is the figure's caption, drawn under the diagram (`coda.caption`); a `> …` key insight stays the slide's panel. Keep the caption to one line.

### When to use

- **Relational structure is the message.** Flowcharts, sequence diagrams, state machines, ER diagrams, journey maps. The relationships between nodes carry meaning the audience needs to see at a glance.
- **Diagram occupies at least half the canvas.** If the heading and prose dominate and the diagram is a sidebar, it is a content slide that happens to have a diagram. Reach for diagram when the graph IS the slide.
- **Palette tokens render automatically.** Mermaid blocks are pre-rendered to SVG with palette tokens injected via `%%{init}%%`. Don't hand-set colors — the diagram inherits the active theme so dark / accent variants work without re-authoring.

### When NOT to use

- **Tabular data on axes.** Quantitative datapoints across two axes are not flowchart material. Use quadrant, radar, progress, piechart, or timeline-list — the series-substance components are designed for plotted data.
- **Twenty-node spaghetti.** Past a dozen nodes the diagram stops being scannable. Split into two slides, hide leaf nodes behind a summary node, or move to a multi-page diagram-doc reference.
- **Inline color overrides.** Hand-set node colors break the theme contract. Let palette tokens drive everything; if you need to highlight one node, use mermaid's `class` mechanism so the highlight survives theme remapping.

### Authoring

```markdown
<!-- @meta{diagram} -->

## How signals move from input to decision.

```mermaid
flowchart LR
  A[Input] --> B[Process]
  B --> C{Decision}
  C -->|yes| D[Path A]
  C -->|no| E[Path B]
```
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Diagram heading.                       │
│                                         │
│       ┌────┐    ┌────┐    ┌────┐        │
│       │ A  │ →  │ B  │ →  │ C  │        │
│       └────┘    └────┘    └────┘        │
│                                         │
│        (Mermaid rendered as SVG)        │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`code`](#code) — the implementation, not the topology, is the argument
- `quadrant` — items positioned by two numeric attributes
- `radar` — options rated across several criteria
- `timeline-list` — the graph is a sequence in time, not a topology
- `content` — the diagram is one element in a prose slide

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/diagram/diagram>


## math

> Boardroom-quality math layouts for mathematicians, quants, ML researchers, physicists, statisticians, and economists. Rendered equations with persona-appropriate surround.

**Function** evidence · **Form** canvas · **Substance** prose

**Tags** `formula` · `assessment` · `reference`

Use when the slide IS the equation. `$$…$$` renders as a centered display block and `$…$` inline. Variants surround the math with the structure each persona expects: hero + legend (feature), step + justification (derivation), Definition/Theorem/Proof cards (theorem), side-by-side comparison (compare), equation + plot (canvas), matrix + properties (matrix), estimate ± uncertainty + interpretation (stats).

### Agent contract

**By venue** (`venue:`, ~6 words each) it holds laptop ~7 · huddle ~6 · conference ~3 · hall ~2 lines. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `eyebrow` | a line of `inline code` | no | Optional inline-code rubric above the heading (e.g. `Linear regression · OLS`). Authored as an inline-code paragraph, not a heading, so it stays lint-safe (no heading-order violation). |
| `heading` | a `## ` heading | yes | One-sentence framing of what the math establishes. |
| `equation` | a `$$` equation or a fenced code block tagged `math` | yes | Display equation wrapped in `$$…$$` or a ```math fence (the same equation). Renders centered. |
| `legend` | a list | no | 'where:' legend. Each li introduces an `$x$` symbol followed by its definition. |
| `legendValue` | a list nested 1 level under an item | no | `math matrix`: a legend row's value, nested under its label (`- shape` then `  - $n \times p$`). It runs beside the label in the value column. |

Under a variant, a slot changes shape:

- `derivation`: `equation` is written as a table or a `$$` equation.
- `theorem`: `equation` is written as a `>` blockquote.

#### Variant decision rule

- **default (no modifier).** Same as `feature` (the bare layout defaults to it) — a single hero equation with a "where:" legend. With no legend (no list beside the equation) the equation takes the whole stage, centered, with no divider; the universal alignment modifiers move it (`align-left`/`align-center`/`align-right` sideways, `align-top`/`align-middle`/`align-bottom` vertically, on one slide or deck-wide through `class:`). As everywhere, naming one axis puts the other back at the universal default (top-left), so name both to place it. Add a legend and the split returns.
- **`feature`.** Explicit synonym for the default layout — one closed-form expression, legend to the side.
- **`derivation`.** The argument is a multi-step chain (2-4 steps), each needing its own justification — a proof or derivation, not a single closed form.
- **`theorem`.** Formal Definition/Theorem/Proof exposition for a pure-math audience stating and proving a claim.
- **`compare`.** Two or three competing formulations side by side (e.g. frequentist vs Bayesian estimators) — the contrast between approaches is the point.
- **`canvas`.** The equation needs a paired visual — a function plot or diagram — typically for ML/quant audiences illustrating a curve or transformation.
- **`matrix`.** Linear-algebra-heavy content — a matrix or block structure that needs its own properties/dimensions legend alongside it.
- **`stats`.** The headline is a point estimate with uncertainty (CI, p-value, n) rather than a bare closed-form equation.
- **`decompose`.** A factorization — a matrix laid out as a sequence of matrices (e.g. LU, SVD) — a compound of `matrix`, not a single hero matrix.

#### Common mistakes

- **Eyebrow written as plain or bold text instead of inline code.** The eyebrow matches `p:has(> code:only-child):has(+ h2)` (the shared before-heading rule) — wrap it in backticks and keep it as the section's first child, immediately before the `## heading`; unwrapped it's just a plain paragraph with no eyebrow styling.
- **Legend items lead with plain text instead of the rendered symbol, e.g. "beta hat — OLS coefficient" instead of the symbol wrapped in `$...$`.** Each legend `li` should lead with the symbol exactly as it appears in the display equation, wrapped in `$...$` (e.g. `$\hat\beta$` — OLS coefficient) — plain text doesn't render as math and breaks the visual match between the equation and its legend.
- **Assuming a math slide stays whole at portrait, story or mobile. It does not: since #2136 `math` splits on its rendered STRUCTURE, so a hero equation with a five-symbol legend becomes a cover plus one legend page per symbol, and a `theorem` becomes one card per page.** Author for the SEAM the variant has. bare/`feature`/`matrix`/`decompose` paginate their legend with the equation repeating above every page, and `derivation` paginates its rows with the table header repeating — so each legend item and each step must read on its own. `theorem` and `compare` get one card or one column per page, so a card that only makes sense beside its neighbor will not. `stats` and `canvas` are fixed scaffolds and keep the whole slide. 16:9 is untouched; the split has never applied there. A run's pages carry a forward pointer naming the next one, read from the member's title — a member that leads with an equation is named by the prose beside it, so give a legend symbol a real description (`- $\sigma$ — the logistic link`) rather than leaving it bare. A block written BETWEEN two members rides the page of the member it FOLLOWS, so a sentence meant to introduce the next card will sit under the previous one; a block written BEFORE the first member is framing and repeats on every page. And a member whose math does not TYPESET is named by the prose beside it rather than by its broken source, so give one a description.

### When to use

- **The equation IS the argument.** When a single closed-form expression, identity, or estimator carries the slide. The typesetter renders it; Lattice gives it the room. For surrounding prose with one inline `$x$`, use content.
- **Pick the variant from the persona.** Quants reach for feature and stats. ML researchers reach for canvas (equation + plot). Pure mathematicians reach for theorem and derivation. Linear-algebra-heavy work reaches for matrix. The base layout works for everyone.
- **Legend, not footnotes.** The `where:` list under the equation defines every symbol introduced. The audience should never have to scroll back to remember what $\hat\beta$ or $X$ stands for.

### When NOT to use

- **Two display equations in the base layout.** The base layout holds one hero equation. Use `math compare` side by side, or `math derivation` for a chain.
- **Symbols without a legend.** Three undefined symbols make a puzzle, not a claim. Give every non-trivial symbol a legend entry, or keep the equation simple enough to know cold.
- **ASCII math instead of real math markup.** Plain text like `beta_hat = (X'X)^-1 X'y` bypasses the renderer. Wrap math in `$$…$$` (display) or `$…$` (inline).

### Authoring

```markdown
<!-- @meta{math} -->

`Eyebrow · context`

## One-sentence framing of what the equation establishes.

$$ y = f(x) $$

- $y$ — what we predict
- $x$ — input variable
- $f$ — the relation under study
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Equation heading.                      │
│                                         │
│  E = m c²    │  WHERE                   │
│              │  E = energy              │
│              │  m = mass                │
│              │  c = speed of light      │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

### Variants (component-specific)

#### `feature` — feature

Alias for the base layout: a hero equation with a named legend.

```markdown
<!-- @meta{math, class=feature} -->

`Logistic regression · MLE`

## feature crowns the equation full-canvas.

$$ \ell(\beta) = \sum_{i=1}^{n} \left[ y_i \log \sigma(x_i^\top \beta) + (1 - y_i) \log\bigl(1 - \sigma(x_i^\top \beta)\bigr) \right] $$

- $\ell$ — log-likelihood, concave in $\beta$
- $\sigma$ — logistic link, $\sigma(z) = 1/(1+e^{-z})$
- $y_i$ — observed label, $\in \{0,1\}$
- $x_i$ — feature vector for observation $i$
```

#### `derivation` — derivation

A proof chain in two columns — the step left, its warrant right.

```markdown
<!-- @meta{math, class=derivation} -->

## derivation walks the steps line by line.

| Step                                                     | Justification             |
| -------------------------------------------------------- | ------------------------- |
| $f(x+h) = f(x) + f'(x)\,h + O(h^2)$                      | Taylor expansion, $n = 2$ |
| $f(x+h) - f(x) = f'(x)\,h + O(h^2)$                      | subtract $f(x)$           |
| $\dfrac{f(x+h)-f(x)}{h} = f'(x) + O(h)$                  | divide by $h \neq 0$      |
| $\displaystyle\lim_{h\to 0} \dfrac{f(x+h)-f(x)}{h} = f'(x)$ | take the limit            |
```

#### `theorem` — theorem

Definition, Theorem and Proof as stacked color-coded cards.

```markdown
<!-- @meta{math, class=theorem} -->

## theorem boxes the statement and its proof.

> ### Definition.
>
> A function $f : [a,b] \to \mathbb{R}$ is *continuous* on $[a,b]$ if $\lim_{x\to c} f(x) = f(c)$ for every $c \in [a,b]$.

> ### Theorem.
>
> Let $f$ be continuous on $[a,b]$ and let $y$ lie strictly between $f(a)$ and $f(b)$. Then there exists $c \in (a,b)$ with $f(c) = y$.

> ### Proof.
>
> Set $S = \{x \in [a,b] : f(x) < y\}$. $S$ is non-empty and bounded; let $c = \sup S$. Continuity at $c$ forces $f(c) = y$. $\square$
```

#### `compare` — compare

Two or three equations side by side, each under its own label.

```markdown
<!-- @meta{math, class=compare} -->

## compare sets two formulations side by side.

### Frequentist

$$ \hat\theta_{\text{MLE}} = \arg\max_\theta\, p(y \mid \theta) $$

Maximizes the likelihood — no prior. Uncertainty quantified by the sampling distribution of $\hat\theta$ across hypothetical repeats.

### Bayesian

$$ \hat\theta_{\text{MAP}} = \arg\max_\theta\, p(\theta \mid y) $$

Maximizes the posterior — conditions on the prior $p(\theta)$. Uncertainty is the posterior itself, no repeated sampling required.
```

#### `canvas` — canvas

A hero equation beside a `functionplot` graph of its shape.

```markdown
<!-- @meta{math, class=canvas} -->

## canvas gives a long derivation the room.

$$ \sigma(x) = \dfrac{1}{1 + e^{-x}} $$

Maps $\mathbb{R} \to (0,1)$. $S$-shaped, $\sigma(0) = 0.5$, steepest slope at the origin.

```functionplot
{
  "data": [
    { "fn": "1 / (1 + exp(-x))" },
    { "fn": "tanh(x)" }
  ],
  "xAxis": { "domain": [-6, 6], "label": "x" },
  "yAxis": { "domain": [-1.1, 1.1], "label": "f(x)" },
  "grid": true
}
```
```

#### `matrix` — matrix

A matrix beside a legend of its shape, rank and what rows mean.

```markdown
<!-- @meta{math, class=matrix} -->

## matrix typesets the block structures.

$$
X = \begin{pmatrix}
1 & x_{11} & \cdots & x_{1p} \\
1 & x_{21} & \cdots & x_{2p} \\
\vdots & \vdots & \ddots & \vdots \\
1 & x_{n1} & \cdots & x_{np}
\end{pmatrix}
$$

- shape
  - $n \times (p+1)$
- rows
  - observations
- cols
  - intercept + $p$ features
- rank
  - full-rank for OLS to have a unique solution
- column 0
  - all-ones, absorbs the intercept
```

#### `stats` — stats

An estimate with its uncertainty, then a plain-language reading.

```markdown
<!-- @meta{math, class=stats} -->

## stats pairs the estimator with its variance.

$$ \hat\beta = 0.42 \pm 0.03 $$

> 95% CI: $[0.36,\; 0.48]$
> $p < 0.001 \quad\cdot\quad n = 1{,}204$

For every additional unit of exposure, the outcome rises by 0.42 SD — roughly an **8%** shift on the baseline. Effect size is the headline; the $p$-value just rules out chance.
```

#### `decompose` — decompose

A factorization as a sequence of matrices, each term named.

```markdown
<!-- @meta{math, class=matrix decompose} -->

## decompose colors the terms it names.

$$
\begin{pmatrix} 2 & 1 \\ 4 & 3 \end{pmatrix}
=
\begin{pmatrix} 1 & 0 \\ 2 & 1 \end{pmatrix}
\begin{pmatrix} 2 & 1 \\ 0 & 1 \end{pmatrix}
$$

- $A$
  - the original matrix being factorized
- $L$
  - lower-triangular, unit diagonal
- $U$
  - upper-triangular
- use
  - solve $Ax = b$ by forward then back substitution
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`code`](#code) — the implementation, not the equation, is the argument
- [`diagram`](#diagram) — the structure of the model, not its closed form
- `stats` — a row of statistical results without a single equation focus
- `content` — one inline equation inside a paragraph of prose

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/math/math>


## code

> Single fenced code block as the slide's centerpiece.

**Function** evidence · **Form** canvas · **Substance** prose

**Tags** `snippet` · `walkthrough` · `reference`

Use when the code IS the slide — an API snippet, a config example, a migration. For comparing two versions, use compare-code.

### Agent contract

**By venue** the pane holds laptop ~15 · huddle ~12 · conference ~9 · hall ~8 lines (laptop ~13 · huddle ~11 · conference ~8 · hall ~7 under an eyebrow). Ending in a `> …` callout: laptop ~11 · huddle ~9 · conference ~6 · hall ~5 (laptop ~10 · huddle ~8 · conference ~5 · hall ~4 under an eyebrow). Under a two-line heading: laptop ~13 · huddle ~11 · conference ~8 · hall ~6 (laptop ~12 · huddle ~9 · conference ~7 · hall ~5 under an eyebrow). Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading framing what the code shows. |
| `code` | a fenced code block | yes | Fenced code block — language tag drives syntax highlighting. |

#### Common mistakes

- **Fence tagged with the wrong language, e.g. ```js on a Python snippet.** Match the fence tag to the actual language exactly. The highlighter keys off the tag alone, not the code's content — a wrong tag mis-highlights every token.
- **Shebang, import block, or file-header boilerplate left in as padding before the interesting line.** Trim to the lines that carry the point — `whenToUse`/`stressDoc` put the hard wall at fourteen lines, MEASURED by rendering fences of increasing length and detecting the clip (438px pane, 28.67px line-height at landscape), not estimated. `code` declares no enforced capacity budget, so nothing gates this besides the clip itself. Cut scaffolding with `// ...` rather than spending the budget on it.

### When to use

- **The code is the argument.** When a single snippet answers the question on the slide — the shape of an API call, the surface of a config, the body of a migration. Authoring follows the snippet, not the other way around.
- **Language hint earns the highlight.** Always include the language tag on the fence (```js, ```python, ```sql). The highlighter only triggers when the language is named; without it the slide reads as undifferentiated mono.
- **Fourteen lines is the wall.** The pane holds fourteen lines at landscape and the block does not scroll, so a fifteenth is clipped rather than shrunk. Ten reads comfortably from the back row. Trim ruthlessly — keep imports out, elide bodies with `// ...`, and let the rest of the deck carry the surrounding context. (The number follows the type size: `code` reads at `--fs-body-compact`, one role above the deck's chrome. At `--fs-meta` the pane held sixteen. The step is not one ratio — it is +19.7% at landscape, +17.1% at square and +33.1% at portrait/reel, which is why the portrait budgets fall hardest.)

### When NOT to use

- **Comparing two versions.** If you need before/after, use compare-code — it gives both snippets parallel framing. code is for a single snippet doing one job.
- **Code-as-decoration.** A screenshot of an IDE or a snippet the audience cannot read defeats the layout. If the code is too long to legibly fit, the slide isn't a code slide — it's a content slide that talks about code.
- **No language hint.** A bare fence renders as undifferentiated mono. Always tag the language so the highlighter and the reviewer both know what they are looking at.

### Authoring

```markdown
<!-- @meta{code} -->

## What the new endpoint looks like.

```js
app.post('/api/v2/auth', async (req, res) => {
  const session = await issueSession(req.body);
  res.json({ session });
});
```
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Code block heading.                    │
│                                         │
│  ┌───────────────────────────────────┐  │
│  │ function example() {              │  │
│  │   return 'syntax highlighted';    │  │
│  │ }                                 │  │
│  └───────────────────────────────────┘  │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

### Related components

- [`compare-code`](#compare-code) — before/after snippet comparison
- [`diagram`](#diagram) — the architecture matters more than the code
- [`math`](#math) — the equation is the argument, not the implementation
- `content` — code is one piece of a longer prose explanation

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/code/code>


## compare-code

> Two fenced code blocks side-by-side, each with a label.

**Function** comparison · **Form** split · **Substance** structure

**Tags** `snippet` · `contrast` · `tradeoff`

Use to contrast a before/after refactor, two API styles, or two configurations. Each side gets an h3 label and one fenced block.

### Agent contract

**By venue** the pane holds laptop ~17 · huddle ~14 · conference ~10 · hall ~9 lines (laptop ~15 · huddle ~13 · conference ~9 · hall ~8 under an eyebrow). Ending in a `> …` callout: laptop ~13 · huddle ~11 · conference ~8 · hall ~6 (laptop ~12 · huddle ~9 · conference ~6 · hall ~5 under an eyebrow). Under a two-line heading: laptop ~15 · huddle ~12 · conference ~9 · hall ~7 (laptop ~14 · huddle ~11 · conference ~8 · hall ~6 under an eyebrow). Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

#### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading framing the comparison. |
| `left` | a fenced code block | yes | Left label (an inline-code-only paragraph, e.g. `` `Before` ``) and the code block right after it. |
| `right` | the second fenced code block | yes | Right label (an inline-code-only paragraph, e.g. `` `After` ``) and the code block right after it. |

#### Common mistakes

- **Using a markdown heading (`### Before`) for a column label instead of an inline-code paragraph.** The transform splits columns on `<p><code>` boundaries only — a heading isn't recognized at all, so both fenced blocks collapse into one lopsided column instead of two. Label each side with a backtick-wrapped paragraph (`` `Before` ``), matching the sample.
- **Omitting the second column's label.** The split happens at each label boundary — a missing second label leaves the second fenced block trailing inside the first column instead of starting a new one. Every side needs its own inline-code label.
- **Letting a fenced line run past the pane width.** It is clipped, not wrapped — the tail is cut at the pane edge. Keep fenced lines under ~55 characters so each source line renders whole and lines up with its counterpart across the gutter. Portrait and square decks DO wrap instead, because they stack the panes into one column where there is no pairing to preserve.

### When to use

- **Concrete code on both sides.** Both sides hold short, readable snippets — refactor before/after, two API styles, two configurations. The diff is the point of the slide.
- **Equal-length snippets.** Snippets render side-by-side. Wildly different lengths break the visual balance — trim aggressively or split into two slides.
- **Names the change.** The inline-code label on each side names what the reader is looking at (`` `Before` ``, `` `After` ``, `` `v1` ``, `` `v2` ``). Without labels the audience has to infer.

### When NOT to use

- **One side is prose.** If one column is code and the other is description, use a single fenced block with surrounding prose. compare-code is for code-versus-code.
- **Snippets longer than 14 lines.** The text shrinks below readability past 14 lines per side. Split into two slides or extract the key delta into a smaller diff.
- **Three-way comparison.** compare-code is binary. For three configurations or three implementations, use prose with successive fenced blocks or a `table`.
- **Lines wider than the pane.** A landscape half-pane fits about 57 characters and does not wrap, so a longer line is clipped. Trim it, or use a full-width `code` slide.

### Authoring

```markdown
<!-- @meta{compare-code} -->

## Heading framing the comparison.

`Before`

```js
function before() {
  return 'old';
}
```

`After`

```js
function after() {
  return 'new';
}
```
```

### Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Code comparison heading.               │
│                                         │
│  ┌──────────────┐     ┌──────────────┐  │
│  │ // before    │     │ // after     │  │
│  │ foo();       │     │ bar();       │  │
│  │ baz();       │     │ qux();       │  │
│  └──────────────┘     └──────────────┘  │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

### Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

On this layout, modifiers that style the **heading** have no effect: measured by `npm run check:modifier-effects` (`lib/core/modifier-effects.generated.json`).

### Related components

- `compare-prose` — the change is state, not code
- `redline` — the comparison is prose-versus-prose
- `redline` — the change is in verbatim text or legal language
- `table` — three or more variants on shared dimensions

### Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/code/compare-code>


