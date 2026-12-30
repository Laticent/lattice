---
origin: 4793
priority: P2
recorded: 2026-12-30
area: engine
severity: medium
swimlane: docs/src/components/studio/export/settled-canvas.js
deferred: off-path — already on main and in Chromium, not Firefox; the Firefox fix neither causes nor changes it
---

# Chromium's first export loses a logo whose SVG holds a PNG

why now   — the checker of #4793 found it while trying to break that fix. Logo files that wrap a PNG in an SVG are common, and the
            person exporting gets no warning.
where     — `docs/src/components/studio/export/settled-canvas.js`. In Chromium the first image export after opening a deck leaves out a
            logo-wall SVG that contains an `<image>` with a PNG. The same on `main` and on #4793. None of our own SVGs has one.
done when — the first export in Chromium draws such a logo, with a browser test that fails without the fix. Check PDF, PowerPoint,
            LibreOffice and print too: only images were tried.
evidence  — serve an SVG holding a 400x200 PNG from the site, put it on a logo wall as slide 2 of a new deck, and export images first.
verify    — tier 1 checker; ordinary files against `main` in three browsers.
