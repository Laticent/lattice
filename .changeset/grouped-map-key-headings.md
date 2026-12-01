---
---

A `grouped` map whose regions span more than one continent renders again on portrait, square and mobile pages. Before, the key gave a size only to its first continent heading, so the second heading crashed the render and the whole deck failed. Every heading now sets at the heading size, each continent's entries sit under their own heading, and when it is shorter the groups stand side by side in up to three columns under the basemap, which leaves the map more room. 16:9 slides, and every other chart kind, render byte for byte as before.

On a portrait, square or phone page, a long key no longer shrinks a keyed map more than it must. The map takes the largest of 70%, 60% or 50% of the widest it could draw there at which the key still prints at 11pt or more, without going over capacity. A key too long for even half the width keeps the layout it had. The five-continent grouped map on a portrait page grows from 57% to 66% of that width. No map prints its key smaller than before, and every map at 16:9 renders as before.
