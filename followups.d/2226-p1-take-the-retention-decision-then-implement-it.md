---
origin: 2226
priority: P1
recorded: 2026-09-22
area: website
severity: high
swimlane: engineering/decisions/2026-09-15-playground-asset-retention.md
source: https://github.com/Laticent/lattice/pull/2226#issuecomment-5673609887
---

# Take the retention decision, then implement it

Backfilled verbatim from the continuation brief on #2226 (merged 2026-09-15).
Triaged 2026-09-24 against `main` at 6110a1e: still open. Also carries #2217 P1, the same decision (that file is deleted as a duplicate). `sync-playground-assets.mjs:292` still `rmSync`s the whole `v/` tree. #2226 already corrected the `sw.js` comment that #2217 flagged.

**2026-10-08 (#2615):** the window also hits Astro's own `/_astro/` chunks, not just `playground/v/`. GitHub Pages serves HTML with `max-age=600`, so for ten minutes after a deploy a cached page can name an island chunk that is gone, and the Studio hung on its shell (reproduced in WebKit). #2615 recovers by swapping to the fresh page once; retaining the previous deploy's `/_astro/` files would close the window instead. Weigh that alongside A/B/C.

```text
  P1 · [no ticket] Take the retention decision, then implement it
       why now   — every deploy re-opens the window; #2226 only documented it.
       the ask   — the human picks A, B or C from the note. Recommendation: B.
                   Do NOT pick for them (shared state outside the branch).
       where     — A: sync-playground-assets.mjs's rmSync, AND asset-version.mjs
                   FIRST — assetVersion() takes readdirSync's dirs[0], measured to be
                   reliably the LOWEST hash, so retention without a pointer file bakes
                   a stale hash into every page. B: sync writes v/current.json, and
                   theme-fetch.ts re-resolves themeBase on a 404 for a palette in the
                   page's own catalog — KEEP the negative 404 cache for the
                   -dark-companion case. C: stage the themes subtree unversioned.
       done when — the chosen option ships with a test pinning its behavior, and a page
                   that straddles a deploy recovers or is proven bounded.
       evidence  — per-asset curl status across a simulated deploy, before and after,
                   the way #2226 did it. Costs already measured: one hash dir =
                   12 MB / 437 files; palettes/ = 1.6 MB / 51.
       verify    — tier 1 checker: it changes what the deploy PUBLISHES and the failure
                   mode is invisible until a deploy has happened.
```
