---
---

Dependabot PRs no longer arm themselves: a green one joins the owner's merge question and arms through `tools/arm-batch.mjs`, like any other PR. `dependabot-auto-merge.yml` is gone. It turned auto-merge on with the built-in token, and the merge queue never took a PR armed that way: #3767 stayed armed, mergeable and green through a fresh build. Every Dependabot PR merged so far was queued by hand. `disarm-on-push.yml` now disarms a Dependabot PR on a rebase, so an approval covers only the head the owner saw. The PRs the old workflow armed are left armed until the owner says otherwise. CLAUDE.md, `engineering/operating-mode.md`, `engineering/workflow/automation.md` and `engineering/workflow/merging.md` no longer say dependency bumps auto-merge.
