---
---

A `grouped` map whose regions span more than one continent renders again on portrait, square and mobile pages. Before, the key gave a size only to its first continent heading, so the second heading crashed the render and the whole deck failed. Every heading now sets at the heading size, each continent's entries sit under their own heading, and when it is shorter the groups stand side by side in up to three columns under the basemap, which leaves the map more room. 16:9 slides, and every other chart kind, render byte for byte as before.
