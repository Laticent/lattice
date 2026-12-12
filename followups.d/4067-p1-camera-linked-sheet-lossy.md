---
origin: 4067
priority: P1
recorded: 2026-12-12
area: engine
severity: high
swimlane: engineering/pipeline.md §4a2
deferred: off-path — the fix changes every Studio export's bytes, which needs the owner's sign-off on dark and light renders; same on main
source: https://github.com/Laticent/lattice/pull/4067
---

# The camera reads a Studio frame's engine sheet through Chrome's lossy `cssText`

```text
  P1 · [no ticket] read a linked sheet's source text, not its rules, in the slide camera
       seen      — lib/core/slide-camera.mjs `pageSource` reads every <link>ed sheet as its rules'
                   `cssText`. A Studio frame links the engine sheet as a `blob:` (5,763 rules), and
                   Chrome serializes 314 of its declarations as empty longhands (`background-image: ;`,
                   `border-top-color: ;`) and changes 29 rules in a round trip, the slide's own
                   section rule among them (measured 2026-12-12, docs e2e probe on the Studio).
                   Every Studio export picture (PDF, PowerPoint, images) and every map poster is drawn
                   from that text. Same on main. engineering/gotchas/export.md has the mechanism.
       why now   — an export can lose a background, a border or a padding the slide shows.
       where     — lib/core/slide-camera.mjs `pageSource` / `linkedSheetText`; the Studio frame's
                   sheet link (docs/src/playground/deck-preview.js).
       done when — the camera carries a linked sheet's source text (fetched once per address, or
                   handed over by the host), and a test shows a rule with a var() shorthand drawing
                   the same in the picture as on screen.
       evidence  — dark and light renders of a demo deck exported before and after, to the owner.
       verify    — the export parity journey (docs/e2e/journeys/chart-export.spec.ts) and the
                   owner's sign-off on the renders (the Quality Bar's export rule).
```
