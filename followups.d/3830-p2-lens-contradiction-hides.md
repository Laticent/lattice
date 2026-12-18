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

# A slide tagged both ways in one lens needs a registered lint warning

```text
  P2 · [no ticket] warn on a slide whose lens tags contradict
       why now   — owner, 2026-12-05 on #3830: "We warn and hide." LFM 1.0 §6.1 now says a slide
                   tagged `brief -brief` is left out of that lens whatever the lens starts with,
                   and an L2 tool warns. The hide half is done: 3207093 (#3919) makes `memberOf`
                   return false for a contradiction before it reads the lens's base. The warning
                   (`tag-contradiction`) still lives only in docs/src/lib/lente/validate.ts and is
                   not a registered lint rule: lint-core and spec/diagnostics.md do not name it.
       done when — lint-core emits a registered warning with a row in spec/diagnostics.md; a test
                   fails on today's code.
```
