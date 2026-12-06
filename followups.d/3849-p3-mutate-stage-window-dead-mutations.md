---
origin: 3849
priority: P3
recorded: 2026-12-06
area: website
severity: low
swimlane: engineering/decisions/2026-08-24-stage-console-split.md §12
deferred: off-path — the four mutations target the Stage controller's loss classification, which #3849 does not touch
source: https://github.com/Laticent/lattice/pull/3849
---

# Four `mutate:stage-window` mutations no longer apply to the code they pin

why now   — `npm run mutate:stage-window` on #3849 reads `12 mutations · 8 killed · 0 survived · 4 did not apply`.
            The four that do not apply also fail to apply on `main` at 73b61917 (the maker-checker on #3849 checked
            `git show 73b61917:docs/src/components/studio/present/stage-window.js`): their search strings
            (`CLOSED_GRACE_MS`, `seq !== ownSeq`, the poll's loss reporting, the teardown's `lossTimer` clear) are gone,
            so the cells they were written to prove can fail are unpinned.
              - classify `closed` synchronously — no grace window
              - a re-opened Stage still gets the old one's obituary
              - the poll reports every loss as a death
              - teardown leaves a classification walking (a timer outliving its window)
where     — tools/mutate-stage-window.mjs (the four entries); docs/src/components/studio/present/stage-window.js
            (the Stage controller's loss handling, wherever it now lives).
done when — each mutation targets the current code and is KILLED, or is deleted with a line saying which cell
            covers the behavior instead; the tool reads `0 did not apply`.
verify    — `npm run mutate:stage-window`.
