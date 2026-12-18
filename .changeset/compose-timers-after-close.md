---
"@laticent/lattice": patch
---

Closing the Studio's Compose editor right after opening a note no longer leaves a timer that throws.
The note's caret hold now uses the note field's own page, and the editor cancels its pending ghost-caret frame when it closes. Before, a page torn down in that moment met "document is not defined".
