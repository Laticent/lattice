---
origin: 3757
priority: P2
recorded: 2026-12-02
area: infra
severity: medium
swimlane: engineering/decisions/2026-12-02-lfm-versions-migrate-dont-emulate.md rule 4
deferred: blocked — EXTENDING §7 now says the check MUST run at every minor, but a new CI job is the owner's call (SECOND FILTER)
source: https://github.com/Laticent/lattice/pull/3757
---
# The render check: no minor changes what a legal deck shows

why now   — EXTENDING-1.0 §7: a conformance render check on a frozen corpus MUST run at every minor and fail when a
            legal document's render changes without a tombstone. No such job exists yet.
how       — freeze a corpus (the galleries plus spec/conformance decks), render it at the release's base and head on
            one machine (tools/golden-diff.mjs --render-affected already does the pair), and fail on a moved page
            with no tombstone. Needs the owner's yes on a new CI job and where it runs (release, not every PR).
done when — a CI job renders the frozen corpus at a release's base and head and fails on a page that moved with no tombstone; its failing arm is a deliberate one-word meaning change.
