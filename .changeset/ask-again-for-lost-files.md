---
"@laticent/feybon": patch
---

The Studio starts on a connection that loses files.

A phone could lose one of the Studio's many startup files, and the Studio then stayed on its placeholders until you pressed Reload. The lost file is now asked for again by itself. If the start still fails, the page reloads itself up to twice, then stops and offers Reload.
