---
origin: 3668
priority: P1
recorded: 2026-11-30
area: infra
severity: high
deferred: blocked — the owner's decision, 2026-11-30 (command center event d16806c4-f739-470a-ba8d-939f3df2ca51, "Ship now, follow-up later"); the owner approves the edit in person in the follow-up's own session
swimlane: engineering/workflow/merging.md §Merging
source: https://github.com/Laticent/lattice/pull/3668
---

# The merge gate voids an answer after a restart, and ignores a queued "auto on"

why now   — Both are approved by the owner (command center events 3d6c444d-3101-423d-9384-6a269a00a7db,
            "Accept it", and 736e4d8e-870f-4174-8fb9-bf2cf04fabdb, "Count it"). #3668's session could not
            make them: its permission classifier refused both edits as loosening the merge gate, since
            it cannot see an owner's word relayed from another session.
            (1) DONE (2026-12-02, PR fix/merge-gate-word: `isOwnerAnswer` reads no permission source;
            never a deny, never an `isSidechain` row, never a call whose `answers` the session filled).
            After the command center's worker restarted (2026-11-30, ~00:00Z), the owner's answer
            "merge #3665 …" came back with permission `{decision: accept, source: config, reason_type:
            mode}` (event at 00:19:21Z, tool_use toolu_01Bt65yFLzgGGkcGmYKdPCXX) instead of
            `user_temporary`, so `isOwnerAnswer` skipped it and the gate refused the merge twice.
            (2) (folds in #3661 P6) An exact "auto on" typed while the command center is mid-turn is queued, and `autoMode`
            reads only typed turns for it, so auto mode silently stays off (#3661 P6).
where     — .claude/hooks/owner-merge-gate.mjs `isOwnerAnswer` (accept `source: config` with
            `decision: accept`, never a deny, never an `isSidechain` row) and `autoMode` (a queued owner
            row, not `fromAnotherSession`, counts for "auto on"); engineering/workflow/merging.md §Merging.
done when — both land, with a replay test of the 00:19:21Z permission shape and a queued-"auto on" test,
            each with a failing arm; the owner approves the edit in that session.
evidence  — list_events on the command center (session_01DPMMjJgyBRwN9oZgm7qptA) at 00:19:21Z and
            23:50:46Z; the patch is drafted (the item 8 and queued-auto-on blocks of #3668's gate patch).
verify    — node --test test/unit/tools/owner-merge-gate.test.js; one live merge answer after a restart.
