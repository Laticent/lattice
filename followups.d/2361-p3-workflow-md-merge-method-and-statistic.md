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
progress  — narrowed 2026-12-12 (backlog pass 2): the "48 of 50 merges on two days" statistic is gone
            (`grep -rn "48 of 50" engineering/` finds nothing on main 0cf9ce4; the 03580ff2a cited on
            2026-12-11 touches neither doc, so the removing commit is not named here). The method
            contradiction remains: branches.md:69 and merging.md:191 still allow rebase-and-merge.
done when — both docs name squash as the only merge method a PR lands with, or the queue's method
            changes to match them.
evidence  — the doc diff.
verify    — tier 0 self-review.
