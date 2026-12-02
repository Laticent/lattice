---
origin: 3762
priority: P3
recorded: 2026-12-02
area: infra
severity: low
deferred: off-path — the block this note first blamed on the merge method was a stale failed ci check, fixed in ci.yml (owner, 2026-12-02, "Go with A", event 55c9f46d); what is left is the method itself
swimlane: engineering/workflow/merging.md §Merging
source: https://github.com/Laticent/lattice/pull/3762
---

# arm-batch can arm a PR with merge method "merge" instead of "squash"

why now   — arm-batch arms with `gh api -X PUT repos/…/pulls/N/ccr/auto_merge -f merge_method=squash`
            (tools/arm-batch.mjs, around line 166). On 2026-12-02 #3751 (05:01 and 13:15 UTC) and #3762
            (15:24 UTC) read back `auto_merge.merge_method` "merge", not "squash".
            CORRECTED: this did not block them. Both sat "blocked" because a push's failed "head not built"
            `ci` run was filed as the NEWER check suite than the green ci:run build (the command center's
            check-suite read, 2026-12-02). That is fixed in ci.yml: the gate carries a built head's green
            verdict forward on any run that built nothing, and a green build re-runs the stale run.
            What is left: a PR the owner approved for a squash may merge as a merge commit.
where     — tools/arm-batch.mjs (the arm step and its report).
done when — after each arm, arm-batch reads `auto_merge.merge_method` back; if it is not "squash", it
            reports the PR as armed with the wrong method, or re-arms it. A test covers the readback.
evidence  — command center, 2026-12-02: #3751 and #3762 read back merge_method "merge"; #3762 merged as
            a050329 after a fresh ci:run made a newer green suite.
verify    — node --test test/unit/tools/arm-batch.test.js; one live arm whose readback shows "squash".
