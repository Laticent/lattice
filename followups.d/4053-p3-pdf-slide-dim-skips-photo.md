---
origin: 4053
priority: P3
recorded: 2026-12-12
area: imagery
severity: medium
swimlane: engineering/decisions/2026-12-09-image-callouts.md
deferred: off-path — the cause is the PDF composer (lib/core/pdf-compose/read-slide.mjs), a core change with its own checker; the dim= PR keeps main's slide-wide mask unchanged and fixes the default
source: https://github.com/Laticent/lattice/pull/4053
---

# In a composed PDF, a slide-wide spotlight (`dim=slide`) does not dim the photo

Found building `dim=` (owner, 2026-12-12). On the page and in the Studio, `dim=slide` darkens the whole slide, photo
included, and the labels paint above it. In the PDF that `lattice` composes, the photo stays at full strength: the dim
is a masked rect, the composer leaves any masked shape in its captured photo (`masked = 'mask'`, read-slide.mjs ~line
562), and the picture is drawn over that photo. `main` has the same result for its slide-wide spotlight.

Drawing the dim as a plain even-odd path fixes the photo (the composer draws it as vector), and the `dim=picture`
default does exactly that. For the slide-wide dim it is not enough: the composer's `covers` check samples a grid of
points, and plain labels (no plate) fall between the samples, so the vector dim was drawn over them, which breaks "a
spotlight never darkens a label".

Start from `makeOverlayModel` in `lib/core/pdf-compose/read-slide.mjs`: a shape whose box meets a positioned text or
painting box that comes after it in paint order is covered, whatever the sample grid finds. Then draw the slide-wide dim
as the same even-odd path.

done when — a `dim=slide` export's PDF dims the photo outside each opening and leaves every label at full strength, with
a test that reads both from the PDF's pixels and fails before the fix.
