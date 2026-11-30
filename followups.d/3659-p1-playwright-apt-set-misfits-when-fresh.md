---
origin: 3659
priority: P1
recorded: 2026-11-30
area: infra
severity: medium
swimlane: engineering/gotchas/ci.md
deferred: off-path — a defect in .github/actions/apt-cached's repair for the Playwright package sets, which #3659 does not touch; fixing it needs an ubuntu-24.04 runner to reproduce the dpkg refusal
source: https://github.com/Laticent/lattice/pull/3659
---

# A freshly saved Playwright apt set still does not fit, so every run repairs from the mirror

why now   — `apt cache warm` has been red on main since 2026-11-28 20:36 (runs 46187315091,
            46212364208, 46247672098, 46294649229). On #3659's own runs the cause showed: after every
            entry of `playwright-ubuntu24-X64-1.65.1-chromium-` was deleted, run 46321413555 MISSED,
            logged "the cached set did not fit this image", repaired from the mirror and saved; the next
            run (46326567007) hit that fresh entry and had to repair again. Same for the
            `chromium-firefox-webkit` and `firefox-webkit` families. Deleting cannot fix it, so the
            warmer's self-repair (A12) now refuses to delete a family whose newest entry is under 24 hours
            old and goes red naming this file. Every job that restores these keys reads Ubuntu's mirror.
where     — .github/actions/apt-cached/apt-cached.sh `install` (dpkg_install, then `apt-get install -f`
            into the same folder) and .github/actions/playwright-browsers/action.yml, which feeds it the
            package list from `playwright install-deps --dry-run`.
done when — a run that misses saves a set that the next run installs with no repair (`cache **hit**`,
            no `mirror read`), for all three families, and `apt cache warm` is green on main.
evidence  — the warmer's step summary ("apt-cached `…`: cache **hit**", no repair) on two runs in a
            row, and dpkg's refusal message from the failing run quoted in the fix PR.
verify    — tier 1: a checker, because the composite action is shared by every Playwright job.
