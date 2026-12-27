---
---

The Studio's memory no longer grows with every edit.

Each time you typed and paused, the Studio kept its whole state from before the edit and never let it go. After 400 short edits on a 60-slide deck it held 288 MB of page data; now it holds 46 MB. Editing with the slide map open had the same fault, and the undo history could keep a copy of the deck for a step. Both are fixed too.
