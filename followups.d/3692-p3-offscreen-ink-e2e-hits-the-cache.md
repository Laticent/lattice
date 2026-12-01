---
origin: 3692
priority: P3
recorded: 2026-12-01
area: website
severity: low
deferred: off-path — the off-screen e2e predates #3692 and is outside its diff; reaching the estimate needs a way to load a deck with slide 1 never shown
swimlane: docs/src/components/studio/photo-verdict.ts
source: https://github.com/Laticent/lattice/pull/3692
---

# The off-screen ink e2e may never reach the photo-file estimate

```text
  P3 · [no ticket] make the off-screen ink e2e reach readEstimate, not the kept fix
       why now   — On #3692, an asset: copy of photo-contrast-coach.spec.ts "a thin card on a slide
                   that is not on screen still gets the one ink, read from the photo itself" stayed
                   green with photoUrl() forced to return null, on desktop Chromium, source held
                   broken for the whole run. Likely cause (read from the code, NOT proven):
                   typeDeck puts slide 1 on screen while it types, its live verdict is kept
                   (keepFix), and the off-screen tooltip then answers from cachedFix, so
                   photo-verdict.ts readEstimate never calls photoUrl. The sample: original
                   probably has the same gap.
       where     — docs/e2e/photo-contrast-coach.spec.ts; docs/src/components/studio/photo-verdict.ts
                   readEstimate; photo-ink-read.ts cachedFix / photoUrl.
       done when — the test seeds the deck without slide 1 ever on screen (or clears the kept fix),
                   and goes red when photoUrl returns null; then an asset: variant is added.
       evidence  — the unit test media-urls.reads.test.ts "the ink read of a Library photo" covers
                   photoUrl directly (red without the lowercasing, and when it reads the whole shelf).
```
