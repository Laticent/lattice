---
---

The Studio at feybon.studio now lets browsers keep its build files for a year, so a visitor returning hours later no longer waits while the browser checks each one with the server.

Cloudflare Pages sent `max-age=14400, must-revalidate` on the content-hashed build files (`/_astro/*` and the hashed playground folder), so a browser without the Studio's service worker that came back after 4 hours asked the server about each one again: 245 of them on the Studio's first screen. They now carry `public, max-age=31536000, immutable`, and every docs build fails if a file it would freeze is not covered by the hash in its URL. The server now sends `/sw.js` with `no-cache`.
