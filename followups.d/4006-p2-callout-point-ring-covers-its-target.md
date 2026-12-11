---
origin: 4006
priority: P2
recorded: 2026-12-11
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-09-image-callouts.md
deferred: off-path — #4006 frames every callout as a span, so no point marker ships in it; the fix changes the point marker's look in every export, which needs the owner's sign-off on dark and light renders
---

# A point callout's ring and dot cover the thing it points at

why now   — The owner, reviewing #4006's renders: "it obscures the actual content we are aiming to highlight",
            and "this is true for some but not all". A point callout (`x=8, y=3`, `for=C3`, a named point)
            draws a ring of radius 12 to 28px centered on the spot, plus a filled dot at its center
            (docs/src/lib/cartiglio/svg.ts `markSvg`, shape `ring`). Its halo and ink strokes and the dot sit on
            the target, so a small control (a toolbar pill, an icon, a word) is covered by the mark naming it.
            A span (`x=4-12, y=1-6`) does not: its stroke is inset inside the region, so what it frames stays
            readable. That is why some callouts obscured their target and others did not.
where     — docs/src/lib/cartiglio/svg.ts (`markSvg`, the ring branch) and layout.ts (ring radius, line ~56 and
            ~218); the design note's §Style table, which describes the marker.
done when — A point marker never covers its target: for example a ring with no center dot whose radius clears
            the target, or a marker offset from the spot with its leader ending at the spot. Pick one with the
            owner, from dark and light renders. A pixel test fails when the marker's ink covers the 8px around
            the spot.
verify    — Render examples/image-callouts.md and a point callout on a small pill (`x=8, y=3` on
            examples/media/getting-started/present.jpg, gallery) in cuoio and cuoio-dark, and look: the label
            under the mark stays legible.
