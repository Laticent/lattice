---
status: in-progress
summary: >
  A page's first export could ship slides with pictures missing, different ones in each browser. One method now draws every slide in every
  browser: a strip in the slide's own image proves that each picture has arrived, those inside a logo too, and the slide is painted only then.
  It replaces a wait that only ran where a probe called the browser late.
---

# Every picture is in the draw, or the export says which is not (2026-12-30)

The owner asked for this on 2026-12-30: "i want sustainable long term fix. We need to be able to support png, webp, svg, jpeg. Exports should work
and we should have a deterministic spine that works on all browsers."

## 1. What was measured

The camera (`lib/core/slide-camera.mjs`) draws a slide as an SVG loaded into an `<img>`, each picture inside it a `data:` URL. Three facts, in Chromium,
Firefox and WebKit (Playwright's builds), explain every loss:

1. A picture directly in the slide can be drawn after the image's `load` event: 0 lost of 40 draws in each browser and use. After `decode()` alone,
   Firefox lost 40 of 40 plain drawings.
2. A picture inside a drawing inside the slide (a photo in a logo) is late in every browser: always in Firefox as an `<image>` or `<img>` in the logo, in
   Chromium when the logo is a mask or a border, in WebKit when it is a CSS background in the logo. **Nothing says when it is ready**: `load`, `decode()`
   and `decoding="sync"` on the inner and the outer picture were each tried in 16 combinations of place and use, and none helped in Firefox or Chromium.
   **Drawing the same image again shows it**, 10 to 60 ms later as a rule and 100 at most, in every combination.
3. WebKit starts to decode a large bitmap (600x300, not 480x240) at its first draw. One more draw of the SAME image, about 20 ms later, shows it.
   Between images WebKit keeps one decode per picture, for the last use and up to the size drawn.

## 2. The method

`lib/core/whole-draw.mjs`, the same in every browser, with no question about which one it is:

- `loadPicture`: the `load` event.
- `picturesUnder`: pictures are found in the slide's elements, inline styles and style sheets, never in its text.
- `drawWhole`: a strip under the slide, in the same image, holds a **witness** for each picture. For one on the slide itself, a pixel of it with ink. For one
  inside a logo, a pixel of the logo that this picture changes, next to the same pixel of the logo's **twin**: the same file with an empty drawing in
  place of each picture. Until the picture arrives the two pixels are equal, whatever it looks like, so a photo that is 98% clear or one level off
  white is proved as well as a red one. A picture that changes no pixel by even one level has nothing to lose, and is not asked about.
- `untilWhole`: the strip is drawn on every frame until every witness is there. Only then is the slide painted, and the strip is asked once more.
  Never before: WebKit keeps an SVG pattern as it was first painted, hole and all. After 8 s the slide ships as it is, and the export's notice (or the
  command line's warning) names what is missing and says whether to export again. A picture that used up that wait once gets half a second on later slides.
- **Where to look in a logo** (`readHeld`) is read once per logo: it is drawn small, whole and with its pictures empty, and the pixel that differs most is
  kept. Where two pictures cover each other everywhere, the color tells which has arrived, if they differ by 8 levels or more.

A logo is never converted. It stays the author's file, transparent where it was, sharp at any size, in any use CSS has for it, and there is no size to
work out. Every lane that makes a picture of a slide goes through the camera: PDF, PowerPoint, LibreOffice, images, print and the slide map in the Studio,
and the command line's. The web page, the player and the Marp bundle do not: they carry the logo's own file and the reader's browser draws it. If the
camera itself fails on the command line, Chrome's own screenshot stands in, and a warning says so.

**Does the witness arrive with the use?** Measured with both in one image: eight uses, three sizes from 60 to 1,200 px, photos of 300 and 3,000 px, in three
browsers on a loaded machine. In 864 logos, 216 were not there on the first draw, and the use was there whenever the witness was, but for one case: a
3,000 px JPEG that is a CSS background inside a logo inside an SVG `<pattern>`, in WebKit (6 of 6 from 240 px up). WebKit does not show that one on the live
page either.

## 3. What was tried and dropped

- **Warm each picture in an image of its own, then draw** (`settled-canvas.js`, the code this replaces). By fact 3 a check in another image proves nothing
  about this one, and it ran only where a probe called the browser late.
- **Wait a fixed time.** No time is right for every machine, and a slow one still loses.
- **Make every logo that holds a picture a bitmap at the size the slide shows it** (built and dropped before release). It rested on a line in this note that
  said Chromium never shows a late picture in a mask however often the image is drawn. Nobody had measured that, and it is false. The bitmap needed the size a
  browser draws an SVG at, in every way CSS can say one: 300 lines, a table of 4,554 cases, and still a list of uses it had to leave alone.
- **Find the addresses in the slide's text.** A code block that showed one was changed, or named as a missing picture; one served with a generic type,
  or written over many lines as Inkscape does, was not found.
- **Name a picture by a sample of its bytes.** Two logos around one photo that differ in a color got one name, and one was drawn for both. The name is
  now a hash of all of it.
- **Take any pixel with ink as the witness.** In a soft shadow the first one is too faint to see, and a healthy slide waited 8 s. The witness is the most
  solid pixel.
- **Rewrite the addresses in the author's CSS**, wherever they stand. A variable that held one could end up in an `image-set()`, where the rewritten
  value is not allowed: the picture was gone and nothing said so.

## 4. What it leaves alone

- A photo inside a logo that is hidden under another, or covered by one that differs from it by fewer than 8 levels: it cannot be told apart, and is not named.
- The WebKit pattern above.

## 5. What it costs

About 10 ms for each new logo that holds a picture, once per page: each is read with and without its pictures to learn where to look. A slide of 20 new
logos takes 0.2 to 0.3 s more than on `main`, which shipped that slide with logos missing in Chromium and Firefox. Numbers against `main` are in PR #4793.
