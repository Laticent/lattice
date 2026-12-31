---
"@laticent/feybon": patch
---

When a poor connection stops the Studio's start and the page reloads itself, that reload can no longer break off halfway.

The Studio already reads the new page whole before it reloads. It now opens that copy instead of asking for the page a second time.
