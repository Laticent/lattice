---
origin: 2962
priority: P5
recorded: 2026-10-29
area: legal
severity: medium
swimlane: engineering/decisions/2026-10-28-fit-everywhere-model.md §12
deferred: off-path — statute-stack's chip row and topic's eyebrow layout; this PR changes tooling and docs only
---

# topic's basis line draws over its footer note at hall

why now   — the readability probe's overlap check (#2962) found two pre-existing defects, both confirmed on the rendered pages:
            (1) statute-stack (lib/components/legal/statute-stack/statute-stack.gallery.md slides 3–5, split at square/hall): the citation chip runs under its status pill, so the citation "15 U.S.C. §6501" reads "15 U.: In effect since 2000" and "Cal. Civ. §1798.120" reads "Cal. Civ. §179 Enforced 2023";
            (2) topic (lib/components/anchor/topic/topic.gallery.md slide 3, whole at square/hall and story/hall): the slide's "Payback" label is drawn over the "SECTION 02 · UNIT ECONOMICS" eyebrow, and the basis line overprints the footer note.
            The baseline counts them as unreadable (statute-stack 3 at square@hall, topic 1 at each hall cell).
status    — part (1) is fixed by #3430: the statute header is a wrapping line with the status pill floated to its end, so the pill can no longer sit on the citation. square@hall already read unreadable 0 on main 7789cce; #3430 takes the cells where the overprint remained to portrait@hall unreadable 4 -> 0 and story@hall 4 -> 0 (nightly flags). Part (2) is half fixed: rendered on main 0cf9ce4 at venue: hall, square and story, slide 3's "Payback" label now sits below the eyebrow, but the basis line ("CAC ÷ monthly gross margin · 14 cohorts · FY26 actuals") still prints over the footer note. The fit ratchet reads topic unreadable 0 at every hall cell (test/fit/baseline.json:190), so the probe does not see this overprint (fit desk slice C6).
where     — lib/components/anchor/topic/topic.styles.css (the basis band against the footer at a narrow box and large venue); the readability probe's overlap check, which scores this page readable.
done when — topic.gallery.md slide 3 draws no text over text at square, portrait or story at hall, and the probe counts the overprint while it exists (so the ratchet would have caught it).
evidence  — renders of the slides before and after, the ratchet diff in test/fit/baseline.json, and a demo deck (HARD RULE #9).
verify    — for g in topic; do npm run fit:harness -- --only $g --sizes square,portrait,story --venues hall --packs none --edits none --ratchet test/fit/baseline.json; done
