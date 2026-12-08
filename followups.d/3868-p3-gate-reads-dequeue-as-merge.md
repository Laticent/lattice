---
origin: 3868
priority: P3
recorded: 2026-12-07
area: infra
severity: low
swimlane: engineering/workflow/merging.md §Merging
deferred: off-path — the fix changes the owner-merge-gate hook, whose rules are the owner's to change (SECOND FILTER), and nothing on #3868's path types a dequeue by hand
source: https://github.com/Laticent/lattice/pull/3868
---
# The merge gate blocks a hand-typed dequeue as if it were a merge

why now   — the owner's stop takes a queued PR out of the queue with GraphQL `dequeuePullRequest`
            (#3868, option A). Run by hand, `gh api graphql -f query='mutation { dequeuePullRequest … }'`
            is refused by `.claude/hooks/owner-merge-gate.mjs` with "this command merges or arms a PR
            the gate cannot read" (checker on #3868, 2026-12-07). A dequeue stops a merge; it should
            pass, or the message should name the stop tool.
next step — teach the gate that `dequeuePullRequest` is a stop, with a test; until then, run the stop
            through `node tools/stop-merges.mjs <N>`, which the gate allows.
done when — a gate test feeds it the hand-typed dequeue command and it passes, while a hand-typed
            `enqueuePullRequest` is still refused.
