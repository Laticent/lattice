---
origin: 4141
priority: P2
recorded: 2026-12-15
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-12-lente-deck-facts.md
deferred: off-path — §8 question 2 answered A (a light divider opens no section), but making the agenda and the numbered dividers follow it changes rendered bytes, which §8 question 8 approved the design on the premise of not doing. Same on main.
source: https://github.com/Laticent/lattice/pull/4141
---

# `divider light` opens a section in some readers and not others

```text
  P2 · [no ticket] one answer to "does `divider light` open a section?" in every reader
       seen      — Present's rail (docs/src/components/studio/present-sections.ts `isSectionBoundary`) skips a
                   light divider; the agenda fill (lib/core/agenda-autofill.js `classFlags`), its lint
                   (lib/authoring/lint-core.js `agendaLintPlan`) and the numbered dividers' stamps
                   (lib/core/section-index.js) count it. The deck facts note §8 question 2 answered A: it opens none.
       why now   — a deck with a `divider light` shows one section count in Present and another in its agenda
                   and numbers. The #4141 checker found the half-fix (the agenda alone) worse than none.
       where     — the four readers above, one rule beside them.
       done when — all four skip a light divider, or the owner picks B and Present counts it; a test renders a
                   deck with `divider light numbered` and checks the agenda items, the lint, the stamps and Present.
       evidence  — a demo deck (#9) and dark and light renders of a deck whose numbers move, for the owner's sign-off.
       verify    — tier 1: one checker.
```
