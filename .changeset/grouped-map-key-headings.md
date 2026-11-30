---
---

A `grouped` map whose regions span more than one continent renders again on portrait, square and mobile pages. Before, the key gave a size only to its first continent heading, so the second heading crashed the render and the whole deck failed. Every heading now sets at the heading size, each continent's entries sit under their own heading, and when it is shorter the groups stand side by side in up to three columns under the basemap, which leaves the map more room. 16:9 slides, and every other chart kind, render byte for byte as before.

A keyed map on a portrait, square or phone page now keeps its basemap at least 70% as wide as the widest it could draw there. A long key shrinks its type, adds columns or goes over capacity before it shrinks the map: the 15-state stress map grows from 45% to 65% of that width on a portrait page (it was already over capacity), and the five-continent grouped map from 57% to 72%. Maps with short keys, and every map at 16:9, render as before.
