---
origin: 3981
priority: P3
recorded: 2026-12-08
area: diagram
severity: low
swimlane: engineering/mermaid.md
deferred: off-path — the offset is the same on main; #3981 only changes the label size (10 to 15 px)
source: https://github.com/Laticent/lattice/pull/3981
---

# gitGraph commit-label backing boxes sit beside their tilted text

**Seen:** 2026-12-08, audit deck slide 09 and `examples/mermaid-label-size.md` slide 08, on main (29b5d428) and on #3981.
**What:** Mermaid draws each commit label's pale backing box, then rotates the label 45°. The box lands beside the
text rather than behind it, and long ids cross the next branch line.
**Next:** check whether the box is measured before Outfit loads, or rotated about a different origin than the text;
fix in `finishSvg` or with `rotateCommitLabel: false` plus an id-length check.

Done when — on the audit deck's gitGraph slide, each commit id's backing box sits under its text in light and dark.
