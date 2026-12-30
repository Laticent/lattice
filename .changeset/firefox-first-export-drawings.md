---
"@laticent/feybon": patch
---

The first export after opening a deck no longer leaves pictures out, in PDF, PowerPoint, LibreOffice, images and print. Firefox lost every logo on a logo wall, Chrome and Edge lost a logo whose SVG file holds a PNG or JPEG, and Safari lost large PNG and WebP logos. If a picture inside an SVG file is broken, the export now names that file. Image thumbnails draw a picture at the size it has on the slide.
