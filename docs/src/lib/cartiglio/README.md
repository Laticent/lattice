# @laticent/cartiglio

*Cartiglio* is Italian for the painted label inside a Renaissance picture, often a scroll held by
a figure or pinned to a wall, that names what you are looking at. Cartiglio sets those labels: a
callout that points at a spot on a picture, with a mark that reads on any photograph and a label
that never covers what it names.

It is pure arithmetic over a picture and a box. No DOM, no framework, no dependencies: the same in
Node, a browser and a worker. Your code decodes the pixels and sets the label words; Cartiglio says
where everything goes.

- **Address.** Point at a cell of an 8×8 grid (`C3`), a span of cells (`C3-E4`), one of nine named
  points (`top-left`, `center`, …, or `TL`, `C`, …), or percentages (`x=62, y=38`, ranges for a
  region). Positions belong to the picture, not the page.
- **Fit.** Map the picture through `object-fit: cover` or `contain`, report the callouts the crop
  hides, and steer `object-position` so every callout stays in view.
- **Ink.** Pick light or dark ink per callout from the brightness under its mark. Each mark is a thin
  ink stroke over a wider edge of the opposite lightness, so it reads on a night sky and a white wall.
- **Snap.** Fit a region's ring to the subject inside it, never past the region the author wrote.
- **Mark.** Five marks, one per callout: a `box` frame, a `ring` (a circle on a point, the inscribed ellipse on a
  span, no center dot), viewfinder `brackets`, an `underline`, or a `dot`. A span takes a box and a point a ring
  unless the callout names another. Every mark but the dot leaves the spot it names in view. `opacity` (0.1 to 1)
  fades a mark and its leader; `tone` names a host color class that paints the mark, its leader and its number;
  `weight` (0.5 to 2) multiplies every stroke.
- **Layout.** Three styles: a **leader** to a label in a lane beside the picture, a **chip** on the
  picture near its mark, or numbered **pins** with a key. The composition picks one; the author may
  override it.
