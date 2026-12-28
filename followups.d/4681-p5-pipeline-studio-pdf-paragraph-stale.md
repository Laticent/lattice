---
origin: 4681
priority: P5
recorded: 2026-12-28
area: docs
severity: low
swimlane: engineering/pipeline.md §4a0
deferred: off-path — an engineering doc's paragraph on the Studio's PDF export; #4681 changes the website, the README and that doc's command-line paragraphs
source: https://github.com/Laticent/feybon/pull/4681
---

# The pipeline doc still says the Studio's PDF is a page picture with invisible text

why now   — a fact-checker reading #4681's edits to the same doc found it. §4 says the Studio's
            browser PDF "rasterizes like the above, then writes every word back over the page
            image". §4a0 of the same doc says the Studio and the command line now share one writer
            that draws real text and vector shapes. A reader gets two answers.
where     — `engineering/pipeline.md` §4, the paragraph that starts "The Studio's browser PDF is
            the exception, and only its worker lane".
done when — the paragraph says the shared writer runs first and names the picture-per-page lanes
            as its fallback, checked against the export code.
evidence  — docs/src/components/studio/export/deck-export.js, the comment "THE SHARED WRITER
            first" and the fallback under it; `engineering/pipeline.md` §4a0, first paragraph.
verify    — a fact-checker confirms the rewritten paragraph.
