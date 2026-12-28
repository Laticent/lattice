---
"@laticent/feybon": patch
---

In the Studio, a deck in any palette now opens without the long freeze.

The page used to compose the full stylesheet for every palette but Cuoio, which held it up for about a second on a slower
computer. The build now does the shared part once, for every palette, slide size, saved theme and math deck, and the page
adds the few kilobytes that differ. Slides and exports are unchanged.

Trying palettes back and forth also stops filling the browser's memory: a palette opened again reuses the stylesheet it
had before.
