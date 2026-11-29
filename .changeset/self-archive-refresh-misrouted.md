---
---

A worker session that is done (its PR merged and its post-merge steps finished, or it fully rotated) sends the command center one `done` message with its git output, then archives itself with `archive_session` on its own id. The command center re-checks it on that message instead of waiting for its 2-hourly check-in, which is now only the backstop. Self-archive is UNVERIFIED until a session is seen to archive itself (`engineering/gotchas/ci.md`). Contract: `engineering/workflow.md` §Desks, "Pinned desks, self-archiving workers" and "Auto-archive".
