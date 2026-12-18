---
kind: library
name: Cartiglio
order: 19
promise: Labels set into a picture, placed where they are true or not at all.
intro: Cartiglio is the family's callout library. It reads where a callout points on a picture (a cell of an 8×8 grid, a span, a named point or percentages), follows that spot through the crop, picks a mark that reads on any photograph, and lays the labels out as leaders, chips or numbered pins without collisions. Pure arithmetic, the same in Node, a browser and a worker.
group: Showing and reading
inLattice: Draws `@callout` notes on an image slide's picture, from screenshots to portraits.
useWhen: Your app annotates screenshots, photos or product shots, and the annotations must survive a crop, read on any background and never cover what they name.
mark: /cartiglio-mark.svg
facts:
  - { k: Package, v: '@laticent/cartiglio' }
  - { k: Status, v: Coming to npm with Lattice 1.0 }
  - { k: Runs in, v: 'The browser, a worker and Node' }
  - { k: Dependencies, v: None }
  - { k: License, v: Apache-2.0 }
reference:
  - label: The README
    href: https://github.com/Laticent/lattice/blob/main/docs/src/lib/cartiglio/README.md
    note: Every function, the notation, and what it refuses to draw.
  - label: The demo deck
    href: https://github.com/Laticent/lattice/blob/main/examples/image-callouts.md
    note: Callouts on a screenshot, a landscape, a portrait and an object, rendered.
  - label: Why we built it
    href: https://github.com/Laticent/lattice/blob/main/engineering/decisions/2026-12-09-image-callouts.md
    note: The rulings, the mockups and what they showed, and the notation audit.
---

## The problem

Pointing at something in a picture sounds simple. On a real slide it goes wrong in four ways:

- **The crop moves the spot.** A picture set to fill its box loses its edges, and a note pinned near an edge now points at nothing.
- **No one color reads on a photograph.** A white ring vanishes on a pale wall; a black one vanishes on a night sky; an accent color fights the picture.
- **Labels collide.** Two notes near each other overlap, a leader crosses the subject, a chip covers the text card.
- **Coordinates are hard to write.** Nobody can guess that the button they mean sits at 83.5% across.

## The idea

**Positions belong to the picture, and a label is drawn only where it is true.**

- **Address the picture.** An 8×8 grid (`C3`), a span (`C3-E4`), nine named points (`top-left`), or percentages (`x=62, y=38`) when a cell is too coarse.
- **Follow the crop.** `place` and `steer` are the arithmetic of `object-fit` and `object-position`: Cartiglio reports a spot the crop hides and moves the crop to keep every callout in view.
- **Read the pixels.** Each mark is a thin ink stroke over an edge of the opposite lightness, and the ink is picked from the brightness under it, so it reads on any picture.
- **Fit the ring.** `snap` hugs the subject inside a span, and never grows past what the author wrote.
- **Lay out, or say why not.** Leaders to a lane beside the picture, chips on it, or numbered pins with a key. Leaders take quick fixed shapes, and when those tangle, Trama's fixed-positions router draws them, so none runs through a mark or a label, or along another leader, and they cross as little as they can. A leader that would cross more than a quarter of the picture, leaders no route can draw clean, or a chip with no clear spot, falls the whole picture back to pins, with the reason.

## How to use it

```sh
npm install @laticent/cartiglio
```

> Cartiglio publishes to npm with Lattice 1.0. Until then it lives in the Lattice repository at `docs/src/lib/cartiglio`.

```ts
import { layout, overlaySvg, pickInk, place, readAddress, sampler, lumaOf, steer } from '@laticent/cartiglio';

const at = readAddress({ for: 'F3-H6' });          // or { x: '62', y: '38' }
if (!at.ok) throw new Error(at.detail);
const ink = pickInk(sampler(lumaOf(rgba, w, h)), at.spot);
const focus = steer({ w, h }, box, [at.spot]);
const placement = place({ w, h }, box, { mode: 'cover', focusX: focus.focusX, focusY: focus.focusY });
const result = layout({ placement, composition: 'full-bleed', callouts: [{ id: 'a', n: 1, spot: at.spot, ink, label: { w: 300, h: 44 } }] });
overlay.innerHTML = overlaySvg(result, { width: box.w, height: box.h });
```

| Call | What it gives you |
| --- | --- |
| `readAddress` · `readFor` · `readXY` | A point or a region in picture space, or a named problem |
| `place` · `steer` · `visibility` | Where the picture lands, the crop that keeps every callout, and what the crop hides |
| `lumaOf` · `sampler` · `pickInk` | Light or dark ink from the pixels under a mark |
| `snap` | A span's ring fitted to its subject |
| `layout` | Marks, leaders, labels, chips, numbers and a spotlight, or a fallback with its reason; tangled leaders need a `router` (Trama's `graphLayoutKernel()`) |
| `overlaySvg` · `CARTIGLIO_CSS` | The overlay, colored by `--cartiglio-*` tokens |

## Where else it fits

- **Documentation sites** that annotate screenshots and need the notes to stay put when the screenshot is cropped for a phone.
- **Product pages** that call out a feature on a photo of the product.
- **Image review tools** that pin comments to a spot on a picture.

## How Lattice uses it

An `image` slide's `@callout{…}` notes go through Cartiglio. The engine reads the addresses, fits a ring to its subject and picks each mark's ink from the decoded picture when the deck is built; the page lays out the leaders, chips or pins once the picture's box is known, in the Studio and in every export.

## What it doesn't do

- **It doesn't decode pictures.** Hand it RGBA pixels; Lastra or a canvas can make them.
- **It doesn't set the label's words.** It says where each label goes; your page sets the text, in its own type.
- **It doesn't find objects.** `snap` separates a subject from a plain background; on a busy picture it keeps the author's rectangle and says so.
