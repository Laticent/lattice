---
origin: 4456
priority: P3
recorded: 2026-12-21
area: website
severity: low
swimlane: engineering/decisions/2026-12-21-lente-code-complete-plan.md §2
deferred: off-path — fixing it moves the Studio's caption export bytes, which PR 4 does not touch; the same class of drift PR 4 fixed in narration
source: https://github.com/Laticent/lattice/pull/4456
---

# The Studio's Captions export pairs section i with shown slide i, which drifts on a heading-split deck

why now   — `share-export.ts` `shareCaptions` keeps "section i and `shownSlides[i]` agree", but a slide split on headings or
            a split panes slide renders several sections, so every later section pairs with the wrong slide's `say:`
            and chart narration. Read in the code during PR 4 (2026-12-21); not reproduced in a download yet.
where     — `shareCaptions` (`allSlides`, `shownSlides`, the section list); the fix reads Lente's `pageRuns` with `shown`,
            as narration-projection.ts `shownRuns` does.
done when — each caption track carries its own page's `say:` and chart narration on a deck with heading parts and panes.
evidence  — a unit test on that deck: the tracks per page, before and after; the owner's sign-off on moved caption bytes.
verify    — a Studio Captions download of `examples/lente-pages.md`.
