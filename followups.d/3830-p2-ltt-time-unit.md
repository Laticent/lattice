---
origin: 3830
priority: P2
recorded: 2026-12-05
area: engine
severity: medium
swimlane: docs/src/lib/battuta/validate.ts
deferred: off-path — #3830 writes the rule; this is the format code
source: https://github.com/Laticent/lattice/pull/3830
---

# LTT files declare their time unit; time fields drop the Ms suffix

```text
  P2 · [no ticket] support LTT `unit` (ms, us, ns), whole-number times, unit-free field names
       why now   — owner, 2026-12-05 on #3830: time precision is not restricted, and the
                   format stays deterministic. LTT 1.0 now has a file-level `unit` (default
                   ms), every time is a whole number in it, and `leadMs` is no longer a
                   fraction. Time fields are now start, end, duration, hold, tail, waited, lead
                   and measured (owner: no unit in the names). The validator (docs/src/lib/battuta/validate.ts), the schema
                   (tools/build-ltt-schema.js), the producers (lib/core/ltt-deck.mjs writes
                   fractional leadMs) and the timing functions read ms only.
       done when — a file in `ns` validates, packs, unpacks and times identically to the same
                   timing in `ms`; a fractional time or unknown unit is refused; tests fail
                   on today's code.
```
