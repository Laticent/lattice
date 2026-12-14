---
origin: 3581
priority: P3
recorded: 2026-12-13
area: website
severity: low
swimlane: docs/src/lib/web-image-fetch.ts
deferred: off-path — found by the picture-policy checker in code #4042 shipped; the policy PR changes how an import is saved, not what the fetch frame accepts
source: https://github.com/Laticent/lattice/issues/3581
---
# A WebP imported from the web is reported as "too large"

why now   — The sealed frame (`lib/packages/image-fetch-shell.mjs`) can post `image/webp`, but the page's side
            (`docs/src/lib/web-image-fetch.ts`) accepts only PNG and JPEG, so a sane WebP falls into the
            `too-large` branch and the author is told the wrong reason. `fileNameFor` would also name a WebP `.png`.
next      — Accept `image/webp` on the page's side (the Library stores WebP), name it `.webp`, and add the case to
            `web-image-import.test.ts` and the frame's e2e.
done when — "Import them" brings a WebP from a CORS-sharing site into the Library as a WebP, named `.webp`.
