---
origin: 3830
priority: P2
recorded: 2026-12-05
area: engine
severity: medium
swimlane: lib/core/deck-settings.js
deferred: off-path — #3830 writes the rule; this is the CLI
source: https://github.com/Laticent/lattice/pull/3830
---

# The command line refuses a deck with an unknown theme

```text
  P2 · [no ticket] render an unknown theme as cuoio with a warning, on every surface
       why now   — owner, 2026-12-05 on #3830: "refusing is bad, we default to cuoio and warn."
                   The CLI stops with "palette not found" (lib/core/deck-settings.js:96,
                   onUnknown); the Studio and preview already fall back.
       done when — the CLI renders cuoio and reports unknown-theme; a test fails on today's code.
```
