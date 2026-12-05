---
"@laticent/lattice": minor
---

Gray diverging charts now hatch their low half, so a reader without color can tell the two signs apart. A diverging ramp with no two hues to give (`a11y-achromatopsia`, and every `--print` export) runs light to dark like a sequential one. Its low half, steps 1 to 4, now carries diagonal stripes: on the cells of a `heatmap diverging`, the regions of a `map diverging`, the bars of a `bar diverging`, and their key swatches. The stripes cut through the shape, so each step keeps its own gray, and the value printed on a hatched heatmap cell sits on a solid ground in that step's gray.

A theme turns the hatch on with one new token, `--div-low-texture` (THEME 1.0 §4.1). `lib/theme/ramps.js` emits it for any gray diverging ramp, including a theme the Studio derives, so no theme sets it by hand. A theme with two hues leaves it unset and its charts render as before.
