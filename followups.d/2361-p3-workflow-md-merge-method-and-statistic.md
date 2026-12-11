---
origin: 2361
priority: P3
recorded: 2026-09-25
area: docs
severity: medium
swimlane: engineering/workflow/branches.md
---

# branches.md sanctions a rebase-merge the queue never does

why now   — §Batch a session's slices calls a batched PR "the sanctioned `rebase-and-merge` case"
            and says to name the method when asking. The merge queue's `merge_method` is `SQUASH`
            (`engineering/workflow/merging.md` §Merge queue — the facts), every queued PR lands as
            one squash, and arm-batch arms squash only. The per-item revert granularity the
            section promises cannot happen. `merging.md` §Merging contradicts its own queue table
            the same way: it still allows rebase-and-merge for a curated series (chapter 3, "Where
            practice diverges").
where     — `engineering/workflow/branches.md` §Batch a session's slices;
            `engineering/workflow/merging.md` §Merging.
progress  — 2026-12-11: the "48 of 50 merges on two days" statistic is gone from `main`
            (03580ff2a); the method contradiction remains.
done when — both docs name squash as the only merge method a PR lands with, or the queue's method
            changes to match them.
evidence  — the doc diff, and `git rev-list --count --merges --since=2026-06-30 origin/main` at a
            quoted sha.
verify    — tier 0 self-review.
