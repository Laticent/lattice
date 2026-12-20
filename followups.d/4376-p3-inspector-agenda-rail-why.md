---
origin: 4376
priority: P3
recorded: 2026-12-19
area: website
severity: low
swimlane: engineering/decisions/2026-12-19-agenda-rail-forms.md
deferred: off-path — the owner: "Log the Inspector 'legend shown/hidden, why' idea as a follow-up" (2026-12-19, via command center)
source: https://github.com/Laticent/lattice/pull/4376
---

# Inspector: say whether an agenda shows its rail, and why

The agenda's rail draws only when the deck's rail does (3+ sections and 15+ slides, or `progress-track: on`), the agenda
has one row per section, and the style is contents (or `with-rail`). An author who sees no dot cannot tell which
condition failed. The Inspector could show "rail: shown / hidden — <reason>" for an agenda slide. Lente already answers
the section count on an open doc in well under a millisecond (`lib/core/lente-host.mjs` `openDeck(...).outline()`).

done when — the Studio Inspector, on an agenda slide, shows whether its rail draws and names the reason when it does not
(too few sections or slides, rail off, row count does not match, circles or checks without `with-rail`).
