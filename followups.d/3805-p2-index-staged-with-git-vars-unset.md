---
origin: 3805
priority: P2
recorded: 2026-12-04
area: infra
severity: low
swimlane: engineering/testing.md §A scratch git repo that stages the real one
deferred: blocked — not reproducible: with GIT_DIR and GIT_WORK_TREE unset, no unit test or tool stages the real index; needs a second occurrence with its exact command and environment
source: https://github.com/Laticent/lattice/pull/3805
---

# A session's index came back fully staged with GIT_DIR unset

On 2026-12-04 at about 15:22 UTC, 📜 Palette Tokens 1.0 (#3562) found its own 355 uncommitted files staged after a
per-directory `node --test` run, with `GIT_DIR`, `GIT_WORK_TREE` and `GIT_INDEX_FILE` unset. #3805 closed the mechanism
that produces exactly that symptom when the variables ARE inherited, but this occurrence had them unset. The 18 scratch-repo
files one by one, 5 test directories, and greps of `tools/`, `.claude/hooks` and `lefthook.yml` found nothing that runs
`git add` in the real checkout.

why now   — a second occurrence would stage or commit a session's work unasked.
where     — whatever ran at 15:22 in that session; start from its exact command and `env | grep ^GIT_`.
done when — the trigger is reproduced and fixed at its root, or a second occurrence with full command and environment is
            shown to be a known cause.
evidence  — a run that stages the real index, then the same run after the fix leaving it unchanged.
verify    — `git diff --cached --stat` before and after the reproduced command.
