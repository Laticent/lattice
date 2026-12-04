---
---

The documentation site now shows its own typefaces on a first visit: body text and bold were in the system fallback on every docs page in Chromium.

Under `font-display: optional` a face shows on a first visit only if the page preloads its file. The site's body weight (400) and bold (700) pointed at static font files no page preloaded, and the catalog pages and Features preloaded nothing. Outfit is now one variable face from the file every page preloads, which also drops two downloads, and every catalog page and Features preload the site faces. `docs/e2e/font-preload.spec.ts` now fails a page, on one route per shell, that fetches a font file it does not preload. Issue #3785, slice 0a.
