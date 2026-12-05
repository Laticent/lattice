---
origin: 3806
priority: P3
recorded: 2026-12-05
area: docs
severity: low
deferred: blocked — HARD RULE #10 bars a hand edit to CHANGELOG.md; it waits on the release step or the owner
swimlane: engineering/workflow.md
source: https://github.com/Laticent/lattice/pull/3806
---

# The root changelog's example library link 404s since ltt became Battuta

```text
  P3 · [no ticket] repoint the root CHANGELOG.md's example library link
       why now   — #3806 renamed docs/src/lib/ltt/ to docs/src/lib/battuta/. CHANGELOG.md line 9
                   still links docs/src/lib/ltt/CHANGELOG.md as its example, which now 404s.
                   HARD RULE #10 bars a hand edit to any CHANGELOG.md, so it waits for the tool
                   that writes the file (the release step) or the owner's word.
       where     — CHANGELOG.md line 9, the `@laticent/<library>` row; whatever generates that
                   table (grep -rn "for example \[" tools/ .changeset/ RELEASE.md).
       done when — the row names battuta (docs/src/lib/battuta/CHANGELOG.md), written by its
                   generator or on the owner's word, and the link resolves.
       evidence  — the link opening on GitHub.
       verify    — tier 0 gates, because it is docs only.
```
