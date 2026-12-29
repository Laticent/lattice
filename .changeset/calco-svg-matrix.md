---
"@laticent/calco": minor
---

`readSlide` and `captureOfficeSlides` take `svgMatrix`, so an SVG picture in a scaled box is placed right in Safari.

Safari leaves the CSS transforms of the HTML around an `<svg>` out of `getScreenCTM()`. Name a page global that returns the corrected matrix, the way `css` names the CSS reader. Without it, nothing changes.
