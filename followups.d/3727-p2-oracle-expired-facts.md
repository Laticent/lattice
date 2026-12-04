---
origin: 3727
priority: P2
recorded: 2026-12-04
area: infra
severity: low
swimlane: engineering/workflow/fleet.md
source: https://github.com/Laticent/lattice/pull/3716#issuecomment-7301443181
deferred: large — oracle PR 2 is its own PR in the spec on #3716
---

# Oracle PR 2: fill the expired-facts heading

```text
  P2 · [no ticket] oracle PR 2: expired facts
       why now   — #3727 shipped the oracle with six headings; "Expired facts" stays empty
                   until oracle PR 2, as the spec on #3716 plans.
       where     — tools/oracle-core.mjs; the spec at the source link.
       done when — the pass reads expired facts from real notes, with a replay test.
       evidence  — a replay on a real expired fact.
       verify    — one checker.
```
