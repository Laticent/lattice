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
- `loadPicture`: the `load` event.
- `drawWhole`: a strip under the slide, in the same image, shows one inked pixel of each bitmap. The slide is kept when all are there just before
  and just after it is drawn. After 8 s it ships without the missing one, and the export's notice names it.

## 3. What was tried and dropped

- **Warm each picture in an image of its own, then draw** (`settled-canvas.js`, the code this replaces). By fact 3 a check in another image proves nothing
  about this one, and it ran only where a probe called the browser late.
- **Wait a fixed time.** No time is right for every machine, and a slow one still loses.
- **Keep a deeper drawing and redraw until it shows.** Chromium never shows it as a mask in the same image.

## 4. What it costs

Numbers against `main` are in PR #4793. A drawing that holds a picture is a bitmap in the export, at the slide's own resolution: it is no longer sharp
beyond that, which it never was, because the page is one picture.
