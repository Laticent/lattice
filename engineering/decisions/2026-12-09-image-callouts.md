---
status: in-progress
summary: >
  `@callout` learns to pin a note to a spot on a picture, through a new zero-dependency library, Cartiglio.
  `for=` takes an 8×8 cell (`C3`), a span of cells (`C3-E4`) or one of nine named points (`top-left` …
  `bottom-right`, short forms `TL` … `BR`); `x=62, y=38` (and `x=48-99, y=28-74`) is the percentage long form,
  spelled by the house notation this note also writes down. Positions are in the picture's own space, so a crop
  can hide a callout (reported) and the callouts steer the crop. The label style follows the composition: leader,
  chip, or pin + key. `snap` fits a ring to the subject's edges.
builds-on:
  - 2026-10-20-callout-placement.md
  - 2026-10-16-media-plugins.md
---

# Callouts on images

**2026-12-09.** Status: in progress. The owner's rulings are in § 2; the look in § 5 is locked. The notation
audit is § 8, the library § 9.

## 1. The ask

The `image` component cannot point at anything in its picture. The owner asked for callouts on images,
reusing `@callout`: divide the picture into an 8×8 grid and name a cell, plus coarse named points. The
pictures range from screenshots (the getting-started guide) to scenery, a person's face and an object. The
callout and its label must look refined on all of them.

## 2. The owner's rulings (2026-12-09)

| # | Question | Ruling |
|---|---|---|
| 1 | How a callout names a spot | All four forms: grid cell, span of cells, named point, percentage. (Spelled per ruling 6.) |
| 2 | Named points | Nine, in the `image-card-*` words: `top-left`, `top`, `top-right`, `left`, `center`, `right`, `bottom-left`, `bottom`, `bottom-right`. `TL` `TC` `TR` `L` `C` `R` `BL` `BC` `BR` are accepted as short forms. |
| 3 | Label style | Picked from the composition; the author can override it. |
| 4 | Next step | This note and a mockup sheet before any engine work. |
| 5 | The mockups | Build it as locked. |
| 6 | Percentage spelling | Audit the house notation first (§ 8), then follow it: `x=62, y=38`, ranges with `-`. |
| 7 | Span rings | Both: a plain rectangle by default, `snap` fits it to the subject. |
| 8 | Write the notation down | Yes, in `engineering/house-style.md` § Notation; the two drifts go to `followups.d/`. |
| 9 | Where it lives | A library, `@laticent/cartiglio`, with its own docs page; Lattice is its first user. |
| 10 | Shape | One branch, one PR, one commit per slice, as Cenno shipped. |

## 3. The author's contract

The callout is the same `@callout{…}` line. On a slide whose figure is a picture, each entry reads through its own
Segno slot, `picture-callout` (`lib/core/segno-slots.js`), not the charts' `legend-entry`: a picture's target is a
spot, and `x=` and `y=` must stay errors on a chart.

```markdown
<!-- @meta{image, class=gallery} -->

## Three controls run the whole Studio.

![The Lattice Studio, writing a deck](studio.png)

`@callout{[{Compose or Source, x=5.5, y=8.5}, {Present, x=83.5, y=3}, {The live preview, for=E3-H6, detail="Every keystroke redraws the slide."}]}`
```

| `for=` | Meaning |
|---|---|
| `C3` | Grid cell: columns `A`–`H` left to right, rows `1`–`8` top to bottom. The marker sits at the cell's center. |
| `C3-E4` | Span: the rectangle from the first cell through the second. Draws a rounded ring around the region. |
| `top-left` … `bottom-right` (or `TL` … `BR`) | Named point: the center of one ninth of the picture. |
| `x=62, y=38` | Point by percentage of width and of height: two words, bare numbers, like `row=`/`col=` and `nimbus=40`. Decimals are allowed. |
| `x=47.5-98.6, y=28-74` | Region by percentages, each a range. A screenshot needs this one (§ 5, finding 1). |

Matching is case-blind, like every `for=`. A `for=` that names no spot (`J9`, `x=120`) is not drawn, and
the figure's description lists it under "Not drawn".

New words in the callout record, for pictures only:

- `style=leader`, `style=chip`, `style=pin`: overrides the style the composition picks (§ 4).
- `spotlight`: dims the picture except this callout's region (`dim=slide` on the record dims the whole slide). Several may be marked; each is lit (owner, 2026-12-12).
- `snap`: fits a span's ring to the subject's edges, read from the pixels. The ring never grows past the span
  the author wrote, and a snap that finds no edge keeps the rectangle and the export says so (lint has no pixels to read).

