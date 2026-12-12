---
origin: 2328
priority: P2
recorded: 2026-09-24
area: chart
severity: medium
swimlane: engineering/decisions/2026-09-22-chart-axis-grammar.md
source: https://github.com/Laticent/lattice/pull/2328
---

# Decide whether a gantt draws its axis name

```text
why now   — `[{Timeline, 2026 Q1..2026 Q4, Q3}]` is lifted off the slide and its NAME is
            drawn nowhere (a gantt has no axis caption); in `--read` the pill form speaks its
            raw eyebrow ("2026 Q1 .. 2026 Q4 today Q3") and the list form says nothing about
            the window. The chart's <desc> names neither form's window or today.
where     — lib/plugins/chart-family/kinds/gantt/gantt.transform.js buildGanttChart (desc + an optional
            time-axis caption); engineering/decisions/2026-09-22-chart-axis-grammar.md
            "Gantt, beside its pills".
status    — narrowed 2026-12-12 (backlog pass 2): the spoken half is done. The chart's <desc> now opens
            with the window and today ("Plan from 2026 Q1 to 2026 Q4, today is Q3"), built at
            gantt.transform.js:1106-1107 on main 0cf9ce4. The drawn axis name, and the decision behind it,
            remain.
done when — the list's name is either drawn or the grammar stops asking for it on gantt — decided,
            not defaulted.
evidence  — --read output for both forms; rendered PDF if a caption is drawn.
verify    — tier 0 gates, plus a visual review if a caption is drawn.
```
