---
"@laticent/lattice": patch
---

PDF export places an image or SVG that sets `pointer-events: none` correctly.

The writer's cover check skipped such an element, so it read as covered by whatever painted under it: the image stayed in the page photo, the page was taken sharper, and an SVG's shapes and text stayed out of the vector layer. The check now sees the element for its own test and puts the author's value back after.
