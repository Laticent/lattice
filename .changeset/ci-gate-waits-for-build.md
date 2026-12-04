---
---

The `ci` gate no longer leaves a stale "head not built" failure beside a running build. A run that built nothing, such as the one each Dependabot label starts seconds after the PR opens, now waits up to 30 minutes for a build still running on the same head, then passes or fails with that build's verdict. Before, it failed at once, GitHub kept counting the failure, and the PR read `blocked` after its build went green (#3766, #3767). A run cancelled while still pending waits the same way, which closes the hole #3773 left open. The gate job's timeout rises from 5 to 40 minutes for the wait. Contract: `engineering/gotchas/ci.md`.
