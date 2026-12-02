---
origin: 3762
priority: P2
recorded: 2026-12-02
area: infra
severity: medium
deferred: off-path — found by the command center while #3762 was in review; #3762 changes the merge gate, not how arm-batch arms
swimlane: engineering/workflow/merging.md §Merging
source: https://github.com/Laticent/lattice/pull/3762
---

# arm-batch can arm a PR with merge method "merge", and it then never enqueues

why now   — arm-batch arms with `gh api -X PUT repos/…/pulls/N/ccr/auto_merge -f merge_method=squash`
            (tools/arm-batch.mjs, around line 166). Twice on 2026-12-02 (05:01 and 13:15 UTC) that left
            #3751 with `auto_merge.merge_method` "merge", not "squash". #3751 sat "blocked" and never got an
            `enqueued` event, while #3750, armed in the same batch, got one and merged. The owner merged
            #3751 by hand ("Merge when ready"). Either the ccr endpoint drops the method on some PRs, or
            arming does not enqueue: a PR the owner approved can sit armed and silent.
where     — tools/arm-batch.mjs (the arm step and its report).
done when — after each arm, arm-batch reads the PR back and checks `auto_merge.merge_method` is "squash"
            and the PR is enqueued or waiting only on checks. If not, it falls back to a direct enqueue,
            or reports the PR as NOT ARMED with the reason. A test covers the "merge"-method readback.
evidence  — command center, 2026-12-02: #3751's auto_merge read back as merge_method "merge" at 05:01Z
            and 13:15Z; #3750 got an `enqueued` event in the same batch.
verify    — node --test test/unit/tools/arm-batch.test.js; one live arm whose readback shows "squash".
