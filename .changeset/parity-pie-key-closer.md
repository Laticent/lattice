---
"@laticent/lattice": patch
---

A Mermaid pie with a large key exports with the same key spacing from the Studio's Share menu as from the CLI's `--player`.
The step that spaces a pie's key rows to fit the text recognized only the way the CLI writes an empty swatch (`<rect …/>`). The Studio's export passes Mermaid's own markup, `<rect …></rect>`, so its key kept the tighter default rows. It now reads both forms.
