studio: +441
A light/dark toggle in the Studio keeps the stylesheet it already loaded (`splitModeRule` in
src/playground/single-slide-render.ts): the dark palette's one `color-scheme` rule rides in its own small
style element, and the shared sheet is keyed on its content without that rule. The code that finds the rule
safely (top level only, nothing after it setting color-scheme) and the mode element are +441 B gz on the
Studio's eager single-slide-render chunk, as CI measured against main at 6fdd2a1. In exchange a toggle stops
re-parsing the 1.46 MB sheet: 205.7 ms to 16.7 ms at 4x CPU (docs/scripts/frame-bench.mjs).
