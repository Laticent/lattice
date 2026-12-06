---
origin: 3661
priority: P4
recorded: 2026-11-29
area: infra
severity: low
swimlane: engineering/workflow/relay.md §Relay
deferred: blocked — needs one real read of a web or desktop typed turn through get_event
---

# A relayed answer typed on the web or desktop fails the check, so the owner answers twice

why now   — the simulator's `relayed owner word` scenario: the relay of a ❓ answer typed on iOS
            passes check 2 (`client_platform`); the same answer typed on the web fails it, and the
            worker asks the owner again in its own chat (one more question, 31 keystrokes for 2
            decisions instead of about 25).
where     — engineering/workflow/relay.md §Relay, "The owner's word, relayed from the command center",
            check 2 ("Only the iOS form has been read so far").
done when — a `get_event` read of a web and a desktop typed turn is recorded, check 2 names the
            fields they carry, and the scenario's `ownerQuestions` falls by one.
evidence  — the fleet simulator (retired in #3810; measure on the live fleet instead): `known owner-answers-twice`.
verify    — rerun the scenario with the web form accepted.
