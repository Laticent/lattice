---
"@laticent/lattice": patch
---

In Compose, a click on a checklist chip opens the item-state picker again, and a click on a link shows its address again. Both stopped working in every browser when prosemirror-view 1.44.2 arrived with #4140: that release stopped calling the editor's click handlers. The docs site now requires prosemirror-view 1.44.3, which fixes it upstream.
