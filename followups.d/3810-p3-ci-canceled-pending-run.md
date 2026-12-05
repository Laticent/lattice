---
origin: 3810
priority: P3
recorded: 2026-12-05
area: infra
severity: low
deferred: off-path — a CI gate change is the owner's call (SECOND FILTER); the owner's "1" replaced the broad fix ("A", dropped in b9a868e), and this narrow hole is all A still covered
swimlane: engineering/workflow/merging.md §Merging
source: https://github.com/Laticent/lattice/pull/3810
---

# A ci run canceled while pending leaves a failed `ci` beside a green build

why now   — Two builds can start in one concurrency group on the same head, for example a PR
            opened and labeled `ci:run` within seconds. GitHub then cancels the pending one before
            it starts. Its `ci` job still runs under always(), reads `changes=cancelled` on the
            current head, and fails. ci-clear-stale re-runs only runs whose `changes` skipped, so
            this failure stays, and the PR reads blocked beside a green build
            (.github/workflows/ci.yml, the NOT COVERED note above ci-clear-stale). Seen live: run
            46965839248, whose changes and ci jobs both read cancelled.
where     — .github/workflows/ci.yml: the Verify gate and ci-clear-stale.
done when — ci-clear-stale also re-runs the `ci` JOB alone (POST actions/jobs/{id}/rerun) of a
            failed run on its head whose `changes` was cancelled. The gate carries the head's
            finished green verdict for a `changes` cancelled on the current head, as it does for
            one that skipped. With no green build (#2524) the gate still fails. This costs no
            polling and no longer gate jobs.
evidence  — #3810's checker: the jobs API for run 46965839248 lists changes=cancelled and ci=failure.
verify    — node --test test/unit/tools/ci-gate-cancelled-tier.test.js with a stub replay that
            fails on main's ci.yml; then one live PR opened with ci:run reads clean after its build.
