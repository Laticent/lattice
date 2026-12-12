---
"@laticent/lattice": patch
---

The slide camera can carry only the rules a slide uses, about a quarter of the cost of a Studio slide-map poster, which the posters take up next.

`captureSlideCanvas(section, { sheet: 'slide' })` cuts the page's stylesheet down to the rules that can reach the slide, from the source text, byte for byte, so the picture is identical to one taken with the whole sheet (checked on every slide of the layout and data-viz galleries, light and dark). In a Studio frame the whole engine sheet is about 1.5 MB, and a poster measured with it went from about 175 ms to about 40 ms in Chromium. The default is unchanged (`sheet: 'page'`), so no export changes. The camera also reads a linked stylesheet once instead of on every shot.
