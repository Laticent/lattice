---
origin: 3981
priority: P3
recorded: 2026-12-09
area: diagram
severity: low
swimlane: engineering/mermaid.md
deferred: blocked — Mermaid 12's gantt grammar calls `db.TopAxis()`, but the gantt db exports only `enableTopAxis`, so the fix belongs upstream
source: https://github.com/Laticent/lattice/pull/3981
---

# A gantt with `topAxis` fails to draw: "te.TopAxis is not a function"

```text
  P3 · [no ticket] a gantt that writes `topAxis` shows an error box instead of the chart
       why now   — found by the #3981 checker; it fails the same way on main (29b5d428), so it is
                   older than #3981. The vendored Mermaid's gantt parser runs `te.TopAxis()` for the
                   `topAxis` line, and its gantt db exports `enableTopAxis` instead.
       fix       — report it upstream with the one-line reproduction; on a Mermaid release that
                   fixes it, update the vendored copy. Until then, a lint note could steer authors
                   off `topAxis`.
       done when — a gantt with `topAxis` draws its axis on top in the CLI PDF and in the preview,
                   light and dark.
```
