---
origin: 4448
priority: P3
recorded: 2026-12-21
area: website
severity: low
swimlane: docs/src/components/studio/ai/mastro-edits.js
deferred: off-path — #4448 keeps insert's output equal to main on the corpus; the rebuild predates it
source: https://github.com/Laticent/lattice/pull/4448
---

# The chat's insert rewrites the whole deck instead of splicing

why now   — `applyEditChecked` insert rejoins every slide with `\n\n---\n\n` and rebuilds the front matter as
            `---\n<yaml>\n---\n\n`: every separator spelling (`***`, `- - -`) becomes `---`, blank lines around slides are
            normalized, and a leading byte-order mark is dropped. Replace and delete keep every byte outside the slide
            since #4448; insert does not. The same on main.
where     — docs/src/components/studio/ai/mastro-edits.js, the insert branch of `applyEditChecked`.
done when — insert splices the new slides at one span boundary and leaves every other byte alone.
evidence  — unit tests: an insert into a deck with `***` separators and a BOM keeps both.
verify    — test/unit/playground/mastro-edits.test.js; check change-card.ts's insert prediction still matches.
