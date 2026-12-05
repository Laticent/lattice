---
origin: 3562
priority: P3
recorded: 2026-12-04
area: diagram
severity: low
deferred: off-path — the deck and its axis predate #3562, which changes diagram colors, not gantt layout
swimlane: engineering/mermaid.md
source: https://github.com/Laticent/lattice/pull/3562
---

# The Mermaid gantt in universal-tokens-p3-status prints overlapping date ticks

```text
  P3 · [no ticket] stop the Mermaid gantt's date ticks from colliding on a month-long chart
       why now   — PR 3562's sign-off renders (carbone dark, slide 4 of
                   examples/universal-tokens-p3-status.md) show 16 full ISO dates
                   ("2026-01-01" ... "2026-01-31") printed every two days, overlapping into an
                   unreadable band. Seen in a render; the colors are not the cause, and the
                   deck predates the PR.
       where     — examples/universal-tokens-p3-status.md (no axisFormat / tickInterval); and
                   whether lib/plugins/mermaid should default a gantt's axisFormat (compare
                   examples/mermaid-sketch-labels.md, which sets `axisFormat %b`).
       done when — the slide's axis labels do not overlap at 1280x720, and either the deck sets
                   axisFormat or the plugin picks a default that fits the plot width.
       evidence  — before/after render of the slide, light and dark.
       verify    — tier 1 checker.
```
