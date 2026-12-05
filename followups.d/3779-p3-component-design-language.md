---
origin: 3779
priority: P3
recorded: 2026-12-05
area: docs
severity: low
deferred: large — needs an audit of shipped components before any rule is written; a design pass of its own
swimlane: engineering/decisions/2026-12-02-design-kit.md
source: https://github.com/Laticent/lattice/pull/3779
---

# The design kit has no component language: tables, cards, lift, calls to action, motion

```text
  P3 · [no ticket] add two design-kit skills drawn from audited Lattice components
       why now   — The kit covers tokens, type, color, space, voice and review, but not how a
                   table, a card, a raised surface, a call to action or motion should look and
                   behave. The evaluation on #3779 also found the kit has no motion token.
       where     — lib/components/ and engineering/decisions/2026-06-06-layout-audit/; new
                   sources in design/kit/src/
       done when — two skills whose rules come from components that score 9 or more in the audit,
                   with rendered references in light and dark
       evidence  — the rendered references, both modes
       verify    — the kit's own gates: node tools/build-design-kit.mjs --check and
                   test/unit/tools/design-kit.test.js
```
