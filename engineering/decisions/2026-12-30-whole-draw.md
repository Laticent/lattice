---
status: in-progress
summary: >
  A page's first export could ship slides with pictures missing, different ones in each browser. One method now draws every slide in every
  browser: a drawing that holds a picture becomes a bitmap first, the image is waited for by its load event, and each draw proves that every
  bitmap is in it. It replaces a wait that only ran where a probe called the browser late.
---

# Every picture is in the draw, or the export says which is not (2026-12-30)

The owner asked for this on 2026-12-30: "i want sustainable long term fix. We need to be able to support png, webp, svg, jpeg. Exports should work
and we should have a deterministic spine that works on all browsers."

## 1. What was measured

The camera (`lib/core/slide-camera.mjs`) draws a slide as an SVG loaded into an `<img>`, each picture inside it a `data:` URL. Three facts, in Chromium,
Firefox and WebKit (Playwright's builds), explain every loss:

1. A picture directly in the slide can be drawn after the image's `load` event: 0 lost of 40 draws in each browser and use. After `decode()` alone,
   Firefox lost 40 of 40 plain drawings.
2. A picture inside a drawing inside the slide is late in every browser: always in Firefox, always as a mask in Chromium, up to about 10% of draws in
   WebKit. No event says when it is ready.
3. WebKit starts to decode a large bitmap (600x300, not 480x240) at its first draw. One more draw of the SAME image, about 20 ms later, shows it.
   Between images WebKit keeps one decode per picture, for the last use and up to the size drawn.

## 2. The method

`lib/core/whole-draw.mjs`, the same in every browser, with no question about which one it is:

- `oneLevel`: a drawing that holds a picture, another drawing or a font becomes a PNG at the size the slide shows it, innermost first. A plain drawing
  stays a drawing. A photo keeps the deck's own setting and is encoded once.
  Backgrounds and masks are placed by the host (`placeDrawings` in the camera): the bitmap takes one layer's place in the browser's COMPUTED value, with
  its size written out in px, on the element itself. So a variable, a `calc()`, two layers of one drawing and a background with a mask over it each get
  the size they are drawn at, and the drawing keeps its own proportions in a box of another shape.
- `picturesUnder`: pictures are found in the slide's elements, inline styles and style sheets, never in its text.
- `loadPicture`: the `load` event.
- `drawWhole`: a strip under the slide, in the same image, shows one inked pixel of each bitmap. The slide is kept when all are there just before
  and just after it is drawn. After 8 s it ships without the missing one, and the export's notice (or
  the command line's warning) names it. A bitmap that used up that wait once gets half a second on later slides.

## 3. What was tried and dropped

- **Warm each picture in an image of its own, then draw** (`settled-canvas.js`, the code this replaces). By fact 3 a check in another image proves nothing
  about this one, and it ran only where a probe called the browser late.
- **Wait a fixed time.** No time is right for every machine, and a slow one still loses.
- **Keep a deeper drawing and redraw until it shows.** Chromium never shows it as a mask in the same image.
- **Find the addresses in the slide's text.** A code block that showed one was changed, or named as a missing picture; one served with a generic type,
  or written over many lines as Inkscape does, was not found.
- **Name a picture by a sample of its bytes.** Two logos around one photo that differ in a color got one name, and one was drawn for both. The name is
  now a hash of all of it.
- **Take any pixel with ink as the witness.** In a soft shadow the first one is too faint to see, and a healthy slide waited 8 s. The witness is the most
  solid pixel.
- **Rewrite the addresses in the author's CSS**, wherever they stand. A variable that held one could end up in an `image-set()`, where the rewritten
  value is not allowed: the picture was gone and nothing said so.

## 4. What it leaves alone

A drawing that holds a picture keeps being drawn as a drawing where the camera cannot tell its size: `background-attachment: fixed`,
`background-repeat: round`, a size in `min()` or `max()`, an `image-set()` of several pictures, a `border-image`, a list marker, `content`, and one inside
an SVG `<pattern>` or `<symbol>`. It looks as it did before; Firefox can miss it in a page's first export, as before, and no notice says so. Bitmaps
tried for a border, a marker and a pattern were each drawn wrong in at least one browser.

## 5. What it costs

A slide with such a drawing takes about 0.2 s longer in an image export, whose thumbnail needs a smaller bitmap and so an image of its own.
Numbers against `main` are in PR #4793. The camera needs to know which declaration an address sits in; the CSS reader works that out only in a rule that
holds one, because doing it for every rule froze the page for 50 to 130 ms more on the first slide. A drawing that holds a picture is a bitmap in the export, at the slide's own resolution: it is no longer sharp
beyond that, which it never was, because the page is one picture.
