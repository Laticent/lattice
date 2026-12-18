---
origin: 4134
priority: P3
recorded: 2026-12-13
area: infra
severity: low
swimlane: engineering/workflow/relay.md
deferred: blocked — the session tools have no tag filter, and a one-record check drops the one-command-center guard (checker, 2026-12-13)
source: https://github.com/Laticent/lattice/pull/4134
---

# The relay check still costs a 100-row list_sessions page

```text
  P3 · [no ticket] prove "one live command center" for less than a 100-row page
       why now   — `baton take --relay` needs list_sessions(mine, limit 100) saved to a file, about
                   30-40k tokens, so a worker may still fall back to asking the owner. A get_session of
                   the sender alone was tried and refused: tags are self-set, so a second session tagged
                   command-center could relay a turn typed in its own chat.
       where     — tools/relay-word.js check 1
       done when — a cheaper read that still shows exactly one live command center, or the owner
                   accepts the residual risk in writing
```
