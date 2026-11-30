---
group: Project queue
---
The worker's `done` check (engineering/workflow/fleet.md §Desks, "Pinned desks, self-archiving workers" and Auto-archive check 4): after `git remote prune origin`, lists what is left only in this sandbox, the signals the harness reads for `unpushed_work` (uncommitted changes, an unfinished merge or rebase, unpushed commits on HEAD, a stash, local branches with commits no remote has), plus extra worktrees and a baton this session still holds on the current branch's open PR. Prints `done-check: clean` or each item. A worker sends this output with `done` and archives itself only when it reads clean and its own get_session reads `unpushed_work: false`. `--no-fetch` skips the prune. Exit 0 clean, 1 something left, 3 could not check.
