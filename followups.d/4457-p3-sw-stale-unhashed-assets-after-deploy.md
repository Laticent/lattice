---
origin: 4457
priority: P3
recorded: 2026-12-22
area: website
severity: low
swimlane: engineering/decisions/2026-07-02-docs-pwa.md
source: https://github.com/Laticent/lattice/pull/4457
deferred: off-path — the service worker is not this PR's code, and the command center ruled it out of #4457 (2026-12-22)
---

# The service worker can serve a returning visitor last deploy's copy of a stable-named file

```text
  P3 · [no ticket] decide which unhashed same-origin files may be served stale after a deploy
       why now   — On #4457 the owner saw one first tap misbehave on a real iPhone, and a cache clear made it go
                   away. That preview URL was a fixed deploy, its own origin, so this did not cause it. But
                   production (lattice.style) is ONE origin across deploys, and docs/public/sw.js serves every
                   same-origin GET that is not under /_astro/, not under /playground/v/<hash>/ and not
                   FRESH_DATA as stale-while-revalidate: the cached copy first, the new one only on the next
                   load. Read from the code, NOT reproduced.
       what      — Files at a stable URL whose bytes change with a deploy:
                     - /playground/hljs/index.json and the grammars beside it (fence-catalog.ts reads it).
                     - /studio-samples/** images (the Getting started deck's pictures, decks.ts).
                     - the brand marks and lockups (*.svg), site.webmanifest, favicon, /og/, /examples/.
                   Each is served one load behind after a deploy. A JSON or script file a page reads at a
                   stable URL is the one that can be wrong, not just old: it can disagree with the page's new
                   hashed code. Pages themselves are network-first, and hashed chunks are cache-first and
                   always current, so a returning visitor gets new code with possibly old data.
       where     — docs/public/sw.js, the fetch handler's same-origin branch (`staleWhileRevalidate(event,
                   ASSETS)`), and FRESH_DATA, which already takes the Studio catalog JSON out for this reason
                   (owner, 2026-11-23).
       fix shape — List every stable-URL file a page READS as data or code (json, js, css, wasm) and serve
                   them network-first like FRESH_DATA, or move them under the hashed /playground/v/<hash>/
                   tree. Keep stale-while-revalidate for images, fonts and icons, where one load behind is fine.
       done when — No stable-URL data or code file is served stale; a test in the sw tests names each class.
       evidence  — A production build: load, deploy a changed hljs/index.json, reload once, and read which
                   copy the page used, before and after.
       verify    — tier 1 checker.
```
