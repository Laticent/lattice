---
---

`/progress` reads each session's own task tags, so it shows live work instead of empty rows.

- Every session sets `task:<done>/<total>` and `task-next:<a few words>` at start and updates both
  after each task (owner, 2026-12-19). A session with no tags ends its title with ` · 3/5` instead.
  The rule is in the brief's lines and in fleet.md's tag table.
- `/progress` reads one `list_sessions` page and nothing else (tags, title, status, task summary): one row per line with its tasks done out of total and
  the next task, every owner under it, 🟠 on a line with two owners (marked `planned` when a plan
  covers it), then one row per session with no `line:` tag, naming its desk when it has one. A row
  with no task tag says so. It no longer counts PRs or plan cards.
- The command center may start 2 new sessions a day, plus 3 for new lines of work with their own
  session. Before it dispatches or starts a session it looks up the live session tagged with that
  `line:` or `pr:`, and it retitles and retags a session when its scope changes.
