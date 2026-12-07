---
origin: 3957
priority: P1
recorded: 2026-12-07
area: infra
severity: low
swimlane: engineering/workflow/merging.md §Merging
deferred: blocked — a hook change (`.claude/settings.json`) needs the owner's word
---

# The merge gate's refusal hint names a fetch that misses a narrow clone

why now   — when the gate cannot read itself from origin/main it says "git fetch origin main". In a clone whose fetch refspec covers only its own branch, that updates FETCH_HEAD, not origin/main, so the hint does not clear the refusal. It fails closed: a stuck session, never a wrong merge.
where     — `.claude/settings.json`, the two owner-merge-gate hook commands (the message after `could not read the gate from origin/main`).
done when — both messages name `git fetch origin +refs/heads/main:refs/remotes/origin/main`, as tools/queue-precheck.sh does since #3957.
evidence  — #3957's test shows `git fetch origin main` leaves origin/main behind in a narrow clone.
verify    — narrow a scratch clone's refspec, delete its origin/main, run the hint's fetch, and see `git show refs/remotes/origin/main:.claude/hooks/owner-merge-gate.mjs` succeed.
