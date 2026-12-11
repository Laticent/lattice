---
group: Project queue
---
The command center's cold start (#4058): from the shortcut words' snapshot (`.scratch/cc-snapshot.json`, filled from GitHub as `tools/cc-query.mjs` does), prints in about 2k tokens the board (loudest first), open owner questions, ready merges, armed and queued PRs, stale claims (a card that does not name its head, a `ran` line with no commit, link or file, an approval the head or the clock has outrun), scheduled tasks, today's session budgets and usage, then NEXT, the one action to take first. The snapshot may add `triggers` (list_triggers), `approvals` and `afk`.
