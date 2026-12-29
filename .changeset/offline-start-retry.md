---
"@laticent/feybon": patch
---

In Chrome, Edge and Firefox, the Studio no longer gets stuck on its placeholders when it starts with no network and the browser drops one of its files. In Safari this holds for the Studio's main file only.

With no network, the second try now uses the copy already stored on your device. Before, it failed too, and the Studio stayed blank until you reloaded.
