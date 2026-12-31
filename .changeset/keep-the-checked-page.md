---
"@laticent/feybon": patch
---

When a poor connection stops the Studio's start and the page reloads itself, that reload no longer breaks off halfway, once the site's service worker is running.

The Studio already reads the new page whole before it reloads. It now opens that copy instead of asking for the page a second time. On a first visit the worker can take some seconds to start; until then a reload works as before.
