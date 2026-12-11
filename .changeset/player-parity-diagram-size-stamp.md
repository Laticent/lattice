---
"@laticent/lattice": patch
---

A deck with a Mermaid diagram exports to the same webpage file from the Studio's Share menu as from the CLI's `--player` again.
Both write each diagram's natural size onto its root style, but the Studio's export restyled the diagram after the size was written, so the browser respaced that style and the two files differed by a few bytes. The size is now written in the form the browser keeps.
