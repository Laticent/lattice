---
origin: 4336
priority: P3
recorded: 2026-12-18
area: infra
severity: low
swimlane: engineering/workflow/relay.md §Relay
deferred: off-path — the three docs that own these answers are unchanged by #4336, and each answer is the owner's call
source: https://github.com/Laticent/lattice/pull/4336
---
# Answer three questions that two cold sessions could not settle from the docs

why now   — #4336's raise round ran a cold command center and a cold worker from the role cards. Both
            acted correctly, but each had to guess at three points the docs leave open, and each
            guess costs a session a re-read or a wrong turn.
what      — 1. Does an owner's `merge #N` survive a re-grade that pushes nothing (merging.md §Merging
            says the word binds to the head, but not whether a new card on the same head needs a new
            word)? 2. Where does a worker send `card ready #N <sha>`: always `@parent`, or the live
            session tagged `command-center` when the parent is not it (communication.md §Status)?
            3. Is a checkpoint required before long work when the tip already is a checkpoint of the
            same state (relay.md §Relay rule 6)?
how       — Settle each with the owner's earlier calls (decision-card.md §Earlier calls), write the
            answer into the doc that owns it, then restamp the role cards (`npm run role-cards --
            --stamp`) and add the answer to the card row that cites it.
done when — each of the three questions has a one-line answer in the doc named beside it, the role
            cards are restamped, and `npm run role-cards -- --check` passes.
