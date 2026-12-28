studio: +490
playground: +490
A tap near a thin chart line opened nothing in Safari, because Safari leaves a CSS scale out of an SVG's screen matrix.
The chart tap code now asks `lib/core/svg-screen-matrix.mjs`, which puts the scale back, and that code loads with both pages.
It is one shared copy: the PDF and PowerPoint exports, loaded later, use the same one.
