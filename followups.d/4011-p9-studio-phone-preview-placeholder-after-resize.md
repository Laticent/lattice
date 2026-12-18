---
origin: 4011
priority: P9
recorded: 2026-12-11
area: website
severity: low
swimlane: docs/src/playground/single-slide-render.ts
deferred: off-path — unconfirmed; seen only when an automated page resizes the Studio from 1440 to 390 px, in evidence capture
source: https://github.com/Laticent/lattice/pull/4011
---

# After a desktop-to-phone resize, the live preview can show a half-painted placeholder of a picture slide

why now   — Capturing #4011's callout-grid evidence (docs/e2e/callout-grid.spec.ts, `LATTICE_EVIDENCE_DIR`), the phone
            shot taken right after resizing the Studio from 1440×900 to 390×844, with the grid OFF, showed the slide as a
            pale placeholder with a narrow striped strip where the photo should be, after the screen canvas reported
            `pending: false` and every finite animation had ended. With the grid on, a later shot of the same page
            painted correctly. Not caused by the grid: the placeholder appears with nothing of #4011's on the slide.
where     — The screen-canvas re-render after a resize (`__latticeScreenCanvas`, `sc.rerender`) in
            `docs/src/playground/single-slide-render.ts`; the picture is `sample:photo-square.jpg` on an `image` slide.
done when — A real phone (or a 390-wide window) resized from desktop width paints the picture slide fully once the
            re-render settles, or the cause is shown to be the evidence harness alone.
evidence  — /studio-nogrid-390.png from `LATTICE_EVIDENCE_DIR=… npx playwright test e2e/callout-grid.spec.ts` (#4011).
verify    — The same capture, and a manual resize in a real browser.
