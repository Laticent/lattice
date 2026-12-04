---
---

Six documentation pages no longer scroll sideways on a 320 px phone: the layouts index, the heatmap and quadrant layouts, the Segno Languages Learn page, the Vetrina demo and the Plugins hub.

Four causes, each fixed where it starts. Grid tracks sized to their widest child's minimum now use `minmax(0, 1fr)` (the catalog groups, the Learn page lists, the Vetrina board). Long inline code and slash-joined words in a layout page's prose now break when they must. A layout card's name and its three badges now wrap. `docs/e2e/narrow-320.spec.ts` holds the six pages. Issue #3785, slice 0e.
