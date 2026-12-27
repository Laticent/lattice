---
"@laticent/feybon": patch
---

In the Studio, a deck in any palette now opens about as quickly as one in Cuoio, and Present opens sooner.

The page used to compose the full stylesheet for every palette but Cuoio, which held it up for over a second on a slower
computer. The build now does the shared part once, for every palette, slide size, saved theme and math deck, and the page
adds the few kilobytes that differ. Slides and exports are unchanged.
