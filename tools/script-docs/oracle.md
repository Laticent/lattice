---
group: Project queue
---
One view of the whole fleet's work (`workflow/fleet.md` §🔮 Oracle). `pass` prints about 25 lines under six headings, each item tagged decide (the owner) or route (the command center): overlaps across lines, duplicate goals, stale plan rows, open PRs a newer merge rewrote, expired facts and gates that just opened. `ledger` prints each line of work's goal, sessions, open PRs, files, what it waits on and what needs it. `prior "<words>"` finds earlier work in the decision notes, the capabilities list, `followups.d/` and closed PRs. Both `pass` and `ledger` count PRs pushed in the last 7 days; `--all` widens them. The command center's `/oracle` runs the same pass with its sessions.
