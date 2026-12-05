---
"@laticent/lattice": patch
---

`--image-mode dark` now renders dark PNGs.

The flag applied only to image sets (`.zip`), so `lattice deck.md out.png --image-mode dark` rendered the light deck without a warning. It now sets the color mode of `.png` output too, and `light` and `dark` render exactly as a deck that declares that `color-mode:`, in image sets as well as loose PNGs, from the command line and from the Studio's Images export alike. Image sets in dark mode change slightly as a result: the slides now carry the same `dark` styling as a `color-mode: dark` deck. A palette with no dark version, such as the a11y palettes, still renders light. Any other output, such as `.pdf`, ignores `--image-mode` and now says so.
