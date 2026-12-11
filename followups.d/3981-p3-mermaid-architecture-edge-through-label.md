---
origin: 3981
priority: P3
recorded: 2026-12-09
area: diagram
severity: low
swimlane: engineering/mermaid.md
deferred: off-path — the line crosses the label the same way on main; #3981 changed label sizes only
source: https://github.com/Laticent/lattice/pull/3981
---

# An architecture edge runs through a service's label

```text
  P3 · [no ticket] architecture: the Server-to-Storage line crosses the "Server" label
       why now   — the #3981 checker saw it on the audit deck's architecture slide, on main
                   (29b5d428) too. Mermaid routes an edge from the icon's edge, under the label
                   printed beneath the icon.
       fix       — route edges from the label's far side, or give labels a canvas-colored backing
                   so the line passes behind them.
       done when — on the audit deck's architecture slide no edge crosses a service label, light and
                   dark.
```
