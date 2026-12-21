---
marp: true
size: 16:9
palette: indaco
pagination: true
header: "Charts read the theme"
---

<!-- @meta{layout=title, header="", footer=Charts read the palette · title} -->



# Charts paint the colors the palette picks

`Palette · renderers`

Tints, ramps and labels on a chart are the palette's own colors now. Nothing mixes a new color at render time.

---

<!-- @meta{layout=heatmap, footer=Sequential ramp · heatmap} -->

`Retention · 2026 cohorts`

## Retention decays fastest in month two.

|  | M0 | M1 | M2 | M3 |
| --- | --: | --: | --: | --: |
| Jan 2026 | 100 | 62 | 48 | 44 |
| Feb 2026 | 100 | 58 | 44 | 41 |
| Mar 2026 | 100 | 71 | 59 | 55 |
| Apr 2026 | 100 | 69 | 57 |  |

---

<!-- @meta{layout=kanban, footer=Status tints · kanban} -->

`chart · kanban`

## Two cards need attention this week.

- Backlog
  - Vendor review `S`
    - legal
- In progress
  - Pricing page `M`
    - growth `at-risk`
  - Data export `L`
    - platform `blocked`
- Review
  - Onboarding copy `S`
    - growth `on-track`
- Done
  - SSO rollout `L`

---

<!-- @meta{layout=quadrant, footer=Category tints · quadrant} -->

`[{Effort, 0..10}, {Reach, 0..100}]`

## Two quick wins lead the plan.

- Quick Wins
  - Weekly signal digest `{2, 82}`
  - Slack intake bot `{3, 72}`
- Strategic Bets
  - Scoring model v2 `{8, 88}`
- Defer
  - Per-team weighting UI `{2, 28}`
- Time Sinks
  - Bespoke board exports `{8, 18}`