## 4. The design

### 4.1 Positions belong to the picture

`for=` is resolved in the picture's own coordinates, then mapped through the composition's fit (`cover`
with its `focus=`, or `contain`) to the slide. Two consequences:

1. **A crop can hide a callout.** A callout whose spot falls outside the visible part is not drawn, and its
   label is hidden with it. Only the page knows the crop, so `lattice lint` cannot name it; the placer reports
   it (`dropped` in Cartiglio's layout), for the Studio's ring.
2. **Callouts steer the crop.** With no `focus=`, the crop keeps the smallest box that holds every callout in
   view. An explicit `focus=` wins, and rule 1 reports what it hides.

### 4.2 The marker

One mark per callout, drawn so it reads on any photo and never hides what it names.

**Amended 2026-12-11 (the owner's markers).** The first build drew a point as a ring with a filled center dot, and
the dot and the ring's halo hid a small control under its own mark (followup 4006-p2). The owner asked for a choice
of markers, an opacity and a color. `mark=`, `opacity=` and `color=` go on one callout or on the record, where they
are the default for every callout that names none; the callout's own word wins.

| `mark=` | On a span | On a point (r is 3% of the box's shorter side, 12 to 28px) |
|---|---|---|
| `box` (a span's default) | a rounded frame, its stroke inside the region's edge | a square of side 2r around the spot |
| `ring` (a point's default) | the ellipse inscribed in the region | a circle of radius r, **no center dot** |
| `brackets` | four viewfinder corners, sides open; each arm 22% of the shorter side, 6 to 40px | the same, around the 2r square |
| `underline` | one stroke 5px under the region's bottom edge, its width | 2r wide, under the spot |
| `dot` | a small solid dot at the region's center | a dot on the spot: the one mark that covers it |

- **The spot stays in view.** Every mark but `dot` keeps its ink at least r from a point's spot
  (`test/integration/export/picture-callouts-marks.test.js` reads the pixels).
- **A line leaves the mark's edge, on the side facing its label, and never crosses the target.** A leader's run over
  the picture is level, so it leaves where a level line clears the target: a frame's or brackets' facing side at the
  label's height, a ring's widest point, an underline's end, a dot's rim. A chip's tie leaves the edge point nearest
  the chip, and a candidate whose tie would cross the target is refused (Cartiglio `edgeNearest`, `crosses`). A dot
  marks the middle of what it names, so its line alone ends inside it.
- **`opacity=`** is a whole percent, 10 to 100, as in `image-card-65`. It fades the mark and its line as one layer
  (an SVG group's `opacity`); labels, chips and badges stay opaque.
- **`color=`** is `accent` (also `primary`; the default) or `cat-1` to `cat-12`. It paints the mark, its line (the
  leader over and beside the picture, a chip's tie) and its number badge. The primary is `--accent` with
  `--on-accent` digits. A categorical color is the strong solid `--cat-N` with `--on-cat` digits: the tier made to
  carry a line or a box under white ink in both modes. The `-edge` tier is not used: it flips to a pale tint on a
  dark canvas, and a photograph does not flip with the canvas. Each stroke keeps its halo, now the color's own ink
  at 85% (`--on-accent` or `--on-cat`), so a colored mark stands off a busy photo.

The first build's rules, as amended:

- **A point** is a ring; **a span** is a rounded rectangle, unless `mark=` says otherwise.
- **Two strokes**: a thin ink stroke over a wider, translucent halo of the opposite lightness. Light ink
  goes on a dark area and dark ink on a light one. Each mark's ink is picked from the picture's brightness under
  it, per callout, not per slide. The CLI reads the file through the deck's confiner and draws it small in a
  scratch page before the export page loads, the read a `bleed` slide's ink already makes
  (`lib/export/picture-callouts-stamp.js`); the runtime draws it into a canvas (`lib/transformers/picture-callouts.js`).
  A picture whose pixels cannot be read gets light ink over a dark halo, which reads on either.
- **The number** rides on a badge in the callout's color (`--accent` with `--on-accent` digits by default), set
  on the ring's edge (a point), the frame's top-right corner, an underline's end or beside a dot. It never sits on
  the subject.
- **Ink, amended:** the light or dark pick from the pixels still chooses Cartiglio's ink for a host that sets no
  tone. Lattice always sets one, so its marks draw in the callout's color over that color's halo.

Charts give each callout its own shape and color. A picture already has every color in it, so its markers
are told apart by number, and the label repeats the number.

### 4.3 Three label styles, picked from the composition

| Style | Look | Picked for |
|---|---|---|
| **Leader** | A hairline from the marker to a label in the margin, ending in a small dot. Labels sit on the side nearest their marker, level with it where they can. | `gallery`, `clean`, `split`: compositions with margin |
| **Chip** | A frosted pill on the picture (`--bg` at 84%, blurred), number badge first, with a short tie line to the marker. | `full-bleed`, `statement` |
| **Pin + key** | Markers on the picture; the notes under or beside it as a numbered list, as on charts. | Portraits, more than 5 callouts, or a leader that would run too far |

Rules that hold the look:

- **One style per slide.** Mixing leaders and chips reads as an accident.
- **A leader's run over the picture stays under a quarter of its width.** If any leader would run further,
  the slide falls back to pin + key (§ 5, finding 2).
- **Labels never cover the text card or a face.** Ringing a person is fine; covering their face is not.
- **At most 5 callouts per picture.** Past that, the picture takes pin + key and lint says so (`callout-crowded`).
  The key sits beside or under the picture where it covers nothing, else in the corner that covers fewest marks.
- **Amended 2026-12-11: labels cover nothing either.** A leader's label never sits on the slide's own words in its
  lane (a split slide's text column); where it would, the slide takes pins. The key looks beside, under or over the
  picture first, moved in from the slide's edge as far as it must and never onto the mat, and uses the empty part of
  a text column with no backing. Only then a corner on the picture, the flattest first. A chip goes to the flattest
  spot that fits, read from the picture's texture (Cartiglio `textureOf`, a 32-column grid of digits the export
  stamps into the model), and may sit inside its own region where that region is empty. A chip keeps a near-opaque
  plate ringed with `--border` on every composition, so it reads on a light screenshot and in a PDF, which draws no
  backdrop blur.

### 4.4 Spotlight

`spotlight` dims the picture outside the callout's region to about 58% black and rings the region. This is
the strongest treatment for screenshots, where the reader must find one control among many.

**Several (owner, 2026-12-12).** The first build kept one spotlight per slide and linted a second. The owner asked
for more: every callout marked `spotlight` now gets its own lit opening, under one dim. Authors still choose which;
marking every callout lights the whole slide's set, which is rarely what a slide needs.

**What it dims: `dim=` (owner, 2026-12-12).** The first build sized the dim to the slide, so it also darkened the
slide's ground, its title and its page number, and gave plain labels a bright fringe. Shown both on one slide, the
owner asked for a setting rather than a choice: "we should have a parameter in callout so an author can choose the look
they want". `dim=picture`, the default, dims the photo alone (the picture's content box, inside any mat); `dim=slide`
dims the whole slide, a stronger theater effect. It goes on the record only, since the dim is one layer per picture.
Both are one masked rect: the mask is white over the picture as it paints (the panel's corner radius kept, a contain fit's
bars left clear) or over the whole slide, and black in each opening, so an opening that runs past the picture paints
nothing outside it. The PDF composer used to draw a gallery's picture as its own image over its captured photo, so a
masked dim there never darkened it, on `main` too; it now keeps a picture in the photo when a spotlight dims it, as it
does for a media tone layer (`lib/core/pdf-compose/read-slide.mjs`, `paintedAboveAt`). The cost: that photo is capped at
2560px on its long edge, so a spotlit screenshot lands in the PDF a little softer than an unlit one (a 1440px screenshot on
a gallery slide: 262 ppi drawn alone, 192 ppi in the photo). Only the callouts' own picture is kept back, and only when a
callout has `spotlight`.

### 4.5 Accessibility

Each drawn callout joins the picture's description, in reading order: "Callout 1, upper left: Compose or
Source." `detail=` joins the hover card and the speaker note, as on charts. The number on the badge, the
number in the label and the reading order are the same.

### 4.6 Finding a cell

Authors cannot guess which cell is `C3`. The Studio gets a **Show callout grid** toggle that lays the A1–H8
grid over the picture, and the preview takes `--grid`.

### 4.7 Scope

First slice: the `image` component and the `@image` record on any slide. Later, only if asked: `collage`
tiles and `scene` stills.

## 5. Mockups and what they showed

A mockup sheet (Laguna theme, light and dark) put each style on four kinds of picture: a Studio screenshot,
scenery, a portrait and an object. The mockups are HTML, not engine renders. Three findings changed the design:

1. **A cell is too coarse for a screenshot.** On a 1440 px screenshot a cell is 180 × 112 px, so `A1` and
   `G1` missed the Compose and Present buttons. A span of cells also missed the preview pane's edges.
   Percentages hit them, which is why a percentage region joined the grammar. On a UI control, a span that
   hugs the control reads better than a point ring, which covers the control's label.
2. **Long leaders across the photo look like an accident.** A leader from a mark on the photo's far side
   crossed the subject. Hence the quarter-width cap in § 4.3.
3. **Leaders must go to the nearest side.** All labels on one side forced leaders across the screenshot.
   Labels on both sides, each level with its marker, read like an annotated magazine plate.

The dual-stroke marker held on every picture in both modes: dark sky, pale moon, light UI and dark UI.

## 6. Work plan

| Slice | What | Evidence |
|---|---|---|
| P1 | The `for=` parser for pictures, and its lint (unknown spot, cropped, crowded). | Unit tests for every form and every error; the failing arm first (#34). |
| P2 | Mapping through the fit, crop steering, and the marker with ink picked per callout. | Demo deck `examples/image-callouts.md`; dark and light renders to the owner (export change: sign-off). |
| P3 | Leader, chip and pin + key, and the rule that picks one. | `pixel-check`; gallery slides graduate in a separate commit (#8). |
| P4 | `spotlight`, and the Studio grid toggle and `--grid`. | Screenshots at 1440, 820 and 390 px. |

**As built (2026-12-09).** P1 to P3 and `spotlight` ship together, in three parts that share one kernel each:

- **Engine** (`lib/core/picture-callouts.js`), called by both render paths before `wrapImageText`: lifts the
  paragraph, reads each address, and writes the labels as `<ol class="picture-callouts">` beside the panel,
  the author's words escaped there and nowhere else, with the model on `data-cartiglio` (numbers and closed
  words only).
- **Page** (`lib/transformers/picture-callouts-place.js`): rebuilds the model from its guards (HARD RULE #22),
  measures the panel's content box, steers the crop, lays out with Cartiglio, positions the real labels and
  draws the marks. The runtime runs it after reading the picture; the CLI embeds it as an inline script only
  in a deck that has picture callouts, and runs it once more after media settle, before capture.
  **Phased (2026-12-11):** a pass does every list's writes, then every list's reads, so it lays the page out
  3 times (first measure, chip measure, key measure) however many lists it carries; one list at a time cost
  about 3 a list. On the demo deck at 1440×900 a pass went from 4.4 ms and 13 layouts to 2.9 ms and 3, with
  identical output at 1440, 1280, 820 and 390 px. A reader's `resize` places once, from an animation frame
  callback in the same rendering update, after the frame's other resize listeners; a resize the CLI
  dispatches before capture places at once, so the PDF path is unchanged. A list whose panel has no box, or
  whose layout throws, is left as the last pass left it; the others still place, and the error is rethrown.
- **Author grid (P4, 2026-12-11):** Cartiglio's `gridSvg(placement)` draws the A1–H8 cells over a placed picture as
  the crop shows it. The page's `drawGrids` reads each panel through the same geometry the callouts use
  (`panelGeometry`), so a cell's name is the cell its address means, on any picture, callouts or not. The Studio's
  **Show callout grid** (Workspace → General) sets `data-callout-grid` on each preview frame's root through
  `window.__latticeCalloutGrid`; the CLI's `--grid` (and `npm run preview -- --grid`) draws it before capture. The grid
  positions itself inline: the export trims rules for classes its page has not drawn yet.
- **Lint** (`lib/authoring/lint-core.js` `pictureCalloutFindings`): reads with the engine's reader and names an
  address with no spot (`callout-address`), a span that does not read, and a crowded picture.

The engine requires `@laticent/cartiglio/address` (the 3 KB reader) and the runtime `@laticent/cartiglio`, as they
require Lastra. The export page has no modules, so `tools/build-cartiglio-bundle.js` bundles the placer and the
library into one IIFE string, uncommitted, as the flowchart's callout placer is built.

## 7. Open questions

1. Should `focus=` take a grid cell, so one vocabulary positions both crop and callout?

## 8. The notation audit (2026-12-09)

The owner asked for the house notation to be audited before choosing a spelling. No doc wrote it down:
`engineering/house-style.md` covered prose only. A census of every record in `lib/` and `design/` found one
habit per character, now written into `house-style.md` § Notation:

| Job | Habit | Examples |
|---|---|---|
| Separate record words | `,` | every record |
| Walk into a member | `/` | `for=Q2/North`, `for=Feb 2026/M2` (row, then column) |
| A range | `-` | `focus=3-5`, `ratio-60-40` |
| A list | a space | `focus=3-5 9` |
| A percentage | a bare number | `nimbus=40`, `duotone=60`, `image-card-65` |
| A two-axis long form | two words | heatmap `row=`, `col=` |
| A scheme, a ratio | `:` | `sample:…`, `16:9` |

Both first-draft spellings broke it: `C3:E4` gave `:` a range, and `62%/38%` gave `/` an x-then-y pair that
reads opposite to the heatmap's row-then-column. Two drifts were found and logged, not fixed here: a register
writes a percentage with `%` (`image-card: 65%`) where a record writes a bare number, and prose spells a
dimension `2x2` 32 times and `2×2` 15 times.

## 9. Cartiglio

*Cartiglio* is Italian for the painted label inside a Renaissance picture, often a scroll, that names what
you see. The library places those labels. It follows the house recipe (`2026-11-16-cenno-popover-library.md`
§ 3): no dependencies, no DOM, one package shape, Lattice its first user. It is public with a demo page, like the other
libraries with a page, and publishes with the engine: the owner moved it into the release set on 2026-12-09
(`tools/release-packages.js` `PUBLISH_SET`), Apache-2.0 like Lastra. The engine depends on it by name, and the
export page carries the placer as one IIFE string (`tools/build-cartiglio-bundle.js`).

Its refusal: **Cartiglio never draws a callout it cannot place truthfully.** A spot the crop hid, a leader that
would cross the subject, a label with no room: each is reported, never drawn somewhere else.

| Module | Job |
|---|---|
| `address` | Read `for=`, `x=`, `y=` into a point or a region in the picture's own space, or a reason it cannot. |
| `fit` | Map the picture into its box (`cover` with a focus, or `contain`), report what the crop hides, and steer the focus so every callout stays in view. |
| `ink` | Pick light or dark ink per callout from the brightness under it, given a sampler the caller supplies. |
| `snap` | Fit a region to the subject's edges from a grayscale buffer, never past the region the author wrote. |
| `layout` | Pick the style for the composition, place leaders, chips or pins without collisions, apply the quarter-width rule. |
| `svg` | Draw the overlay as SVG markup with `var(--token)` colors. |

## 10. Parts of a callout, and what came after (2026-12-11)

**One name per part.** The owner fixed the words used in the docs, lint, the demo deck and, where the rename was
contained, the code. Older sections above keep their wording as written; read them through this table.

| Part | What it is | Earlier words | In code |
|---|---|---|---|
| **callout** | one annotation | | `CalloutInput` |
| **target** | the spot on the picture it is about, a point or an area | spot | `Spot`, `Mark.target` |
| **mark** | the shape drawn on the target: box, ring, brackets, underline, dot | marker | `.cartiglio-ink` |
| **label** | the callout's words | | `.picture-callout-text` |
| **number** | the numbered circle | badge | `.cartiglio-number`, `.picture-callout-n`; Cartiglio's layout field stays `badges` |
| **leader** | the line from the mark to its label | line, tie | `.cartiglio-line`, `.cartiglio-leader`, `--cartiglio-leader-width` |
| **key** | the numbered list of labels beside the picture, in the pin style | | `Layout.key` |
| **plate** | the backing behind a label | | `data-look="plate"` |
| **edge** | the thin outline of the opposite lightness under every stroke | halo | `.cartiglio-edge`, `--cartiglio-edge-*` |

The placement styles are **leader**, **pin** and **chip**. No repo theme or deck set a `--cartiglio-halo-*`,
`--cartiglio-line-*` or `--cartiglio-badge-*` token, so the renamed tokens carry no alias.

**Routing.** Leaders keep their fixed templates when those read clean. When two cross or share a run, or one runs
through another mark or a label, Trama's fixed-positions router draws them all, in a worker (`routeWorker`), and the
page holds `data-placed` until its answer is drawn; no answer means pins.

**Weight and labels.** Strokes are lighter by default (a mark 1.75 over a 3.5 edge, a leader 1.25 over a 3, at HD),
set against the slide in container units. `weight=fine|regular|bold` multiplies every stroke by 0.7, 1 or 1.4.
`label=plate|plain|tag` sets a lane label or a key entry on a backing, alone with an edge of the slide's background,
or on a pill of the callout's color; a chip keeps its plate, since it sits on the picture. **Default `plain`** (owner,
2026-12-12, "the best decision, not legacy baggage"): a label beside a picture sits on the slide's own ground and needs
no box; the key keeps its plate unless every entry asks for one look.
