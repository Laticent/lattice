---
"@laticent/feybon": patch
---

An SVG logo on a logo wall now takes the slide's color in a deck exported from the command line, as it does in the Studio.

It used to keep the file's own colors, so a dark logo almost vanished on a dark slide. Plain shapes stay sharp in the PDF. A logo with a gradient or a photo inside is drawn as pixels there, as a PNG logo is. A logo that paints white on another color, such as one saved on a white background, keeps its own colors. For the theme's own hues instead of one color, use the `color` variant.
