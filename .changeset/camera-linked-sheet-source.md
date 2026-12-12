---
"@laticent/lattice": patch
---

Lattice Studio's slide map draws layout slides in their own paper again, not on black.

The map's posters photograph the Studio's live frames, which link the engine stylesheet as a `blob:`. The camera rebuilt that stylesheet from Chrome's read-back of its rules, and Chrome reads back a shorthand that holds a CSS variable, and is followed by one of its own longhands, as empty longhands (`border-top: 4px solid var(--c); border-top-width: 6px` comes back with no style or color). So most layout slides lost their background in the poster, while chart slides kept their color. The camera now fetches a `blob:` stylesheet's source once per address, from its own page, since the Studio frame may not fetch it. It falls back to the rules when it cannot read the source, or when the sheet was edited and no longer matches it. Exports are unchanged: the images and PDF exports of 8 layout slides, light and dark, are identical before and after.
