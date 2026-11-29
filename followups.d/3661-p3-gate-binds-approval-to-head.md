---
origin: 3661
priority: P3
recorded: 2026-11-29
area: infra
severity: medium
swimlane: engineering/workflow.md §Merging
deferred: off-path — a change to what the merge gate checks is the owner's call
---

# Outside night and auto mode, the merge gate accepts an approval for a head the owner never saw

why now   — the simulator's `head moves after its card` scenario: the owner chose `merge #4001`,
            then #4001's session pushed a fix; the gate still allows `merge #4001` on the new head.
            Only the command center's own re-read of the head stops it (workflow.md §Merging says
            so; no machine checks it).
where     — .claude/hooks/owner-merge-gate.mjs `decideWord`; tools/merge-question.mjs labels.
done when — the owner decides whether the merge question carries each head's short sha and the
            gate refuses a merge whose PR head no longer matches it (the gate would read the head
            from GitHub or from the merge call's `sha`), or keeps it as discipline.
evidence  — `node tools/fleet-sim.mjs`: `known gate-ignores-head` under `head moves after its card`.
verify    — that finding turns into a refusal, and the scenario still merges both PRs.
