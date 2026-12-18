---
origin: 4136
priority: P3
recorded: 2026-12-15
area: engine
severity: low
swimlane: engineering/decisions/2026-12-11-lente-deck-state-machine.md
deferred: off-path — the engine's pane split, not the compose slice; same on main.
source: https://github.com/Laticent/lattice/pull/4136
---

# A reference-style link inside a pane renders no link

```text
  P3 · [no ticket] `[text][x]` inside a pane resolves like it does anywhere else on a slide
       seen      — the #4136 checker rendered a `columns` slide whose pane holds `See [the doc][x].` with `[x]: …`
                   defined in the deck: the pane renders the brackets as text, with no href. Same on the source deck.
       why now   — authors write reference links in panes and get none; once they work, a composed pane's link
                   should bind its winning definition in approval v2 (lib/core/lente-cut.mjs `slideInputs`
                   already hashes it for a composed slide).
       where     — the engine path that renders each pane (the split is lib/core/pane-spec.js); not yet located.
       done when — a pane's reference link renders its href; a test renders one inside and outside a pane.
       evidence  — a demo deck (#9) and dark and light renders, for the owner's sign-off (exported bytes change).
       verify    — tier 1: one checker.
```
