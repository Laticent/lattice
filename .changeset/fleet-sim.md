---
---

A new offline fleet simulator, `node tools/fleet-sim.mjs`, replays 13 scenarios (10, 30 and 100 PRs, desks with workers,
a queue ejection, a moved head, night mode, auto on and off, a voided answer, a relayed owner word, two sessions on one
test, a worker whose first prompt never arrives) against the real merge gate, merge-question builder, eligibility check,
card renderer and tag check. It counts messages, wakes, idle wakes, owner questions and owner keystrokes, and
`test/fixtures/fleet-sim-baseline.json` holds those numbers: a rise fails the unit suite until someone blesses it.

No package changes, so this changeset bumps nothing.
