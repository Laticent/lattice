---
"@laticent/feybon": patch
---

The first export after opening a deck no longer leaves pictures out, in PDF, PowerPoint, LibreOffice, images and print. Firefox lost every logo on a logo wall, Chrome and Edge lost a logo whose SVG file holds a PNG or JPEG, and Safari lost large PNG and WebP logos. That holds for a logo used in any way: a picture, a background, a mask, a border, a pattern or a list marker. If a picture inside an SVG file is broken or too slow, the export names that file and says what to do. Image thumbnails draw a picture at the size it has on the slide.
