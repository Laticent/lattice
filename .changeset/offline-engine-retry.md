---
"@laticent/feybon": patch
---

With no network, the Studio no longer opens without its slide when the browser drops the file that draws it.

The Studio asks for that file again, and now gets the copy already stored on your device. Before, the second try failed too, until you reloaded. One case is left as it was: when Safari loses one of the smaller files that file loads, you still need Reload.
