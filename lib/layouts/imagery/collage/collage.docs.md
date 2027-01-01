# collage

> Four to six photos of any shape packed edge to edge into a mood board, with the usual eyebrow, title, subtitle and description beside them.

**Purpose** imagery · **Frame** canvas · **Content** structure

**Tags** `visual` · `showcase` · `pitch` · `masonry` · `mood-board`

Use when several photographs make the argument together: a product line, a site, a collection. You list the photos; the layout reads each photo's shape and packs them with no cropping, so a tall portrait, a square and a panorama share one frame. Every photo is a rectangle of its own shape with flush edges. The packer picks the order that fits best; add `ordered` to keep the order you wrote. Live surfaces add hover focus, and a click or tap (Enter or Space on a focused photo) enlarges a photo with its alt text as the caption; Arrow keys, Home, End, a swipe or the two arrow buttons step to the other photos, and a pinch, ctrl and wheel, or the plus and minus keys zoom the open photo; Escape, a click away or the close button puts it back. The exported HTML player enlarges photos too; a PDF is a clean static collage. Narration reads the description and then names each photo by its alt text, one sentence apiece, and the Present Guide's pointer lands on the photo as it is named. The article view lists every photo in written order.

## Agent contract

**By venue** (`venue:`) its description holds laptop ~52 · huddle ~36 · conference ~30 · hall ~20 words on a wide canvas. On a square canvas: laptop ~144 · huddle ~108 · conference ~80 · hall ~46. On a tall canvas: laptop ~54 · huddle ~38 · conference ~28 · hall ~15. On a strip canvas: laptop ~120 · huddle ~88 · conference ~68 · hall ~46. A 0 means that register has no room for its prose at that venue. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `feybon lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured on the real slide by growing that slot until the page clips (`tools/calibrate-venue-prose.js`); `feybon lint` reads the same numbers.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `eyebrow` | a line of `inline code` | no | Optional kicker above the title, a short label in backticks. |
| `title` | a `## ` heading | no | Optional title. A claim earns its place; a bare label does not. |
| `subtitle` | a line of `inline code` | no | Optional line under the title, in backticks. |
| `description` | a paragraph | no | Optional description paragraph, written after the title and subtitle and before the photos. It is the slide's only caption and prints in every export. |
| `photos` | an image (`![alt](src)`) | yes | One list item per photo, written as `- ![Alt text](path.jpg)`. Four to six photos. The alt text is the screen-reader label and the label in the enlarged view; it is not drawn on the tile. A trailing code span sets hints for that photo: `hero` (largest tile), one of `top` `bottom` `left` `right` `center` (which part stays in view if it is cropped), and a ratio such as `3:2` for a remote image the build cannot measure. Separate hints with commas. An unknown word voids the whole span: nothing in it applies, nothing is drawn for it, and lint names the word. |

### Common mistakes

- **Writing the photos as `![bg](path)` background images.** `collage` reads inline photos in a list, one per bullet: `- ![Alt](path.jpg)`. Marp's `bg` keyword is retired: it draws an ordinary picture.
- **Nesting a caption under each photo.** A collage has no per-photo captions. Write one description paragraph after the title and subtitle.
- **Writing hints that are not on the hint list, such as `big` or `centre`.** An unknown word voids the whole span: nothing in it applies and nothing is drawn for it. Lint names the word. The words are `hero`, `top`, `bottom`, `left`, `right`, `center` and a ratio like `3:2`.

## When to use

- **Several photos argue together.** A product line, a site walk, a collection, a before-and-after set. If one photo carries the slide, use `image`.
- **Your photos come in mixed shapes.** Phone portraits, square product shots and wide landscapes can share one slide. The layout reads each shape and gives every photo a tile of its own shape, so nothing is cropped by default. Photos within 1% of the same shape share one tile shape, so a photo a pixel off never moves the others.
- **You want the order to be the packer's call, or yours.** The default lets the packer reorder photos for the tightest fit. Add `ordered` when the sequence matters, such as a process shot left to right.

## When NOT to use

- **More than six photos.** Past six, tiles get too small to read from the back of the room, and the layout falls back to a plain even grid. Split the photos across two collage slides.
- **Photos used as decoration.** A collage of generic stock images fills space and says nothing. Use photos the audience should look at.
- **Captions on every photo.** There are no per-photo captions. Say what the photos show once, in the description paragraph, and let the alt text carry the rest.

## Authoring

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

## Variants (layout-specific)

### `ordered` — ordered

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

### `fill` — fill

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

### `above` — above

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

### `bleed` — bleed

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

### `mirror` — mirror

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

## Media inside

A collage packs each picture in its list as a flush tile of its own shape, with no frame and no visible words; narration names each tile by its title. A `@image{…}` record becomes one of the tiles the layout packs.

| Setting | Here |
|---|---|
| size (`sm` `md` `lg`) | decided by the layout; the record's word is ignored |
| frame | decided by the layout; the record's word is ignored |
| finish | decided by the layout; the record's word is ignored |
| tone | decided by the layout; the record's word is ignored |
| `show=` (the words on the slide) | `show=none`, whatever the record says |

The words themselves (the address, `title`, `description`) are always the author's: a layout may hide or restyle them, never change them. Hidden words still reach a screen reader, the tooltip, the print notes and narration. Design: `engineering/decisions/2026-10-16-media-plugins.md` §4.7.

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this layout's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related layouts

- [`image`](../../imagery/image/image.docs.md) — one photo carries the slide
- [`logo-wall`](../../inventory/logo-wall/logo-wall.docs.md) — the pictures are brand marks, not photographs
- [`content`](../../statement/content/content.docs.md) — the slide is mostly prose with one inline visual

## Demo deck

See [collage.gallery.light.pdf](./collage.gallery.light.pdf) for rendered examples of every variant.
