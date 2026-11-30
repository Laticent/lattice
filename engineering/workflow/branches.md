# Workflow — one branch, one PR

## One feature, one branch — never a stacked PR chain

A worktree-per-feature (above) is for **different** features in parallel, each
off `main`. It is **not** license to split **one** feature across many PRs.

**One feature = one branch, incremented in place → one PR.** Many commits on that
branch is good — review it commit-by-commit if it's large (PR #272, the shadcn
migration, is the model: one branch, six phases, one PR). What's forbidden is
**a PR per increment** and, worse, **basing a PR on another unmerged branch**
(a *stacked* PR). A stacked chain:

- only the author can hold — no single diff is "the feature";
- never CI-tests as a unit (each PR runs against its *parent branch*, not `main`);
- forces retarget + rebase as each link merges — the thrash **HARD RULE #16**
  forbids, now at PR granularity.

If a slice is **genuinely independent** — it compiles and tests with only `main`,
not some other unmerged branch — give it its own branch off `main` and let it
merge on its own. That's *parallel off `main`*, which is fine. The test for
"independent": if it needs another open PR's branch to build, it is **not**
independent — keep it on that branch and grow the one PR. This is the `engineering/workflow/merging.md` §Merging
rule *"land a large migration as one squash, not N separately-merged commits"*
moved upstream to PR *creation*. See
`engineering/decisions/2026-06-17-stacked-pr-fragmentation.md`.

**A PR ends merged, or closed by the session that owns it** (owner, 2026-11-29, in
the command center, after the stale desk closed six PRs in one day: three
throwaways and three dated snapshots newer work had overtaken). So nothing waits
weeks for the 🧹 stale desk:
- **A throwaway, spike or simulation PR** is closed by its own session when that
  work ends, with one comment saying what it was for and where the result went.
- **A PR a newer one supersedes** is closed by the newer PR's session. Its body
  says `Supersedes #N`, and once it merges, it closes #N with a comment linking
  itself.

That covers only a session's own PRs and the PRs its own PR supersedes. Closing
any other PR stays the owner's call.

### Batch a session's slices into one PR — the merge cost is per PR, not per commit

The section above settles how a *feature* is shaped. This one settles how a
**session's output** is shaped, and it is the more expensive question. Measured
over the fortnight to 2026-08-23: 50 merges, **48 of them on two days** — 25 on
the 17th, 23 on the 18th. Every one of those cost a human authorization, and
`engineering/workflow/merging.md` §Merging's own argument applies unchanged at this granularity: *every separate
merge to `main` is a drift event for every open PR.* A productive night spent as
25 PRs is 25 interruptions and 25 drift events for the same work.

**So the default is one PR per session's line of work, with one commit per
item** — the shape the continuation brief already hands the next session
(`engineering/workflow/post-merge.md` §The continuation brief). Not a PR per slice.

Four things still take their own PR:

- **Urgent** — a fix that must not wait behind the rest of the batch.
- **Risky** — a change you want revertable on its own, uncoupled from the batch.
- **A different swimlane** — unrelated work does not become related by sharing a
  session.
- **A gallery graduation** — HARD RULE #8 keeps that a separate post-review
  commit regardless.

Note what #17's independence test does and does not say. "It compiles and tests
with only `main`" licenses a slice to have its own branch; it does not *require*
one. Independence is permission, not obligation — and taking that permission
every time is what turns one night into 25 approvals.

**A batched PR is the sanctioned `rebase-and-merge` case.** Squash is the default
because a normal feature branch carries 20+ noisy commits, and squashing keeps
`main` one revertable commit per PR. A batched PR is the exception `engineering/workflow/merging.md` §Merging
already names — "a deliberately curated, atomic commit series, each commit
independently meaningful" — because that is exactly what one-commit-per-item is.
Rebase-merging it keeps **per-item revert granularity on `main`** while still
costing **one** merge event, which a squash of the same branch would throw away.
Say which method you are asking for when you ask for authorization.
**Not on a relay branch (`engineering/workflow/relay.md` §Relay):** a branch that more than one session has pushed to
carries `wip(…)` checkpoint commits and merge commits, so it squash-merges.
