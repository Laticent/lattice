---
origin: 4180
priority: P2
recorded: 2026-12-14
area: engine
severity: medium
deferred: off-path — the owner ordered a handout word budget as its own PR after #4180 (2026-12-14)
swimlane: engineering/decisions/2026-12-14-printed-handout.md
source: https://github.com/Laticent/lattice/pull/4180
---

# A word budget for `@handout`, warned in Studio and the CLI

```text
  P2 · [no ticket] 60 words suggested, 115 warned; never blocks, never cuts
       why       — nothing limits a handout note today, and a long one silently prints a continued page.
       decided   — owner, 2026-12-14: soft 60 (a suggestion), warn and keep the continued page over the
                   hard line, the numbers in lib/authoring/prose-budgets.js (not the base manifest).
                   The hard line is measured in Lattice's own fonts (the owner's point): the most every
                   shipped face fits beside the slide on one sheet. Measured on b7ae953, A4 landscape
                   is the tightest sheet: Inter 115, Shantell 115, Outfit 125, Newsreader 130 (letter
                   landscape 125-150; portrait 315+). 115 was proposed and NOT yet confirmed by the owner.
       how       — prose-budgets.js: a NOTE_PROSE_BUDGETS { handout: { soft: 60, hard: 115 } } counted
                   with chromeWordCount. review-core: `verbose-handout` suggestion for soft < words <= hard
                   (strip fences, readNote per comment). lint-core: `handout-too-long` warning over hard,
                   through commentKeyFindings + noteOf (like findMalformedNotes). Add both IDs to
                   lib/authoring/rules.md; the speaker-notes skill names the budget.
       done when — a test lays out a hard-line note with the real assets/fonts faces (fontkit) on letter
                   and A4 in both orientations and asserts one sheet; failing arm with hard + 15 words.
```
