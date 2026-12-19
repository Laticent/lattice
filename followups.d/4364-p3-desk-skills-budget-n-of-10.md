---
origin: 4364
priority: P3
recorded: 2026-12-19
area: docs
severity: low
swimlane: engineering/workflow/fleet.md
deferred: off-path — the desk skills' budget line predates #4364, and what its 10 means needs a call
source: https://github.com/Laticent/lattice/pull/4364
---

# Every desk skill prints a budget of N/10; fleet.md §Desks says 4 per lane

```text
  P3 · [no ticket] every .claude/skills/desk-*/SKILL.md says `budget: N/10 today`;
  engineering/workflow/fleet.md §Desks (Budget) caps a lane at 4 new sessions or agents a day (2026-11-29)
```

Found while editing the command center's cap. The 10 may be #25's "~10 agents across the session"
rather than the lane's 4 a day, so decide which one the line means first, then fix every desk skill in
one change and check `test/unit/tools/fleet-meta.test.js` still passes.

done when — `grep -rn 'N/10 today' .claude/skills/desk-*/SKILL.md` finds nothing, or each hit names which budget it counts.
