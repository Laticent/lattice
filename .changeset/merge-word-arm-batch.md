---
---

A merge now goes through one tool that checks the owner's words, and no longer through a scan of shell text (owner, 2026-12-06, event `50bf219e-598d-458e-af02-3405dc11921a`).

- `node tools/arm-batch.mjs <N…> --arm --word <event id>`: `--word` is the event of the owner's "merge #N" in the command center's session. Before it queues a PR, arm-batch reads the session's record and checks that the event approves that PR, that no later stop took it back, and that the PR's head is older than the words.
- The merge gate hook now runs only on GitHub's own merge tools, by name. The Bash scan that searched commands for merge-like words is retired: it refused comments and commit messages that only mentioned a merge.
- GitHub keeps enforcing the rest on `main`: no direct push, every change through the merge queue as a squash, on a green `ci`.
