---
group: Project queue
---
A worker's own end-of-work verdict (engineering/workflow/post-merge.md, engineering/workflow/relay.md §Session rotation): reads the session's own `get_session` output (a file, or `-` for stdin), the GitHub state of each PR its `pr:` tags name, and `npm run done-check`. Prints ARCHIVE (every PR merged or closed, nothing unpushed, `unpushed_work: false`, no `needs:owner`), ROTATE (clean, a PR still open, and the context past the restart break-even for `--calls-left N`, the same `breakEven` as `/rotate`) or STAY with the reasons, then the next step. A desk, the command center or a pinned session always reads STAY. Fails closed. `--no-fetch` skips done-check's prune. Exit 0 ARCHIVE, 10 ROTATE, 1 STAY, 2 usage.
