---
origin: 3953
priority: P3
recorded: 2026-12-07
area: engine
severity: low
deferred: off-path — pre-existing on main and in the connector shape, which 3953 does not touch
swimlane: engineering/pipeline.md
source: https://github.com/Laticent/lattice/pull/3953
---

# Editable-export connector arrows render as bars after a LibreOffice round-trip

```text
  P3 · [no ticket] list-steps connector arrows come back as bars in LibreOffice
       why now   — checking PR 3953's editable PPTX/ODP, the small arrows between list-steps
                   cards render as flat bars when LibreOffice opens the file. The same file built
                   from main shows the same bars, so 3953 did not cause it. Not yet checked in
                   PowerPoint or Keynote: it may be LibreOffice's reading, not our shape.
       where     — the calco export of the connector shape (grep -rn calco lib/export).
       done when — the arrow reads as an arrow in LibreOffice and PowerPoint, or the shape is
                   proven correct and the LibreOffice gap is documented.
       evidence  — the demo deck examples/list-steps-corner-tags.md exported and reopened.
       verify    — tier 1 checker.
```
