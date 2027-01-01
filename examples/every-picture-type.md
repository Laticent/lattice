---
marp: true
palette: indaco
pagination: true
header: "Feybon · Pictures in exports"
---

<!-- @meta{layout=title, header=""} -->

# Every picture reaches the file.

`Fix · Pictures in exports`

SVG, PNG, WebP and JPEG, and an SVG that holds any of them, in every browser

---

<!-- @meta{layout=logo-wall} -->

`Six kinds of logo file`

## The first export has all six logos.

- ![Acme](media/picture-types/acme.svg)
  - SVG
- ![Globex](media/picture-types/globex.png)
  - PNG
- ![Vantage](media/picture-types/vantage.webp)
  - WebP
- ![Umbra](media/picture-types/umbra-holding-png.svg)
  - SVG with a PNG inside
- ![Meridian](media/picture-types/meridian-holding-webp.svg)
  - SVG with a WebP inside
- ![Helios](media/picture-types/helios-holding-svg.svg)
  - SVG inside an SVG

<!-- @note{Before this fix the first export after opening a deck lost some of these: all the SVG files in Firefox, the last three in Chrome and Edge. Export once more and they came back, which made it hard to report.} -->

---

<!-- @meta{layout=collage} -->

`Four kinds of photo file`

## Photos arrive the same way.

A JPEG, a WebP, a PNG and an SVG with a JPEG inside. The deck still sets how each is stored.

- ![A canoe on a lake, as a JPEG](media/picture-types/canoe.jpg)
- ![A red mug, as a WebP](media/picture-types/mug.webp)
- ![A red mug, as a PNG](media/picture-types/mug.png)
- ![A canoe on a lake, in an SVG](media/picture-types/canoe-holding-jpeg.svg)

---

<!-- @meta{layout=content, class=dark bleed} -->

![A canoe on a lake](media/picture-types/canoe-holding-jpeg.svg)

`Background · SVG with a JPEG inside`

## A background is checked too.

---

<!-- @meta{layout=closing, header=""} -->

`One method in every browser`

## If a picture is missing, the export names it.
