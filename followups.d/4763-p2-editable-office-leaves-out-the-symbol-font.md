---
origin: 4763
priority: P2
recorded: 2026-12-29
area: engine
severity: medium
deferred: off-path — an export defect that was on main before; #4763 only changes words on the site
swimlane: engineering/pipeline.md §4a3
source: https://github.com/Laticent/feybon/pull/4763
---

# An editable .odp leaves out the symbol font and says nothing

why now   — the fact-check of #4763 exported a one-slide deck with the default settings. The slide
            draws signs such as →, ≥ and ≤ from Feybon Symbols. The .odp embedded four faces, none of
            them Feybon Symbols and none with those signs, and the export gave no warning. On another
            machine LibreOffice picks its own font for them, so an arrow or a math sign can look
            different or be missing. Checked in the .odp only: an editable PowerPoint is not checked.
where     — docs/src/lib/calco/reader.ts (a run names one family, `usedFamily`);
            docs/src/lib/calco/fonts.ts `facesUsed` (only the named families are embedded).
done when — a run with a sign its font lacks names a face that has it and the file embeds that
            face, or the export says which signs will use the reader's fonts; then the guide's
            LibreOffice line can promise more.
evidence  — the same deck's .odp and .pptx before and after, their embedded faces listed, and the
            slides opened in LibreOffice with no Feybon fonts installed. Exported bytes change, so
            the owner sees dark and light renders first.
verify    — tier 1 checker, because it changes exported files.
