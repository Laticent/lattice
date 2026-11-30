---
origin: 3661
priority: P6
recorded: 2026-11-29
area: infra
severity: medium
swimlane: engineering/workflow.md §Merging
deferred: off-path — what starts auto mode is a merge-gate rule the owner set (2026-11-29)
---

# An "auto on" typed while the command center is mid-turn arms nothing, and nobody says so

why now   — the simulator's pace sweep (`node tools/fleet-sim.mjs --sweep`): at 1.5x pace in
            `auto on and off`, the owner's "auto on" lands while the command center is busy, is
            queued, and the gate arms auto mode only on a turn typed as its own. The command
            center sees the words and believes auto is on; its merge call is refused and the
            owner gets a merge question for a PR auto mode should have covered (2 refusals, 1
            extra question). The command center is busy most of the time, so this is the common case.
where     — .claude/hooks/owner-merge-gate.mjs `autoMode` (reads only `isTyped` rows for
            "auto on"); engineering/workflow.md §Merging, "Auto mode".
done when — the owner picks one: the gate also accepts an exact "auto on" queued by the owner
            (a queued row with `origin.kind: human`, the shape `endsAuto` already reads to stop
            it), or the command center tells the owner in one line that a queued "auto on" did not
            take; and `queued-auto-on` drops from the baseline's range.
evidence  — test/fixtures/fleet-sim-baseline.json, `auto on and off`: known queued-auto-on 0..2.
verify    — `node tools/fleet-sim.mjs --sweep`, then `--check`.
