---
origin: 3669
priority: P1
recorded: 2026-11-30
area: docs
severity: low
swimlane: engineering/development/context-cost.md §Context cost
deferred: off-path — #3669 changes no wording, by its brief
---

# §Context cost still prices workflow.md as one 29.5k-token file

why now   — #3669 split engineering/workflow.md into 15 topic files and a 895-token index.
            engineering/development/context-cost.md §Context cost still says `engineering/workflow.md`, whole,
            is 29,507 tokens, "its §Pre-merge card alone is 1,204", and names it among the
            largest docs (29.5k). The bare §Pre-merge card there now points at nothing, and
            CLAUDE.md's "Ten docs it routes to are 14k tokens or more" may have changed.
where     — engineering/development/context-cost.md §Context cost (the table and "Read sections, not files");
            CLAUDE.md's header paragraph.
done when — the numbers are re-measured on main with the snippet in §Re-measuring, the commit is
            quoted, and the row names the largest topic file (fleet.md, 16,825 at #3669).
evidence  — the re-measured counts.
verify    — tier 0 gates; docs only.
