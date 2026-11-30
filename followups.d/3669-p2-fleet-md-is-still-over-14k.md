---
origin: 3669
priority: P2
recorded: 2026-11-30
area: docs
severity: low
swimlane: engineering/workflow/fleet.md §Desks
deferred: off-path — splitting at a ### heading changes the doc's structure, which #3669 does not
---

# engineering/workflow/fleet.md is still 16.8k tokens, nearly all of it §Desks

why now   — #3669 cut workflow.md only at its `## ` headings. §Desks is a `###` under
            §🛰️ Fleet board and holds most of fleet.md's 16,825 tokens (measured at #3669), so a
            session that needs one desk rule still pays more than the 14k "delegate the read" line.
where     — engineering/workflow/fleet.md; tools/split-doc-workflow.json if the split is re-run.
done when — the owner picks: promote §Desks to its own `## ` and its own file (desks.md), or
            leave it; if promoted, every §Desks citation points at the new file.
evidence  — token counts before and after, by the §Context cost snippet.
verify    — the split-doc live citation test stays green.
