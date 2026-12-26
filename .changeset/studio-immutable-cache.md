---
---

The Studio at feybon.studio now lets browsers keep its build files for a year, so a visitor returning hours later no longer waits while the browser checks each one with the server.

Cloudflare Pages sent `max-age=14400, must-revalidate` on the content-hashed build files (`/_astro/*` and the hashed playground folder), so after 4 hours a returning browser asked about each of them again, about 290 on the Studio's first screen. They now carry `public, max-age=31536000, immutable`, and staging refuses to publish a frozen file its URL hash does not cover. The service worker (`/sw.js`) sends `no-cache`. The PR previews read the same `_headers` file and get the same rules. The site, the Studio and the Playground ship in no package, so this changeset names none.
