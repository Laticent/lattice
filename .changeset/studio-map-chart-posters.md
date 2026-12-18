---
"@laticent/lattice": patch
---

Chart slides in the Studio's slide map now look like the slide, in light and dark, instead of showing black fills and overlapping axis labels.

The map's still pictures (posters) were taken with html-to-image, which copies styles onto HTML elements but skips everything inside an `<svg>`, so every chart's marks lost their series color and their type size. Posters now use the shared slide camera, the one the exports and the CLI already use, which draws the slide with its own stylesheet. Each poster carries only the CSS rules its slide uses, so it costs less than before: about 40 ms in Chromium. Posters stored by an earlier version are retired, so a returning visitor's map redraws its charts correctly.
