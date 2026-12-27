---
origin: 3471
priority: P3
recorded: 2026-12-27
area: infra
severity: low
swimlane: engineering/development.md
deferred: off-path — the findings sit in 13 workflows this PR does not touch, and editing them, or adding actionlint to CI, is a CI change the owner rules on (SECOND FILTER)
---
# Clear actionlint's shellcheck findings in 13 workflows, then decide whether CI runs actionlint

why now   — actionlint 1.7.12 with shellcheck reports 16 findings in 13 workflows on main (none in
            release-publish.yml): SC2086 unquoted expansions, SC2012, SC2016, SC2001, SC2155, SC2129,
            SC2034, SC2336.
            Nothing runs actionlint today, so a broken workflow shows up only when it runs.
where     — branch-prune, ci-images-prune, ci (2), dependabot-arm, golden-bless, integration-nightly,
            live-check (2), matrix-merge (2), perf-nightly, platform-suites, preview-e2e-nightly,
            publish-kits, sync-backlog (.github/workflows/).
done when — `actionlint -oneline .github/workflows/*.yml` prints nothing, and the owner has ruled on
            adding it as a CI step or lefthook hook (a CI change: SECOND FILTER).
evidence  — the actionlint output before and after.
verify    — tier 1 checker, because it edits CI workflows.
