---
"@laticent/lattice": patch
---

The slide camera can carry only the CSS rules a slide uses, which takes a Studio slide-map poster from about 175 ms to about 40 ms in Chromium once the posters turn it on.

`captureSlideCanvas(section, { sheet: 'slide' })` cuts the page's stylesheet down to the rules that can reach the slide, from the source text, byte for byte, and its pictures are identical to the whole sheet's on every slide of the layout and data-viz galleries, light and dark. A Studio frame links the whole engine sheet, about 1.5 MB. The default is unchanged (`sheet: 'page'`), so no export changes. The camera also reads a linked stylesheet once instead of on every shot.