- **Routing.** Leaders first take fixed templates, in microseconds. When those tangle (two leaders
  cross or share a run, or one runs through another mark or a label), a router you pass in
  (`router`, Trama's fixed-positions router) draws them all between fixed boxes, so none runs through
  a mark or a label or along another, and they cross as few as they can. Cartiglio imports none.

**The refusal: Cartiglio never draws a callout it cannot place truthfully.** A spot the crop hid, a
leader that would cross more than a quarter of the picture, leaders no router can draw clean, a chip
with no clear spot: each is reported, and the slide falls back to pins rather than draw a label
somewhere it does not belong.

## Parts of a callout

One name for each part, in this README, the code's classes and Lattice's docs:

| Part | What it is | Classes and tokens |
|---|---|---|
| **callout** | one annotation: a target, a mark, a label | `CalloutInput` |
| **target** | the spot on the picture it is about, a point or an area | `Spot`, `Mark.target` |
| **mark** | the shape drawn on the target: `box`, `ring`, `brackets`, `underline`, `dot` | `.cartiglio-ink`, `--cartiglio-ink-width` |
| **label** | the callout's words; the host sets them | `Label`, `Chip` |
| **number** | the numbered circle: on a pin, and beside a label | `.cartiglio-number`, `--cartiglio-number-rim` (layout field `badges`) |
| **leader** | the line from the mark to its label | `.cartiglio-line`, `.cartiglio-leader`, `--cartiglio-leader-width` |
| **edge** | the thin outline of the opposite lightness under every stroke | `.cartiglio-edge`, `--cartiglio-edge-width` |
| **key** | the numbered list of labels beside the picture, in the pin style | `Layout.key` |
| **plate** | the backing behind a label | the host's |

The three placement styles are **leader** (labels in a lane beside the picture, each joined by a leader),
**pin** (numbers on the picture and a key) and **chip** (each label on the picture near its mark).


### Fonts

Fonts are input, like colors. Set `--cartiglio-font` (the grid's cell names) and `--cartiglio-number-font` (a number's
digit, drawn in tabular lining figures) on the page. With neither set, both use the system sans-serif
(`system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`). Lattice sets them to the deck's chart
faces, `--chart-text-face` and `--chart-figure-face`, so a callout follows the deck's typography set as a chart does.

## Install

```sh
npm install @laticent/cartiglio
```

## Start

```ts
import { CARTIGLIO_CSS, layout, lumaOf, overlaySvg, pickInk, place, readAddress, sampler, steer } from '@laticent/cartiglio';

// 1. Read the address, in picture space.
const at = readAddress({ for: 'F3-H6' });
if (!at.ok) throw new Error(at.detail); // at.problem is a stable code

// 2. Pick ink from the pixels (decode however you like; RGBA, 8 bits a channel).
const ink = pickInk(sampler(lumaOf(rgba, width, height)), at.spot);

// 3. Steer the crop, then place the picture in its box.
const natural = { w: width, h: height };
const box = { x: 0, y: 0, w: 1600, h: 900 };
const focus = steer(natural, box, [at.spot]);
const placement = place(natural, box, { mode: 'cover', focusX: focus.focusX, focusY: focus.focusY });

// 4. Lay out, and draw.
const result = layout({
  placement,
  composition: 'full-bleed',
  callouts: [{ id: 'preview', n: 1, spot: at.spot, ink, label: { w: 320, h: 44 } }],
});
overlay.innerHTML = overlaySvg(result, { width: 1600, height: 900 });
// Set each label's words yourself, in result.chips (or result.labels, or a key from result.key).
```

A callout may also carry `mark` (`'box' | 'ring' | 'brackets' | 'underline' | 'dot'`), `opacity`, `tone` and
`weight`. A leader leaves the mark's ink (a ring's rim at a side's middle, a frame's side, a bracket's arm, an
underline's stroke), never from the side away from the label, never across the target, and runs into the label's
number.

Tangled leaders need a router. Pass Trama's (`npm install @laticent/trama`); without one, a slide whose template
leaders tangle takes pins, with the reason `no-route`:

```ts
import { graphLayoutKernel } from '@laticent/trama';

const router = graphLayoutKernel(); // keep one: it is pure, and reusable
const result = layout({ placement, composition: 'gallery', lanes, callouts, bounds: slide, router });
```

Any object with Trama's `route(model, sizes, positions, { bounds, fields, jog })` shape will do (`LeaderRouter`): a
shape's `ports` say where a leader may end on each side, `bounds` holds every leader inside the slide, and `fields: [picture]`
keeps a leader's turns off the picture. Routing costs milliseconds, so a page can keep it off its thread: a router whose
`route` returns `undefined` defers, the layout keeps the template leaders and names the call in `result.routing`, and the
host runs it in a worker (Trama's `routeWorker(window, graphLayoutKernel)`) and lays out again with the answer. Lattice's
placer does this, and holds `data-placed` until the routed leaders are drawn. A toned callout
(`tone: 'cat-3'`) draws in the class `cartiglio-tone--cat-3`: set `--cartiglio-tone`, `--cartiglio-tone-edge` and
`--cartiglio-on-tone` on it.

Inject `CARTIGLIO_CSS` once. It paints nothing of its own color: every property reads a
`--cartiglio-*` token, declared inside `:where()`, so the host's values win.

## Notation

The words follow one rule per character: `-` is a range, `/` walks into a member, a percentage is a
bare number, a two-axis position takes two words. `for=C3-E4`, never `C3:E4`; `x=62, y=38`, never
`62%,38%`.

| Write | Means |
|---|---|
| `for=C3` | the center of a cell: columns A–H left to right, rows 1–8 top to bottom |
| `for=C3-E4` | the rectangle from C3 through E4 |
| `for=top-left` … `for=bottom-right` | the center of one ninth of the picture; short forms `TL` `TC` `TR` `L` `C` `R` `BL` `BC` `BR` |
| `x=62, y=38` | a point, as percentages of width and height |
| `x=48-99, y=28-74` | a region, as percentage ranges |

`readAddress` names every problem with a stable code: `empty`, `two-addresses`, `missing-axis`,
`mixed-axes`, `unknown-spot`, `out-of-picture`, `not-a-number`.

## API

| Function | Does |
|---|---|
| `readAddress(words)` · `readFor(v)` · `readXY(x, y)` | read an address into a `Spot` (a point or a region, 0..1) or a problem |
| `cellName(x, y)` | the grid cell holding a point, for an author grid overlay |
| `place(natural, box, { mode, focusX, focusY })` | where the picture lands, and the part of it the box shows |
| `steer(natural, box, spots, preferred?)` | the `object-position` that keeps every spot in a `cover` crop, closest to `preferred` |
| `visibility(placement, spot)` | `whole`, `partial` or `hidden` |
| `lumaOf(rgba, w, h)` · `sampler(luma)` | relative luminance, and a constant-time rectangle mean over it |
| `pickInk(sampler, spot)` | `light` or `dark` |
| `textureOf(luma, cols?)` · `busyness(texture, placement, rect)` | how busy each cell of the picture is, 0 to 9; the mean under a rectangle. Pass the texture to `layout` and a chip goes to the flattest spot that fits |
| `snap(luma, region)` | the region fitted to its subject, or the region kept with a reason |
| `pickStyle(composition, count, hasLanes)` · `layout(input)` | marks, leaders, labels, chips, numbers (`badges`), the spotlights (one lit opening per spotlit callout), what was dropped and any fallback; tangled leaders are routed by `input.router` |
| `markBounds(mark)` · `edgeNearest(mark, point)` · `crosses(a, b, rect)` | a mark's ink box; the point on its outline a leader toward `point` leaves from; whether a segment passes through a rectangle |
| `overlaySvg(layout, { width, height, dim? })` | the overlay as one `<svg>`, colored by classes only; `dim` is the box a spotlight darkens (the picture's), the whole overlay when left out |
| `gridSvg(placement, { width, height })` | the A1–H8 author grid over a placed picture, as the crop shows it: lines clipped to the box, a name for every column and row in view |

## First user: Lattice

Lattice's `image` slide draws `@callout{…}` notes on its picture with Cartiglio
(`engineering/decisions/2026-12-09-image-callouts.md`). The engine reads the addresses, snaps and
picks ink at build time from the decoded picture; the page places and draws once the picture's box
is laid out.

## Build

`npm run cartiglio-lib:build` writes `dist/`. `cd docs && npm run check:cartiglio` typechecks the
core alone, with no DOM and no Node types; `tools/check-ownership.js` (`checkCartiglioBoundary`)
refuses any import from outside the folder.

## License

Apache-2.0. The full text is in `LICENSE`.
