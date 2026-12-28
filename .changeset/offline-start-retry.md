---
"@laticent/feybon": patch
---

The Studio no longer gets stuck on its placeholders when it starts with no network.

Sometimes the browser drops one of the Studio's files while loading it. The second try now uses the copy already stored on your device. Before, offline, it failed too, and the Studio stayed blank until you reloaded.
