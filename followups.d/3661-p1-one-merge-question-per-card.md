---
origin: 3661
priority: P1
recorded: 2026-11-29
area: infra
severity: medium
swimlane: engineering/workflow/merging.md §Merging
deferred: off-path — changing when the command center asks is a rule the owner set (2026-11-29)
---

# The command center asks the owner once per card, so questions grow with the fleet

why now   — `node tools/fleet-sim.mjs` measured one merge question per `card ready` line while
            auto mode is off: 10 PRs cost the owner 10 questions, 30 PRs 15, 100 PRs 18 (the count
            only falls when cards queue up behind an open question). With auto on, 30 PRs cost 5.
where     — engineering/workflow/merging.md §Merging ("The command center merges what auto mode covers,
            then asks about the rest in ONE question") and engineering/workflow/communication.md §Merges
            (once per PR and head).
done when — the owner picks a batching rule (ask on the check-in, or after a short quiet window
            once a card lands), the rule is written, and the simulator's `10 PRs` scenario drops
            below 10 questions with the baseline re-blessed.
evidence  — test/fixtures/fleet-sim-baseline.json, scenarios `10 PRs`, `30 PRs`, `100 PRs`.
verify    — `node tools/fleet-sim.mjs --check` after modelling the new rule in `review()`.
