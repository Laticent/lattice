---
origin: 3670
priority: P3
recorded: 2026-11-30
area: engine
severity: low
deferred: off-path — PLAUSIBLE per #3670's checker, not reproduced; the CLI path is fixed in #3670
swimlane: docs/src/components/studio/share-export.ts
source: https://github.com/Laticent/lattice/pull/3670
---

# The Studio's share-HTML may miss symbols the stylesheet draws

why now   — The CLI now counts a sheet's `content:` symbols the deck can show (`sheetGlyphText`, the a11y status
            chip's ✓). The Studio's share-HTML export scans only its `out.html` (`share-export.ts` about line 666),
            so a chip there may draw ✓ from the viewer's fonts.
where     — `docs/src/components/studio/share-export.ts`; `lib/fonts/symbol-faces.js` `sheetGlyphText`.
done when — share-HTML feeds `sheetGlyphText` (or the page's pseudo-content) to the slice choice, and a test shows
            an a11y-theme chip deck carrying the ✓ slice.
evidence  — the exported file's `@font-face` list before/after.
verify    — export the chip deck from the Studio; grep its `Lattice Symbols` rules.
