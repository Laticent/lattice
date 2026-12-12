---
"@laticent/lattice": patch
---

A webpage exported from the Studio now keeps a split slide's pages on one shared top line, as the CLI's export always did, so the content no longer jumps up and down between the pages of a split slide.
Both exports now run the same layout passes, in the same order: equal card tags, the split cover's lift, and the split run's shared placement.
