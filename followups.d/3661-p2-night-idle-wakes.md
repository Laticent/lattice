---
origin: 3661
priority: P2
recorded: 2026-11-29
area: infra
severity: low
swimlane: engineering/workflow/fleet.md §Desks
deferred: off-path — the night desk's steps and the gate messages are rules the owner reviewed
---

# Night mode wakes sessions that then have nothing to do

why now   — the simulator's `night mode` scenario (4 PRs) has 12 wakes nobody acts on: one per
            "#N queued by the night desk at <sha>; do not push to it" note (a waiting worker was
            not going to push, and `.github/workflows/disarm-on-push.yml` already disarms a push),
            the `card ready` line that wakes the command center when night mode forbids it to ask,
            and eight hourly command-center check-ins overnight.
where     — .claude/skills/desk-night/SKILL.md step 4; engineering/workflow/fleet.md §Desks, "A worker
            messages the command center only at a gate"; the check-in in .claude/skills/fleet/SKILL.md.
done when — the owner decides which of the three to drop (the note, the night-time `card ready`,
            the overnight check-in cadence), and the `night mode` idle-wake count falls.
evidence  — test/fixtures/fleet-sim-baseline.json, `night mode`: idleWakes 12.
verify    — `node tools/fleet-sim.mjs` findings list, `idle-wake` rows under `night mode`.
