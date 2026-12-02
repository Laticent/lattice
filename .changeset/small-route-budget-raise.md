---
---

A small route-budget raise can now merge in auto and night mode without its own ask. `tools/night-eligible.mjs` accepts a PR that raises one route's eager-JS ceiling by 1 to 512 bytes and touches only `docs/route-budget.json`, its history file and at most one changeset, when its commit message names one open feature PR (`raise-for: #N`) whose own new `docs/route-budget.d/` file covers the raise, less any raise already merged for it, and no commit changed that route's budget in the last day. Contract: `engineering/workflow/fleet.md` §Desks, "Night mode".
