---
origin: 4175
priority: P2
recorded: 2026-12-14
area: infra
severity: low
deferred: blocked — a pointer only: the work is in K5's plan row on #4058 (amendment comment 7684973828), which waits on K4 and #4013
swimlane: engineering/decisions/2026-12-09-agentic-process-kit.md
source: https://github.com/Laticent/lattice/pull/4175
---

# Card reads and posts through the GitHub adapter

```text
  P2 · [#4058 K5, plan amendment 7684973828] move the card's GitHub reads and its post into tools/cabina/adapters/github.mjs
       why now   — K3 (#4175) put one card format and parser in the core; the gate reads cards
                   through the adapter (githubNewestCard), but merge-eligible (queueFacts) and
                   cc-query (gh-pr-reader) still fetch comments themselves, and npm run card
                   --living posts through its own gh call. Cabina needs all three behind the adapter.
       where     — tools/cabina/adapters/github.mjs, tools/merge-eligible.mjs, tools/cc-query.mjs,
                   tools/card.js (--living)
       done when — every card read and post goes through the adapter; cc-query keeps its parallel
                   page reads; the card-diff over real cards and gate-diff still agree with main.
       evidence  — the card-diff and gate-diff runs, before and after.
```
