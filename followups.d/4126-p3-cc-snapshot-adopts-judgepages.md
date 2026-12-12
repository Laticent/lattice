---
origin: 4126
priority: P3
recorded: 2026-12-12
area: infra
severity: low
swimlane: engineering/decisions/2026-11-23-handoff-folder.md
deferred: blocked — tools/cc-snapshot.mjs exists only on #4084, still open
source: https://github.com/Laticent/lattice/pull/4126
---

# cc:boot's snapshot pages list_sessions with the shared rule

why now   — #4126 put the paging rule in tools/session-pages.js (judgePages: stop at the first
            all-archived page, then get_session each named session no page showed). Restore uses
            it; cc-snapshot.mjs (#4084) has its own has_more check.
where     — tools/cc-snapshot.mjs, once #4084 merges
done when — buildSnapshot judges its pages with judgePages, and cc-snapshot joins the
            cold-start corpus list in tools/cold-start-eval.mjs
evidence  — test/unit/tools/cc-snapshot.test.js green, with an arm for a live session below an
            archived page
verify    — node tools/cold-start-eval.mjs corpus
