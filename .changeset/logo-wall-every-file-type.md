---
"@laticent/feybon": patch
---

A PNG, WebP, AVIF or GIF logo on a logo wall now shows in a deck exported from the command line.

It used to print the file's bytes as text across the slide, in the web page and the PDF. The self-contained player (`--player`) still leaves an AVIF out, as it does any AVIF picture, and says so. A logo wall draws each logo as one flat color, so the file still needs a clear background: a JPEG has none and shows as a solid box, in the preview too.
