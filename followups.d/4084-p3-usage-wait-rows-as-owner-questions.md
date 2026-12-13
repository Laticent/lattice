---
origin: 4084
priority: P3
recorded: 2026-12-13
area: infra
severity: low
swimlane: engineering/roles/command-center.md
deferred: off-path — the owner-question sort is #4062's boot code, not this PR's snapshot builder; and raising the limit is a real owner question, so it needs folding, not dropping
source: https://github.com/Laticent/lattice/pull/4084#issuecomment-7662574697
---

# cc:boot counts each "wait for the usage reset" session as its own owner question

```text
  P3 · [no ticket] fold usage-wait rows into one owner question in cc:boot
       why now   — the command center's cold start at 58b35bd (2026-12-13): 4 of 12 rows under
                   "needs you" and OWNER QUESTIONS only say "wait for the usage reset … or raise
                   the limit". Raising the limit IS the owner's call, so drop none of them; print
                   it once ("usage: N sessions wait for the reset at <time>, or raise the limit")
                   and keep the rows on the board as waiting.
       where     — tools/cc-query-core.mjs boot(), the OWNER QUESTIONS section and BUCKETS
       done when — a snapshot with 4 usage-wait rows prints one usage question, not 4; a test
                   proves it fails on today's code
```
