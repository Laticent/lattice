---
origin: 4319
priority: P3
recorded: 2026-12-18
area: docs
severity: low
deferred: off-path — #4319 builds the index; naming each contract's note means checking 15 requirements against their notes, a change to requirements.yml and the public page
swimlane: engineering/requirements/requirements.yml
source: https://github.com/Laticent/lattice/pull/4319
---

# Name the decision note for the 15 contracts marked "none yet"

```text
  P3 · [no ticket] 15 standing contracts in dist/engineering/contracts.md cite no decision note
       why       — the index exists so a contract leads to its reasoning; 15 of 27 rows end at
                   "none yet" (NFR-PERF-003, NFR-SEC-002, NFR-SEC-005, NFR-PRIV-001..003,
                   NFR-A11Y-002, NFR-A11Y-003, NFR-COMPAT-001..003 and the rest the page lists).
                   Some have an obvious note (NFR-SEC-005 the CSP notes, NFR-SEC-002 HARD RULE #24).
       how       — for each, find the note that decided it (grep dist/engineering/decisions/), confirm
                   it still says so, and add it to the requirement's `sources` in requirements.yml.
                   Where no note exists, leave "none yet": it is the honest answer.
       done when — every row that has a deciding note names it, and `npm run build` regenerates both
                   the requirements page and the index.
```
