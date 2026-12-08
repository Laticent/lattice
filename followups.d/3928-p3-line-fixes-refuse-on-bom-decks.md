---
origin: 3928
priority: P3
recorded: 2026-12-07
area: engine
deferred: off-path — found by PR 3928's checker; it predates that PR and touches every line fix (the fix bridge's front-matter reading), not the note fixes
severity: low
swimlane: lib/authoring/squadra/bridge.js
source: https://github.com/Laticent/lattice/pull/3928
---

# Every line fix silently refuses on a deck that starts with a byte-order mark and has front matter

```text
  P3 · [no ticket] make the fix bridge read front matter after a BOM, as lint does
       why now   — on `main`, a deck that starts with U+FEFF and front matter gets no line fix from
                   Fix all or `lattice lint --fix` (`pagination-comment-retired` measured, and the new
                   `note-key-retired` fixes), and the run reports nothing skipped. `applyFix` alone
                   works; the driver's run does not. Suspect: bridge.js `FRONT_MATTER` has no `﻿?`
                   while lint-core's readers do, so the bridge's slide count and the lint's disagree
                   and the driver reverts the fix as a shape change.
       done when — a test: a BOM deck with front matter and one fixable finding per kind (a line
                   fix, a front-matter fix, a whole-deck rewrite) comes out of `fixAllDetailed` fixed,
                   BOM kept, with nothing skipped.
       cost      — under an hour, plus the test.
```
