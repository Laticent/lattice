---
"@laticent/feybon": patch
---

An SVG logo on a logo wall now takes the slide's color in a deck exported from the command line, as it does in the Studio.

It used to keep the file's own colors, so a dark logo almost vanished on a dark slide. A logo of one color stays sharp in the PDF. One drawn in a gradient is pixels there, as a PNG logo is. A logo of two or more colors keeps them, as before: in one color, a flag or a mark on a background would be a solid block. For the theme's own hues instead of one color, use the `color` variant.
