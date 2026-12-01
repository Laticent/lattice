---
---

An owner's approval of a PR head now survives a clean merge of `main` into it. The merge gate (`.claude/hooks/owner-merge-gate.mjs`, `cleanMerge`) counts the approval for the new head only when it is a merge commit whose parents are the approved head and a commit on `main`, the PR's diff against `main` is unchanged (ignoring only the `index` lines that name file versions), and CI is green on the new head. An extra commit, a resolved conflict, a merge of another branch, a two-step merge, CI that is red or still running, or any read that fails asks the owner again. Contract: `engineering/workflow/merging.md` §Merging.
