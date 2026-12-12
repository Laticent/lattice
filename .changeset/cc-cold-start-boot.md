---
---

Two new commands give a fresh session its starting state in one screen: `npm run cc:boot` prints the command center's board, owner questions, ready, armed and queued PRs, stale claims, scheduled tasks and budgets, and `npm run pickup -- <branch>` prints a line of work's baton, living handoff, traps and unverified claims, and its first step. `node tools/cold-start-eval.mjs` measures what a cold start reads.
