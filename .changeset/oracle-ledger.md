---
---

The oracle: `/oracle` (or `npm run oracle -- pass`) finds overlapping work, duplicate goals, stale plan rows, work a newer merge rewrote, and gates that just opened, across every line of work. `npm run oracle -- ledger` prints each line's goal and dependencies, and `npm run oracle -- prior "<words>"` finds earlier work before a plan. Briefs and living comments now carry `goal`, `waits on` and `unblocks`, and a 🗺️ plan card names its prior work. `goal` and `waits on` are required in every brief, and the stale-plan check reads plans as sessions really write them, including plans kept on issues. A merge that brings in a baton claim no longer hands the baton back to an older session.
