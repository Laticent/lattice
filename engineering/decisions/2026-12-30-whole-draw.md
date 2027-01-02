---
status: in-progress
summary: >
  A page's first export could ship slides with pictures missing, different ones in each browser. One method now draws every slide in every
  browser: a strip in the slide's own image shows which pictures have arrived, those inside a logo too, and the slide is painted when they all have,
  or after 8 seconds. For a few kinds of logo it cannot tell, and then it opens the logo first and paints the slide
  twice (one longer than a browser can hold is not opened, and its slide is painted once).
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

**The check is advice.** It answers "there", "missing" or "cannot tell". Only "missing" is said to a person: a picture that cannot be read, or one the check
can see and the browser did not draw in 8 s. Nothing in it can stop a slide: every read is caught, and a strip the browser refuses is left off. "Cannot tell":

- a logo that costs too much to read. Each photo in it is one more copy of the whole file, so all the logos of a slide together may cost 8 million
  letters of address. 12 photos of 600 KB took 26 s in Chromium and 62 s in Firefox without that limit. A file past half of it is not even opened to count
  its photos: its length says enough, and reading 15 MB of text for the slide and again for its thumbnail made that export a tenth slower;
- a logo that says it is longer than 16,384 px, more than a browser holds in one piece, one shown through a `#view`, and one that cannot be read;
- a photo the check turns out not to see even in a logo by itself, as with a style for `:root` or a size the browser gives up on. After half a second
  without a photo it is looked for there, and if it is not seen it is let go (`seeable`).

Such a logo, unless it is that large, is opened in the page and kept open until the slide is drawn, and the slide is painted once, small, then for good two frames later. Both parts count. For a logo of 12 photos (about
7 MB) on a busy machine, first pictures that lost photos, as a background and as a mask: Firefox, opened once and let go 4 of 4 and 4 of 4, kept open 0 and 4, kept open and painted twice 0 and 0.
Chromium and WebKit lost none with both (2 tries each). An earlier draft let the logo go before the slide was drawn, and Firefox lost its photos where `main` had them. For the same reason the pictures the slide's CSS names are read before the swap, while they are still short addresses: read after it, that
logo as a mask took 2 s longer in Chromium. The next export asks everything afresh.

A logo that large is never opened by itself, not even to learn its size: that is read from the file's first tag. Firefox draws the whole of it for a border or a list marker, 800 MB
for 20,000 by 10,000. When it was opened and closed again before the slide, Firefox drew it anew on each of the first slides: 6 slides as a PDF took 5.3 to 6.3 s, where `main` took 3.4 to 4.3.
Not opened, they take 3.3 to 3.7 s, and every picture is there.

**What stays open after a slide.** As a rule nothing: a slide's image is let go as soon as it is drawn, because holding it put a 40-slide PDF's peak in Chromium 190 MB
above `main`. Two slides are different, and theirs is kept for the next draw, at most two seconds: one whose thumbnail comes next, and one with a logo the check
cannot tell of. Without the second, Firefox read a logo of 12 photos again on every slide that shows it: 2.2 to 3.1 s a slide, where `main` takes 0.3 and this 0.4. A thumbnail finds that
logo ready, so it is not opened, nor the slide painted, a second time.

The CSS reader the camera shares (`lib/core/css-ref-reader.js`) now cuts names and addresses out of the text whole. A letter at a time, with the declaration each
address is in asked for too, it left enough behind on a page's embedded fonts to raise that same peak by 100 MB. Its answers are the same.
It also reads letters by their code now, skips the value of a declaration it already knows, and spells a name out only when a `:` makes it one: over `feybon.css` 45 ms, not 75 (29 without the
declarations). Before that, an export's longest freeze was 0.05 to 0.12 s longer than on `main` in Chromium and Firefox; now it is 0.02 to 0.03 s in Chromium and level in Firefox and WebKit.

## 3. What was tried and dropped

- **Treat "I cannot check it" as "it is missing".** A review found whole logos named as lost after 8 s, and one bad address in a deck's `style:` that
  stopped the export.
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

- What it cannot tell of (above).
- A photo inside a logo that is hidden under another, or covered by one that differs from it by fewer than 8 levels: it cannot be told apart, and is not named.
- The WebKit pattern above.

## 5. What it costs

About 10 ms for each new logo that holds a picture, once per page: each is read with and without its pictures to learn where to look. A slide of 20 new
logos takes 0.14 to 0.23 s more than on `main`, which shipped that slide with logos missing in Chromium and Firefox. Numbers against `main` are in PR #4793.
