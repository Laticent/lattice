---
"@laticent/lattice": minor
---

Arrows, math signs, currency, enclosed numbers and dingbats now draw from a font Lattice ships, so they come out the same in a PDF made on any computer.

Lattice Symbols now sits after the deck's own face in every font stack, before any system font. It starts from Inter, the design's own sans, cut fuller and sized to Outfit's x-height, with Noto Sans Math and Noto Sans Symbols for what Inter lacks; code gets a fuller JetBrains Mono, so columns stay aligned. The five slices are about 150 KB together, and an export carries only the slices a deck uses. Before, Chrome drew `→ ≥ ① ⌘` from whatever the build machine had installed. Noto Color Emoji also moved ahead of the system fonts, so an emoji in code no longer draws from a system mono face. A new lint warning, `uncovered-glyph`, names any character no bundled font draws. Chinese, Japanese and Korean, and letters outside the Western European set (Polish ł, Turkish ğ), still draw in each computer's own font and get the warning.
