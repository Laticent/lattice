---
origin: 4375
priority: P2
recorded: 2026-12-19
area: infra
deferred: blocked — the merge gate is the owner's line (SECOND FILTER); this PR must not change it
severity: medium
swimlane: engineering/workflow/merging.md
source: https://github.com/Laticent/lattice/pull/4375
---

# The merge gate reads a plain hold word after `merge #N` as approval

```text
  P2 · [no ticket] decide whether "merge #N hold" / "merge #N stop" should hold
       why now   — The checker on #4375 found that namedPrs (.claude/hooks/owner-merge-gate.mjs via
                   tools/cabina/core/words.mjs) returns the PR for typed "merge #5001 hold",
                   "merge #5001 stop" and "merge #5001 wait stop hold, HIGH": HOLD_AFTER lists only
                   conditions (if, once, after, before, until, when, unless) and HEDGE_AFTER only
                   delays and maybes, so a stop word AFTER the PR approves. Read from the code and
                   reproduced with namedPrs; main behaves the same (not a regression of #4375).
       blast     — a typed word the owner meant as "merge 5001? hold on" style would arm a merge.
                   Menu picks are safe: #4375 ends a label's title words at the first hold word.
       decide    — the gate is the owner's line (SECOND FILTER): tighten HOLD_AFTER with the stop
                   words, or keep "merge #N <anything>" as the owner's approval by design.
       done when — the owner has answered; if tightened, a failing-arm test in the gate's suite.
```
