---
origin: 4450
priority: P1
recorded: 2026-12-21
area: website
severity: medium
swimlane: engineering/decisions/2026-12-21-homepage-unsell-audit.md §9
deferred: off-path — #4450 is a docs-only audit with no site change; the owner picks the build slices
source: https://github.com/Laticent/lattice/pull/4450
---

# /features/ claims every export format is pixel-identical; it is not

why now   — the claim ships today and a careful reader can disprove it: the default PowerPoint
            export is one picture per slide, the editable export keeps charts as pictures, and the
            command-line PDF is vector. No test compares formats.
where     — docs/src/pages/features.astro:117 (row "Pixel-identical") and :153 (page description).
done when — the row and the description claim only what tests back: the same source renders to the
            same file twice; one Markdown file exports to PDF, PowerPoint, PNG and HTML. A changeset.
evidence  — lib/export/pptx-export.js:1-5; test/integration/export/pdf-reproducible.test.js.
verify    — grep -rn -i 'pixel-identical' docs/src/pages returns nothing; /features/ screenshot at 1440.
