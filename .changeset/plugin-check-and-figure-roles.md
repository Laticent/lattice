---
---

The Studio checks a deck's diagrams, and bakes them into a Webpage export, through the plugin contract instead of code that names Mermaid. A plugin can now declare two in-tree roles (spec/LPM.md §4.8 and §4.9, 0.16-draft). The first is `check`: `<name>.check.mjs` returns the plugin's own verdict on one of its fences, drawn in the preview's sandboxed frame. The second is `figure`: `<name>.figure.mjs` turns a live figure into the shape the CLI's bake writes. The build lists them in `lib/plugins/checks.generated.mjs` and `lib/plugins/figures.generated.mjs`, and Mermaid declares both.

The chat now reads each plugin's diagnostics under the plugin's title ("Mermaid diagrams: …"), not under a fixed "Mermaid parse errors" heading. A deck with more than 40 diagrams, or one over 20,000 characters, now gets no answer for its diagrams rather than a "clean" verdict on the ones that were checked. Mermaid's `hostApi` list is gone, and the structure gate's ceiling falls from 14 files to 11. Exported files do not change.
