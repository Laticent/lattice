---
origin: 4733
priority: P3
recorded: 2026-12-28
area: website
severity: low
swimlane: engineering/decisions/2026-12-04-home-story-plan.md
deferred: off-path — the clip is in the live renderer every Studio preview shares; #4733 shows a live slide only when its file of baked slides fails to load
source: https://github.com/Laticent/feybon/pull/4733
---

# A slide the live engine draws can lose the line along its bottom edge

why now   — a slide draws a line around itself. The live renderer puts the slide in a box with
            `overflow: hidden`, and a box that ends on a fraction of a pixel clips the line. The baked
            slide in the home page's Thursday scene had the same fault at 820 px, and #4733 fixed it with
            one pixel of room (`overflow-clip-margin`). A slide the engine draws live still has it. The
            venue scene, the close and the expand view clip their baked slides the old way; nobody has
            checked whether they lose the line.
where     — `docs/src/playground/single-slide-render.ts`, `frameSlot()`: the inline
            `overflow:hidden` on `.fey-frame-slot`.
done when — a live slide in a box of any size keeps all four of its lines, read from the drawn pixels
            (`docs/e2e/drawn-pixels.ts`; the pattern is `home-design-switch.spec.ts`, "the slide keeps
            the line along its bottom edge").
evidence  — home page, `bake.json` blocked so the engine draws, dark mode, two device pixels to each
            CSS pixel. At 390 px the line's two rows read 56 and 25 of 255 where the baked slide's read
            57 and 102; at 1440 px, 79 and 25 where the baked slide's read 79 and 102. The ground under it reads 25.
verify    — tier 1 checker, because every Studio preview goes through it: the Studio's preview specs on
            desktop, `webkit-phone` and `webkit-tablet`, and `present-frame-memory.spec.ts`, which
            guards the same box.
