---
"@laticent/lattice": minor
---

Gray diverging charts now show which side of zero a value is on. A theme with no two hues to give (`a11y-achromatopsia`, and every `--print` export) builds its diverging ramp in lightness by distance from zero, the same on both sides, so a −3 and a +3 share one gray. The side is drawn as marks: a minus on every cell or region below zero and a plus above it, with none on the neutral middle. They go only where nothing else says the sign: on a `map diverging`, on a `heatmap diverging` that prints no numbers, and on the key of a diverging bar chart (its bars show their side by the zero line). Every mark is whole and clear of its shape's edge, a key swatch shows its cells' marks, a chart finish that repaints a step repaints its marks' ink with it, and the marks grow with `venue:` so they keep their size from the back row. On a world map, a country too small to hold a readable mark keeps its sign in the key.

A gray theme names the marks' ink with one token per step, `--div-N-mark` (THEME 1.0 §4.1). `lib/theme/ramps.js` emits it for any gray diverging ramp, a theme the Studio derives included, at 2:1 on its step. A theme with two hues names none, and its charts draw no marks. The theme gate reports a theme whose diverging ends are grays and that names no mark ink.

A heatmap now prints its numbers all or none: if any number would not fit its cell, none print, so a grid never mixes cells with numbers and cells without. A number on a heatmap cell, and one beside a horizontal bar, now sits centered on its mark instead of riding a little high. A value typed with a hyphen (`-0.9`) prints with a true minus (`−0.9`) on bar labels and map keys, as heatmap numbers already did.
