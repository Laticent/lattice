---
origin: 4328
priority: P2
recorded: 2026-12-18
area: website
severity: medium
swimlane: engineering/jank.md
deferred: off-path — the 〰️ Jank Desk's budget for 12-18 is spent
source: https://github.com/Laticent/lattice/pull/4328
---

# The welcome modal blocks the Studio and the Playground on arrival

```text
why now   — the hint sweep on #4328 (items 2 and 3): "Welcome to Lattice" is a modal on first arrival in the
            Studio and the Playground. After the tour, a second modal "That's the shape of it" only closes with
            "Start building", one click just to start work.
where     — docs/src/components/studio/WelcomeCard.tsx (:48 and :81 on 2026-12-18; opened near StudioShell.tsx:4431);
            docs/src/components/playground/guided-tour.js:109 → PlaygroundTourCard.tsx:40.
done when — the welcome is a non-modal offer that never blocks the page, and the end card is gone or leaves on its
            own.
evidence  — 1440 and 390 shots of first arrival; a click count from arrival to the first edit.
verify    — an e2e on a fresh profile that edits without dismissing anything; tier 1 checker.
```
