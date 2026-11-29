---
origin: 3657
priority: P1
recorded: 2026-11-29
area: infra
severity: high
deferred: blocked — needs the first live self-archive, which runs only after the PR that ships the rule merges
swimlane: engineering/workflow.md §Desks, "Pinned desks, self-archiving workers"
source: https://github.com/Laticent/lattice/pull/3657
---

# Record the first self-archive's outcome and drop UNVERIFIED

why now   — Self-archive ships UNVERIFIED: no session has yet been seen to archive itself with
            `archive_session` on its own id. The session that ships the rule runs the first live test after
            its PR merges. If the call works, that session is archived and cannot record it, so the
            command center records the outcome.
where     — `engineering/gotchas/ci.md` "A done session calls `archive_session` on itself" (its Status line);
            `engineering/workflow.md` §Desks, the UNVERIFIED sentence.
done when — the gotcha's Status line names the outcome with the session id and date, and the workflow
            sentence is removed (it worked), or replaced by "the command center archives a done session per
            Auto-archive" (it did not).
evidence  — `get_session` on that session after its `done` message: archived, or live.
verify    — `get_session` on the session; `list_events` on it for the `archive_session` call and its result.
