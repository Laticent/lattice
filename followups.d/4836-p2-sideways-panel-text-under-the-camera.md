---
origin: 4836
priority: P2
recorded: 2026-12-31
area: website
severity: medium
swimlane: engineering/decisions/2026-08-10-input-verb-parity.md
deferred: off-path — `main` has it on every sideways panel, and it needs a look on a real iPhone first: the Simulator does not draw the camera
source: https://github.com/Laticent/feybon/pull/4836
---

# On a sideways iPhone, a Studio panel's text may stand under the camera

why now   — the panels read no `safe-area-inset-left` or `-right`. In the Simulator's pictures (iPhone 17 Pro, run
            52873589241) the Back button starts about 21 points from the edge, and on the phone the camera covers about 11
            to 48 points there, in the middle of the edge. `main` does the same. Seen by the session on #4808, not checked
            on a phone.
where     — `docs/src/components/ui/tokens.css`, the sideways block (`.lx-sheet-bottom.p-0`), and `PresentOverlay.tsx`, which
            already reads both insets.
done when — nothing you read or tap in a sideways panel is under the camera, either way round, and nothing changes upright.
verify    — a photo of Slide settings on a sideways iPhone, before and after.
