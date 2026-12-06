---
origin: 3893
priority: P2
recorded: 2026-12-06
area: engine
severity: medium
swimlane: engineering/chart-styling.md
source: https://github.com/Laticent/lattice/pull/3893
deferred: off-path — the fix is in the bar chart kernel, engine code outside this PR's sample-deck text; the deck avoids it with short names
---

# A bar chart in a 60% pane breaks its category labels mid-word

```text
  P2 · [no ticket] bar column labels wrap inside a word instead of switching to the row form
       why now   — found while writing the Studio Welcome deck (#3893). In a `columns ratio-40-60`
                   slide whose right pane is `bar`, six one-word categories render as
                   "Inventor / y", "Comparis / on" and "Statemen / t". bar.docs.md promises a name
                   that will not fit its band on two lines is never shortened: the chart switches
                   itself to the row form. Inside a pane it does neither. A pane can't take
                   `class=row` either (lint: meta-class-overridden), so an author has no way out
                   except renaming the categories, which the Welcome deck did.
       where     — the bar kernel's label-fit check (lib/plugins/chart-family/kinds/bar/); it
                   seems to measure the slide width, not the pane's.
       repro     — a columns ratio-40-60 slide: left pane any text, right pane
                   `<!-- @meta{pane=bar} -->` with Charts 28, Inventory 12, Comparison 8, Legal 6,
                   Statement 5, Nine others 21. Render with `-p cuoio`, look at the axis labels.
       done when — a label that will not fit its band whole switches the pane's chart to the row
                   form (or wraps only at spaces), with a pane arm in the bar kernel's tests.
       evidence  — the repro slide rendered before and after, light and dark.
       verify    — tier 1 checker.
```
