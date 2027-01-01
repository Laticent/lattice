---
"@laticent/feybon": minor
---

Logo walls show every logo in its own colors, on equal tiles that follow the deck's palette.

Each logo stands in the middle of its tile at the same visual weight, and the tile is light or deep, whichever the logo stands out from. Add `bare` to a wall for the one-color drawing without tiles. SVG, PNG, WebP and JPEG logos all work.

The corner logo gets the same tile, in its own colors, instead of the gray watermark. Existing decks change: write `bare` on the `logo:` line for the watermark, or `class=logo-bare` on one slide. A color word such as `accent` still shows the logo without a tile.

**Breaking:** the logo words `plate` and `no-plate` are now `tile` and `bare`. `feybon lint --fix` renames them.

A logo drawn under 11 points high gets a hint to use the company's stacked logo, in the Studio and on the command line.

On a `bare` wall, a JPEG or a logo on a white box shows as it is. It was a solid box.
