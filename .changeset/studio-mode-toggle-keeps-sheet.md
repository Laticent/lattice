---
---

Switching the Studio between light and dark is about ten times faster. The preview keeps the stylesheet it already loaded and changes only the one rule that differs, instead of reading the whole 1.5 MB sheet again (205 ms to 17 ms on a 4× slower CPU).
