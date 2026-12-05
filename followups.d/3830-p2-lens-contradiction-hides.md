---
origin: 3830
priority: P2
recorded: 2026-12-05
area: engine
severity: medium
swimlane: docs/src/lib/lente/project.ts
deferred: off-path — #3830 writes the rule; this is the code
source: https://github.com/Laticent/lattice/pull/3830
---

# A slide tagged both ways in one lens must be hidden, with a warning

```text
  P2 · [no ticket] hide a slide whose lens tags contradict, and warn
       why now   — owner, 2026-12-05 on #3830: "We warn and hide." LFM 1.0 §6.1 now says a slide
                   tagged `brief -brief` is left out of that lens whatever the lens starts with,
                   and an L2 tool warns. Today the result depends on the lens's start
                   (docs/src/lib/lente/project.ts:13), and the warning (`tag-contradiction`,
                   docs/src/lib/lente/validate.ts:50) is not a registered lint rule.
       done when — projection drops the slide in both cases; lint-core emits a registered
                   warning with a row in spec/diagnostics.md; tests fail on today's code.
```
