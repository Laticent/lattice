---
origin: 3805
priority: P1
recorded: 2026-12-04
area: infra
severity: medium
swimlane: engineering/testing.md §A scratch git repo that stages the real one
deferred: off-path — a new `checkFlakyTests` shape changes the build:check gate; the owner approved it ("scratch gate yes", command center, 2026-12-04 16:50 UTC) and the flake desk asked for it in its own PR from main after #3805 merges
source: https://github.com/Laticent/lattice/pull/3805
---

# Gate a bare `git init` in a test outside the scratch-git helper

#3805 moved every scratch git repo in the tests onto `test/helpers/scratch-git.js`. Nothing stops the next test from
building one with a bare `mkdtemp` + `git init` again, which is how seven suites came to stage, commit to or reconfigure
whatever repo a hook's `GIT_DIR` named.

why now   — the owner said yes; review is the only guard until it lands.
where     — `checkFlakyTests` in `tools/check-ownership.js`, a new shape at budget 0; `engineering/decisions/2026-11-06-flaky-tests.md`.
done when — a test that runs `git init` (or `git clone` into a temp folder) without `scratchRepo()` fails `build:check`, and the helper passes.
evidence  — a failing arm on a planted bare init; `npm run build:check` green on main's tree.
verify    — `npm run build:check`; one maker-checker (it changes a gate).
