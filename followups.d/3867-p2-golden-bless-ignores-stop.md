---
origin: 3867
priority: P2
recorded: 2026-12-06
area: infra
severity: medium
deferred: blocked — a change to .github/workflows/golden-bless.yml is a CI change, so it goes to the owner as options (SECOND FILTER)
swimlane: engineering/workflow/merging.md §Merging
source: https://github.com/Laticent/lattice/pull/3867
---

# The nightly golden bless ignores the owner's stop

why now   — The red team (2026-12-06, Workflow 1.0) found that `golden-bless.yml` arms its own PR every
            night (lines 194–213) whatever the owner said: after a `stop`, it merges again the next night,
            and while a nightly is red it can bless a regression into the goldens. The owner's stop
            reaches only sessions; a workflow reads none of them.
options   — A: the workflow skips arming while a repository variable `MERGE_STOP` is set; the command
            center sets it on a full stop and clears it on the owner's next merge word. B: the workflow
            never arms; its PR joins the owner's merge question like Dependabot's. C: leave it (bless PRs
            only touch goldens, and `revert #N` undoes one).
recommend — A: one `if:` line and one `gh api` call each way; the bless still lands on its own on a
            normal night.
done when — the owner picks; the choice is built with a test that the workflow skips arming when the
            variable is set.
