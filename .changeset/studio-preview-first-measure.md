---
---

The Studio's slide preview now lays out at its settled size the first time it appears. Before, a desktop first visit drew the slide box 40 px wide for up to half a second, hidden behind the startup placeholder, before it grew to fit the pane.

The preview measured its pane before the editor and preview split had given the pane any width, and counted the pane's 20 px padding on each side as 40 px of room. It now subtracts the padding, so an empty pane is ignored, and the first real size lands before the frame paints. On a desktop first visit the box now takes one committed width where it took two (40 px, then 708 px). On a phone it now takes 358 px straight away instead of 390 px first. No package changes: the Studio ships in none of them.
