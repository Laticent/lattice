---
origin: 3672
priority: P2
recorded: 2026-11-30
area: theming
severity: medium
deferred: off-path — teaching the seam gate the chart-finish cascade changes a fenced measuring tool and its baseline, its own PR with the owner's fence line
swimlane: engineering/decisions/2026-11-29-check-the-seam.md
source: https://github.com/Laticent/lattice/pull/3672
---

# The seam gate scores a rule a chart finish overrides

`tools/check-seam.js` scores each CSS rule's ink alone. A chart finish is always on (`pigment` by
default), and the finish rules set `color` with `!important` on the marks they list, among them
`.journey-actor-dot`, `.kanban-column`, `.state-node`, `.fc-node` and `.cell-filled`. So the gate
can count a failure no slide shows, and pass or fail a rule that never paints.

Found on #3672: journey's actor initial scored 1.55:1 as `--on-accent`, yet renders before and
after the fix are pixel-identical on concrete, indaco-dark and a11y-base dark. The finish's ink
wins on every theme.

done when — the seam gate treats a rule a finish overrides as the finish's ink (or as not painting),
with a failing arm that feeds it the journey dot, and the baseline is refrozen to match.
