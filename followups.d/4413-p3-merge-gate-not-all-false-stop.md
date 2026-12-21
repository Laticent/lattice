---
origin: 4413
priority: P3
recorded: 2026-12-20
area: infra
severity: low
swimlane: engineering/workflow/merging.md
deferred: off-path — a "not"/"never" false stop, not a "don't"; #4413's authorization covers only the "don't" bug, and a hook change needs the owner's word
source: https://github.com/Laticent/lattice/pull/4413
---
# A "not" or "never" next to "all" reads as a stop of everything

why now   — #4413's checker probe found that `revocations` reads "the docs are not all done" and "never ship all
            the drafts at once" as `all`: the per-sentence stop loop takes STOP_WORD's `not`/`never`, then
            STOP_ALL's `all` with no merge verb. A false stop holds a merge the owner approved (the safe
            direction, but it costs a re-ask).
where     — tools/cabina/core/words.mjs `revocations`, the STOP_WORD loop's `STOP_ALL` branch
done when — a table test like owner-merge-gate.dont.test.js shows "not all done"-style talk holds nothing while
            "not all of them", "stop all", "hold everything" still stop; the owner approves the hook change.
