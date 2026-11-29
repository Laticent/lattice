---
---

A worker session that is done (its PR merged and its post-merge steps finished, or it fully rotated) sends the command center one `done` message with its git output, then archives itself with `archive_session` on its own id. The command center re-checks it on that message instead of waiting for its 2-hourly check-in, which is now only the backstop. Self-archive is UNVERIFIED until a session is seen to archive itself (`engineering/gotchas/ci.md`). Contract: `engineering/workflow.md` §Desks, "Pinned desks, self-archiving workers" and "Auto-archive".

After a workflow PR lands, the command center sends each live session that has work left one line telling it to pull `main` and re-read the changed sections, since sessions read the rules only at startup (`engineering/workflow.md` §Desks, "Routing and replies").

A session that gets an owner message clearly about another session's work does not act on it: it says so in one line and forwards the message verbatim, with its event id, to the command center; if unsure, it asks the owner one line in place (`engineering/owner-profile.md`; `engineering/workflow.md` §Desks, "Routing and replies").
