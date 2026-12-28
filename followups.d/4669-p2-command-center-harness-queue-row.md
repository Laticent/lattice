---
origin: 4669
priority: P2
recorded: 2026-12-28
area: infra
severity: medium
deferred: off-path — the brief for PR 4669 limited the change to three named files; the role card is outside it
swimlane: engineering/roles/command-center.md
source: https://github.com/Laticent/feybon/pull/4669
---

# The command center's role card does not name its harness-queue duty

```text
  P2 · [no ticket] add a harness-queue row to the command center's role card
       why now   — PR 4669 made the command center the only dispatcher of warm-harness runs (one queue
                   per OS, the next run only once the previous one is in progress), because the job's
                   concurrency group (platform-harness-<os>) lets a new dispatch replace the waiting one.
                   The rule lives in pre-merge-card.md §The raise loop, platform-suites.md and the
                   devices desk skill; the command center's own card has no row for it. That PR's brief
                   limited it to those three files.
       where     — engineering/roles/overlay/command-center.yaml (the card is generated), then
                   `npm run role-cards -- --stamp`.
       done when — the card has a row: a session's harness ask (PR, branch, harness input) joins one
                   queue per OS; dispatch the next only once the previous run is in progress.
       evidence  — `npm run role-cards -- --check` green; the row in engineering/roles/command-center.md.
       verify    — tier 1 checker.
```
