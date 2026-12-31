---
"@laticent/feybon": patch
---

An SVG logo on a logo wall now takes the slide's color in a deck exported from the command line, as it does in the Studio.

It used to keep the file's own colors, so a dark logo almost vanished on a dark slide. Plain shapes stay sharp in the PDF. A logo with a gradient is drawn as pixels there, as a PNG logo is. A logo whose colors lie on each other, such as one with its own background or light letters in a dark badge, keeps them. For the theme's own hues instead of one color, use the `color` variant.
