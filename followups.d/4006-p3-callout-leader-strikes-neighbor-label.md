---
origin: 4006
priority: P3
recorded: 2026-12-12
area: imagery
severity: low
swimlane: engineering/decisions/2026-12-09-image-callouts.md
deferred: off-path — the cause is the callout router's crossing check, shipped in #4053; PR #4006 only uses it
source: https://github.com/Laticent/lattice/pull/4006
---

# A callout leader can run through a neighboring control's label

Found by the card checker on #4006's Step 6 (`examples/getting-started.md`, the `gallery` slide). The callout
`{Fullscreen and Stage, x=3.95-18.4, y=0.55-6.4}` sits on the screenshot's top toolbar. Its leader leaves the mark's left
side and runs level to the label on the left, straight through the neighboring "Slides" button's word, so the word
reads as struck out. Nothing the slide names is lost, but a line through a word is a mark sitting wrong.

The leader test checks only that a leader avoids its own target: `docs/src/lib/cartiglio/layout.test.ts` (~line 280)
calls `crosses(a, b, pill)` with the target alone, and expects a top-edge target to go straight up, out of the picture.
In the `gallery` composition it went sideways instead. Start from the lane choice in `docs/src/lib/cartiglio/layout.ts`:
prefer the lane the leader leaves the picture by soonest (here, straight up), or treat the band a target sits in as an
obstacle for its leader.

done when — a top-edge target on a `gallery` picture draws its leader out of the picture without crossing the band
beside it, with a test that fails before the fix.
