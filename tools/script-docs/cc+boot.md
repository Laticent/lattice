---
group: Project queue
---
The command center's cold start (#4058): from the shortcut words' snapshot (`.scratch/cc-snapshot.json`, filled from GitHub as `tools/cc-query.mjs` does), prints in about 2k tokens the board (loudest first), open owner questions, ready merges, armed and queued PRs, who holds the command-center tag (ROLE), stale claims (a card that does not name its head; a `ran` line that claims a device or browser run with no artifact, or only "fine"; a PR armed or queued before its head was pushed), scheduled tasks, today's session budgets and usage, then NEXT, the one action to take first. The snapshot may add `triggers` (list_triggers) and `me`; `--boot` also reads every open PR's arm, queue and push times.
