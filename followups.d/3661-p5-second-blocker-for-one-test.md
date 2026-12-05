---
origin: 3661
priority: P5
recorded: 2026-11-29
area: infra
severity: low
swimlane: engineering/workflow/fleet.md §Desks
deferred: off-path — the blocker route is a rule the owner set (2026-11-24)
---

# Two sessions on one red test send two 🧱 lines and get two routing notices

why now   — the simulator's `two sessions on one test` scenario: 5 messages for one red test (2
            blockers, 1 route to the flake desk, 2 "the flake desk owns it" notices), each a
            command-center wake. The flake desk's `claim:<test>` tag and the `blocked:<slug>` tag
            already sit where any session can read them for free (`list_sessions`).
where     — engineering/workflow/fleet.md §Desks, "Blockers go to the command center".
done when — the owner decides whether a session checks `list_sessions` for a `claim:` or
            `blocked:` tag on the same test before it sends a 🧱 line (and just tags itself when one
            exists), and the scenario drops to 3 messages.
evidence  — the fleet simulator (retired in #3810; measure on the live fleet instead): `known duplicate-blocker`; baseline messages 11.
verify    — rerun the scenario with the tag check modelled.
