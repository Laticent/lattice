---
"@laticent/mosaico": minor
---

`tree` has two new weights, `share` and `tiedHero`, both 0 unless you set them. `share` counts each item's part of the container, so a layout that makes every item small no longer wins by being even. `tiedHero` is what a `hero` costs when it leads by less than 2%.

`unbeaten: true` never returns a layout that another one it found beats on everything a viewer sees: empty space, crop, the smallest tile, and the hero's size and lead. Off by default.

`tree` in free order also tries the mirror image of a layout whose gutters leave no room for a track, before it drops it. About 1 result in 140 changes, to a layout that scores the same or better.
