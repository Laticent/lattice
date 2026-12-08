---
origin: 3953
priority: P2
recorded: 2026-12-07
area: engine
severity: medium
deferred: off-path — lib/engine/css.js is not on this PR's path; 3953 sidesteps it with [start="N"] and ships nothing broken
swimlane: engineering/cascade.md
source: https://github.com/Laticent/lattice/pull/3953
---

# The slide scoper breaks the whole sheet on a quoted `:` or `;` in an attribute selector

```text
  P2 · [no ticket] make the slide scoper respect quoted strings in selectors
       why now   — building PR 3953, a component rule keyed on ol[style*="offset:1;"] took the
                   REST of the sheet down in renders: every rule after it stopped applying. The
                   scoper (lib/engine/css.js) splits or rewrites on the `:` / `;` inside the
                   quoted attribute value. 3953 keyed on [start="N"] instead, so nothing ships
                   broken, but the next author to write such a selector loses the sheet silently.
       where     — lib/engine/css.js, the selector scoping pass.
       done when — a quoted attribute value with `:` and `;` survives scoping byte-for-byte,
                   and a unit test with that selector proves the rules after it still apply.
       evidence  — the failing selector rendered before and after.
       verify    — tier 1 checker (lib/engine is blast radius).
```
