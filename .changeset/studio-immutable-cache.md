---
---

The Studio at feybon.studio now tells browsers to keep its build files for a year, so a return visit downloads nothing it already has.

Cloudflare Pages sent `max-age=14400, must-revalidate` on the content-hashed `/_astro/*` files, so after 4 hours a returning browser asked about each of about 220 files again. They now carry `public, max-age=31536000, immutable`; the service worker (`/sw.js`) now sends `no-cache`, so a fixed worker reaches repeat visitors on their next load instead of up to 4 hours later. The PR previews read the same `_headers` file and get the same rules. The site, the Studio and the Playground ship in no package, so this changeset names none.
