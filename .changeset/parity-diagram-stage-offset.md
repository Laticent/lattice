---
"@laticent/lattice": patch
---

A deck with a Mermaid xychart exports to the same webpage file from the Studio's Share menu as from the CLI's `--player`.
The Studio drew the chart in a box at the page's corner, while the CLI's box sits 8 px in. Mermaid measures an xychart's labels in page coordinates, so every position came out a few millionths apart. The Studio's box now sits where the CLI's does.
