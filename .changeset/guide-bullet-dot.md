---
"@laticent/lattice": patch
---

The Guide's ripple on a bullet now lands on the dot the browser draws, not 10 to 13 pixels to its right, so it no longer crosses the bullet's first words.

A list's default dot is drawn by the browser, and each engine puts it somewhere slightly different. The Guide now centers an outside `disc`, `circle` or `square` marker 0.78 em left of its item, measured from the painted dot in Chromium, WebKit and Firefox. It lands within 3.5 pixels of the dot in all three; before, it sat flush against the words. A theme that draws its own marker text, such as the sketch style's dash, keeps the old placement. A list that hides its marker (`::marker { content: '' }`) no longer gets a mark on a dot it does not draw. Narrated HTML exports and Present in the Studio both get the fix.
