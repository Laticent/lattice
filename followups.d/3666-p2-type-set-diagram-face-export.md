---
origin: 3666
priority: P2
recorded: 2026-12-05
area: engine
severity: medium
swimlane: engineering/mermaid.md
source: https://github.com/Laticent/lattice/issues/3666
deferred: off-path — older than S5 (the design voice), which found it; the fix carries the deck's type set through the bake's scope, a reader change beside S5's, not inside it
---

# Under a type set, the exported diagram bakes Outfit while the slide reads Inter

```text
  P2 · [no ticket] the CLI bake re-points --font-body for a type set, as it does for the sketch hand
       why now   — a deck with `typography: editorial | condensed | festival` sets its body in Inter, and
                   the preview hands Mermaid Inter. The CLI's offline reader (lattice.js
                   `readScopeToken`) sees only `:root`, so it hands Mermaid the default Outfit stack:
                   the export measures and bakes its labels in Outfit beside Inter prose.
       evidence  — a one-diagram `typography: editorial` deck rendered to HTML on 2026-12-05: the baked
                   SVG carries `font-family:'Outfit',…` five times; the deck's body is Inter. Found by the
                   S5 checker on #3666; it is on `main` before S5.
       fix       — carry the slide's type set in the bake's scope (`slideAt`, as `hand` and `venue` are),
                   and re-point `font-body` to the set's stack in `readScopeToken`
                   (lib/core/resolve-typography.js has the stacks). Add a type-set row to
                   test/integration/mermaid/diagram-font-parity.test.js, which caught the sketch case.
       done when — a `typography: editorial` deck exported to HTML bakes Inter into its diagram's SVG,
                   and diagram-font-parity.test.js holds a type-set row that fails on the Outfit bake.
```
