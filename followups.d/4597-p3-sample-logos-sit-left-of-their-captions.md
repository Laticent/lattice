---
origin: 4597
priority: P3
recorded: 2026-12-30
area: engine
severity: low
swimlane: lib/samples/logo-acme.svg
deferred: off-path — the sample artwork, seen while comparing Firefox's exports; the export fix does not touch it
---

# The sample logos sit left of the captions under them

why now   — the command center saw it in #4597's before and after pictures: Acme's logo is centered about 18 px left of the
            word "Acme". It is the same on the live slide, in Chromium and in Firefox.
where     — `lib/samples/logo-*.svg`. The logo's box is centered on its caption (184.04 px and 184.04 px at 1280 px), but
            the drawing fills only the left part of its `viewBox="0 0 240 80"`. `logo-wall.docs.md` tells authors to crop a
            mark's `viewBox` to its ink; 12 of our 16 samples share one box, `0 0 240 80`.
done when — each sample's `viewBox` fits its ink, and a captioned logo wall centers logo over caption within 2 px. The
            wall sizes marks from that box, so the samples will draw at new sizes: the gallery goldens change and need a look.
evidence  — render the gallery's logo wall ("Eight source systems already feed the intake") and compare the centers.
verify    — tier 1 checker, light and dark renders.
